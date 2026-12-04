"""Experimental structure files and ligand contacts computed from coordinates.

Contacts are measured from the deposited model (heavy atoms within 4 Å of
the ligand), so the site states what the coordinates show rather than
paraphrasing a paper. GPCRdb supplies the generic residue numbers via exact
or sequence-aligned residue mapping.
"""
from __future__ import annotations

from difflib import SequenceMatcher
import shutil

import gemmi

from .paths import RAW, ROOT
from .sources import cached_json, download

PDB_DIR = RAW / "pdb"
PUBLIC_STRUCTURES = ROOT / "public" / "structures"
BUNDLED = ["8F76", "9LE0"]  # shipped with the site; the others load from RCSB on demand


def _map_gpcrdb(pdb_residues: list[tuple[int, str]], gpcrdb_entry: str | None) -> dict[int, tuple[str | None, str | None]]:
    """Map PDB residue seqid -> (segment, generic_number), aligning sequences if engineered/offset."""
    if not gpcrdb_entry:
        return {}
    rows = cached_json(f"https://gpcrdb.org/services/residues/{gpcrdb_entry}/") or []
    if not rows:
        return {}
    by_num = {r["sequence_number"]: (r["protein_segment"], r.get("display_generic_number"), r.get("amino_acid")) for r in rows}
    direct_hits = sum(by_num.get(num, (None, None, None))[2] == aa for num, aa in pdb_residues)
    if pdb_residues and direct_hits / len(pdb_residues) >= 0.8:
        return {num: (by_num[num][0], by_num[num][1]) for num, _ in pdb_residues if num in by_num}

    # Needleman-Wunsch global alignment for engineered/consensus constructs (e.g. bmOR6A2 in 9LE0 vs O95222 OR6A2).
    pdb_seq = "".join(aa for _, aa in pdb_residues)
    gp_seq = "".join(r.get("amino_acid") or "X" for r in rows)
    m, n = len(pdb_seq), len(gp_seq)
    dp = [[0] * (n + 1) for _ in range(m + 1)]
    for i in range(1, m + 1):
        dp[i][0] = -3 * i
    for j in range(1, n + 1):
        dp[0][j] = -3 * j
    for i in range(1, m + 1):
        ai = pdb_seq[i - 1]
        row_prev, row_cur = dp[i - 1], dp[i]
        for j in range(1, n + 1):
            sub = row_prev[j - 1] + (3 if ai == gp_seq[j - 1] else -1)
            up = row_prev[j] - 3
            left = row_cur[j - 1] - 3
            row_cur[j] = sub if sub >= up and sub >= left else (up if up >= left else left)
    mapped: dict[int, tuple[str | None, str | None]] = {}
    i, j = m, n
    while i > 0 and j > 0:
        sub = dp[i - 1][j - 1] + (3 if pdb_seq[i - 1] == gp_seq[j - 1] else -1)
        if dp[i][j] == sub:
            num = pdb_residues[i - 1][0]
            gr = rows[j - 1]
            mapped[num] = (gr["protein_segment"], gr.get("display_generic_number"))
            i -= 1
            j -= 1
        elif dp[i][j] == dp[i - 1][j] - 3:
            i -= 1
        else:
            j -= 1
    return mapped


def chain_layout(pdb_id: str, ligand: str | None) -> dict:
    """Return MolViewSpec label_asym_id chains for the receptor vs G-protein/partner chains."""
    path = download(f"https://files.rcsb.org/download/{pdb_id}.cif", PDB_DIR / f"{pdb_id}.cif")
    st = gemmi.read_structure(str(path))
    model = st[0]
    receptor_auth = None
    if ligand:
        for ch in model:
            if any(r.name == ligand for r in ch):
                receptor_auth = ch.name
                break
    poly_subchains: list[tuple[str, str, int]] = []
    for ch in model:
        subs = sorted({r.subchain for r in ch if r.entity_type == gemmi.EntityType.Polymer and r.subchain})
        plen = sum(1 for r in ch if r.entity_type == gemmi.EntityType.Polymer)
        if subs:
            poly_subchains.append((ch.name, subs[0], plen))
    if receptor_auth is None and poly_subchains:
        # 7TM OR chains are ~300-330 aa.
        best = min(poly_subchains, key=lambda x: abs(x[2] - 312))
        receptor_auth = best[0]
    rec_label = next((sub for auth, sub, _ in poly_subchains if auth == receptor_auth), "A")
    other_labels = [sub for auth, sub, _ in poly_subchains if sub != rec_label]
    return dict(receptor_auth_chain=receptor_auth or "A", receptor_chain=rec_label, other_chains=other_labels)


