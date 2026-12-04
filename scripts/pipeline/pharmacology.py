"""Continuous Hill dose-response fitting (Mainland 2015 raw DR.tsv) and
curated, DOI-cited human OR receptor pharmacology (antagonists & covalent OR6A2).

1. Continuous Hill curves & relative efficacy (Mainland et al. 2015, Sci Data,
   doi:10.1038/sdata.2015.2, CC BY 4.0):
   M2OR imported only integer-rounded whole-log EC50s from Mainland's summary
   table and dropped maximal efficacy (Emax) and Hill slopes. Here we fit the
   22,363 raw well-level luminescence rows in `mainland_2015/DR.tsv` for pairs
   that passed dose-response (`PassedDR == 1`), recovering:
     - continuous `log_ec50_fit` (refining rounded whole-log values),
     - `hill_n` (cooperativity, kept when R^2 >= 0.75),
     - `efficacy` in [0.15, 1.0] (span relative to the strongest agonist tested
       on that receptor in the same assay),
     - empirical `dr_points` (mean and SEM across replicate wells).

2. Curated receptor pharmacology not in the 2023 M2OR snapshot:
   Every curated entry carries `curation` and its primary peer-reviewed DOI,
   following the exact convention of `genotypes.py`.
"""
from __future__ import annotations

import math

import numpy as np
import pandas as pd
from rdkit import Chem, RDLogger
from scipy.optimize import curve_fit

from . import m2or
from .paths import PYRFUME_DIR

RDLogger.DisableLog("rdApp.*")

MAINLAND_DOI = "10.1038/sdata.2015.2"

# Curated human OR receptor pharmacology from primary publications absent from M2OR_20230428.csv.
CURATED_PAIRS = [
    dict(
        odorant="undecanal",
        receptor="OR1D2",
        status="antagonist",
        quality="ec50",
        provenance="measured",
        log_ic50=-5.60,  # ~2.5 µM inhibitory potency blocking bourgeonal-evoked Ca2+ signaling
        antagonist_targets=["bourgeonal", "phenylacetaldehyde"],
        n_positive=0,
        n_experiments=1,
        dois=["10.1126/science.1080376"],
        assays=["Ca2+ / HEK293"],
        curation=(
            "Spehr et al. 2003 (Science) demonstrated that undecanal is a potent competitive antagonist "
            "of human OR1D2 (hOR17-4), abolishing bourgeonal-evoked Ca²⁺ responses in HEK293 cells and "
            "human cells in the low micromolar range (~2.5 µM)."
        ),
    ),
    dict(
        odorant="octanal",
        receptor="OR6A2",
        status="agonist",
        quality="ec50",
        provenance="measured",
        log_ec50=-5.0,  # ~10 µM reported for human OR6A2 + octanal
        ec50_values=[dict(log_ec50=-5.0, doi="10.1126/science.abg3067", rounded=False)],
        n_positive=2,
        n_experiments=2,
        dois=["10.1126/science.abg3067", "10.1016/j.cell.2025.12.017"],
        assays=["cAMP / Hana3A", "cryo-EM + G-protein / HEK293"],
        curation=(
            "Curated from Orecchioni et al. 2022 (Science, EC50 ≈ 10 µM for human OR6A2) and Wang et al. "
            "2026 (Cell, cryo-EM structure 9LE0 showing reversible covalent Schiff-base binding at Lys4.60); "
            "absent from the 2023 M2OR snapshot."
        ),
    ),
    dict(
        odorant="nonanal",
        receptor="OR6A2",
        status="agonist",
        quality="secondaryScreening",
        provenance="measured",
        min_resp_um=10.0,
        n_positive=2,
        n_experiments=2,
        dois=["10.1016/j.cell.2025.12.017"],
        assays=["cAMP + cryo-EM / HEK293"],
        curation=(
            "Curated from Wang et al. 2026 (Cell, PDB 9LE1): nonanal activates OR6A2 via reversible "
            "covalent Schiff-base linkage at Lys4.60; absent from the 2023 M2OR snapshot."
        ),
    ),
    dict(
        odorant="trans-2-decenal",
        receptor="OR6A2",
        status="agonist",
        quality="secondaryScreening",
        provenance="measured",
        min_resp_um=10.0,
        n_positive=2,
        n_experiments=2,
        dois=["10.1016/j.cell.2025.12.017", "10.1186/2044-7248-1-22"],
        assays=["cAMP + cryo-EM / HEK293"],
        curation=(
            "Curated from Wang et al. 2026 (Cell, PDB 9LE2) and linked to cilantro soapy perception via "
            "the OR6A2 locus (Eriksson et al. 2012); absent from the 2023 M2OR snapshot."
        ),
    ),
]


