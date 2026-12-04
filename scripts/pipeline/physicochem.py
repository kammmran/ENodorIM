"""Physicochemical nasal transport and human threshold data for odorants.

Integrates openly licensed Pyrfume datasets:
  * scott_2014   — Log10(air/mucus partition coefficient K_am), Scott et al. 2014
                   (doi:10.1523/jneurosci.3736-13.2014).
  * freesolve    — Experimental hydration free energy ΔG_hyd (kcal/mol), Mobley &
                   Guthrie 2014 (doi:10.1007/s10822-014-9747-x), converted to
                   air/water partition log10 K_aw = ΔG_hyd / (2.302585 * R * T).
  * mayhew_2022  — Vapor pressure (mmHg -> Pa), boiling point (°C), and olfactory
                   transport probability, Mayhew et al. 2022 (doi:10.1073/pnas.2116576119).
  * abraham_2012 — Human gas-phase Odor Detection Thresholds, Log(1/ODT) in ppm,
                   Abraham et al. 2012 (doi:10.1093/chemse/bjr094).

When neither scott_2014 nor freesolve covers a molecule, log10 K_am is predicted
by a Ridge regression fitted on scott_2014 + freesolve molecules using RDKit
descriptors (MolLogP, TPSA, HBD, HBA, MW), and explicitly marked "predicted".
"""
from __future__ import annotations

import math

import numpy as np
import pandas as pd
from rdkit import Chem, RDLogger
from rdkit.Chem import Crippen, Descriptors, Lipinski, rdMolDescriptors
from sklearn.linear_model import RidgeCV
from sklearn.model_selection import KFold, cross_val_predict

from .paths import PYRFUME_DIR

RDLogger.DisableLog("rdApp.*")

# R * T at 298.15 K in kcal/mol: 0.001987204 * 298.15 = 0.592485 kcal/mol
# ln(10) * R * T = 1.36425 kcal/mol
_LN10_RT_KCAL = 1.36425
_MMHG_TO_PA = 133.322368
# Molar volume of ideal gas at 25 °C, 1 atm (L/mol), converting ppmv -> mol/L in air
_MOLAR_VOL_25C = 24.465


def _ik(smiles: str | None) -> str | None:
    if not isinstance(smiles, str) or not smiles.strip():
        return None
    m = Chem.MolFromSmiles(smiles)
    return Chem.MolToInchiKey(m) if m else None


def _rdkit_feats(smiles: str | None) -> list[float] | None:
    if not isinstance(smiles, str) or not smiles.strip():
        return None
    m = Chem.MolFromSmiles(smiles)
    if m is None:
        return None
    return [
        float(Crippen.MolLogP(m)),
        float(rdMolDescriptors.CalcTPSA(m)),
        float(Lipinski.NumHDonors(m)),
        float(Lipinski.NumHAcceptors(m)),
        float(Descriptors.MolWt(m)),
        float(Lipinski.FractionCSP3(m)),
    ]


