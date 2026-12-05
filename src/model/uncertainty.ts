// Pure TypeScript uncertainty quantification, isotonic probability calibration,
// finite-sample split conformal prediction sets, applicability domain (AD / OOD),
// quantitative human psychophysical perception intervals, and confidence decomposition. Zero React imports.

import { bitSet } from "./learned";

export type DomainStatus = "in_domain" | "borderline" | "out_of_domain";
export type ConfidenceTier = "high" | "moderate" | "low";

export interface CalibrationSpec {
  method: string;
  knots_x: number[];
  knots_y: number[];
  n_calibration: number;
  alpha_90: number;
  q_hat_90: number;
  prob_threshold_90: number;
  prob_threshold_80: number;
  empirical_coverage_90: number;
  mean_conformal_set_size_90: number;
  median_conformal_set_size_90?: number;
  iqr_conformal_set_size_90?: [number, number];
  p90_conformal_set_size_90?: number;
  compact_set_le5_share?: number;
  class_conditional_coverage?: {
    descriptor: string;
    n_heldout_positives: number;
    scaffold_auroc: number;
    set_coverage_90: number;
    class_in_set_recall_90: number;
    mean_set_size: number;
  }[];
  scaffold_family_breakdown?: {
    family: string;
    label: string;
    n_molecules: number;
    n_unique_scaffolds: number;
    scaffold_auroc: number | null;
    top3_hit_rate: number;
    conformal_90_coverage: number;
    mean_set_size: number;
  }[];
  raw_ece: number;
  calibrated_ece: number;
  raw_brier: number;
  calibrated_brier: number;
  reliability_raw: { bin_mid: number; count: number; mean_pred: number; empirical_rate: number }[];
  reliability_calibrated: { bin_mid: number; count: number; mean_pred: number; empirical_rate: number }[];
}

export interface HumanPerceptionHeadSpec {
  intercept: number;
  phys_weights: number[];
  receptor_weights: number[];
  descriptor_weights: number[];
  bit_weights: number[];
  q_hat_90: number;
  cv: {
    n_molecules: number;
    pearson_r: number;
    spearman_rho: number;
    p_two_sided: number;
    mae: number;
    rmse: number;
    q_hat_90: number;
    conformal_90_coverage: number;
  };
}

export interface HumanPerceptionModelSpec {
  method: string;
  trained_on: string;
  phys_features: string[];
  receptor_names: string[];
  descriptor_names: string[];
  bit_indices: number[];
  targets: {
    pleasantness: HumanPerceptionHeadSpec;
    pleasantness_sd: HumanPerceptionHeadSpec;
    intensity: HumanPerceptionHeadSpec;
    intensity_sd: HumanPerceptionHeadSpec;
  };
}

export interface HumanPerceptionPrediction {
  pleasantness: number;
  pleasantnessCi90: [number, number];
  pleasantnessPopulationSd: number;
  intensity: number;
  intensityCi90: [number, number];
  intensityPopulationSd: number;
  valenceLabel: "pleasant" | "neutral-balanced" | "unpleasant / aversive";
  intensityLabel: "strong / potent" | "moderate" | "faint / subtle";
}

export interface ApplicabilityDomainSpec {
  in_domain_s1: number;
  borderline_s1: number;
  receptor_in_domain_s1: number;
  receptor_borderline_s1: number;
  max_odorous_mw: number;
  max_odorous_tpsa: number;
  quantiles_s1: Record<string, number>;
  strata: {
    regime: DomainStatus;
    n_molecules: number;
    mean_max_tanimoto: number;
    top3_hit_rate: number;
    conformal_90_coverage: number;
  }[];
}

export interface ReceptorPerceptionAssoc {
  receptor: string;
  descriptor: string;
  a_ag_desc: number;
  b_ag_nodesc: number;
  c_inact_desc: number;
  d_inact_nodesc: number;
  n_tested_labeled: number;
  odds_ratio: number;
  ci_95: [number, number];
  p_fisher_two_sided: number;
  fdr_q: number;
  evidence_tier: "causal_human_genetics" | "correlational_enrichment";
  causal_doi?: string;
  causal_note?: string;
  supporting_molecules: string[];
}

export interface DomainAssessment {
  status: DomainStatus;
  maxSimilarity: number;
  meanTop5Similarity: number;
  odorousLikelihood: "odorous" | "low_volatility_warning";
  warnings: string[];
  summary: string;
}

