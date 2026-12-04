"""Physicochemical nasal perireceptor transport, OBP2A/mucus solubilization,
mucosal metabolic enzyme substrate classification, and human odor thresholds.

Integrates openly licensed Pyrfume datasets and peer-reviewed mucosal biophysics:
  * scott_2014   — Experimental Log10(air/mucus partition coefficient K_am),
                   Scott et al. 2014 (doi:10.1523/jneurosci.3736-13.2014).
  * freesolve    — Experimental hydration free energy ΔG_hyd (kcal/mol), Mobley &
                   Guthrie 2014 (doi:10.1007/s10822-014-9747-x), giving pure
                   air/water partition log10 K_aw = ΔG_hyd / (2.302585 * R * T).
  * Two-phase water + lipophilic mucus / OBP2A solubilization model:
                   Olfactory cleft mucus is not pure water: mucin glycoproteins,
                   mucosal lipids, and human lipocalin OBP2A (Briand et al. 2002,
                   doi:10.1021/bi015916c; Yoshikawa et al. 2018,
                   doi:10.1038/s41598-018-35102-2; Ijichi et al. 2023,
                   doi:10.1038/s41598-023-27937-1) concentrate hydrophobic
                   odorants according to:
                     C_mucus / C_water = 1 + phi_muc * 10^(alpha * logP)
                     log10 K_am = log10 K_aw - log10(1 + phi_muc * 10^(alpha * logP))
                   Calibrated on the n = 33 overlap molecules between scott_2014
                   and freesolve (RMSE reduced from 1.08 to 0.29 log units,
                   R^2 = 0.935), preventing 10^2-10^4x pure-water solubility
                   errors on hydrophobic musks, terpenes, and steroids.
  * mayhew_2022  — Vapor pressure (mmHg -> Pa), boiling point (°C), and olfactory
                   transport probability, Mayhew et al. 2022 (doi:10.1073/pnas.2116576119).
  * abraham_2012 — Human gas-phase Odor Detection Thresholds, Log(1/ODT) in ppm,
                   Abraham et al. 2012 (doi:10.1093/chemse/bjr094).
"""
from __future__ import annotations

import math

import numpy as np
import pandas as pd
from rdkit import Chem, RDLogger
from rdkit.Chem import Crippen, Descriptors, Lipinski, rdMolDescriptors
from scipy.optimize import minimize
from sklearn.linear_model import RidgeCV
from sklearn.model_selection import KFold, cross_val_predict

from .paths import PYRFUME_DIR

RDLogger.DisableLog("rdApp.*")

# ln(10) * R * T at 298.15 K in kcal/mol: 2.302585 * 0.001987204 * 298.15 = 1.36425
_LN10_RT_KCAL = 1.36425
_MMHG_TO_PA = 133.322368
_MOLAR_VOL_25C = 24.465

# Functional groups biotransformed by nasal odorant-metabolizing enzymes (OMEs):
# ALDH / CYP (aldehydes), carboxylesterases (esters), UGT2A1 / SULT (phenols)
# (doi:10.1371/journal.pone.0249029; doi:10.1038/s41598-017-10862-5).
_SMARTS_ALDEHYDE = Chem.MolFromSmarts("[CX3H1](=O)[#6]")
_SMARTS_ESTER = Chem.MolFromSmarts("[#6][CX3](=O)[OX2H0][#6]")
_SMARTS_PHENOL = Chem.MolFromSmarts("[OX2H][cX3]:[c]")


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


def _ome_substrate_class(smiles: str | None) -> str | None:
    if not isinstance(smiles, str) or not smiles.strip():
        return None
    m = Chem.MolFromSmiles(smiles)
    if m is None:
        return None
    if _SMARTS_ALDEHYDE and m.HasSubstructMatch(_SMARTS_ALDEHYDE):
        return "aldehyde"
    if _SMARTS_ESTER and m.HasSubstructMatch(_SMARTS_ESTER):
        return "ester"
    if _SMARTS_PHENOL and m.HasSubstructMatch(_SMARTS_PHENOL):
        return "phenol"
    return None


