// Phase 3: mixtures of two or more odorants — competitive binding, partial
// agonism and receptor antagonism (Singh et al., PNAS 2019,
// doi:10.1073/pnas.1813230116; Reddy et al., eLife 2018, doi:10.7554/eLife.34958).
//
// Components compete for the orthosteric binding site on each receptor. For
// ligands at concentrations C_i = f_i · C with binding potencies K_i (EC50_i
// for agonists, IC50_i for competitive antagonists) and intrinsic efficacies
// e_i ∈ [0, 1] (e_i = 1 for a full agonist, 0 < e_i < 1 for a partial agonist,
// e_i = 0 for a competitive antagonist), receptor activation is
//
//     a(C) = Σ(e_i · C_i / K_i) / (1 + Σ(C_j / K_j))
//
// Factoring C_i = f_i · C gives an exact effective Hill curve:
//
//     a(C) = e_mix · C / (EC50_mix + C)
//     EC50_mix = 1 / Σ(f_j / K_j),   e_mix = Σ(e_i · f_i / K_i) / Σ(f_j / K_j)
//
// Special cases:
//  - Equal-efficacy full agonists (all e_i = 1): e_mix = 1 and EC50_mix is the
//    harmonic mean 1 / Σ(f_i / EC50_i).
//  - Competitive antagonism (e.g. undecanal with e = 0 competing against
//    bourgeonal on OR1D2) or partial-agonist overshadowing (e_2 < e_1):
//    e_mix < 1, genuinely suppressing the receptor's response below what the
//    agonist component(s) would produce alone!

import type { PairRecord } from "../data/types";

import { dataState, evidenceTier } from "./evidence";
import type { ResponseModel, Stimulus } from "./stimulus";
import { evaluateTrigeminalAndTemporal } from "./trigeminal";

export interface MixtureComponent {
  stimulus: Stimulus;
  /** Share of the total concentration, 0–1. */
  fraction: number;
}

export interface ReceptorContribution {
  component: string;
  role: "agonist" | "antagonist";
  fraction: number;
  /** EC50 or IC50 (mol/L) of this component at this receptor, when measured. */
  ec50: number | null;
  /** Intrinsic efficacy e_i ∈ [0, 1] (0 for competitive antagonists). */
  efficacy: number;
  /** Share of the mixture's activating drive supplied by this component (sums to 1 over agonists). */
  share: number;
  /** Share of bound receptor occupancy held by this component (sums to 1 over all binders incl. antagonists). */
  occupancyShare: number;
  qualitative: boolean;
}

export interface MixtureReceptor {
  receptor: string;
  /** Effective EC50 (mol/L) of the mixture at this receptor, 1 / Σ(f_j / K_j). */
  ec50: number | null;
  /** Effective maximal efficacy e_mix ∈ (0, 1] of the mixture at this receptor. */
  efficacy: number;
  /** Effective EC50 (mol/L) of the agonist components alone (excluding antagonists), for suppression calculation. */
  uninhibitedEc50: number | null;
  /** Effective efficacy of the highest-efficacy agonist present at this receptor. */
  maxSingleEfficacy: number;
  /** True when at least one competitive antagonist binds this receptor in the mixture. */
  antagonised: boolean;
  /** True when antagonism or a lower-efficacy partial agonist reduces e_mix by > 5% below maxSingleEfficacy. */
  suppressed: boolean;
  /** True when any contributing component was known only from screening. */
  qualitative: boolean;
  /** Agonist contributors sorted by activating drive share (descending). */
  contributions: ReceptorContribution[];
  /** Competitive antagonist contributors at this receptor, if any. */
  antagonists: ReceptorContribution[];
  /** The most potent single agonist component's EC50, for comparison with the mixture. */
  bestSingleEc50: number | null;
}

/**
 * Concentration standing in for the potency of an agonist known only from
 * screening, so it can still enter the sum. Deliberately weak, and the result
 * is flagged qualitative wherever it was used.
 */
export const QUALITATIVE_EC50 = 1e-3;

interface BinderParams {
  role: "agonist" | "antagonist";
  k: number; // EC50 or IC50 in mol/L
  efficacy: number; // 0–1
  qualitative: boolean;
}

