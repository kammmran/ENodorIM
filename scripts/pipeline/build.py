"""Build data/processed/*.json and print the data summary.

    python -m scripts.pipeline.build            # uses cached downloads
    python -m scripts.pipeline.build --refresh  # re-download sources
"""
from __future__ import annotations

import argparse
import io
import json
import math
from collections import Counter, defaultdict
from contextlib import redirect_stdout
from datetime import date

import numpy as np
import pandas as pd

from . import (
    genotypes,
    inference_engine,
    m2or,
    odorants,
    pharmacology,
    physicochem,
    predict_index,
    receptors,
    references,
    structures,
    train_model,
)
from .paths import PROCESSED
from .sources import fetch_all

STATUS_ORDER = {"agonist": 0, "antagonist": 1, "inconclusive": 2, "non_agonist": 3}


def _clean(x):
    if isinstance(x, float) and (math.isnan(x) or math.isinf(x)):
        return None
    if isinstance(x, dict):
        return {k: _clean(v) for k, v in x.items()}
    if isinstance(x, (list, tuple)):
        return [_clean(v) for v in x]
    return x


def write_json(name: str, payload) -> None:
    PROCESSED.mkdir(parents=True, exist_ok=True)
    (PROCESSED / name).write_text(json.dumps(_clean(payload), ensure_ascii=False, separators=(",", ":")))


def pair_record(p: m2or.Pair, hill_fit: dict | None = None, with_receptor: bool = True) -> dict:
    r = dict(status=p.status, quality=p.quality, provenance="measured")
    if with_receptor:
        r["receptor"] = p.gene
    if p.allele != m2or.REF:
        r["allele"] = p.allele
    if p.reason:
        r["reason"] = p.reason
    if p.log_ec50 is not None:
        r["log_ec50"] = p.log_ec50
        r["ec50_values"] = [dict(log_ec50=v, doi=d, rounded=rd) for v, d, rd in p.log_ec50_values]
        if p.ec50_below_assay_range:
            r["ec50_below_assay_range"] = True
    if p.log_ec50_gt is not None:
        r["log_ec50_gt"] = p.log_ec50_gt
    if p.max_conc_um is not None:
        r["max_conc_um"] = p.max_conc_um
    if p.min_resp_um is not None:
        r["min_resp_um"] = p.min_resp_um
    if hill_fit and p.status == "agonist":
        r["hill_n"] = hill_fit["hill_n"]
        r["efficacy"] = hill_fit["efficacy"]
        if hill_fit.get("log_ec50_fit") is not None:
            r["log_ec50_fit"] = hill_fit["log_ec50_fit"]
        if hill_fit.get("dr_points"):
            r["dr_points"] = hill_fit["dr_points"]
    r["n_positive"] = p.n_positive
    r["n_experiments"] = p.n_experiments
    r["dois"] = p.dois
    r["assays"] = p.assays
    return r