export interface CalibratedDescriptor {
  label: string;
  rawScore: number;
  calibratedProb: number;
  ci90: [number, number];
  inConformalSet90: boolean;
  inConformalSet80: boolean;
  confidenceTier: ConfidenceTier;
  decomposition: {
    sensory: number;   // 0–1 share of support from direct sensory/atlas measurements
    receptor: number;  // 0–1 share from activated associated human ORs
    similarity: number;// 0–1 share from chemical structure k-NN
  };
  linkedReceptors: { receptor: string; causal: boolean; oddsRatio: number }[];
  explanation: string;
}

/** Monotone piecewise-linear interpolation over the fitted isotonic calibration curve. */
export function calibrateProbability(rawScore: number, cal: CalibrationSpec | null | undefined): number {
  const x = Math.max(0, Math.min(1, rawScore));
  if (!cal || cal.knots_x.length < 2) return x;
  const xs = cal.knots_x;
  const ys = cal.knots_y;
  if (x <= xs[0]) return ys[0];
  const last = xs.length - 1;
  if (x >= xs[last]) return ys[last];
  let lo = 0;
  let hi = last;
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if (xs[mid] <= x) lo = mid;
    else hi = mid;
  }
  const span = xs[hi] - xs[lo];
  const t = span > 0 ? (x - xs[lo]) / span : 0;
  return Math.max(0.002, Math.min(0.995, ys[lo] + t * (ys[hi] - ys[lo])));
}

/** Approximate heavy molecular weight & polar surface check directly from SMILES when physics is absent. */
export function estimateSmilesVolatilityFlags(smiles: string): { approxMw: number; polarHeavy: number } {
  const clean = smiles.replace(/\[[^\]]+\]/g, "C");
  const counts: Record<string, number> = { C: 0, N: 0, O: 0, S: 0, F: 0, Cl: 0, Br: 0, I: 0, P: 0 };
  const tokens = clean.match(/Cl|Br|[CNOSFBIPcnosp]/g) ?? [];
  for (const tok of tokens) {
    const up = tok.length === 1 ? tok.toUpperCase() : tok;
    counts[up] = (counts[up] ?? 0) + 1;
  }
  const approxMw =
    counts.C * 13.2 +
    counts.N * 14.0 +
    counts.O * 16.0 +
    counts.S * 32.1 +
    counts.F * 19.0 +
    counts.Cl * 35.5 +
    counts.Br * 79.9 +
    counts.I * 126.9 +
    counts.P * 31.0;
  const polarHeavy = counts.O + counts.N;
  return { approxMw, polarHeavy };
}

/** Applicability Domain & Out-of-Distribution (OOD) detector. */
export function assessApplicabilityDomain(opts: {
  neighborSimilarities: number[];
  smiles?: string | null;
  mw?: number | null;
  tpsa?: number | null;
  transportProb?: number | null;
  spec?: ApplicabilityDomainSpec | null;
  isMeasuredCatalog?: boolean;
}): DomainAssessment {
  const {
    neighborSimilarities,
    smiles,
    mw,
    tpsa,
    transportProb,
    spec,
    isMeasuredCatalog = false,
  } = opts;
  const inCut = spec?.in_domain_s1 ?? 0.42;
  const borderCut = spec?.borderline_s1 ?? 0.26;
  const maxMw = spec?.max_odorous_mw ?? 330;
  const maxTpsa = spec?.max_odorous_tpsa ?? 130;

  const s1 = isMeasuredCatalog ? 1.0 : (neighborSimilarities[0] ?? 0);
  const top5 = neighborSimilarities.slice(0, 5);
  const s5 = isMeasuredCatalog
    ? 1.0
    : top5.length > 0
      ? top5.reduce((a, b) => a + b, 0) / top5.length
      : 0;

  const warnings: string[] = [];
  let odorousLikelihood: "odorous" | "low_volatility_warning" = "odorous";

  const est = smiles ? estimateSmilesVolatilityFlags(smiles) : null;
  const effMw = mw ?? est?.approxMw ?? 0;
  const effTpsa = tpsa ?? (est ? est.polarHeavy * 20.2 : 0);

  if ((transportProb != null && transportProb < 0.15) || effMw > maxMw || effTpsa > maxTpsa) {
    odorousLikelihood = "low_volatility_warning";
    if (effMw > maxMw) {
      warnings.push(
        `Molecular weight (~${Math.round(effMw)} Da) exceeds the ~${Math.round(maxMw)} Da volatility boundary for human olfaction (Mayhew et al. 2022) — likely faint or odorless at 25 °C.`,
      );
    } else if (effTpsa > maxTpsa) {
      warnings.push(
        `High polarity (TPSA ~${Math.round(effTpsa)} Å²) limits gas-phase volatility — likely very high odor threshold or odorless.`,
      );
    } else if (transportProb != null) {
      warnings.push(`Low predicted nasal-transport odor probability (${Math.round(transportProb * 100)}%, Mayhew et al. 2022).`);
    }
  }

  let status: DomainStatus;
  if (isMeasuredCatalog || s1 >= inCut) {
    status = "in_domain";
  } else if (s1 >= borderCut) {
    status = "borderline";
    warnings.push(
      `Moderate structural extrapolation (nearest measured neighbour Tanimoto = ${s1.toFixed(2)} < ${inCut.toFixed(2)}); conformal prediction set widens accordingly.`,
    );
  } else {
    status = "out_of_domain";
    warnings.push(
      `Out-of-distribution scaffold (nearest measured neighbour Tanimoto = ${s1.toFixed(2)} < ${borderCut.toFixed(2)}): treat predicted descriptors as low-confidence hypotheses.`,
    );
  }

  const summary =
    status === "in_domain"
      ? isMeasuredCatalog
        ? "Direct experimental characterization in catalog"
        : `In applicability domain (max Tanimoto ${s1.toFixed(2)})`
      : status === "borderline"
        ? `Borderline domain (max Tanimoto ${s1.toFixed(2)})`
        : `Out-of-distribution chemical scaffold (max Tanimoto ${s1.toFixed(2)})`;

  return { status, maxSimilarity: s1, meanTop5Similarity: s5, odorousLikelihood, warnings, summary };
}