function componentBinder(pair: PairRecord): BinderParams | null {
  if (pair.status === "antagonist") {
    const k =
      pair.log_ic50 !== undefined && pair.log_ic50 !== null
        ? 10 ** pair.log_ic50
        : pair.min_resp_um !== undefined && pair.min_resp_um !== null
          ? pair.min_resp_um * 1e-6
          : QUALITATIVE_EC50;
    const qualitative = pair.log_ic50 === undefined || pair.log_ic50 === null;
    return { role: "antagonist", k, efficacy: 0, qualitative };
  }
  if (pair.status !== "agonist") return null;
  const eff = pair.efficacy ?? 1;
  if (pair.log_ec50 !== undefined && pair.log_ec50 !== null) {
    return { role: "agonist", k: 10 ** pair.log_ec50, efficacy: eff, qualitative: false };
  }
  if (pair.log_ec50_gt !== undefined && pair.log_ec50_gt !== null) {
    return { role: "agonist", k: 10 ** pair.log_ec50_gt, efficacy: eff, qualitative: true };
  }
  if (pair.min_resp_um !== undefined && pair.min_resp_um !== null) {
    return { role: "agonist", k: pair.min_resp_um * 1e-6, efficacy: eff, qualitative: true };
  }
  return { role: "agonist", k: QUALITATIVE_EC50, efficacy: eff, qualitative: true };
}

export function normaliseFractions(components: MixtureComponent[]): MixtureComponent[] {
  const total = components.reduce((s, c) => s + Math.max(0, c.fraction), 0);
  if (total <= 0) return components.map((c) => ({ ...c, fraction: 1 / Math.max(1, components.length) }));
  return components.map((c) => ({ ...c, fraction: Math.max(0, c.fraction) / total }));
}

/**
 * Effective potency, efficacy, contributions and antagonism/suppression of the
 * mixture at every receptor any agonist component activates.
 */
export function combineReceptors(components: MixtureComponent[]): MixtureReceptor[] {
  const parts = normaliseFractions(components);
  const acc = new Map<
    string,
    {
      bindSum: number;
      agBindSum: number;
      actSum: number;
      qual: boolean;
      contribs: ReceptorContribution[];
      antags: ReceptorContribution[];
      best: number | null;
      maxEff: number;
    }
  >();

  for (const { stimulus, fraction } of parts) {
    if (fraction <= 0) continue;
    for (const [receptor, response] of stimulus.responses) {
      const b = componentBinder(response.pair);
      if (!b) continue;
      let a = acc.get(receptor);
      if (!a) {
        a = { bindSum: 0, agBindSum: 0, actSum: 0, qual: false, contribs: [], antags: [], best: null, maxEff: 0 };
        acc.set(receptor, a);
      }
      const occTerm = fraction / b.k;
      const actTerm = b.efficacy * occTerm;
      a.bindSum += occTerm;
      a.qual ||= b.qualitative;
      if (b.role === "agonist") {
        a.agBindSum += occTerm;
        a.actSum += actTerm;
        a.best = a.best === null ? b.k : Math.min(a.best, b.k);
        a.maxEff = Math.max(a.maxEff, b.efficacy);
        a.contribs.push({
          component: stimulus.label,
          role: "agonist",
          fraction,
          ec50: b.qualitative ? null : b.k,
          efficacy: b.efficacy,
          share: actTerm, // normalised below
          occupancyShare: occTerm, // normalised below
          qualitative: b.qualitative,
        });
      } else {
        a.antags.push({
          component: stimulus.label,
          role: "antagonist",
          fraction,
          ec50: b.qualitative ? null : b.k,
          efficacy: 0,
          share: 0,
          occupancyShare: occTerm, // normalised below
          qualitative: b.qualitative,
        });
      }
    }
  }

  const out: MixtureReceptor[] = [];
  for (const [receptor, a] of acc) {
    // Only emit receptors where at least one agonist supplies positive activation drive.
    if (a.actSum <= 0 || a.bindSum <= 0) continue;
    for (const c of a.contribs) {
      c.share = c.share / a.actSum;
      c.occupancyShare = c.occupancyShare / a.bindSum;
    }
    for (const ant of a.antags) {
      ant.occupancyShare = ant.occupancyShare / a.bindSum;
    }
    a.contribs.sort((p, q) => q.share - p.share);
    a.antags.sort((p, q) => q.occupancyShare - p.occupancyShare);
    const effMix = Math.min(1, a.actSum / a.bindSum);
    const antagonised = a.antags.length > 0;
    const suppressed = antagonised || (a.contribs.length > 1 && effMix < a.maxEff - 0.05);
    out.push({
      receptor,
      ec50: 1 / a.bindSum,
      efficacy: effMix,
      uninhibitedEc50: a.agBindSum > 0 ? 1 / a.agBindSum : null,
      maxSingleEfficacy: a.maxEff,
      antagonised,
      suppressed,
      qualitative: a.qual,
      contributions: a.contribs,
      antagonists: a.antags,
      bestSingleEc50: a.best,
    });
  }
  out.sort((p, q) => (p.ec50 ?? Infinity) - (q.ec50 ?? Infinity) || p.receptor.localeCompare(q.receptor));
  return out;
}

