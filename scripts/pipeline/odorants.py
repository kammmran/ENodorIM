"""Test odorants: identity (PubChem), M2OR matching and multi-atlas odor descriptors.

Odorants are identified by InChIKey, so stereoisomers stay separate
(OR1A1, for example, responds differently to the carvone enantiomers).

Integrates six complementary odor-character atlases via Pyrfume:
  * leffingwell    — Leffingwell PMP 2001 (~3,522 molecules, CC BY-NC)
  * goodscents     — The Good Scents Company organoleptic profiles (~4,565 molecules)
  * arctander_1960 — S. Arctander, Perfume & Flavor Materials (~2,580 molecules, CC BY-NC 4.0)
  * aromadb        — Kumar et al. 2018 essential-oil aroma database (~869 molecules, doi:10.3389/fpls.2018.01081)
  * sigma_2014     — Sigma-Aldrich Fragrance & Flavor catalog (~872 molecules)
  * flavornet      — Acree & Arn GC-Olfactometry food/aroma volatiles (~716 molecules)
Plus three human psychophysical panel datasets:
  * keller_2016    — Keller & Vosshall 2016 (55 subjects × 476 molecules, doi:10.1186/s12868-016-0287-2)
  * keller_2012    — Keller et al. 2012 (391 subjects × 134 stimuli, doi:10.1186/1471-2202-13-122)
  * dravnieks_1985 — Dravnieks Atlas of Odor Character Profiles (146 descriptors)
"""
from __future__ import annotations

import ast
import re
import urllib.parse
from collections import Counter

import pandas as pd
from rdkit import Chem, RDLogger
from rdkit.Chem import rdDepictor
from rdkit.Chem.Draw import rdMolDraw2D

from .paths import PYRFUME_DIR
from .sources import cached_json

RDLogger.DisableLog("rdApp.*")

# Core benchmark odorants from the project specification.
SEEDS = [
    dict(id="propionic-acid", name="propionic acid", pubchem="propionic acid", claimed=["OR51E2"]),
    dict(id="muscone", name="muscone (racemic)", inchikey="ALHUZKCOMYUFRB-UHFFFAOYSA-N", claimed=["OR5AN1", "OR1A1"]),
    dict(id="androstenone", name="androstenone", pubchem="androstenone", claimed=["OR7D4"]),
    dict(id="guaiacol", name="guaiacol", pubchem="guaiacol", claimed=["OR10G4"]),
    dict(id="vanillin", name="vanillin", pubchem="vanillin", claimed=["OR10G4"]),
    dict(id="beta-ionone", name="β-ionone", pubchem="beta-ionone", claimed=["OR5A1"]),
    dict(id="cis-3-hexenol", name="cis-3-hexen-1-ol", pubchem="cis-3-hexen-1-ol", claimed=["OR2J3"]),
    dict(id="bourgeonal", name="bourgeonal", pubchem="bourgeonal", claimed=["OR1D2"]),
    dict(id="isovaleric-acid", name="isovaleric acid", pubchem="isovaleric acid", claimed=[]),
    dict(id="s-citronellol", name="(S)-(−)-citronellol", inchikey="QMVPMAAFGQKVCJ-JTQLQIEISA-N", claimed=["OR1A1"]),
    dict(id="r-carvone", name="(R)-(−)-carvone", pubchem="(R)-(-)-carvone", claimed=["OR1A1"]),
    dict(id="s-carvone", name="(S)-(+)-carvone", pubchem="(S)-(+)-carvone", claimed=["OR1A1"]),
]

