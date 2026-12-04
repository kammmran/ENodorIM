// Stage 0: nasal airflow, OBP2A/mucus two-phase partitioning, and mucosal
// enzymatic (OME) biotransformation in the olfactory cleft.
//
// 1. Two-phase air–mucus partitioning & OBP2A carrier solubilization:
//    Inhaled volatiles partition from air into olfactory cleft mucus with
//        K_am = C_air / C_mucus = 10^(log_kam)
//    Unlike pure water, human olfactory mucus contains mucin glycoproteins,
//    lipids, and lipocalin OBP2A (Briand et al. 2002, doi:10.1021/bi015916c;
//    Yoshikawa et al. 2018, doi:10.1038/s41598-018-35102-2; Ijichi et al. 2023,
//    doi:10.1038/s41598-023-27937-1), enriching hydrophobic musks, terpenes, and
//    steroids by 10^2–10^4× above pure aqueous Henry's law so micromolar mucosal
//    levels are achieved well below gas-phase vapor saturation.
//
// 2. Upstream chromatographic sorption (Mozell 1966; Scott et al. 2014,
//    doi:10.1523/jneurosci.3736-13.2014):
//    Strongly hydrophilic odorants (very negative log_kam) lose gas-phase
//    concentration to wet turbinate walls at restful flow (150 mL/s), whereas
//    vigorous sniffing (480 mL/s) rescues olfactory cleft delivery.
//
// 3. Mucosal odorant-metabolizing enzymes (OMEs: ALDH, CES, UGT2A1, CYP1A2;
//    doi:10.1371/journal.pone.0249029, doi:10.1038/s41598-017-10862-5):
//    Reactive aldehydes, esters, and phenols undergo partial enzymatic clearance
//    in the mucus layer before/during receptor engagement.

import type { OdorantPhysics, Provenance } from "../data/types";

export type SniffRegime = "rest" | "sniff";

/** Ideal gas molar volume at 25 °C, 1 atm (L/mol), converting ppmv <-> mol/L in air. */
export const GAS_MOLAR_VOLUME_L = 24.465;
export const ATM_PA = 101_325;

/** Typical unilateral human nasal airflow (mL/s): restful breathing vs active sniff. */
export const NASAL_FLOW_ML_S: Record<SniffRegime, number> = {
  rest: 150,
  sniff: 480,
};

/** First-pass mucosal survival (1 - clearance) against OME biotransformation (schematic). */
const OME_SURVIVAL: Record<"aldehyde" | "ester" | "phenol", Record<SniffRegime, number>> = {
  aldehyde: { rest: 0.78, sniff: 0.88 },
  ester: { rest: 0.8, sniff: 0.9 },
  phenol: { rest: 0.84, sniff: 0.92 },
};

export interface SorptionState {
  regime: SniffRegime;
  flowMlPerS: number;
  /** Dimensionless C_air / C_mucus = 10^log_kam. */
  kam: number;
  /** Equilibrium enrichment in mucus vs air, 1 / K_am. */
  mucusEnrichment: number;
  /** Lipophilic enrichment in mucus + OBP2A relative to pure water (>= 1). */
  obpEnrichment: number;
  /** Fraction (0–1) surviving upstream turbinate sorption to reach the cleft. */
  cleftRetention: number;
  /** Fraction (0–1) surviving mucosal OME enzymatic clearance (1 if non-substrate). */
  omeSurvival: number;
  /** Substrate class cleared by mucosal OMEs (ALDH/CES/UGT2A1/CYP), if any. */
  omeSubstrate: "aldehyde" | "ester" | "phenol" | null;
  /** Mucus concentration (mol/L) at the olfactory cilia. */
  mucusConcM: number;
  /** Implied or specified inhaled gas-phase concentration (mol/L in air). */
  airConcM: number;
  /** Implied or specified inhaled gas-phase concentration (ppmv). */
  airPpm: number;
  /** Saturated headspace concentration (ppmv) from vapor pressure, when known. */
  maxHeadspacePpm: number | null;
  /** True when the requested mucus concentration exceeds what saturated air at 25 °C can supply. */
  exceedsVaporSaturation: boolean;
  /** Ratio of airPpm to measured human gas-phase Odor Detection Threshold (Abraham et al. 2012), when known. */
  odtRatio: number | null;
  kamProvenance: Provenance;
}

/**
 * Fraction of inhaled odorant reaching the olfactory cleft without being
 * scrubbed by the upstream respiratory mucosa (Hahn, Scherer & Mozell 1994;
 * Scott et al. 2014). Uses pure aqueous/polar wall uptake (`log_kaw` when
 * available, else `log_kam`), because anterior respiratory mucosa lacks high
 * olfactory-cleft OBP2A concentration.
 */