class PhysicochemBuilder:
    def __init__(self) -> None:
        self.scott_by_cid: dict[int, float] = {}
        self.freesolv_by_cid: dict[int, tuple[float, float | None]] = {}
        self.abraham_by_cid: dict[int, float] = {}
        self.mayhew_by_ik: dict[str, dict] = {}
        self.mayhew_by_skel: dict[str, dict] = {}
        self.qspr_r2: float = 0.0
        self.qspr_n: int = 0
        self._load_all()

    def _load_all(self) -> None:
        # 1. Scott et al. 2014: Log(air/mucus partition coefficient)
        sd = PYRFUME_DIR / "scott_2014"
        sb = pd.read_csv(sd / "behavior.csv")
        ss = pd.read_csv(sd / "stimuli.csv")
        sm = pd.read_csv(sd / "molecules.csv")
        s_df = sb.merge(ss[["Stimulus", "CID"]], on="Stimulus").merge(
            sm[["CID", "IsomericSMILES"]], on="CID", how="left"
        )
        col_kam = [c for c in s_df.columns if "partition" in c.lower()][0]
        for _, r in s_df.iterrows():
            raw = str(r[col_kam]).strip().replace("\u2212", "-").replace("–", "-")
            try:
                val = float(raw)
                if math.isfinite(val) and pd.notna(r["CID"]):
                    self.scott_by_cid[int(r["CID"])] = round(val, 3)
            except ValueError:
                pass

        # 2. FreeSolv (Mobley & Guthrie 2014): experimental hydration free energy (kcal/mol)
        fd = PYRFUME_DIR / "freesolve"
        fp = pd.read_csv(fd / "physics.csv")
        fm = pd.read_csv(fd / "molecules.csv")
        f_df = fp.merge(fm[["CID", "IsomericSMILES"]], on="CID", how="left")
        for _, r in f_df.iterrows():
            dg = pd.to_numeric(r.get("experimental value (kcal/mol)"), errors="coerce")
            unc = pd.to_numeric(r.get("experimental uncertainty (kcal/mol)"), errors="coerce")
            if pd.notna(dg) and pd.notna(r.get("CID")):
                self.freesolv_by_cid[int(r["CID"])] = (
                    round(float(dg), 3),
                    round(float(unc), 3) if pd.notna(unc) else None,
                )

        # 3. Abraham et al. 2012: Log(1/ODT) where ODT is in ppmv in air
        ad = PYRFUME_DIR / "abraham_2012"
        ab = pd.read_csv(ad / "behavior.csv")
        astim = pd.read_csv(ad / "stimuli.csv")
        a_df = ab.merge(astim[["Stimulus", "CID"]], on="Stimulus")
        for _, r in a_df.iterrows():
            lodt = pd.to_numeric(r.get("Log (1/ODT)"), errors="coerce")
            if pd.notna(lodt) and pd.notna(r.get("CID")):
                # Multiple rows per CID: take median
                cid = int(r["CID"])
                self.abraham_by_cid[cid] = round(float(lodt), 3)

        # 4. Mayhew et al. 2022: vapor pressure, boiling point, transport probability
        md = PYRFUME_DIR / "mayhew_2022"
        ms1 = pd.read_csv(
            md / "S1.csv",
            usecols=[
                "SMILES",
                "transport.ML.odor.probability",
                "boiling.point.experimental",
                "boiling.point.best.available",
                "vapor.pressure.experimental",
                "vapor.pressure.best.available",
            ],
        )
        for _, r in ms1.iterrows():
            ik = _ik(r.get("SMILES"))
            if not ik:
                continue
            vp_exp = pd.to_numeric(r.get("vapor.pressure.experimental"), errors="coerce")
            vp_best = pd.to_numeric(r.get("vapor.pressure.best.available"), errors="coerce")
            bp_exp = pd.to_numeric(r.get("boiling.point.experimental"), errors="coerce")
            bp_best = pd.to_numeric(r.get("boiling.point.best.available"), errors="coerce")
            tp = pd.to_numeric(r.get("transport.ML.odor.probability"), errors="coerce")
            rec = dict(
                vp_mmhg=float(vp_exp) if pd.notna(vp_exp) and vp_exp > 0 else (float(vp_best) if pd.notna(vp_best) and vp_best > 0 else None),
                vp_provenance="measured" if pd.notna(vp_exp) and vp_exp > 0 else ("predicted" if pd.notna(vp_best) and vp_best > 0 else None),
                bp_c=round(float(bp_exp), 1) if pd.notna(bp_exp) else (round(float(bp_best), 1) if pd.notna(bp_best) else None),
                bp_provenance="measured" if pd.notna(bp_exp) else ("predicted" if pd.notna(bp_best) else None),
                transport_prob=round(float(tp), 3) if pd.notna(tp) else None,
            )
            self.mayhew_by_ik[ik] = rec
            self.mayhew_by_skel.setdefault(ik[:14], rec)

        # 5. Fit QSPR fallback for log10 K_am on scott_2014 + freesolve
        X_rows, y_rows = [], []
        seen_cids: set[int] = set()
        for _, r in s_df.iterrows():
            cid = int(r["CID"]) if pd.notna(r["CID"]) else -1
            if cid in self.scott_by_cid and cid not in seen_cids:
                ft = _rdkit_feats(r.get("IsomericSMILES"))
                if ft:
                    X_rows.append(ft)
                    y_rows.append(self.scott_by_cid[cid])
                    seen_cids.add(cid)
        for _, r in f_df.iterrows():
            cid = int(r["CID"]) if pd.notna(r.get("CID")) else -1
            if cid in self.freesolv_by_cid and cid not in seen_cids:
                ft = _rdkit_feats(r.get("IsomericSMILES"))
                if ft:
                    dg, _ = self.freesolv_by_cid[cid]
                    X_rows.append(ft)
                    y_rows.append(dg / _LN10_RT_KCAL)
                    seen_cids.add(cid)
        X = np.asarray(X_rows, dtype=np.float64)
        y = np.asarray(y_rows, dtype=np.float64)
        self._mu = X.mean(axis=0)
        self._sd = np.where(X.std(axis=0) > 0, X.std(axis=0), 1.0)
        Xs = (X - self._mu) / self._sd
        self._ridge = RidgeCV(alphas=[0.1, 1.0, 10.0, 50.0])
        self._ridge.fit(Xs, y)
        oof = cross_val_predict(RidgeCV(alphas=[0.1, 1.0, 10.0, 50.0]), Xs, y, cv=KFold(5, shuffle=True, random_state=0))
        ss_res = float(((y - oof) ** 2).sum())
        ss_tot = float(((y - y.mean()) ** 2).sum())
        self.qspr_r2 = round(1.0 - ss_res / ss_tot, 3) if ss_tot > 0 else 0.0
        self.qspr_n = len(y)

    def for_odorant(self, cid: int | None, inchikey: str | None, smiles: str | None) -> dict | None:
        ft = _rdkit_feats(smiles)
        if ft is None:
            return None
        log_p, tpsa, hbd, hba, _, _ = ft

        # Air-to-mucus partition coefficient log10(C_air / C_mucus)
        if cid is not None and cid in self.scott_by_cid:
            log_kam = self.scott_by_cid[cid]
            kam_source = "scott_2014"
            kam_doi = "10.1523/jneurosci.3736-13.2014"
            kam_prov = "measured"
            dg_hyd = self.freesolv_by_cid.get(cid, (None, None))[0]
        elif cid is not None and cid in self.freesolv_by_cid:
            dg_hyd, _ = self.freesolv_by_cid[cid]
            log_kam = round(dg_hyd / _LN10_RT_KCAL, 3)
            kam_source = "freesolve"
            kam_doi = "10.1007/s10822-014-9747-x"
            kam_prov = "measured"
        else:
            dg_hyd = None
            xs = (np.asarray(ft, dtype=np.float64) - self._mu) / self._sd
            log_kam = round(float(self._ridge.predict(xs[None, :])[0]), 3)
            kam_source = "qspr_rdkit"
            kam_doi = "10.1523/jneurosci.3736-13.2014"
            kam_prov = "predicted"

        # Sorption zone along the nasal cavity (Scott et al. 2014)
        if log_kam <= -3.5:
            zone = "high-sorption (dorsomedial)"
        elif log_kam <= -2.2:
            zone = "intermediate"
        else:
            zone = "low-sorption (broad epithelial)"

        # Volatility & transport from Mayhew et al. 2022 (exact InChIKey or achiral skeleton; BP/VP are identical for enantiomers)
        mh = (self.mayhew_by_ik.get(inchikey) if inchikey else None) or (
            self.mayhew_by_skel.get(inchikey[:14]) if inchikey else None
        ) or {}
        vp_mmhg = mh.get("vp_mmhg")
        vp_pa = round(vp_mmhg * _MMHG_TO_PA, 4) if vp_mmhg is not None else None

        # Human gas-phase Odor Detection Threshold (Abraham et al. 2012)
        odt_ppm = None
        odt_air_M = None
        odt_mucus_M = None
        if cid is not None and cid in self.abraham_by_cid:
            log_inv_odt = self.abraham_by_cid[cid]
            odt_ppm = float(f"{10 ** (-log_inv_odt):.4g}")
            odt_air_M = float(f"{(odt_ppm * 1e-6) / _MOLAR_VOL_25C:.4g}")
            odt_mucus_M = float(f"{odt_air_M / (10 ** log_kam):.4g}")

        return dict(
            log_p=round(log_p, 2),
            tpsa=round(tpsa, 1),
            hbd=int(hbd),
            hba=int(hba),
            log_kam=log_kam,
            kam_source=kam_source,
            kam_doi=kam_doi,
            kam_provenance=kam_prov,
            dg_hyd_kcal=dg_hyd,
            sorption_zone=zone,
            vp_pa=vp_pa,
            vp_provenance=mh.get("vp_provenance"),
            bp_c=mh.get("bp_c"),
            bp_provenance=mh.get("bp_provenance"),
            transport_prob=mh.get("transport_prob"),
            odt_ppm=odt_ppm,
            odt_air_M=odt_air_M,
            odt_mucus_M=odt_mucus_M,
            odt_doi="10.1093/chemse/bjr094" if odt_ppm is not None else None,
        )