/**
 * Fractional reduction (0–1) of a receptor's response at total concentration `conc`
 * caused by competitive antagonists (comparing actual mixture response to the
 * agonist components at the same partial concentrations without antagonists).
 */
export function antagonistSuppression(r: MixtureReceptor, conc: number): number {
  if (!r.antagonised || r.ec50 === null || r.uninhibitedEc50 === null || !(conc > 0)) return 0;
  const agEff = r.contributions.reduce((s, c) => s + c.share * c.efficacy, 0) || 1;
  const uninhibited = agEff * (conc / (r.uninhibitedEc50 + conc));
  const actual = r.efficacy * (conc / (r.ec50 + conc));
  return uninhibited > 0 ? Math.max(0, Math.min(1, 1 - actual / uninhibited)) : 0;
}

export const MIXTURE_ID = "__mixture__";

/** The mixture as a Stimulus, so the whole simulation runs on it unchanged. */
export function mixtureStimulus(components: MixtureComponent[], label = "Mixture"): Stimulus {
  const combined = combineReceptors(components);
  const responses = new Map<string, ResponseModel>();
  const provenance = components.some((c) => c.stimulus.provenance === "predicted") ? "predicted" : "measured";
  for (const r of combined) {
    const pair: PairRecord = {
      receptor: r.receptor,
      status: "agonist",
      quality: r.qualitative ? "primaryScreening" : "ec50",
      provenance,
      n_positive: r.contributions.length,
      n_experiments: r.contributions.length + r.antagonists.length,
      dois: [],
      assays: [],
      log_ec50: r.ec50 !== null ? Math.log10(r.ec50) : undefined,
      efficacy: r.efficacy < 0.9999 ? Number(r.efficacy.toFixed(4)) : undefined,
    };
    responses.set(r.receptor, {
      receptor: r.receptor,
      state: dataState(pair),
      evidence: evidenceTier(pair),
      provenance,
      pair,
    });
  }
  return {
    id: MIXTURE_ID,
    label,
    inchikey: null,
    smiles: null,
    provenance,
    responses,
    variants: [],
    percept: [],
  };
}

export interface DescriptorShare {
  label: string;
  weight: number;
  from: string[];
  /** Which components reported this word, and how much each contributes. */
  parts: { component: string; weight: number }[];
}

/**
 * Descriptor words for a mixture: each component's words weighted by how much
 * of the mixture's total receptor drive it supplies. This is a presentational
 * blend, not a prediction of how the mixture is actually perceived — real
 * mixtures are not the sum of their parts.
 */