/**
 * Calibrate odor descriptors, compute finite-sample 90% split-conformal set membership,
 * and decompose confidence into sensory, receptor-mechanistic, and chemical-similarity evidence.
 */
export function buildCalibratedOdorProfile(opts: {
  rawDescriptors: { label: string; weight: number }[];
  exactSensoryLabels?: string[];
  exactAtlasCount?: number;
  hasHumanPanel?: boolean;
  activeReceptors: string[];
  associations: ReceptorPerceptionAssoc[];
  calibration?: CalibrationSpec | null;
  domain: DomainAssessment;
}): CalibratedDescriptor[] {
  const {
    rawDescriptors,
    exactSensoryLabels = [],
    exactAtlasCount = 0,
    hasHumanPanel = false,
    activeReceptors,
    associations,
    calibration,
    domain,
  } = opts;

  const exactSet = new Set(exactSensoryLabels.map((s) => s.toLowerCase()));
  const activeSet = new Set(activeReceptors);
  const p90 = calibration?.prob_threshold_90 ?? 0.22;
  const p80 = calibration?.prob_threshold_80 ?? 0.31;

  // Union of exact sensory labels and similarity-predicted labels
  const mergedLabels = new Map<string, number>();
  for (const d of rawDescriptors) mergedLabels.set(d.label.toLowerCase(), d.weight);
  for (const lbl of exactSet) {
    if (!mergedLabels.has(lbl)) mergedLabels.set(lbl, 0.45);
  }

  const out: CalibratedDescriptor[] = [];
  for (const [label, rawWeight] of mergedLabels.entries()) {
    const isExact = exactSet.has(label);
    const linked = associations
      .filter((a) => activeSet.has(a.receptor) && (a.descriptor === label || label.includes(a.descriptor) || a.descriptor.includes(label)))
      .map((a) => ({
        receptor: a.receptor,
        causal: a.evidence_tier === "causal_human_genetics",
        oddsRatio: a.odds_ratio,
      }));

    let calProb = calibrateProbability(rawWeight, calibration);

    // Bayesian-style log-odds fusion when independent experimental sensory or receptor evidence exists
    if (isExact) {
      const atlasBoost = Math.min(0.97, 0.72 + 0.06 * Math.max(1, exactAtlasCount) + (hasHumanPanel ? 0.08 : 0));
      calProb = Math.max(calProb, atlasBoost);
    }
    if (linked.length > 0) {
      const hasCausal = linked.some((l) => l.causal);
      const boost = hasCausal ? 0.14 : Math.min(0.10, 0.04 * linked.length);
      calProb = Math.min(0.98, calProb + boost * (1 - calProb));
    }
    if (!isExact && domain.status === "out_of_domain") {
      calProb *= 0.65;
    } else if (!isExact && domain.status === "borderline") {
      calProb *= 0.86;
    }
    if (domain.odorousLikelihood === "low_volatility_warning" && !isExact) {
      calProb *= 0.5;
    }

    // Effective sample size uncertainty band (90% interval width widens under OOD)
    const nEff = isExact ? 28 + exactAtlasCount * 10 : Math.max(4, Math.round(25 * Math.max(0.15, domain.meanTop5Similarity)));
    const se = Math.sqrt((calProb * (1 - calProb)) / nEff);
    const halfWidth = 1.645 * se;
    const ci90: [number, number] = [
      Number(Math.max(0, calProb - halfWidth).toFixed(2)),
      Number(Math.min(1, calProb + halfWidth).toFixed(2)),
    ];

    const inConformalSet90 = isExact || calProb >= p90;
    const inConformalSet80 = isExact || calProb >= p80;

    // Decompose confidence source shares (summing to 1.0)
    const wSens = isExact ? (hasHumanPanel ? 1.4 : 1.0) : 0;
    const wRec = linked.length > 0 ? (linked.some((l) => l.causal) ? 0.85 : 0.45) : 0;
    const wSim = Math.max(0.15, rawWeight);
    const wTot = wSens + wRec + wSim;
    const decomposition = {
      sensory: Number((wSens / wTot).toFixed(2)),
      receptor: Number((wRec / wTot).toFixed(2)),
      similarity: Number((1 - Number((wSens / wTot).toFixed(2)) - Number((wRec / wTot).toFixed(2))).toFixed(2)),
    };

    const confidenceTier: ConfidenceTier =
      calProb >= 0.65 && domain.status !== "out_of_domain"
        ? "high"
        : calProb >= 0.32 && domain.status !== "out_of_domain"
          ? "moderate"
          : "low";

    const parts: string[] = [];
    if (isExact) {
      parts.push(hasHumanPanel ? "experimental human sensory panels & odor atlases" : `${Math.max(1, exactAtlasCount)} curated odor atlas${exactAtlasCount === 1 ? "" : "es"}`);
    }
    if (linked.length > 0) {
      const recNames = linked.slice(0, 2).map((l) => `${l.receptor}${l.causal ? " (causal genetics)" : ""}`).join(", ");
      parts.push(`${recNames} receptor activation`);
    }
    if (!isExact && linked.length === 0) {
      parts.push(`chemical similarity (${domain.status.replace(/_/g, " ")})`);
    } else if (rawWeight >= 0.25 && !isExact) {
      parts.push("structural neighbour consensus");
    }

    const tierText =
      confidenceTier === "high" ? "High confidence" : confidenceTier === "moderate" ? "Moderate confidence" : "Low confidence";
    const explanation = isExact || linked.length > 0
      ? `${tierText}. Supported by ${parts.join(" and ")}.`
      : `${tierText}. Inferred primarily from ${parts[0]}.`;

    out.push({
      label,
      rawScore: Number(rawWeight.toFixed(3)),
      calibratedProb: Number(calProb.toFixed(3)),
      ci90,
      inConformalSet90,
      inConformalSet80,
      confidenceTier,
      decomposition,
      linkedReceptors: linked,
      explanation,
    });
  }

  return out.sort((a, b) => b.calibratedProb - a.calibratedProb || a.label.localeCompare(b.label));
}