# Expanded catalog of 30 deeply-profiled fragrance, food, and chemosignal odorants
# with extensive human OR screening in M2OR (280–394 ORs tested) and structural coverage.
EXTRAS = [
    dict(id="isoeugenol", name="isoeugenol", pubchem="isoeugenol", claimed=[]),
    dict(id="geranyl-acetate", name="geranyl acetate", pubchem="geranyl acetate", claimed=[]),
    dict(id="l-menthol", name="(−)-menthol", pubchem="(-)-menthol", claimed=[]),
    dict(id="phenylacetaldehyde", name="phenylacetaldehyde", pubchem="phenylacetaldehyde", claimed=[]),
    dict(id="octanal", name="octanal", pubchem="octanal", claimed=["OR6A2", "OR1A1", "OR2W1"]),
    dict(id="nonanal", name="nonanal", pubchem="nonanal", claimed=["OR6A2", "OR2W1"]),
    dict(id="trans-2-decenal", name="(E)-2-decenal", pubchem="(E)-2-decenal", claimed=["OR6A2"]),
    dict(id="undecanal", name="undecanal", pubchem="undecanal", claimed=["OR1D2", "OR2T4"]),
    dict(id="linalool", name="linalool", pubchem="linalool", claimed=["OR1C1", "OR1N2"]),
    dict(id="citral", name="citral", pubchem="citral", claimed=["OR1D2"]),
    dict(id="coumarin", name="coumarin", pubchem="coumarin", claimed=["OR1C1", "OR2B11", "OR5P3"]),
    dict(id="acetophenone", name="acetophenone", pubchem="acetophenone", claimed=["OR2W1", "OR5P3"]),
    # Newly integrated key food, floral, spice, thiol, musk & steroid odorants (282–394 ORs tested in M2OR):
    dict(id="furaneol", name="furaneol", inchikey="INAXVXBDKKUCGI-UHFFFAOYSA-N", claimed=["OR5M3"]),
    dict(id="sotolone", name="sotolone", inchikey="UNYNVICDCJHOPO-UHFFFAOYSA-N", claimed=["OR8D1"]),
    dict(id="trimethylpyrazine", name="2,3,5-trimethylpyrazine", inchikey="IAEGWXHKWJGQAZ-UHFFFAOYSA-N", claimed=["OR5K1"]),
    dict(id="3-mercaptohexyl-acetate", name="3-mercaptohexyl acetate", inchikey="JUCARGIKESIVLB-UHFFFAOYSA-N", claimed=["OR2M3"]),
    dict(id="p-anisaldehyde", name="p-anisaldehyde", inchikey="ZRSNZINYAWTAHE-UHFFFAOYSA-N", claimed=[]),
    dict(id="2-acetylnaphthalene", name="2-acetylnaphthalene", inchikey="XSAYZAUNJMRRIR-UHFFFAOYSA-N", claimed=[]),
    dict(id="butyric-acid", name="butyric acid", inchikey="FERIUCNNQQJTOY-UHFFFAOYSA-N", claimed=["OR51E1"]),
    dict(id="diacetyl", name="diacetyl (2,3-butanedione)", inchikey="QSJXEFYPDANLFS-UHFFFAOYSA-N", claimed=[]),
    dict(id="alpha-terpineol", name="α-terpineol", inchikey="WUOACPNHFRMFPN-UHFFFAOYSA-N", claimed=[]),
    dict(id="eucalyptol", name="1,8-cineole (eucalyptol)", inchikey="WEEGYLXZBRQIMU-UHFFFAOYSA-N", claimed=[]),
    dict(id="pentadecalactone", name="pentadecalactone", inchikey="FKUPPRZPSYCDRS-UHFFFAOYSA-N", claimed=["OR5AN1"]),
    dict(id="musk-ketone", name="musk ketone", inchikey="WXCMHFPAUCOJIG-UHFFFAOYSA-N", claimed=["OR5AN1"]),
    dict(id="methyl-salicylate", name="methyl salicylate", inchikey="OSWPMRLSEDHDFF-UHFFFAOYSA-N", claimed=[]),
    dict(id="androstadienone", name="androstadienone", inchikey="HNDHDMOSWUAEAW-VMXHOPILSA-N", claimed=["OR7D4"]),
    dict(id="creosol", name="creosol", inchikey="PETRWTHZSKVLRE-UHFFFAOYSA-N", claimed=["OR10G4"]),
    dict(id="allyl-phenylacetate", name="allyl phenylacetate", inchikey="ZCDYAMJXVAUTIM-UHFFFAOYSA-N", claimed=[]),
    dict(id="diallyl-sulfide", name="diallyl sulfide", inchikey="UBJVUCKUDDKUJF-UHFFFAOYSA-N", claimed=[]),
    dict(id="butyl-acetate", name="butyl acetate", inchikey="DKPFZGUDAPQIHT-UHFFFAOYSA-N", claimed=[]),
]