export function blendDescriptors(components: MixtureComponent[], weights: Map<string, number>): DescriptorShare[] {
  const acc = new Map<string, DescriptorShare>();
  let total = 0;
  for (const { stimulus } of components) {
    const w = weights.get(stimulus.id) ?? 0;
    if (w <= 0) continue;
    total += w;
    const labels = new Set<string>();
    for (const d of stimulus.percept) {
      const ls =
        "labels" in d
          ? d.labels
          : "descriptors" in d
            ? Object.keys(d.descriptors).slice(0, 6)
            : Object.keys(d.applicability).slice(0, 6).map((k) => k.toLowerCase());
      for (const l of ls) labels.add(l.toLowerCase());
    }
    for (const label of labels) {
      let e = acc.get(label);
      if (!e) {
        e = { label, weight: 0, from: [], parts: [] };
        acc.set(label, e);
      }
      e.weight += w;
      if (!e.from.includes(stimulus.label)) e.from.push(stimulus.label);
      e.parts.push({ component: stimulus.label, weight: w });
    }
  }
  const out = [...acc.values()];
  if (total > 0)
    for (const e of out) {
      e.weight /= total;
      for (const part of e.parts) part.weight /= total;
    }
  out.sort((a, b) => b.weight - a.weight || a.label.localeCompare(b.label));
  return out.slice(0, 12);
}

/** Total receptor drive each component supplies inside the competitive mixture, for weighting. */
export function componentDrive(components: MixtureComponent[], conc: number): Map<string, number> {
  const out = new Map<string, number>();
  for (const c of components) out.set(c.stimulus.id, 0);
  const byLabel = new Map(components.map((c) => [c.stimulus.label, c.stimulus.id]));
  for (const r of combineReceptors(components)) {
    if (r.ec50 === null) continue;
    const act = r.efficacy * (conc / (r.ec50 + conc));
    for (const contrib of r.contributions) {
      const id = byLabel.get(contrib.component);
      if (id) out.set(id, (out.get(id) ?? 0) + act * contrib.share);
    }
  }
  return out;
}

export interface ComponentVolatilityMeta {
  vpPa?: number | null;
  mw?: number | null;
  logKam?: number | null;
  smiles?: string | null;
}

export interface TemporalMixtureSnapshot {
  timeSec: number;
  phaseLabel: string;
  phaseSubtitle: string;
  effectiveTotalConc: number;
  componentShares: {
    id: string;
    label: string;
    headspaceRetention: number;
    neuralHabituation: number;
    perceptualDriveShare: number;
    volatilityNote: "top" | "heart" | "base";
  }[];
  dominantComponent: string | null;
  topDescriptors: DescriptorShare[];
  suppressedReceptorCount: number;
  hypothesisStatus: "computational_hypothesis";
}

/**
 * Dynamic temporal mixture perception across 4 canonical exposure/evaporation epochs:
 *   0 s (Initial Sniff / Top Notes) -> 30 s (Adapted Sniff) -> 5 min (Heart Phase) -> 30 min (Dry-Down / Base Notes).
 * Couples 25 °C vapor-pressure headspace depletion, competitive OR re-equilibration (including release from
 * volatile competitive antagonists), and differential CN I vs. CN V sensory habituation.
 */
