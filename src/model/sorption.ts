// Stage 0: nasal airflow and air–mucus sorption in the olfactory cleft.
//
// Inhaled volatile molecules partition from air into the aqueous mucus lining
// the nasal cavity with dimensionless molar partition coefficient
//
//     K_am = C_air / C_mucus = 10^(log_kam)
//
// Before reaching the dorsal olfactory cleft (~15% of total nasal airflow),
// highly water/mucus-soluble molecules (very negative log_kam, e.g. vanillin or
// short-chain acids) lose a fraction of their gas-phase concentration to the
// wet respiratory mucosa upstream — the classic "chromatographic" sorption
// effect (Mozell 1966; Hahn, Scherer & Mozell 1994; Scott et al., J Neurosci
// 2014, doi:10.1523/jneurosci.3736-13.2014). Vigorous sniffing raises nasal
// airflow Q, reducing upstream wall loss and increasing delivery of strongly
// sorbed odorants to the olfactory epithelium, while weakly sorbed hydrophobic
// odorants show little dependence on flow rate.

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

export interface SorptionState {
  regime: SniffRegime;
  flowMlPerS: number;
  /** Dimensionless C_air / C_mucus = 10^log_kam. */
  kam: number;
  /** Equilibrium enrichment in mucus vs air, 1 / K_am. */
  mucusEnrichment: number;
  /** Fraction (0–1) of inhaled gas-phase molecules surviving upstream turbinate sorption to reach the cleft. */
  cleftRetention: number;
  /** Mucus concentration (mol/L) in the olfactory cleft. */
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
 * scrubbed by the upstream respiratory mucosa (schematic mass-transfer scaling
 * following Hahn, Scherer & Mozell 1994 and Scott et al. 2014).
 *
 * Asymptotics:
 *  - Hydrophobic / low-solubility odorants (log_kam >= -2.2): Da -> 0, retention -> 1.
 *  - High-airflow sniff (Q -> inf): Da -> 0, retention -> 1 (sniffing rescues sorbed odorants).
 *  - Strongly sorbed hydrophilic odorants at low flow: retention drops smoothly toward 0.08–0.4.
 */
export function cleftRetention(logKam: number, regime: SniffRegime = "rest"): number {
  const q = NASAL_FLOW_ML_S[regime];
  const solubilityExcess = Math.max(0, -2.2 - logKam);
  // Damköhler-like wall-uptake number inversely proportional to nasal flow rate Q.
  const da = (52 / q) * Math.pow(solubilityExcess, 1.35);
  return Math.max(0.05, Math.min(1, Math.exp(-da)));
}

/** Saturated gas-phase concentration in ppmv at 1 atm from vapor pressure (Pa). */
export function saturatedHeadspacePpm(vpPa: number | null | undefined): number | null {
  if (vpPa === null || vpPa === undefined || !(vpPa > 0)) return null;
  return Math.min(1e6, (vpPa / ATM_PA) * 1e6);
}

/** Forward transport: inhaled gas-phase ppmv -> olfactory mucus molarity (mol/L). */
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
  const retention = cleftRetention(physics.log_kam, regime);
  const mucusConcM = (retention * airConcM) / kam;
  return {
    regime,
    flowMlPerS: NASAL_FLOW_ML_S[regime],
    kam,
    mucusEnrichment: 1 / kam,
    cleftRetention: retention,
    mucusConcM,
    airConcM,
    airPpm,
    maxHeadspacePpm: maxPpm,
    exceedsVaporSaturation: exceeds,
    odtRatio: physics.odt_ppm ? airPpm / physics.odt_ppm : null,
    kamProvenance: physics.kam_provenance,
  };
}

/** Inverse transport: given a target mucus/assay concentration (mol/L), compute the implied inhaled air ppmv. */
export function airFromMucusMolar(
  mucusConcM: number,
  physics: OdorantPhysics | null | undefined,
  regime: SniffRegime = "rest",
): SorptionState | null {
  if (!physics || !(mucusConcM >= 0)) return null;
  const kam = Math.pow(10, physics.log_kam);
  const retention = cleftRetention(physics.log_kam, regime);
  const airConcM = (mucusConcM * kam) / Math.max(1e-6, retention);
  const airPpm = (airConcM * GAS_MOLAR_VOLUME_L) * 1e6;
  const maxPpm = saturatedHeadspacePpm(physics.vp_pa);
  return {
    regime,
    flowMlPerS: NASAL_FLOW_ML_S[regime],
    kam,
    mucusEnrichment: 1 / kam,
    cleftRetention: retention,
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