def resolve(spec: dict) -> dict | None:
    return pubchem_by_inchikey(spec["inchikey"]) if spec.get("inchikey") else pubchem_by_name(spec["pubchem"])


def pubchem_by_name(name: str) -> dict | None:
    url = ("https://pubchem.ncbi.nlm.nih.gov/rest/pug/compound/name/" + urllib.parse.quote(name)
           + "/property/InChIKey,IsomericSMILES,SMILES,MolecularFormula,MolecularWeight,IUPACName,Title/JSON")
    d = cached_json(url)
    if not d:
        return None
    p = d["PropertyTable"]["Properties"][0]
    p["smiles"] = p.get("SMILES") or p.get("IsomericSMILES")
    return p


def pubchem_by_inchikey(ik: str) -> dict | None:
    url = ("https://pubchem.ncbi.nlm.nih.gov/rest/pug/compound/inchikey/" + ik
           + "/property/InChIKey,IsomericSMILES,SMILES,MolecularFormula,MolecularWeight,IUPACName,Title/JSON")
    d = cached_json(url)
    if not d:
        return None
    p = d["PropertyTable"]["Properties"][0]
    p["smiles"] = p.get("SMILES") or p.get("IsomericSMILES")
    return p


def inchikey(smiles: str) -> str | None:
    m = Chem.MolFromSmiles(smiles) if isinstance(smiles, str) else None
    return Chem.MolToInchiKey(m) if m else None


def depict_svg(smiles: str | None, width: int = 160, height: int = 110) -> str | None:
    """Pre-render a clean monochrome currentColor 2D skeletal SVG so the browser
    never has to download 7 MB of RDKit WebAssembly on initial page load."""
    if not isinstance(smiles, str) or not smiles.strip():
        return None
    mol = Chem.MolFromSmiles(smiles)
    if mol is None:
        return None
    rdDepictor.Compute2DCoords(mol)
    drawer = rdMolDraw2D.MolDraw2DSVG(width, height)
    opts = drawer.drawOptions()
    opts.clearBackground = False
    opts.bondLineWidth = 1.25
    opts.padding = 0.06
    opts.minFontSize = 10
    opts.useBWAtomPalette()
    drawer.DrawMolecule(mol)
    drawer.FinishDrawing()
    raw = drawer.GetDrawingText()
    raw = re.sub(r"<\?xml[^>]*\?>\s*", "", raw)
    raw = re.sub(r"<!--[^>]*-->\s*", "", raw)
    raw = re.sub(r"#[0-9A-Fa-f]{6}", "currentColor", raw)
    raw = re.sub(r"width='\d+px' height='\d+px'", "width='100%' height='100%'", raw)
    return raw.strip()


def _clean_labels(raw: str | list) -> list[str]:
    items = raw if isinstance(raw, list) else re.split(r"[;,]", str(raw))
    out: list[str] = []
    seen: set[str] = set()
    for w in items:
        t = re.sub(r"[^a-z0-9\s\-]", "", str(w).lower()).strip()
        if not t or t in ("nan", "none", "odorless", "mild", "pleasant", "characteristic", "aroma", "odor"):
            continue
        if len(t) > 26:
            continue
        if t not in seen:
            seen.add(t)
            out.append(t)
    return out


# --- odor descriptor atlases ------------------------------------------------