export function computeTemporalMixtureTrajectory(opts: {
  components: MixtureComponent[];
  conc: number;
  metaById?: Map<string, ComponentVolatilityMeta>;
}): TemporalMixtureSnapshot[] {
  const { components, conc, metaById } = opts;
  const parts = normaliseFractions(components);
  if (parts.length === 0) return [];

  const compKinetic = parts.map((c) => {
    const meta = metaById?.get(c.stimulus.id);
    const mw = meta?.mw ?? 150;
    // Estimate 25 °C vapor pressure (Pa) from experimental/Mayhew physics or MW fallback
    const vpPa =
      meta?.vpPa != null && meta.vpPa > 0 ? meta.vpPa : Math.max(0.0005, 10 ** (4.8 - 0.026 * mw));
    const volatilityNote: "top" | "heart" | "base" = vpPa >= 80 ? "top" : vpPa >= 2.5 ? "heart" : "base";
    // Blotter/headspace evaporative half-life (s): fast (~240–600 s) for high-VP top notes, hours for low-VP musks/vanilloids
    const evapHalfLifeSec = Math.max(180, Math.min(36000, 1800 / Math.pow(Math.max(0.001, vpPa) / 10, 0.38)));
    const trig = evaluateTrigeminalAndTemporal({
      odorantId: c.stimulus.id,
      smiles: meta?.smiles ?? c.stimulus.smiles,
      concMolar: conc * c.fraction,
      logKam: meta?.logKam ?? null,
      mw,
    });
    const tonicFloor = trig.hasTrigeminal ? 0.55 : 0.28;
    return {
      comp: c,
      vpPa,
      volatilityNote,
      evapHalfLifeSec,
      habHalfLifeSec: trig.temporalDynamics.habituationHalfLifeSec,
      tonicFloor,
    };
  });

  const EPOCHS: { timeSec: number; phaseLabel: string; phaseSubtitle: string; continuousSniffSec: number }[] = [
    { timeSec: 0, phaseLabel: "0 s · Initial sniff", phaseSubtitle: "Peak volatile headspace & unadapted ORs", continuousSniffSec: 0 },
    { timeSec: 30, phaseLabel: "30 s · Continuous exposure", phaseSubtitle: "Rapid CN I OSN adaptation vs. CN V persistence", continuousSniffSec: 30 },
    { timeSec: 300, phaseLabel: "5 min · Heart phase", phaseSubtitle: "High-VP top notes deplete; competitive balance shifts", continuousSniffSec: 15 },
    { timeSec: 1800, phaseLabel: "30 min · Dry-down", phaseSubtitle: "Low-volatility base notes & slow-offrate ligands dominate", continuousSniffSec: 10 },
  ];

  return EPOCHS.map((ep) => {
    const evolvedRaw = compKinetic.map((ck) => {
      const retention = ep.timeSec === 0 ? 1 : Math.pow(0.5, ep.timeSec / ck.evapHalfLifeSec);
      const habituation =
        ep.continuousSniffSec === 0
          ? 1
          : ck.tonicFloor + (1 - ck.tonicFloor) * Math.pow(0.5, ep.continuousSniffSec / ck.habHalfLifeSec);
      return {
        ...ck,
        retention,
        habituation,
        remConcFrac: ck.comp.fraction * retention,
      };
    });

    const sumRem = evolvedRaw.reduce((s, x) => s + x.remConcFrac, 0);
    const effectiveTotalConc = conc * sumRem;
    const evolvedComponents: MixtureComponent[] = evolvedRaw.map((x) => ({
      stimulus: x.comp.stimulus,
      fraction: sumRem > 0 ? x.remConcFrac / sumRem : 0,
    }));

    const recCombined = combineReceptors(evolvedComponents);
    const rawDrives = componentDrive(evolvedComponents, Math.max(1e-12, effectiveTotalConc));
    const weightedDrives = new Map<string, number>();
    let driveSum = 0;
    for (const x of evolvedRaw) {
      // Combine competitive OR drive (or fallback remaining fraction when unprofiled) with neural habituation
      const baseDrive = rawDrives.get(x.comp.stimulus.id) ?? 0;
      const d = (baseDrive > 0 ? baseDrive : x.remConcFrac) * x.habituation;
      weightedDrives.set(x.comp.stimulus.id, d);
      driveSum += d;
    }

    const componentShares = evolvedRaw
      .map((x) => ({
        id: x.comp.stimulus.id,
        label: x.comp.stimulus.label,
        headspaceRetention: Number(x.retention.toFixed(3)),
        neuralHabituation: Number(x.habituation.toFixed(3)),
        perceptualDriveShare: driveSum > 0 ? Number(((weightedDrives.get(x.comp.stimulus.id) ?? 0) / driveSum).toFixed(3)) : 0,
        volatilityNote: x.volatilityNote,
      }))
      .sort((a, b) => b.perceptualDriveShare - a.perceptualDriveShare);

    const topDescriptors = blendDescriptors(evolvedComponents, weightedDrives).slice(0, 5);
    const suppressedReceptorCount = recCombined.filter((r) => antagonistSuppression(r, Math.max(1e-12, effectiveTotalConc)) >= 0.1).length;

    return {
      timeSec: ep.timeSec,
      phaseLabel: ep.phaseLabel,
      phaseSubtitle: ep.phaseSubtitle,
      effectiveTotalConc,
      componentShares,
      dominantComponent: componentShares[0]?.label ?? null,
      topDescriptors,
      suppressedReceptorCount,
      hypothesisStatus: "computational_hypothesis",
    };
  });
}
