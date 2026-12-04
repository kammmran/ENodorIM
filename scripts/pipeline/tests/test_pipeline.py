"""Pipeline integrity tests for processed scientific data and M2OR consensus rules."""
from __future__ import annotations

import json
from pathlib import Path

import pandas as pd

from scripts.pipeline import m2or

PROCESSED = Path(__file__).resolve().parents[3] / "data" / "processed"


def test_m2or_consensus_rules():
    # Dose-response beats screening, and contradictory DR becomes inconclusive
    rows = pd.DataFrame([
        {"gene": "OR1A1", "allele": "ref", "InChI Key": "IK1", "doi": "10.1/a", "Type": "Luc", "Cell_line": "Hana3A",
         "responsive": 1, "is_dr": True, "conc_um": None, "log_ec50": -5.0, "log_ec50_gt": None},
        {"gene": "OR1A1", "allele": "ref", "InChI Key": "IK1", "doi": "10.1/b", "Type": "Luc", "Cell_line": "Hana3A",
         "responsive": 0, "is_dr": False, "conc_um": 30.0, "log_ec50": None, "log_ec50_gt": None},
    ])
    pairs = m2or.aggregate_pairs(rows)
    assert len(pairs) == 1
    assert pairs[0].status == "agonist"
    assert pairs[0].log_ec50 == -5.0

    contradict = pd.DataFrame([
        {"gene": "OR1A1", "allele": "ref", "InChI Key": "IK2", "doi": "10.1/a", "Type": "Luc", "Cell_line": "Hana3A",
         "responsive": 1, "is_dr": True, "conc_um": None, "log_ec50": -5.0, "log_ec50_gt": None},
        {"gene": "OR1A1", "allele": "ref", "InChI Key": "IK2", "doi": "10.1/b", "Type": "Luc", "Cell_line": "Hana3A",
         "responsive": 0, "is_dr": True, "conc_um": None, "log_ec50": None, "log_ec50_gt": None},
    ])
    cp = m2or.aggregate_pairs(contradict)
    assert cp[0].status == "inconclusive"


def test_processed_datasets_and_structures():
    rec = json.loads((PROCESSED / "receptors.json").read_text())
    od = json.loads((PROCESSED / "odorants.json").read_text())
    pr = json.loads((PROCESSED / "pairs.json").read_text())
    refs = json.loads((PROCESSED / "references.json").read_text())
    pi = json.loads((PROCESSED / "predict_index.json").read_text())

    assert len(rec["receptors"]) == 432
    assert len(rec["structures"]) >= 13
    assert len(od["odorants"]) == 42
    assert len(pr["odorants"]) == 42
    assert pi["descriptors"]["count"] >= 5000

    inf = json.loads((PROCESSED / "inference_artifacts.json").read_text())
    sb = json.loads((PROCESSED / "scientific_benchmark.json").read_text())
    assert inf["calibration"]["calibrated_ece"] < inf["calibration"]["raw_ece"]
    assert inf["calibration"]["empirical_coverage_90"] >= 0.85
    assert len(inf["receptor_perception"]) >= 25
    assert len(inf["odor_space"]["points"]) >= 350
    assert sb["odor_prediction"]["scaffold_split"]["auroc"] > 0.70

    # Zero unresolved DOIs
    unresolved = [r for r in refs["references"] if not r.get("resolved")]
    assert unresolved == []

    # Verify bundled 8F76 and 9LE0 have coordinate-derived pocket contacts & GPCRdb generic numbers
    by_pdb = {s["pdb"]: s for s in rec["structures"]}
    assert by_pdb["8F76"]["bundled"] is True
    assert by_pdb["9LE0"]["bundled"] is True
    lys157 = next(c for c in by_pdb["9LE0"]["contacts"] if c["residue"] == "LYS" and c["number"] == 157)
    assert lys157["kind"] == "covalent (Schiff base)"
    assert lys157["generic_number"] == "4.60x60"

    # Verify every odorant carries nasal transport physics
    for o in od["odorants"]:
        assert o.get("physics") is not None
        assert isinstance(o["physics"]["log_kam"], (int, float))