def ligand_contacts(pdb_id: str, ligand: str, gpcrdb_entry: str | None, cutoff: float = 4.0) -> list[dict]:
    path = download(f"https://files.rcsb.org/download/{pdb_id}.cif", PDB_DIR / f"{pdb_id}.cif")
    st = gemmi.read_structure(str(path))
    model = st[0]
    ns = gemmi.NeighborSearch(model, st.cell, 5).populate()

    # Identify receptor chain hosting the ligand for sequence alignment to GPCRdb.
    rec_chain = next((ch for ch in model if any(r.name == ligand for r in ch)), model[0])
    pdb_residues = [
        (r.seqid.num, gemmi.find_tabulated_residue(r.name).one_letter_code.upper() or "X")
        for r in rec_chain
        if r.entity_type == gemmi.EntityType.Polymer
    ]
    generic = _map_gpcrdb(pdb_residues, gpcrdb_entry)

    # Check explicit mmCIF covalent linkages (_struct_conn).
    covalent_Residues: set[tuple[str, int]] = set()
    doc = gemmi.cif.read(str(path))
    block = doc.sole_block()
    if block.find_loop("_struct_conn.id"):
        tbl = block.find(
            "_struct_conn.",
            ["conn_type_id", "ptnr1_auth_asym_id", "ptnr1_auth_comp_id", "ptnr1_auth_seq_id",
             "ptnr2_auth_asym_id", "ptnr2_auth_comp_id", "ptnr2_auth_seq_id"],
        )
        for row in tbl:
            if "covale" not in row[0]:
                continue
            if row[2] == ligand and row[6].lstrip("-").isdigit():
                covalent_Residues.add((row[4], int(row[6])))
            elif row[5] == ligand and row[3].lstrip("-").isdigit():
                covalent_Residues.add((row[1], int(row[3])))

    contacts: dict = {}
    for chain in model:
        for res in chain:
            if res.name != ligand:
                continue
            for atom in res:
                if atom.element.name == "H":
                    continue
                for mark in ns.find_atoms(atom.pos, "\0", radius=cutoff):
                    cra = mark.to_cra(model)
                    if cra.residue.name == ligand or cra.atom.element.name == "H":
                        continue
                    if cra.residue.entity_type != gemmi.EntityType.Polymer:
                        continue
                    d = cra.atom.pos.dist(atom.pos)
                    key = (cra.chain.name, cra.residue.name, cra.residue.seqid.num)
                    best = contacts.get(key)
                    if best is None or d < best["distance"]:
                        contacts[key] = dict(chain=key[0], residue=key[1], number=key[2], distance=round(d, 2),
                                             ligand_atom=atom.name, residue_atom=cra.atom.name)
    out = sorted(contacts.values(), key=lambda c: c["distance"])
    for c in out:
        seg, gn = generic.get(c["number"], (None, None))
        c["segment"], c["generic_number"] = seg, gn
        is_cov = (c["chain"], c["number"]) in covalent_Residues or c["distance"] <= 1.75
        polar = (c["ligand_atom"][0] in "NO" and c["residue_atom"][0] in "NO")
        if is_cov:
            c["kind"] = "covalent (Schiff base)" if c["residue"] == "LYS" else "covalent"
        elif c["residue"] in ("ARG", "LYS", "HIS") and polar and c["distance"] <= 3.5:
            c["kind"] = "salt bridge / H-bond"
        elif polar and c["distance"] <= 3.4:
            c["kind"] = "H-bond"
        else:
            c["kind"] = "packing"
    return out


def bundle() -> None:
    PUBLIC_STRUCTURES.mkdir(parents=True, exist_ok=True)
    for pdb_id in BUNDLED:
        src = download(f"https://files.rcsb.org/download/{pdb_id}.cif", PDB_DIR / f"{pdb_id}.cif")
        shutil.copyfile(src, PUBLIC_STRUCTURES / f"{pdb_id}.cif")