def _ik(smiles: str | None) -> str | None:
    m = Chem.MolFromSmiles(smiles) if isinstance(smiles, str) else None
    return Chem.MolToInchiKey(m) if m else None


def _hill_fn(log_c: np.ndarray, top: float, log_ec50: float, n: float) -> np.ndarray:
    return top / (1.0 + np.power(10.0, (log_ec50 - log_c) * n))


def fit_mainland_dr(mapper) -> dict[tuple[str, str], dict]:
    """Fit continuous Hill curves for reference-allele responsive pairs in Mainland 2015 DR.tsv."""
    d = PYRFUME_DIR / "mainland_2015"
    dr = pd.read_csv(d / "DR.tsv", sep="\t")
    rec = pd.read_csv(d / "Receptors.tsv", sep="\t")
    od = pd.read_csv(d / "Odors.tsv", sep="\t")
    b2 = pd.read_csv(d / "behavior_2.csv", usecols=["Stimulus", "Subject", "PassedDR"])

    # Map OR integer ID -> (HGNC symbol, allele)
    or_map: dict[int, tuple[str, str]] = {}
    for _, r in rec.iterrows():
        raw_gene = str(r["Gene"]).strip()
        if raw_gene.lower().startswith("vector"):
            continue
        parts = raw_gene.split()
        base = parts[0]
        allele = "_".join(parts[1:]) if len(parts) > 1 else m2or.REF
        sym, _ = mapper.map(base, set(), set())
        or_map[int(r["OR"])] = (sym, allele)

    # Map Odor integer ID -> InChIKey
    od_map: dict[int, str] = {}
    for _, r in od.iterrows():
        ik = _ik(r.get("SMILES"))
        if ik:
            od_map[int(r["Odor"])] = ik

    passed_pairs = {
        (int(s), int(o))
        for o, s, p in zip(b2["Stimulus"], b2["Subject"], b2["PassedDR"])
        if pd.notna(p) and float(p) == 1.0
    }

    # Group raw DR measurements for PassedDR==1 reference-allele pairs
    raw_curves: dict[tuple[str, str], pd.DataFrame] = {}
    for (or_id, odor_id), grp in dr.groupby(["OR", "Odor"]):
        if (int(or_id), int(odor_id)) not in passed_pairs:
            continue
        if int(or_id) not in or_map or int(odor_id) not in od_map:
            continue
        gene, allele = or_map[int(or_id)]
        if allele != m2or.REF:
            continue
        ik = od_map[int(odor_id)]
        key = (gene, ik)
        raw_curves[key] = pd.concat([raw_curves[key], grp]) if key in raw_curves else grp

    # Compute baseline-subtracted curves and max span per receptor for relative efficacy
    spans_by_gene: dict[str, float] = {}
    processed: dict[tuple[str, str], tuple[pd.DataFrame, float]] = {}
    for (gene, ik), grp in raw_curves.items():
        g = grp.dropna(subset=["concentration", "NormalizedLuc"]).copy()
        if len(g) < 6:
            continue
        # Concentrations <= 1e-11 M encode zero-odorant vehicle wells in Mainland 2015
        veh = g.loc[g["concentration"] <= 1e-11, "NormalizedLuc"]
        baseline = float(veh.median()) if len(veh) else float(g.sort_values("concentration")["NormalizedLuc"].head(3).median())
        pts = g[g["concentration"] > 1e-11].copy()
        if len(pts) < 4:
            continue
        pts["log_c"] = np.log10(pts["concentration"].astype(float)).round(2)
        agg = pts.groupby("log_c")["NormalizedLuc"].agg(["count", "mean", "std"]).reset_index().sort_values("log_c")
        agg["y_net"] = (agg["mean"] - baseline).clip(lower=0.0)
        agg["sem"] = (agg["std"].fillna(0.0) / np.sqrt(agg["count"].clip(lower=1))).astype(float)
        max_span = float(agg["y_net"].max())
        if max_span <= 0.05:
            continue
        processed[(gene, ik)] = (agg, max_span)
        spans_by_gene[gene] = max(spans_by_gene.get(gene, 0.0), max_span)

    fits: dict[tuple[str, str], dict] = {}
    for (gene, ik), (agg, max_span) in processed.items():
        ref_max = max(spans_by_gene.get(gene, max_span), max_span, 1e-6)
        # Drop high-concentration cytotoxic rollover points past peak (>= 300 µM, log_c >= -3.55)
        peak_pos = int(agg["y_net"].values.argmax())
        peak_val = float(agg["y_net"].iloc[peak_pos])
        keep_mask = [
            idx <= peak_pos or row["log_c"] < -3.55 or row["y_net"] >= 0.78 * peak_val
            for idx, (_, row) in enumerate(agg.iterrows())
        ]
        fit_df = agg[keep_mask]
        if len(fit_df) < 4:
            fit_df = agg

        x = fit_df["log_c"].values.astype(float)
        y_norm = (fit_df["y_net"].values.astype(float)) / ref_max
        top_guess = float(np.clip(y_norm.max(), 0.15, 1.0))
        half_idx = int(np.argmin(np.abs(y_norm - 0.5 * top_guess)))
        ec50_guess = float(np.clip(x[half_idx], -7.5, -2.5))

        try:
            popt, _ = curve_fit(
                _hill_fn,
                x,
                y_norm,
                p0=[top_guess, ec50_guess, 1.0],
                bounds=([0.1, -8.5, 0.4], [1.15, -2.0, 3.0]),
                maxfev=4000,
            )
            top_fit, log_ec50_fit, n_fit = float(popt[0]), float(popt[1]), float(popt[2])
            pred = _hill_fn(x, top_fit, log_ec50_fit, n_fit)
            ss_res = float(((y_norm - pred) ** 2).sum())
            ss_tot = float(((y_norm - y_norm.mean()) ** 2).sum())
            r2 = 1.0 - ss_res / ss_tot if ss_tot > 1e-9 else 0.0
        except Exception:
            top_fit, log_ec50_fit, n_fit, r2 = top_guess, ec50_guess, 1.0, 0.0

        efficacy = round(float(np.clip(top_fit if r2 >= 0.65 else top_guess, 0.15, 1.0)), 3)
        hill_n = round(n_fit, 2) if r2 >= 0.75 else 1.0
        dr_points = [
            dict(
                log_c=round(float(row["log_c"]), 2),
                a=round(float(np.clip(row["y_net"] / ref_max, 0.0, 1.0)), 3),
                sem=round(float(row["sem"] / ref_max), 3),
            )
            for _, row in fit_df.iterrows()
        ]
        fits[(gene, ik)] = dict(
            efficacy=efficacy,
            hill_n=hill_n,
            log_ec50_fit=round(log_ec50_fit, 3) if r2 >= 0.75 else None,
            fit_r2=round(r2, 3),
            dr_points=dr_points,
        )
    return fits
