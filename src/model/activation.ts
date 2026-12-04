// Receptor activation from measured (or explicitly ML-imputed) receptor–odorant data.
//
// Two biological contexts (`ReceptorContext`):
//  1. `"in_vitro"` (default for raw assay lookups):
//     - With EC50:          a = e · Cⁿ / (EC50ⁿ + Cⁿ)
//     - Antagonist:         a = 0 alone (carries IC50 into mixture competition)
//     - Screening agonist:  step at `min_resp_um` (`QUALITATIVE_LEVEL = 0.5`)
//     - Censored (> x):     step at `x` (`CENSORED_LEVEL = 0.25`)
//
//  2. `"in_vivo"` (physiological nasal OSN cilia context; Oka, Katada & Touhara,
//     Neuron 2006, doi:10.1016/j.neuron.2006.10.019; Burton et al., eLife 2022,
//     doi:10.7554/elife.80470):
//     - Native OSN cilia + glomerular convergence (~5,000–10,000 OSNs/OR) +
//       absence of 24-h multiwell headspace evaporation yield ~10–30× higher
//       sensitivity than heterologous Hana3A/HEK293T luciferase assays
//       (`IN_VIVO_CILIARY_GAIN = 15`, Δlog10 EC50 ≈ −1.18; schematic).
//     - Screening-only agonists follow a smooth mass-action Hill(n=1) curve
//       rather than an unphysical discontinuous step jump at `min_resp_um`.

import type { PairRecord } from "../data/types";

/** Activation shown for agonists known only from screening (qualitative). */
export const QUALITATIVE_LEVEL = 0.5;
/** Activation shown when the EC50 lies above the highest tested concentration. */
export const CENSORED_LEVEL = 0.25;
/** Physiological sensitivity gain of native OSN cilia vs heterologous cell assays (Oka et al. 2006; Burton et al. 2022). */
export const IN_VIVO_CILIARY_GAIN = 15;

export type ReceptorContext = "in_vitro" | "in_vivo";
export type ActivationKind = "quantitative" | "qualitative" | "none";

export interface PairActivation {
  a: number;
  kind: ActivationKind;
  /** EC50 in mol/L (assay EC50 in `in_vitro`, effective ciliary EC50 in `in_vivo`). */
  ec50?: number;
  /** Hill cooperativity coefficient when fitted from raw dose–response curves. */
  hillN?: number;
  /** Relative maximal efficacy (0–1) when measured or computed in a mixture. */
  efficacy?: number;
  /** Inhibitory IC50 in mol/L for competitive antagonists. */
  ic50?: number;
  /** Concentration (mol/L) from which a qualitative response is shown. */
  threshold?: number;
}

export function hill(conc: number, ec50: number, n = 1, efficacy = 1): number {
  if (!(conc > 0) || !(ec50 > 0) || !(efficacy > 0)) return 0;
  const ratio = Math.pow(conc / ec50, n);
  if (!Number.isFinite(ratio)) return efficacy;
  return efficacy * (ratio / (1 + ratio));
}

export function pairActivation(pair: PairRecord, conc: number, context: ReceptorContext = "in_vitro"): PairActivation {
  const gain = context === "in_vivo" ? IN_VIVO_CILIARY_GAIN : 1;

  if (pair.status === "antagonist") {
    const ic50 = pair.log_ic50 !== undefined && pair.log_ic50 !== null ? Math.pow(10, pair.log_ic50) / gain : undefined;
    return { a: 0, kind: "none", ic50, efficacy: 0 };
  }
  if (pair.status !== "agonist") return { a: 0, kind: "none" };
  if (pair.log_ec50 !== undefined && pair.log_ec50 !== null) {
    const ec50 = Math.pow(10, pair.log_ec50) / gain;
    const n = pair.hill_n ?? 1;
    const eff = pair.efficacy ?? 1;
    return {
      a: hill(conc, ec50, n, eff),
      kind: "quantitative",
      ec50,
      hillN: pair.hill_n,
      efficacy: pair.efficacy,
    };
  }
  if (pair.log_ec50_gt !== undefined && pair.log_ec50_gt !== null) {
    const threshold = Math.pow(10, pair.log_ec50_gt);
    if (context === "in_vivo") {
      const kEff = threshold / gain;
      return { a: hill(conc, kEff, 1, CENSORED_LEVEL * 1.4), kind: "qualitative", threshold };
    }
    return { a: conc >= threshold ? CENSORED_LEVEL : 0, kind: "qualitative", threshold };
  }
  if (pair.min_resp_um !== undefined && pair.min_resp_um !== null) {
    const threshold = pair.min_resp_um * 1e-6;
    if (context === "in_vivo") {
      // Smooth mass-action occupancy anchored to screening concentration shifted by ciliary gain
      const kEff = threshold / gain;
      return { a: hill(conc, kEff, 1, 0.65), kind: "qualitative", threshold };
    }
    return { a: conc >= threshold ? QUALITATIVE_LEVEL : 0, kind: "qualitative", threshold };
  }
  return { a: QUALITATIVE_LEVEL, kind: "qualitative" };
}

/** Activation of an allele measured in one paper (genotype cases). */
export function alleleActivation(
  status: string,
  logEc50: number | null,
  conc: number,
  context: ReceptorContext = "in_vitro",
): number {
  if (status !== "agonist" || logEc50 === null) return 0;
  const gain = context === "in_vivo" ? IN_VIVO_CILIARY_GAIN : 1;
  return hill(conc, Math.pow(10, logEc50) / gain);
}

export function formatConc(molar: number): string {
  const units: [number, string][] = [[1, "M"], [1e-3, "mM"], [1e-6, "µM"], [1e-9, "nM"]];
  for (const [f, u] of units) {
    if (molar >= f * 0.9999) {
      const v = molar / f;
      return `${v >= 100 ? v.toFixed(0) : v >= 10 ? v.toFixed(v % 1 ? 1 : 0) : v.toPrecision(2).replace(/\.0$/, "")} ${u}`;
    }
  }
  return `${(molar / 1e-9).toPrecision(2)} nM`;
}