def main(refresh: bool = False) -> None:
    fetch_all(refresh=refresh)

    # --- receptors: naming authority and identity --------------------------
    hgnc = receptors.load_hgnc()
    uni = receptors.load_uniprot()
    gpcrdb = receptors.load_gpcrdb()
    mapper = receptors.SymbolMapper(hgnc, uni)

    # --- M2OR + Mainland 2015 continuous Hill fits -------------------------
    raw, m2or_file = m2or.load_experiments()
    h = m2or.normalise_human(raw)
    mapping = {}
    for g, grp in h.groupby("gene"):
        ref_rows = grp[grp["allele"] == m2or.REF]
        mapping[g] = mapper.map(g, set(grp["Uniprot ID"].dropna()), set(ref_rows["Sequence"].dropna()))
    h["gene_m2or"] = h["gene"]
    h["gene"] = h["gene"].map(lambda g: mapping[g][0])
    pairs = m2or.aggregate_pairs(h)
    mols = m2or.molecule_table(h)
    hill_fits = pharmacology.fit_mainland_dr(mapper)

    ref_pairs = [p for p in pairs if p.allele == m2or.REF]
    by_gene_ref = defaultdict(list)
    for p in ref_pairs:
        by_gene_ref[p.gene].append(p)
    by_key = {(p.gene, p.allele, p.inchikey): p for p in pairs}
    alleles_by_gene = defaultdict(set)
    by_allele = defaultdict(list)
    for p in pairs:
        if p.allele != m2or.REF:
            alleles_by_gene[p.gene].add(p.allele)
            by_allele[(p.gene, p.allele)].append(p)

    # Receptor universe: HGNC protein-coding ORs + any other OR named in M2OR.
    hg = hgnc.set_index("symbol")
    coding = set(hgnc.loc[hgnc["locus_type"] == "gene with protein product", "symbol"])
    universe = sorted(coding | set(by_gene_ref) | set(alleles_by_gene), key=receptors.sort_key)
    uni_by_gene = {g: r for g, r in zip(uni["Gene Names (primary)"], uni.to_dict("records"))}

    accessions = {}
    for s in universe:
        acc = None
        if s in hg.index and isinstance(hg.at[s, "uniprot_ids"], str):
            acc = hg.at[s, "uniprot_ids"].split("|")[0]
        elif s in uni_by_gene:
            acc = uni_by_gene[s]["Entry"]
        else:
            ids = h.loc[h["gene"] == s, "Uniprot ID"].dropna()
            acc = ids.mode().iat[0] if len(ids) else None
        accessions[s] = acc
    uni_len = dict(zip(uni["Entry"], uni["Length"].astype(int)))
    missing = [a for a in set(accessions.values()) if a and a not in uni_len]
    extra = receptors.uniprot_extra(missing)
    af = receptors.alphafold_models(sorted({a for a in accessions.values() if a}))

    # Functional variants seen in M2OR: an allele whose status differs from
    # the reference allele for at least one molecule tested on both.
    def variant_effects(gene: str) -> list[dict]:
        out = []
        for allele in sorted(alleles_by_gene.get(gene, ())):
            diffs = []
            for p in by_allele[(gene, allele)]:
                ref = by_key.get((gene, m2or.REF, p.inchikey))
                if ref and {ref.status, p.status} == {"agonist", "non_agonist"}:
                    diffs.append(dict(inchikey=p.inchikey, name=mols.at[p.inchikey, "name"],
                                      ref=ref.status, variant=p.status))
            if diffs:
                out.append(dict(allele=allele, differs_for=diffs))
        return out

    # --- test odorants + physicochemical nasal transport -------------------
    atlases = odorants.load_odor_atlases()
    drav = odorants.load_dravnieks()
    keller = odorants.load_keller()
    keller_12 = odorants.load_keller_2012()
    phys_builder = physicochem.PhysicochemBuilder()
    m2or_keys = set(mols.index)
    tested_count = Counter(p.inchikey for p in ref_pairs if p.status != "inconclusive")

    curated_by_odorant: dict[str, list[dict]] = defaultdict(list)
    for cp in pharmacology.CURATED_PAIRS:
        row = {k: v for k, v in cp.items() if k != "odorant"}
        curated_by_odorant[cp["odorant"]].append(row)

    odorant_rows, pair_rows, seed_report = [], [], []
    curated_agonists_by_gene: dict[str, list[dict]] = defaultdict(list)
    for spec in odorants.SEEDS + odorants.EXTRAS:
        pc = odorants.resolve(spec)
        ik = pc["InChIKey"] if pc else None
        cid = int(pc["CID"]) if pc and pc.get("CID") else None
        smiles = pc.get("smiles") if pc else None
        alternatives = sorted((k for k in m2or_keys if ik and k[:14] == ik[:14]),
                              key=lambda k: -tested_count.get(k, 0))
        match = "exact" if ik in m2or_keys else ("skeleton" if alternatives else "none")
        m2or_ik = ik if ik in m2or_keys else (alternatives[0] if alternatives else None)
        rows = sorted((p for p in pairs if p.inchikey == m2or_ik),
                      key=lambda p: (p.allele != m2or.REF, STATUS_ORDER[p.status], p.gene))
        ref_rows = [p for p in rows if p.allele == m2or.REF]
        var_rows = [p for p in rows if p.allele != m2or.REF]

        rec_pairs = [pair_record(p, hill_fits.get((p.gene, p.inchikey))) for p in ref_rows]
        rec_by_gene = {rp["receptor"]: rp for rp in rec_pairs}
        q_rank = {"primaryScreening": 1, "secondaryScreening": 2, "ec50": 3}
        for cur in curated_by_odorant.get(spec["id"], []):
            existing = rec_by_gene.get(cur["receptor"])
            can_upgrade = (
                existing is not None
                and existing["status"] == "non_agonist"
                and existing.get("quality") == "primaryScreening"
                and (
                    cur["status"] == "antagonist"
                    or q_rank.get(cur.get("quality", ""), 0) > q_rank.get(existing.get("quality", ""), 0)
                )
            )
            if existing is None or can_upgrade:
                if existing is None:
                    merged = dict(cur)
                    rec_pairs.append(merged)
                    rec_by_gene[cur["receptor"]] = merged
                else:
                    prev_exp = int(existing.get("n_experiments", 0))
                    merged_dois = sorted(set(existing.get("dois", [])) | set(cur.get("dois", [])))
                    merged_assays = sorted(set(existing.get("assays", [])) | set(cur.get("assays", [])))
                    existing.update(cur)
                    existing["n_experiments"] = prev_exp + int(cur.get("n_experiments", 1))
                    existing["dois"] = merged_dois
                    existing["assays"] = merged_assays
                if cur["status"] == "agonist" and ik:
                    curated_agonists_by_gene[cur["receptor"]].append(dict(
                        inchikey=ik, name=spec["name"], quality=cur["quality"],
                        log_ec50=cur.get("log_ec50"), dois=cur["dois"], curated=True,
                    ))
        rec_pairs.sort(key=lambda r: (STATUS_ORDER.get(r["status"], 9), r["receptor"]))

        odorant_rows.append(dict(
            id=spec["id"], name=spec["name"], inchikey=ik, m2or_inchikey=m2or_ik, m2or_match=match,
            m2or_name=mols.at[m2or_ik, "name"] if m2or_ik else None,
            stereo_alternatives_in_m2or=[dict(inchikey=k, name=mols.at[k, "name"], n_tested=tested_count.get(k, 0))
                                         for k in alternatives if k != m2or_ik],
            cid=cid, smiles=smiles,
            svg=odorants.depict_svg(smiles),
            formula=pc.get("MolecularFormula") if pc else None, mw=float(pc["MolecularWeight"]) if pc else None,
            iupac=pc.get("IUPACName") if pc else None,
            physics=phys_builder.for_odorant(cid, ik, smiles),
            descriptors=(odorants.descriptors_for(ik, atlases, drav) if ik else [])
            + ([keller[cid]] if cid and cid in keller else [])
            + ([keller_12[cid]] if cid and cid in keller_12 else []),
            provenance="measured",
        ))
        pair_rows.append(dict(
            odorant=spec["id"],
            pairs=rec_pairs,
            variant_pairs=[pair_record(p) for p in var_rows],
        ))
        seed_report.append((spec, ik, m2or_ik, match, ref_rows, var_rows, alternatives, rec_pairs))

    receptor_rows = []
    for s in universe:
        cls = receptors.classify(s)
        acc = accessions[s]
        gp = gpcrdb.get(acc, {}) if acc else {}
        tested = [p for p in by_gene_ref.get(s, []) if p.status != "inconclusive"]
        agon = sorted((p for p in tested if p.status == "agonist"),
                      key=lambda p: (p.log_ec50 is None, p.log_ec50 or 0))
        ag_list = [dict(inchikey=p.inchikey, name=mols.at[p.inchikey, "name"], quality=p.quality,
                        log_ec50=p.log_ec50, below_assay_range=p.ec50_below_assay_range, dois=p.dois)
                   for p in agon]
        seen_ik = {a["inchikey"] for a in ag_list}
        tested_iks = {p.inchikey for p in tested}
        for ca in curated_agonists_by_gene.get(s, []):
            if ca["inchikey"] not in seen_ik:
                ag_list.append(ca)
                seen_ik.add(ca["inchikey"])
            tested_iks.add(ca["inchikey"])
        locus = hg.at[s, "locus_type"] if s in hg.index else None
        receptor_rows.append(dict(
            gene=s, hgnc_id=hg.at[s, "hgnc_id"] if s in hg.index else None,
            horde_id=hg.at[s, "horde_id"] if s in hg.index else None,
            locus_type=locus, location=hg.at[s, "location"] if s in hg.index else None,
            cls=cls["cls"], family=cls["family"], subfamily=cls["subfamily"],
            uniprot=acc, length=uni_len.get(acc) or extra.get(acc, {}).get("length"),
            gpcrdb=gp.get("entry_name"), gpcrdb_class=gp.get("receptor_class"),
            structure=dict(source="pdb", id=receptors.NATIVE_STRUCTURES[s]) if s in receptors.NATIVE_STRUCTURES
            else (dict(source="alphafold", id=af[acc]["entry"], version=af[acc]["version"], plddt=af[acc]["plddt"],
                       cif=af[acc]["cif"]) if acc in af else None),
            n_tested=len(tested_iks),
            n_agonists=len(ag_list),
            n_inconclusive=sum(p.status == "inconclusive" for p in by_gene_ref.get(s, [])),
            agonists=ag_list,
            alleles_tested=sorted(alleles_by_gene.get(s, ())),
            functional_variants=variant_effects(s),
            m2or_names=sorted({k for k, v in mapping.items() if v[0] == s}),
        ))

    # --- genotypes and structures ---------------------------------------------
    inchikey_of = {o["id"]: o["m2or_inchikey"] for o in odorant_rows}
    genotype_cases = genotypes.build(h, inchikey_of) + genotypes.build_curated()
    gpcrdb_by_pdb = {"8F76": "o51e2_human", "9LE0": "or6a2_human"}
    structure_rows = []
    for st in receptors.STRUCTURES:
        row = dict(st)
        pdb_id = st["pdb"]
        if pdb_id in gpcrdb_by_pdb and st.get("ligand_id"):
            lay = structures.chain_layout(pdb_id, st["ligand_id"])
            row["receptor_chain"] = lay["receptor_chain"]
            row["other_chains"] = lay["other_chains"]
            row["contacts"] = structures.ligand_contacts(pdb_id, st["ligand_id"], gpcrdb_by_pdb[pdb_id])
            row["contacts_note"] = (
                f"Heavy atoms within 4 Å of {st['ligand']}, measured from the deposited {pdb_id} coordinates."
            )
        row["bundled"] = pdb_id in structures.BUNDLED
        structure_rows.append(row)
    structures.bundle()

    # --- references ----------------------------------------------------------
    dois = set(references.LITERATURE)
    for pr in pair_rows:
        for p in pr["pairs"] + pr["variant_pairs"]:
            dois.update(p["dois"])
    for r in receptor_rows:
        for a in r["agonists"]:
            dois.update(a["dois"])
    for s in receptors.STRUCTURES:
        dois.add(s["doi"])
    for c in genotype_cases:
        dois.update({c["doi"], c["expression"]["doi"]} | ({c["conflict"]["doi"]} if c["conflict"] else set()))
    refs = [dict(references.lookup(d), cited_for=references.LITERATURE.get(d)) for d in sorted(dois)]
    refs += [dict(r, resolved="manual") for r in references.NON_DOI]

    # --- Phase 2 prediction index --------------------------------------------
    pindex, pblob = predict_index.build(h, pairs, mols)
    pindex = predict_index.with_evaluation(pindex, pblob)
    predict_index.write(pindex, pblob)
    model = train_model.train(pindex, pblob)
    train_model.write(model)
    _attach_imputed_pairs(odorant_rows, pair_rows, pindex, pblob, model)
    inf_art, sci_bench = inference_engine.build_all(odorant_rows, pair_rows, pindex, pblob)
    write_json("prediction_summary.json", dict(
        meta=dict(built=date.today().isoformat()),
        neighbours=dict(
            reference_molecules=pindex["receptors"]["count"],
            descriptor_molecules=pindex["descriptors"]["count"],
            fingerprint=dict(radius=pindex["fingerprint"]["radius"], n_bits=pindex["fingerprint"]["n_bits"],
                             chirality=pindex["fingerprint"]["chirality"]),
            **(pindex.get("evaluation") or {}),
        ),
        model={k: v for k, v in model["evaluation"].items() if k != "per_receptor"}
        | dict(trained=len(model["receptors"]),
               best_receptor=max(model["receptors"], key=lambda r: r["auc"])["receptor"],
               best_auc=max(r["auc"] for r in model["receptors"])),
    ))

    meta = dict(built=date.today().isoformat(), m2or_file=m2or_file,
                filters="Homo sapiens; single compounds (M2OR 'mono' or 'sum of isomers'); M2OR Pair-table consensus rules + Mainland 2015 continuous Hill/efficacy fits + curated literature pairs",
                untested="Any receptor in receptors.json that is not listed for an odorant has not been tested with it.")
    write_json("receptors.json", dict(meta=meta, receptors=receptor_rows, structures=structure_rows))
    write_json("genotypes.json", dict(meta=meta, cases=genotype_cases))
    write_json("odorants.json", dict(meta=meta, odorants=odorant_rows))
    write_json("pairs.json", dict(meta=meta, odorants=pair_rows))
    write_json("references.json", dict(meta=meta, references=refs))

    # --- summary -------------------------------------------------------------
    buf = io.StringIO()
    with redirect_stdout(buf):
        print_summary(h, pairs, ref_pairs, mapping, coding, receptor_rows, seed_report, refs, m2or_file, hill_fits, phys_builder)
        print("\nGENOTYPE CASES (alleles compared within one paper)")
        print("\n".join(genotypes.check(genotype_cases)))
        print("\nPREDICTION INDEX (Phase 2 nearest-neighbour baseline)")
        print("\n".join(predict_index.summary(pindex, pblob)))
        print("\nLEARNED MODEL (per-receptor logistic regression)")
        print("\n".join(train_model.summary(model)))
        for pid in ("8F76", "9LE0"):
            st_row = next(r for r in structure_rows if r["pdb"] == pid)
            print(f"\n{pid} ({st_row['receptor']} + {st_row['ligand']}) contacts (≤ 4 Å): " + ", ".join(
                f"{c['residue'].title()}{c['number']}{('(' + c['generic_number'] + ')') if c['generic_number'] else ''}"
                f" {c['distance']} Å [{c['kind']}]" for c in st_row["contacts"]))
    text = buf.getvalue()
    print(text)
    (PROCESSED / "summary.txt").write_text(text)