function countSub(s: string, sub: string): number {
  return s.split(sub).length - 1;
}

/**
 * Deterministic canonical-SMILES volatility & functional-group basis features,
 * bit-for-bit identical to `canonical_smiles_phys_features` in Python.
 */
export function canonicalSmilesPhysFeatures(smiles: string, fingerprint: Uint8Array): number[] {
  const nCl = countSub(smiles, "Cl");
  const nBr = countSub(smiles, "Br");
  const rem = smiles.split("Cl").join("").split("Br").join("");
  const nC = countSub(rem, "C") + countSub(rem, "c");
  const nO = countSub(rem, "O") + countSub(rem, "o");
  const nN = countSub(rem, "N") + countSub(rem, "n");
  const nS = countSub(rem, "S") + countSub(rem, "s");
  const nHal = nCl + nBr + countSub(rem, "F") + countSub(rem, "I");
  const nArom = countSub(rem, "c") + countSub(rem, "n") + countSub(rem, "o") + countSub(rem, "s");
  const nDbl = countSub(rem, "=");
  const nCarbonyl = countSub(rem, "=O");
  const nHydroxylLike = Math.max(0, nO - nCarbonyl);
  const heavy = nC + nO + nN + nS + nHal;
  const bell8 = Math.exp(-(((heavy - 8.5) / 4.5) ** 2));
  const bell14 = Math.exp(-(((heavy - 14.0) / 5.0) ** 2));
  let bitsOn = 0;
  const maxBits = fingerprint.length * 8;
  for (let b = 0; b < maxBits; b++) {
    if (bitSet(fingerprint, b)) bitsOn++;
  }
  return [
    heavy / 15.0,
    (heavy / 15.0) ** 2,
    bell8,
    bell14,
    nO / 4.0,
    nCarbonyl / 2.0,
    nHydroxylLike / 3.0,
    nN / 3.0,
    nS / 2.0,
    nArom / 6.0,
    nDbl / 3.0,
    bitsOn / 35.0,
  ];
}