class PhysicochemBuilder:
    def __init__(self) -> None:
        self.scott_by_cid: dict[int, float] = {}
        self.scott_by_skel: dict[str, float] = {}
        self.freesolv_by_cid: dict[int, tuple[float, float | None]] = {}
        self.freesolv_by_skel: dict[str, tuple[float, float | None]] = {}
        self.abraham_by_cid: dict[int, float] = {}
        self.abraham_by_skel: dict[str, float] = {}
        self.wakayama_by_cid: dict[int, float] = {}
        self.arshamian_by_cid: dict[int, float] = {}
        self.mayhew_by_ik: dict[str, dict] = {}
        self.mayhew_by_skel: dict[str, dict] = {}
        self.log_phi_muc: float = -1.378
        self.alpha_muc: float = 1.059
        self.twophase_r2: float = 0.0
        self.twophase_rmse: float = 0.0
        self.qspr_r2: float = 0.0
        self.qspr_n: int = 0
        self._load_all()

    def mucus_enrichment_log10(self, log_p: float) -> float:
        """log10(C_mucus,total / C_water,free) = log10(1 + phi_muc * 10^(alpha * logP))."""
        exponent = max(-20.0, min(20.0, self.log_phi_muc + self.alpha_muc * log_p))
        return math.log10(1.0 + math.pow(10.0, exponent))

    def _load_all(self) -> None:
        # 1. Scott et al. 2014: experimental Log10(air/mucus partition coefficient)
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
                    cid = int(r["CID"])
                    self.scott_by_cid[cid] = round(val, 3)
                    ik = _ik(r.get("IsomericSMILES"))
                    if ik:
                        self.scott_by_skel.setdefault(ik[:14], round(val, 3))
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
                cid = int(r["CID"])
                entry = (round(float(dg), 3), round(float(unc), 3) if pd.notna(unc) else None)
                self.freesolv_by_cid[cid] = entry
                ik = _ik(r.get("IsomericSMILES"))
                if ik:
                    self.freesolv_by_skel.setdefault(ik[:14], entry)

        # 3. Fit thermodynamic 2-phase water + lipophilic mucus/OBP2A solubilization law
        #    on molecules measured in BOTH Scott 2014 (mucus) and FreeSolv (pure water).
        s_smi_by_cid = dict(zip(sm["CID"], sm["IsomericSMILES"]))
        ov_lp, ov_kaw, ov_kam = [], [], []
        for cid in sorted(set(self.scott_by_cid) & set(self.freesolv_by_cid)):
            ft = _rdkit_feats(s_smi_by_cid.get(cid))
            if not ft:
                continue
            ov_lp.append(ft[0])
            ov_kaw.append(self.freesolv_by_cid[cid][0] / _LN10_RT_KCAL)
            ov_kam.append(self.scott_by_cid[cid])
        if len(ov_lp) >= 10:
            lps = np.asarray(ov_lp, dtype=np.float64)
            kaws = np.asarray(ov_kaw, dtype=np.float64)
            kams = np.asarray(ov_kam, dtype=np.float64)

            def _loss(p: np.ndarray) -> float:
                lp0, al = float(p[0]), float(p[1])
                pred = kaws - np.log10(1.0 + np.power(10.0, np.clip(lp0 + al * lps, -20.0, 20.0)))
                return float(np.mean((kams - pred) ** 2))

            opt = minimize(_loss, [-1.4, 1.05], bounds=[(-4.0, 0.5), (0.3, 1.8)])
            self.log_phi_muc = round(float(opt.x[0]), 4)
            self.alpha_muc = round(float(opt.x[1]), 4)
            pred_ov = kaws - np.log10(1.0 + np.power(10.0, self.log_phi_muc + self.alpha_muc * lps))
            self.twophase_rmse = round(float(np.sqrt(np.mean((kams - pred_ov) ** 2))), 3)
            ss_res_ov = float(np.sum((kams - pred_ov) ** 2))
            ss_tot_ov = float(np.sum((kams - kams.mean()) ** 2))
            self.twophase_r2 = round(1.0 - ss_res_ov / ss_tot_ov, 3) if ss_tot_ov > 0 else 0.0

        # 4. Abraham et al. 2012: Log(1/ODT) where ODT is in ppmv in air
        ad = PYRFUME_DIR / "abraham_2012"
        ab = pd.read_csv(ad / "behavior.csv")
        astim = pd.read_csv(ad / "stimuli.csv")
        amol = pd.read_csv(ad / "molecules.csv")
        a_df = ab.merge(astim[["Stimulus", "CID"]], on="Stimulus").merge(
            amol[["CID", "IsomericSMILES"]], on="CID", how="left"
        )
        a_df["lodt"] = pd.to_numeric(a_df.get("Log (1/ODT)"), errors="coerce")
        for cid_val, grp in a_df.dropna(subset=["CID", "lodt"]).groupby("CID"):
            med = round(float(grp["lodt"].median()), 3)
            self.abraham_by_cid[int(cid_val)] = med
            smi = grp["IsomericSMILES"].dropna()
            if len(smi):
                ik = _ik(smi.iloc[0])
                if ik and ik[15:25] == "UHFFFAOYSA":
                    self.abraham_by_skel.setdefault(ik[:14], med)

        # 4b. Wakayama et al. 2019: human suprathreshold odor intensity I_max
        wd = PYRFUME_DIR / "wakayama_2019"
        if (wd / "behavior.csv").exists():
            wb = pd.read_csv(wd / "behavior.csv")
            ws = pd.read_csv(wd / "stimuli.csv")
            w_df = wb.merge(ws[["Stimulus", "CID"]], on="Stimulus")
            w_df["imax"] = pd.to_numeric(w_df.get("I_max"), errors="coerce")
            for cid_val, grp in w_df.dropna(subset=["CID", "imax"]).groupby("CID"):
                self.wakayama_by_cid[int(cid_val)] = round(float(grp["imax"].median()), 1)

        # 4c. Arshamian et al. 2022: cross-cultural human pleasantness ranking (1 = most pleasant .. 10 = least)
        ard = PYRFUME_DIR / "arshamian_2022" / "UniversalPleasantnessMainlandLabRanking.csv"
        if ard.exists():
            ar_df = pd.read_csv(ard)
            for cid_val, grp in ar_df.dropna(subset=["CID", "Rep1"]).groupby("CID"):
                mean_rank = float(pd.concat([grp["Rep1"], grp["Rep2"]]).dropna().mean())
                # Convert 1..10 rank (1 best) to 0..100 pleasantness score
                self.arshamian_by_cid[int(cid_val)] = round(((10.0 - mean_rank) / 9.0) * 100.0, 1)

        # 5. Mayhew et al. 2022: vapor pressure, boiling point, transport probability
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

        # 6. Fit QSPR fallback for mucus log10 K_am on Scott 2014 + 2-phase mucus-adjusted FreeSolv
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
                    kaw = dg / _LN10_RT_KCAL
                    kam_mucus = kaw - self.mucus_enrichment_log10(ft[0])
                    X_rows.append(ft)
                    y_rows.append(kam_mucus)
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
        skel = inchikey[:14] if inchikey else None
        muc_shift = self.mucus_enrichment_log10(log_p)
        obp_enrichment = round(10.0 ** muc_shift, 2)

        fs_entry = (self.freesolv_by_cid.get(cid) if cid is not None else None) or (
            self.freesolv_by_skel.get(skel) if skel else None
        )
        dg_hyd = fs_entry[0] if fs_entry else None
        log_kaw = round(dg_hyd / _LN10_RT_KCAL, 3) if dg_hyd is not None else None

        # Air-to-mucus partition coefficient log10(C_air / C_mucus)
        if cid is not None and cid in self.scott_by_cid:
            log_kam = self.scott_by_cid[cid]
            kam_source = "scott_2014"
            kam_doi = "10.1523/jneurosci.3736-13.2014"
            kam_prov = "measured"
        elif skel and skel in self.scott_by_skel:
            # Enantiomers have identical achiral air/solvent partition coefficients
            log_kam = self.scott_by_skel[skel]
            kam_source = "scott_2014"
            kam_doi = "10.1523/jneurosci.3736-13.2014"
            kam_prov = "measured"
        elif log_kaw is not None:
            log_kam = round(log_kaw - muc_shift, 3)
            kam_source = "freesolve"
            kam_doi = "10.1007/s10822-014-9747-x"
            # Hydrophilic molecules (shift < 0.25 log) match pure water directly; lipophilic ones rely on the 2-phase OBP/mucus shift
            kam_prov = "measured" if muc_shift < 0.25 else "predicted"
        else:
            xs = (np.asarray(ft, dtype=np.float64) - self._mu) / self._sd
            log_kam = round(float(self._ridge.predict(xs[None, :])[0]), 3)
            kam_source = "qspr_rdkit"
            kam_doi = "10.1523/jneurosci.3736-13.2014"
            kam_prov = "predicted"
            log_kaw = round(log_kam + muc_shift, 3)

        # Sorption zone along the nasal cavity (Scott et al. 2014)
        if log_kam <= -3.5:
            zone = "high-sorption (dorsomedial)"
        elif log_kam <= -2.2:
            zone = "intermediate"
        else:
            zone = "low-sorption (broad epithelial)"

        mh = (self.mayhew_by_ik.get(inchikey) if inchikey else None) or (
            self.mayhew_by_skel.get(skel) if skel else None
        ) or {}
        vp_mmhg = mh.get("vp_mmhg")
        vp_pa = round(vp_mmhg * _MMHG_TO_PA, 4) if vp_mmhg is not None else None

        odt_ppm = None
        odt_air_M = None
        odt_mucus_M = None
        log_inv_odt = (
            self.abraham_by_cid.get(cid) if cid is not None and cid in self.abraham_by_cid else (self.abraham_by_skel.get(skel) if skel else None)
        )
        if log_inv_odt is not None:
            odt_ppm = float(f"{10 ** (-log_inv_odt):.4g}")
            odt_air_M = float(f"{(odt_ppm * 1e-6) / _MOLAR_VOL_25C:.4g}")
            odt_mucus_M = float(f"{odt_air_M / (10 ** log_kam):.4g}")

        wak_imax = self.wakayama_by_cid.get(cid) if cid is not None else None
        arsh_pleas = self.arshamian_by_cid.get(cid) if cid is not None else None

        return dict(
            log_p=round(log_p, 2),
            tpsa=round(tpsa, 1),
            hbd=int(hbd),
            hba=int(hba),
            log_kam=log_kam,
            log_kaw=log_kaw,
            obp_enrichment=obp_enrichment,
            ome_substrate=_ome_substrate_class(smiles),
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
            wakayama_imax=wak_imax,
            arshamian_pleasantness=arsh_pleas,
        )