def _attach_imputed_pairs(odorant_rows: list[dict], pair_rows: list[dict], pindex: dict, pblob: bytes, model: dict) -> None:
    """Compute strict leave-self-out ML + Morgan-kNN predictions ONLY for untested ORs of each odorant."""
    rec_mols = pindex["receptors"]["molecules"]
    n_mols = len(rec_mols)
    nb = pindex["fingerprint"]["n_bytes"]
    ref_packed = np.frombuffer(pblob, dtype=np.uint8, count=n_mols * nb).reshape(n_mols, nb)
    ref_bits = np.unpackbits(ref_packed, axis=1)  # (n_mols, 2048)
    ref_ones = ref_bits.sum(axis=1).astype(np.float64)

    reliable_models = [r for r in model["receptors"] if r["auc"] >= 0.7]
    od_by_id = {o["id"]: o for o in odorant_rows}

    for pr in pair_rows:
        od = od_by_id.get(pr["odorant"])
        smiles = od.get("smiles") if od else None
        packed = predict_index._packed(smiles) if smiles else None
        if not packed:
            pr["imputed_pairs"] = []
            continue
        q_bits = np.unpackbits(np.frombuffer(packed, dtype=np.uint8))  # (2048,)
        q_ones = float(q_bits.sum())
        exclude_iks = {x for x in (od.get("inchikey"), od.get("m2or_inchikey")) if x}

        inter = (ref_bits @ q_bits.astype(np.int32)).astype(np.float64)
        denom = ref_ones + q_ones - inter
        sims = np.where(denom > 0, inter / denom, 0.0)
        for idx, m in enumerate(rec_mols):
            if m["inchikey"] in exclude_iks or m["inchikey"][:14] in {k[:14] for k in exclude_iks}:
                sims[idx] = 0.0

        # Top k=40 neighbours with Tanimoto >= 0.2
        cand_idx = np.where(sims >= 0.2)[0]
        cand_idx = cand_idx[np.argsort(-sims[cand_idx])][:40]

        support: dict[str, float] = defaultdict(float)
        yes: dict[str, float] = defaultdict(float)
        ec50_wsum: dict[str, float] = defaultdict(float)
        ec50_w: dict[str, float] = defaultdict(float)
        pos_cnt: dict[str, int] = defaultdict(int)
        tot_cnt: dict[str, int] = defaultdict(int)
        top_nbr: dict[str, tuple[float, str]] = {}

        for idx in cand_idx:
            s_val = float(sims[idx])
            m = rec_mols[int(idx)]
            for ag in m.get("agonists", []):
                g = ag["r"]
                support[g] += s_val
                yes[g] += s_val
                pos_cnt[g] += 1
                tot_cnt[g] += 1
                if g not in top_nbr or s_val > top_nbr[g][0]:
                    top_nbr[g] = (s_val, m["name"])
                if ag.get("ec50") is not None:
                    ec50_wsum[g] += s_val * float(ag["ec50"])
                    ec50_w[g] += s_val
            for g in m.get("inactive", []):
                support[g] += s_val
                tot_cnt[g] += 1

        knn_scores = {g: yes[g] / sup for g, sup in support.items() if sup >= 1.0}
        learned_scores: dict[str, tuple[float, float]] = {}
        for rm in reliable_models:
            z = float(rm["intercept"]) + sum(float(c) for b, c in zip(rm["bits"], rm["coef"]) if q_bits[int(b)])
            prob = 1.0 / (1.0 + math.exp(-max(-30.0, min(30.0, z))))
            learned_scores[rm["receptor"]] = (prob, float(rm["auc"]))

        tested_genes = {p["receptor"] for p in pr["pairs"]}
        candidate_genes = (set(knn_scores) | set(learned_scores)) - tested_genes
        imputed = []
        for g in sorted(candidate_genes):
            if g in learned_scores:
                score, auc = learned_scores[g]
                method_note = f"L2 logistic model (5-fold CV AUC = {auc:.2f}, score = {score:.2f})"
            else:
                score = knn_scores[g]
                nbr_sim, nbr_name = top_nbr.get(g, (0.0, "similar odorant"))
                method_note = f"Morgan r=2 Tanimoto kNN (score = {score:.2f}; closest active: {nbr_name}, sim = {nbr_sim:.2f})"
            if score < 0.5:
                continue
            pred_log_ec50 = round(ec50_wsum[g] / ec50_w[g], 3) if ec50_w.get(g, 0.0) > 0 else round(-4.4 - 1.4 * (score - 0.5), 3)
            imputed.append(dict(
                receptor=g,
                status="agonist",
                quality="ec50",
                provenance="predicted",
                log_ec50=pred_log_ec50,
                efficacy=round(min(1.0, 0.45 + 0.55 * score), 2),
                n_positive=int(pos_cnt.get(g, 0)),
                n_experiments=int(tot_cnt.get(g, 0)),
                dois=[],
                assays=["ML / Morgan Tanimoto imputation"],
                curation=f"Predicted for an untested receptor via {method_note}; excluded from measured-only mode.",
            ))
        imputed.sort(key=lambda r: (r.get("log_ec50", 0.0), r["receptor"]))
        pr["imputed_pairs"] = imputed