export function cleftRetention(logKam: number, regime: SniffRegime = "rest", logKaw?: number | null): number {
  const q = NASAL_FLOW_ML_S[regime];
  const wallPartition = logKaw !== undefined && logKaw !== null ? logKaw : logKam;
  const solubilityExcess = Math.max(0, -2.2 - wallPartition);
  const da = (52 / q) * Math.pow(solubilityExcess, 1.35);
  return Math.max(0.05, Math.min(1, Math.exp(-da)));
}

export function omeSurvivalFraction(
  substrate: "aldehyde" | "ester" | "phenol" | null | undefined,
  regime: SniffRegime = "rest",
): number {
  if (!substrate) return 1;
  return OME_SURVIVAL[substrate]?.[regime] ?? 1;
}

/** Saturated gas-phase concentration in ppmv at 1 atm from vapor pressure (Pa). */
export function saturatedHeadspacePpm(vpPa: number | null | undefined): number | null {
  if (vpPa === null || vpPa === undefined || !(vpPa > 0)) return null;
  return Math.min(1e6, (vpPa / ATM_PA) * 1e6);
}

/** Forward transport: inhaled gas-phase ppmv -> perireceptor olfactory mucus molarity (mol/L). */
export function mucusFromAirPpm(
  airPpmInput: number,
  physics: OdorantPhysics,
  regime: SniffRegime = "rest",
): SorptionState {
  const maxPpm = saturatedHeadspacePpm(physics.vp_pa);
  const exceeds = maxPpm !== null && airPpmInput > maxPpm;
  const airPpm = Math.max(0, exceeds && maxPpm !== null ? maxPpm : airPpmInput);
  const airConcM = (airPpm * 1e-6) / GAS_MOLAR_VOLUME_L;
  const kam = Math.pow(10, physics.log_kam);
  const retention = cleftRetention(physics.log_kam, regime, physics.log_kaw);
  const ome = omeSurvivalFraction(physics.ome_substrate, regime);
  const mucusConcM = (retention * ome * airConcM) / kam;
  return {
    regime,
    flowMlPerS: NASAL_FLOW_ML_S[regime],
    kam,
    mucusEnrichment: 1 / kam,
    obpEnrichment: physics.obp_enrichment ?? 1,
    cleftRetention: retention,
    omeSurvival: ome,
    omeSubstrate: physics.ome_substrate ?? null,
    mucusConcM,
    airConcM,
    airPpm,
    maxHeadspacePpm: maxPpm,
    exceedsVaporSaturation: exceeds,
    odtRatio: physics.odt_ppm ? airPpm / physics.odt_ppm : null,
    kamProvenance: physics.kam_provenance,
  };
}

/** Inverse transport: given a target mucus/assay concentration (mol/L), compute implied inhaled air ppmv. */
export function airFromMucusMolar(
  mucusConcM: number,
  physics: OdorantPhysics | null | undefined,
  regime: SniffRegime = "rest",
): SorptionState | null {
  if (!physics || !(mucusConcM >= 0)) return null;
  const kam = Math.pow(10, physics.log_kam);
  const retention = cleftRetention(physics.log_kam, regime, physics.log_kaw);
  const ome = omeSurvivalFraction(physics.ome_substrate, regime);
  const airConcM = (mucusConcM * kam) / Math.max(1e-6, retention * ome);
  const airPpm = airConcM * GAS_MOLAR_VOLUME_L * 1e6;
  const maxPpm = saturatedHeadspacePpm(physics.vp_pa);
  return {
    regime,
    flowMlPerS: NASAL_FLOW_ML_S[regime],
    kam,
    mucusEnrichment: 1 / kam,
    obpEnrichment: physics.obp_enrichment ?? 1,
    cleftRetention: retention,
    omeSurvival: ome,
    omeSubstrate: physics.ome_substrate ?? null,
    mucusConcM,
    airConcM,
    airPpm,
    maxHeadspacePpm: maxPpm,
    exceedsVaporSaturation: maxPpm !== null && airPpm > maxPpm,
    odtRatio: physics.odt_ppm ? airPpm / physics.odt_ppm : null,
    kamProvenance: physics.kam_provenance,
  };
}

export function formatPpm(ppm: number): string {
  if (!(ppm > 0)) return "0 ppm";
  if (ppm >= 100) return `${ppm.toFixed(0)} ppm`;
  if (ppm >= 1) return `${ppm.toPrecision(2)} ppm`;
  if (ppm >= 1e-3) return `${(ppm * 1e3).toPrecision(2)} ppb`;
  return `${(ppm * 1e6).toPrecision(2)} ppt`;
}
