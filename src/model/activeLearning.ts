// Active Learning & Experimental Assay Recommendation Engine.
//
// Identifies untested receptor–molecule interactions and missing sensory
// measurements where an additional experiment produces the largest Expected
// Value of Information (Shannon binary entropy H(p) weighted by perceptual
// descriptor odds-ratio leverage). Also manages local researcher sensory
// experiment records. Zero React imports.

import type { ReceptorPerceptionAssoc } from "./uncertainty";

export interface AssayRecommendation {
  rank: number;
  kind: "receptor_functional_assay" | "human_sensory_panel" | "trigeminal_lateralization";
  target: string;
  uncertaintyBits: number; // Shannon binary entropy H(p) in [0, 1] bits
  predictedProb: number;
  expectedInfoGain: number;
  linkedDescriptors: string[];
  protocol: string;
  rationale: string;
}

export interface SensoryExperimentRecord {
  id: string;
  timestamp: string;
  moleculeName: string;
  smiles: string;
  inchikey: string | null;
  panelistId: string;
  concentration: string;
  solvent: string;
  temperatureC: number;
  humidityPct: number;
  intensity: number;       // 0–100
  pleasantness: number;    // 0–100
  trigeminalCooling: number; // 0–100
  trigeminalPungency: number; // 0–100
  descriptors: string[];
  notes: string;
}

/** Binary Shannon entropy H(p) in bits (maximum 1.0 bit at p = 0.50). */
export function binaryEntropyBits(p: number): number {
  const q = Math.max(1e-6, Math.min(1 - 1e-6, p));
  return -(q * Math.log2(q) + (1 - q) * Math.log2(1 - q));
}

/**
 * Prioritize the next wet-lab receptor assays or psychophysical measurements
 * that maximally reduce perceptual and mechanistic uncertainty for a molecule.
 */
export function recommendExperiments(opts: {
  moleculeName: string;
  testedReceptors: Set<string>;
  inconclusiveReceptors?: string[];
  candidatePredictions: { receptor: string; prob: number; auc?: number | null }[];
  topDescriptors: string[];
  associations: ReceptorPerceptionAssoc[];
  hasHumanPanel: boolean;
}): AssayRecommendation[] {
  const {
    moleculeName,
    testedReceptors,
    inconclusiveReceptors = [],
    candidatePredictions,
    topDescriptors,
    associations,
    hasHumanPanel,
  } = opts;

  const topDescSet = new Set(topDescriptors.map((d) => d.toLowerCase()));
  const recs: Omit<AssayRecommendation, "rank">[] = [];

  // 1. Resolve contradictory / inconclusive M2OR receptors first (high epistemic value)
  for (const gene of inconclusiveReceptors.slice(0, 2)) {
    const linked = associations
      .filter((a) => a.receptor === gene)
      .map((a) => a.descriptor)
      .slice(0, 3);
    recs.push({
      kind: "receptor_functional_assay",
      target: gene,
      uncertaintyBits: 1.0,
      predictedProb: 0.5,
      expectedInfoGain: Number((1.25 + 0.15 * linked.length).toFixed(2)),
      linkedDescriptors: linked,
      protocol: `8-point Hana3A + RTP1S GloSensor/Luciferase cAMP dose–response (0.03–300 µM) on human ${gene}`,
      rationale: `Existing M2OR studies disagree on ${gene} × ${moleculeName}; a full dose–response curve with RTP1S co-expression resolves the contradiction.`,
    });
  }

  // 2. Untested human ORs with high binary entropy H(p) AND strong link to the molecule's odor character
  for (const cand of candidatePredictions) {
    if (testedReceptors.has(cand.receptor) || inconclusiveReceptors.includes(cand.receptor)) continue;
    // Focus on receptors where the model sees plausible binding (p in [0.22, 0.82]) rather than near-certain 0
    if (cand.prob < 0.20 || cand.prob > 0.88) continue;
    const h = binaryEntropyBits(cand.prob);
    const matchingAssocs = associations.filter(
      (a) =>
        a.receptor === cand.receptor &&
        (topDescSet.has(a.descriptor) || [...topDescSet].some((w) => w.includes(a.descriptor) || a.descriptor.includes(w))),
    );
    const anyAssocs = associations.filter((a) => a.receptor === cand.receptor);
    const causalBonus = matchingAssocs.some((a) => a.evidence_tier === "causal_human_genetics") ? 0.55 : 0;
    const assocLeverage =
      matchingAssocs.length > 0
        ? 0.35 + 0.12 * Math.log2(Math.max(2, matchingAssocs[0].odds_ratio)) + causalBonus
        : anyAssocs.length > 0
          ? 0.12
          : 0;
    const modelReliability = cand.auc != null && cand.auc >= 0.7 ? 1.1 : 0.9;
    const eig = h * (1 + assocLeverage) * modelReliability;

    const linkedWords = (matchingAssocs.length > 0 ? matchingAssocs : anyAssocs)
      .map((a) => a.descriptor)
      .slice(0, 3);

    recs.push({
      kind: "receptor_functional_assay",
      target: cand.receptor,
      uncertaintyBits: Number(h.toFixed(2)),
      predictedProb: Number(cand.prob.toFixed(2)),
      expectedInfoGain: Number(eig.toFixed(2)),
      linkedDescriptors: linkedWords,
      protocol: `Hana3A + RTP1S cAMP dose–response assay (0.1–300 µM) on untested human ${cand.receptor}`,
      rationale:
        matchingAssocs.length > 0
          ? `${cand.receptor} has never been tested with ${moleculeName} (P = ${cand.prob.toFixed(2)}, entropy ${h.toFixed(2)} bits) and is ${
              causalBonus > 0 ? "causally linked" : "statistically enriched"
            } for "${linkedWords.join(", ")}" perception.`
          : `${cand.receptor} is untested in M2OR for ${moleculeName} despite uncertain structural activity (P = ${cand.prob.toFixed(2)}, entropy ${h.toFixed(2)} bits).`,
    });
  }

  // 3. Recommend standardized human psychophysical evaluation when no quantitative panel exists
  if (!hasHumanPanel) {
    recs.push({
      kind: "human_sensory_panel",
      target: "Quantitative Human Panel (VAS)",
      uncertaintyBits: 0.82,
      predictedProb: 0.5,
      expectedInfoGain: 0.92,
      linkedDescriptors: topDescriptors.slice(0, 3),
      protocol: "Controlled 2-dilution headspace vial panel (n ≥ 30 subjects, 0–100 Intensity, Pleasantness & RATA descriptors)",
      rationale: `Odor descriptors for ${moleculeName} currently rest on qualitative fragrance atlases or structure similarity rather than quantitative human panel ratings.`,
    });
  }

  recs.sort((a, b) => b.expectedInfoGain - a.expectedInfoGain);
  return recs.slice(0, 4).map((r, i) => ({ ...r, rank: i + 1 }));
}

const STORAGE_KEY = "enodorim_sensory_experiments_v1";

export function loadSensoryExperiments(): SensoryExperimentRecord[] {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as SensoryExperimentRecord[]) : [];
  } catch {
    return [];
  }
}

export function saveSensoryExperiments(records: SensoryExperimentRecord[]): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(records));
  } catch {
    /* storage unavailable */
  }
}