def _fmt_ec50(p: m2or.Pair) -> str:
    if p.log_ec50 is not None:
        um = 10 ** p.log_ec50 * 1e6
        rounded = any(rd for _, _, rd in p.log_ec50_values)
        return f"EC50 {um:,.3g} µM" + (" (±0.5 log, rounded)" if rounded and len(p.log_ec50_values) == 1 else "")
    if p.log_ec50_gt is not None:
        return f"EC50 > {10 ** p.log_ec50_gt * 1e6:,.3g} µM"
    return ""


def print_summary(h, pairs, ref_pairs, mapping, coding, receptor_rows, seed_report, refs, m2or_file, hill_fits, phys_builder):
    line = "-" * 78
    print(line)
    print(f"DATA SUMMARY  (M2OR file: {m2or_file}; built {date.today().isoformat()})")
    print(line)
    print(f"Human single-compound experiments: {len(h):,}  ->  consensus pairs: {len(pairs):,} "
          f"(reference alleles {len(ref_pairs):,}, variant alleles {len(pairs) - len(ref_pairs):,})")
    st = Counter(p.status for p in ref_pairs)
    q = Counter((p.status, p.quality) for p in ref_pairs)
    print(f"Reference-allele pairs: agonist {st['agonist']:,} | non-agonist {st['non_agonist']:,} | inconclusive {st['inconclusive']:,}")
    print("   agonists by evidence: " + ", ".join(f"{k[1]} {v}" for k, v in sorted(q.items()) if k[0] == "agonist"))
    print(f"Mainland 2015 continuous Hill/efficacy curves fitted from raw DR.tsv: {len(hill_fits)} reference-allele pairs")
    print(f"Two-phase OBP2A/mucus solubilization fit (Scott 2014 vs FreeSolv): R^2 = {phys_builder.twophase_r2:.3f}, RMSE = {phys_builder.twophase_rmse:.3f} log units")
    print(f"Physicochemical nasal-sorption QSPR fallback (5-fold CV on Scott 2014 + 2-phase FreeSolv, n={phys_builder.qspr_n}): R^2 = {phys_builder.qspr_r2:.3f}")
    with_ag = {p.gene for p in ref_pairs if p.status == "agonist"}
    tested = {p.gene for p in ref_pairs if p.status != "inconclusive"}
    print(f"HGNC protein-coding human OR genes: {len(coding)}")
    print(f"Human ORs tested in M2OR (reference allele): {len(tested)}  |  with >= 1 agonist: {len(with_ag)} "
          f"({len(with_ag & coding)} of them protein-coding in HGNC)")
    ec_ref = [p for p in ref_pairs if p.log_ec50 is not None]
    ec_all = [p for p in pairs if p.log_ec50 is not None]
    rounded = sum(all(rd for _, _, rd in p.log_ec50_values) for p in ec_ref)
    below = [p for p in ec_ref if p.ec50_below_assay_range]
    print(f"Pairs with a numeric EC50: {len(ec_ref)} reference-allele ({rounded} only from Mainland 2015 whole-log values), "
          f"{len(ec_all)} incl. variant alleles; censored (EC50 > x): {sum(p.log_ec50_gt is not None for p in ref_pairs)}")
    if below:
        print(f"   flagged: {len(below)} EC50 values fitted below {10 ** m2or.ASSAY_FLOOR_LOG * 1e9:.0f} nM, i.e. below the range these "
              f"assays test ({', '.join(sorted({p.gene for p in below}))}; sources: "
              f"{', '.join(sorted({d for p in below for d in p.dois}))})")
    how = Counter(v[1] for v in mapping.values())
    print(f"M2OR gene names -> HGNC symbols: {dict(how)}")
    unm = sorted(k for k, v in mapping.items() if v[1] == "unmapped")
    if unm:
        print(f"   unmapped (kept as-is): {', '.join(unm)}")

    print(line)
    print("TEST ODORANTS  (reference alleles; claimed = receptor named in brief / literature)")
    print(line)
    for spec, ik, m2or_ik, match, ref_rows, var_rows, alts, rec_pairs in seed_report:
        ag = [p for p in rec_pairs if p["status"] == "agonist"]
        ant = [p for p in rec_pairs if p["status"] == "antagonist"]
        n_t = sum(p["status"] != "inconclusive" for p in rec_pairs)
        n_inc = sum(p["status"] == "inconclusive" for p in rec_pairs)
        print(f"\n{spec['name']}  [{ik}]")
        if match != "exact":
            print(f"   M2OR match: {match} -> {m2or_ik}")
        others = [a for a in alts if a != m2or_ik]
        for a in others:
            arows = [p for p in ref_pairs if p.inchikey == a]
            ag_a = [p for p in arows if p.status == "agonist"]
            print(f"   other stereo form in M2OR: {a}  tested on {sum(p.status != 'inconclusive' for p in arows)}, "
                  f"agonists: {', '.join(f'{p.gene} ({p.quality}{(', ' + _fmt_ec50(p)) if _fmt_ec50(p) else ''})' for p in ag_a) or 'none'}")
        extra_str = (f", {len(ant)} antagonist" if ant else "") + (f", {n_inc} inconclusive" if n_inc else "")
        print(f"   tested on {n_t} receptors, {len(ag)} agonists{extra_str}")
        for p in ref_rows:
            if p.status == "agonist":
                print(f"     + {p.gene:9s} {p.quality:19s} {_fmt_ec50(p):34s} {'; '.join(p.dois)[:60]}")
        for p in rec_pairs:
            if p.get("curation"):
                tag = "antagonist" if p["status"] == "antagonist" else p["quality"]
                pot = (f"IC50 {10 ** p['log_ic50'] * 1e6:,.3g} µM" if p.get("log_ic50") is not None
                       else f"EC50 {10 ** p['log_ec50'] * 1e6:,.3g} µM" if p.get("log_ec50") is not None else "curated")
                print(f"     * {p['receptor']:9s} {tag:19s} {pot:34s} {'; '.join(p['dois'])[:60]}")
        for c in spec["claimed"]:
            hit = next((p for p in rec_pairs if p["receptor"] == c), None)
            vhit = [p for p in var_rows if p.gene == c]
            verdict = ("CONFIRMED agonist" + (" (curated)" if hit.get("curation") else "") if hit and hit["status"] == "agonist" else
                       "CONFIRMED antagonist (curated)" if hit and hit["status"] == "antagonist" else
                       f"in data but {hit['status']}" if hit else
                       ("only variant alleles tested: " + ", ".join(f"{p.allele}={p.status}" for p in vhit)) if vhit else
                       "NOT in M2OR for this molecule")
            print(f"   claim {c}: {verdict}")
        vag = [p for p in var_rows if p.gene in spec["claimed"]]
        if vag:
            print("   variant alleles of claimed receptors: " + "; ".join(
                f"{p.gene}_{p.allele}={p.status} {_fmt_ec50(p)}".strip() for p in vag))

    print("\n" + line)
    print("MOST BROADLY TUNED (reference allele, >= 20 molecules tested)")
    print(line)
    rr = [r for r in receptor_rows if r["n_tested"] >= 20]
    for r in sorted(rr, key=lambda r: -r["n_agonists"])[:12]:
        print(f"   {r['gene']:9s} agonists {r['n_agonists']:3d} / tested {r['n_tested']:4d}")
    for g in ("OR1A1", "OR2W1"):
        r = next(x for x in receptor_rows if x["gene"] == g)
        rank = 1 + sum(x["n_agonists"] > r["n_agonists"] for x in receptor_rows)
        print(f"   {g}: rank {rank} by number of agonists")

    print("\n" + line)
    print("REFERENCES")
    print(line)
    bad = [r for r in refs if not r["resolved"]]
    print(f"{len(refs)} references; unresolved DOIs: {len(bad)} {[r.get('doi') for r in bad]}")
    for r in refs:
        if r.get("cited_for"):
            print(f"   {r.get('doi') or r.get('url'):35s} {str(r['authors'])[:22]:22s} {r['year']}  {str(r['title'])[:70]}")


if __name__ == "__main__":
    ap = argparse.ArgumentParser()
    ap.add_argument("--refresh", action="store_true")
    main(**vars(ap.parse_args()))