def load_leffingwell() -> pd.DataFrame:
    d = PYRFUME_DIR / "leffingwell"
    beh = pd.read_csv(d / "behavior_sparse.csv")
    stim = pd.read_csv(d / "stimuli.csv")
    df = beh.merge(stim, on="Stimulus")
    df["inchikey"] = df["IsomericSMILES"].map(inchikey)
    df["labels"] = df["Labels"].map(ast.literal_eval)
    return df[["inchikey", "CID", "name", "Raw Labels", "labels", "IsomericSMILES"]]


def load_goodscents() -> pd.DataFrame:
    d = PYRFUME_DIR / "goodscents"
    beh = pd.read_csv(d / "behavior.csv").dropna(subset=["Descriptors"])
    stim = pd.read_csv(d / "stimuli.csv")[["Stimulus", "CID"]].dropna(subset=["CID"])
    stim["CID"] = stim["CID"].astype(int)
    mol = pd.read_csv(d / "molecules.csv")[["CID", "IsomericSMILES", "name"]]
    df = beh.merge(stim, on="Stimulus").merge(mol, on="CID")
    df["inchikey"] = df["IsomericSMILES"].map(inchikey)
    df["labels"] = df["Descriptors"].map(_clean_labels)
    df = df[df["labels"].map(len) > 0].drop_duplicates(subset=["inchikey"])
    return df[["inchikey", "CID", "name", "Descriptors", "labels", "IsomericSMILES"]].rename(
        columns={"Descriptors": "Raw Labels"}
    )


def load_arctander() -> pd.DataFrame:
    d = PYRFUME_DIR / "arctander_1960"
    beh = pd.read_csv(d / "behavior_1_sparse.csv").dropna(subset=["Labels"])
    stim = pd.read_csv(d / "stimuli.csv")[["Stimulus", "ChemicalName", "new_CID"]].dropna(subset=["new_CID"])
    stim["CID"] = stim["new_CID"].astype(int)
    mol = pd.read_csv(d / "molecules.csv")[["CID", "IsomericSMILES", "name"]]
    df = beh.merge(stim[["Stimulus", "ChemicalName", "CID"]], on="Stimulus").merge(mol, on="CID")
    df["inchikey"] = df["IsomericSMILES"].map(inchikey)
    df["labels"] = df["Labels"].map(_clean_labels)
    df = df[df["labels"].map(len) > 0].drop_duplicates(subset=["inchikey"])
    return df[["inchikey", "CID", "name", "Labels", "labels", "IsomericSMILES"]].rename(
        columns={"Labels": "Raw Labels"}
    )


def load_flavornet() -> pd.DataFrame:
    d = PYRFUME_DIR / "flavornet"
    beh = pd.read_csv(d / "behavior.csv").dropna(subset=["Descriptors"])
    stim = pd.read_csv(d / "stimuli.csv")[["Stimulus", "CID"]].dropna(subset=["CID"])
    stim["CID"] = stim["CID"].astype(int)
    mol = pd.read_csv(d / "molecules.csv")[["CID", "IsomericSMILES", "name"]]
    df = beh.merge(stim, on="Stimulus").merge(mol, on="CID")
    df["inchikey"] = df["IsomericSMILES"].map(inchikey)
    df["labels"] = df["Descriptors"].map(_clean_labels)
    df = df[df["labels"].map(len) > 0].drop_duplicates(subset=["inchikey"])
    return df[["inchikey", "CID", "name", "Descriptors", "labels", "IsomericSMILES"]].rename(
        columns={"Descriptors": "Raw Labels"}
    )


def load_aromadb() -> pd.DataFrame:
    d = PYRFUME_DIR / "aromadb"
    beh = pd.read_csv(d / "behavior.csv").dropna(subset=["Filtered Descriptors"])
    stim = pd.read_csv(d / "stimuli.csv")[["Stimulus", "CID"]].dropna(subset=["CID"])
    stim["CID"] = stim["CID"].astype(int)
    mol = pd.read_csv(d / "molecules.csv")[["CID", "IsomericSMILES", "name"]]
    df = beh.merge(stim, on="Stimulus").merge(mol, on="CID")
    df["inchikey"] = df["IsomericSMILES"].map(inchikey)
    df["labels"] = df["Filtered Descriptors"].map(_clean_labels)
    df = df[df["labels"].map(len) > 0].drop_duplicates(subset=["inchikey"])
    return df[["inchikey", "CID", "name", "Filtered Descriptors", "labels", "IsomericSMILES"]].rename(
        columns={"Filtered Descriptors": "Raw Labels"}
    )