function evalPerceptionHead(
  head: HumanPerceptionHeadSpec,
  phys: number[],
  recVec: number[],
  descVec: number[],
  fp: Uint8Array,
  bitIndices: number[],
  lo: number,
  hi: number,
): number {
  let y = head.intercept;
  for (let i = 0; i < head.phys_weights.length && i < phys.length; i++) y += head.phys_weights[i] * phys[i];
  for (let i = 0; i < head.receptor_weights.length && i < recVec.length; i++) y += head.receptor_weights[i] * recVec[i];
  for (let i = 0; i < head.descriptor_weights.length && i < descVec.length; i++) y += head.descriptor_weights[i] * descVec[i];
  for (let i = 0; i < head.bit_weights.length && i < bitIndices.length; i++) {
    if (bitSet(fp, bitIndices[i])) y += head.bit_weights[i];
  }
  return Math.max(lo, Math.min(hi, y));
}

/**
 * Predict continuous human psychophysical Pleasantness (0–100), Intensity (0–100),
 * inter-individual perceptual variability (SD across subjects), and exact finite-sample
 * 90% split-conformal prediction intervals for any drawn or custom molecule.
 */
export function predictHumanPerception(opts: {
  smiles: string;
  fingerprint: Uint8Array;
  learnedByReceptor: Map<string, { probability: number }>;
  descriptors: { label: string; weight: number }[];
  model: HumanPerceptionModelSpec;
}): HumanPerceptionPrediction {
  const { smiles, fingerprint, learnedByReceptor, descriptors, model } = opts;
  const phys = canonicalSmilesPhysFeatures(smiles, fingerprint);
  const recVec = model.receptor_names.map((r) => learnedByReceptor.get(r)?.probability ?? 0);
  const descMap = new Map(descriptors.map((d) => [d.label.toLowerCase(), d.weight]));
  const descVec = model.descriptor_names.map((d) => descMap.get(d.toLowerCase()) ?? 0);

  const pleasantness = evalPerceptionHead(
    model.targets.pleasantness,
    phys,
    recVec,
    descVec,
    fingerprint,
    model.bit_indices,
    0,
    100,
  );
  const pleasantnessSd = evalPerceptionHead(
    model.targets.pleasantness_sd,
    phys,
    recVec,
    descVec,
    fingerprint,
    model.bit_indices,
    5,
    45,
  );
  const intensity = evalPerceptionHead(
    model.targets.intensity,
    phys,
    recVec,
    descVec,
    fingerprint,
    model.bit_indices,
    0,
    100,
  );
  const intensitySd = evalPerceptionHead(
    model.targets.intensity_sd,
    phys,
    recVec,
    descVec,
    fingerprint,
    model.bit_indices,
    5,
    45,
  );

  const qp = model.targets.pleasantness.q_hat_90;
  const qi = model.targets.intensity.q_hat_90;

  return {
    pleasantness: Number(pleasantness.toFixed(1)),
    pleasantnessCi90: [
      Number(Math.max(0, pleasantness - qp).toFixed(1)),
      Number(Math.min(100, pleasantness + qp).toFixed(1)),
    ],
    pleasantnessPopulationSd: Number(pleasantnessSd.toFixed(1)),
    intensity: Number(intensity.toFixed(1)),
    intensityCi90: [
      Number(Math.max(0, intensity - qi).toFixed(1)),
      Number(Math.min(100, intensity + qi).toFixed(1)),
    ],
    intensityPopulationSd: Number(intensitySd.toFixed(1)),
    valenceLabel: pleasantness >= 54 ? "pleasant" : pleasantness >= 38 ? "neutral-balanced" : "unpleasant / aversive",
    intensityLabel: intensity >= 62 ? "strong / potent" : intensity >= 34 ? "moderate" : "faint / subtle",
  };
}