def load_sigma() -> pd.DataFrame:
    d = PYRFUME_DIR / "sigma_2014"
    beh = pd.read_csv(d / "behavior_sparse.csv").dropna(subset=["descriptors"])
    beh = beh[beh["Stimulus"] > 0].copy()
    beh["CID"] = beh["Stimulus"].astype(int)
    mol = pd.read_csv(d / "molecules.csv")[["CID", "IsomericSMILES", "name"]]
    df = beh.merge(mol, on="CID")
    df["inchikey"] = df["IsomericSMILES"].map(inchikey)
    df["labels"] = df["descriptors"].map(lambda s: _clean_labels(ast.literal_eval(s)))
    df = df[df["labels"].map(len) > 0].drop_duplicates(subset=["inchikey"])
    return df[["inchikey", "CID", "name", "descriptors", "labels", "IsomericSMILES"]].rename(
        columns={"descriptors": "Raw Labels"}
    )


def load_odor_atlases() -> dict[str, pd.DataFrame]:
    return {
        "leffingwell": load_leffingwell(),
        "goodscents": load_goodscents(),
        "arctander_1960": load_arctander(),
        "flavornet": load_flavornet(),
        "aromadb": load_aromadb(),
        "sigma_2014": load_sigma(),
    }


def load_merged_odor_atlas(atlases: dict[str, pd.DataFrame] | None = None) -> list[dict]:
    """Combine all six odor-character atlases by InChIKey into a deduplicated
    reference library (~6,000+ unique odor-profiled molecules)."""
    if atlases is None:
        atlases = load_odor_atlases()
    by_ik: dict[str, dict] = {}
    order = ["leffingwell", "goodscents", "arctander_1960", "flavornet", "aromadb", "sigma_2014"]
    for src in order:
        df = atlases[src]
        for _, r in df.iterrows():
            ik = r["inchikey"]
            smi = r["IsomericSMILES"]
            if not isinstance(ik, str) or not ik or not isinstance(smi, str):
                continue
            entry = by_ik.get(ik)
            if entry is None:
                entry = {
                    "inchikey": ik,
                    "name": str(r["name"]),
                    "smiles": smi,
                    "cid": int(r["CID"]) if pd.notna(r["CID"]) else None,
                    "counts": Counter(),
                    "first_rank": {},
                    "sources": [],
                }
                by_ik[ik] = entry
            if src not in entry["sources"]:
                entry["sources"].append(src)
            for idx, lbl in enumerate(r["labels"]):
                lbl_s = str(lbl).strip().lower()
                if not lbl_s:
                    continue
                entry["counts"][lbl_s] += 1
                entry["first_rank"].setdefault(lbl_s, idx)
    rows = []
    for ik in sorted(by_ik):
        e = by_ik[ik]
        ranked_labels = sorted(
            e["counts"].keys(),
            key=lambda w: (-e["counts"][w], e["first_rank"][w], w),
        )[:12]
        if not ranked_labels:
            continue
        rows.append(
            dict(
                inchikey=ik,
                name=e["name"],
                smiles=e["smiles"],
                cid=e["cid"],
                labels=ranked_labels,
                sources=e["sources"],
            )
        )
    return rows


def load_dravnieks() -> pd.DataFrame:
    d = PYRFUME_DIR / "dravnieks_1985"
    beh = pd.read_csv(d / "behavior_1.csv")
    stim = pd.read_csv(d / "stimuli.csv")
    mol = pd.read_csv(d / "molecules.csv")
    df = beh.merge(stim[["Stimulus", "CID", "Conc", "Name"]], on="Stimulus").merge(
        mol[["CID", "IsomericSMILES"]], on="CID", how="left").copy()
    df["inchikey"] = df["IsomericSMILES"].map(inchikey)
    return df


_NO_STEREO = "UHFFFAOYSA"


def _candidates(frame: pd.DataFrame, ik: str):
    """Exact InChIKey first; otherwise the same skeleton, but only where the
    source gives no stereochemistry. A different enantiomer is never used:
    (R)- and (S)-carvone smell different."""
    yield "exact", frame[frame.inchikey == ik]
    same = frame[(frame.inchikey.str[:14] == ik[:14]) & (frame.inchikey.str[15:25] == _NO_STEREO)]
    yield "stereo unspecified in source", same


KELLER_DESCRIPTORS = ["EDIBLE", "BAKERY", "SWEET", "FRUIT", "FISH", "GARLIC", "SPICES", "COLD", "SOUR", "BURNT",
                      "ACID", "WARM", "MUSKY", "SWEATY", "AMMONIA/URINOUS", "DECAYED", "WOOD", "GRASS", "FLOWER",
                      "CHEMICAL"]


def load_keller() -> dict[int, dict]:
    """Keller & Vosshall 2016: per CID, at the higher of the two test dilutions."""
    d = PYRFUME_DIR / "keller_2016"
    beh = pd.read_csv(d / "behavior.csv", usecols=["Stimulus", "Subject", "MeasurementValue", "Value"])
    stim = pd.read_csv(d / "stimuli.csv", usecols=["Stimulus", "CIDs", "Concentration", "Ratio"])
    stim = stim[stim["CIDs"].astype(str).str.fullmatch(r"\d+")]
    stim["CID"] = stim["CIDs"].astype(int)
    high = stim.sort_values("Concentration").groupby("CID").tail(1).set_index("Stimulus")
    beh = beh[beh["Stimulus"].isin(high.index)]
    smelled = beh[(beh["MeasurementValue"] == "CAN OR CAN'T SMELL") & (beh["Value"] == "I smell something")]
    ok = set(zip(smelled["Stimulus"], smelled["Subject"]))
    beh = beh[[(s_, u) in ok for s_, u in zip(beh["Stimulus"], beh["Subject"])]]
    beh = beh.assign(v=pd.to_numeric(beh["Value"], errors="coerce"))
    out = {}
    for stim_id, g in beh.groupby("Stimulus"):
        n = g["Subject"].nunique()
        def mean_of(label):
            x = g.loc[g["MeasurementValue"] == label, "v"].dropna()
            return round(float(x.mean()), 1) if len(x) else None
        desc = {}
        for k in KELLER_DESCRIPTORS:
            x = g.loc[g["MeasurementValue"] == k, "v"].dropna()
            x = x[x > 0]
            if len(x):
                desc[k.lower()] = dict(share=round(len(x) / n, 2), mean=round(float(x.mean()), 1))
        row = high.loc[stim_id]
        out[int(row["CID"])] = dict(source="keller_2016", dilution=row["Ratio"], n_panelists=n,
                                    intensity=mean_of("HOW STRONG IS THE SMELL?"),
                                    pleasantness=mean_of("HOW PLEASANT IS THE SMELL?"),
                                    familiarity=mean_of("HOW FAMILIAR IS THE SMELL?"),
                                    descriptors=dict(sorted(desc.items(), key=lambda kv: -kv[1]["share"])))
    return out


def load_keller_2012() -> dict[int, dict]:
    """Keller et al. 2012 (391 human panelists, doi:10.1186/1471-2202-13-122):
    per CID, combines 146-descriptor profiling (D stimuli) and 0-7 -> 0-100
    intensity / pleasantness ratings (IP stimuli at highest concentration)."""
    d = PYRFUME_DIR / "keller_2012"
    stim = pd.read_csv(d / "stimuli.csv").dropna(subset=["CID"]).copy()
    stim["CID"] = stim["CID"].astype(int)
    b2 = pd.read_csv(d / "behavior_2.csv")
    b3 = pd.read_csv(d / "behavior_3.csv")
    b4 = pd.read_csv(d / "behavior_4.csv")

    by_cid: dict[int, dict] = {}
    # Descriptor stimuli (D2=pentadecalactone, D4=vanillin, D5=androstenone)
    for _, row in stim[stim["stimulus"].str.startswith("D", na=False)].iterrows():
        cid = int(row["CID"])
        sub = b2[b2["stimulus"] == row["stimulus"]]
        if not len(sub):
            continue
        n_subj = int(sub["subject"].nunique())
        pos = sub[sub["value"] > 0]
        subj_per_desc = pos.groupby("descriptor")["subject"].nunique()
        mean_per_desc = pos.groupby("descriptor")["value"].mean()
        desc = {
            str(k).lower(): dict(share=round(int(subj_per_desc[k]) / n_subj, 2), mean=round(float(mean_per_desc[k]) * 20.0, 1))
            for k in subj_per_desc.sort_values(ascending=False).head(8).index
        }
        by_cid[cid] = dict(
            source="keller_2012",
            dilution=str(row.get("dilution") or "standard"),
            n_panelists=n_subj,
            intensity=None,
            pleasantness=None,
            descriptors=desc,
        )

    # Intensity (0-7 -> 0-100) and Pleasantness (1-7 -> 0-100) stimuli; pick "high" concentration per CID
    ip_stim = stim[stim["stimulus"].str.startswith("IP", na=False)].copy()
    ip_stim["conc_rank"] = (ip_stim["concentration"].astype(str).str.lower() == "high").astype(int)
    high_ip = ip_stim.sort_values("conc_rank").groupby("CID").tail(1)
    int_means = b3.groupby("stimulus")["intensity"].mean()
    int_n = b3.groupby("stimulus")["subject"].nunique()
    pleas_means = b4.groupby("stimulus")["pleasantness"].mean()
    for _, row in high_ip.iterrows():
        cid = int(row["CID"])
        sid = row["stimulus"]
        im = float(int_means[sid]) if sid in int_means.index else None
        pm = float(pleas_means[sid]) if sid in pleas_means.index else None
        if im is None and pm is None:
            continue
        entry = by_cid.setdefault(
            cid,
            dict(
                source="keller_2012",
                dilution=str(row.get("dilution") or row.get("concentration") or "high"),
                n_panelists=int(int_n.get(sid, 391)),
                intensity=None,
                pleasantness=None,
                descriptors={},
            ),
        )
        if im is not None:
            entry["intensity"] = round((im / 7.0) * 100.0, 1)
        if pm is not None:
            entry["pleasantness"] = round(((pm - 1.0) / 6.0) * 100.0, 1)
    return by_cid


def descriptors_for(ik: str, atlases: dict[str, pd.DataFrame], drav: pd.DataFrame) -> list[dict]:
    """Descriptor sets for one odorant across all curated odor atlases."""
    out = []
    for src in ("leffingwell", "goodscents", "arctander_1960", "flavornet", "aromadb"):
        frame_src = atlases[src]
        for label, frame in _candidates(frame_src, ik):
            if len(frame):
                r = frame.iloc[0]
                out.append(
                    dict(
                        source=src,
                        match=label,
                        name=str(r["name"]),
                        raw=str(r["Raw Labels"]),
                        labels=list(r["labels"])[:10],
                    )
                )
                break
    desc_cols = [c for c in drav.columns if c not in ("Stimulus", "CID", "Conc", "Name", "IsomericSMILES", "inchikey")]
    for label, frame in _candidates(drav, ik):
        if len(frame):
            r = frame.sort_values("Conc").iloc[0]  # "high" sorts before "low"
            top = r[desc_cols].astype(float).sort_values(ascending=False).head(8)
            out.append(dict(source="dravnieks_1985", match=label, name=r["Name"], concentration=r["Conc"],
                            applicability={k.title(): round(v, 1) for k, v in top.items() if v > 0}))
            break
    return out
