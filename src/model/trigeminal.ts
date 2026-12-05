// Separate Biological Subsystem: Human Trigeminal Chemosensation (Cranial Nerve V)
// & Perceptual Temporal Adaptation / Habituation Dynamics.
//
// Kept strictly distinct from Cranial Nerve I (GPCR olfactory receptors):
// cooling (TRPM8), electrophilic pungency/irritation (TRPA1), warming/burning
// (TRPV1), and acidic stinging reflect somatosensory ion-channel activation in
// the nasal mucosa (Laska et al. 1997, doi:10.1093/chemse/22.4.447; Peier et al.
// 2002, doi:10.1016/s0092-8674(02)00652-9; Bautista et al. 2006,
// doi:10.1016/j.cell.2006.02.023). Zero React imports.

import type { Provenance } from "../data/types";

export type TrigeminalChannel = "TRPM8" | "TRPA1" | "TRPV1" | "ASIC_TRPV1";

export interface TrigeminalActivation {
  channel: TrigeminalChannel;
  sensation: string;
  potency: number; // 0–1 estimated mucosal somatosensory drive at current/standard concentration
  provenance: Provenance;
  isHypothesis?: boolean;
  doi: string;
  mechanism: string;
}

export interface ChemosensorySubsystemReport {
  hasTrigeminal: boolean;
  channels: TrigeminalActivation[];
  combinedPerceptSummary: string;
  temporalDynamics: {
    onsetMs: number;
    peakSec: number;
    habituationHalfLifeSec: number;
    adaptationRegime: "fast_phasic" | "intermediate_olfactory" | "slow_trigeminal_coactivation";
    isComputationalHypothesis: boolean;
    validationNote: string;
    note: string;
  };
}

// Known experimental human CN V trigeminal ligands in our catalog & reference chemistry
const CURATED_TRIGEMINAL: Record<
  string,
  { channel: TrigeminalChannel; sensation: string; ec50Um: number; doi: string; mechanism: string }[]
> = {
  "l-menthol": [
    {
      channel: "TRPM8",
      sensation: "cooling, brisk minty freshness",
      ec50Um: 8.0,
      doi: "10.1016/s0092-8674(02)00652-9",
      mechanism: "Canonical TRPM8 cold-gated cation channel agonist on nasal CN V nerve endings.",
    },
  ],
  eucalyptol: [
    {
      channel: "TRPM8",
      sensation: "cooling, nasal-clearing sensation",
      ec50Um: 35.0,
      doi: "10.1016/s0092-8674(02)00652-9",
      mechanism: "1,8-Cineole activates TRPM8 (and inhibits TRPA1), producing clean nasal airflow cooling.",
    },
  ],
  "r-carvone": [
    {
      channel: "TRPM8",
      sensation: "mild cooling freshness at high concentration",
      ec50Um: 180.0,
      doi: "10.1093/chemse/22.4.447",
      mechanism: "Weak high-micromolar TRPM8/somatosensory component alongside OR1A1 spearmint olfaction.",
    },
  ],
  "trans-2-decenal": [
    {
      channel: "TRPA1",
      sensation: "sharp, pungent, waxy-irritating",
      ec50Um: 15.0,
      doi: "10.1016/j.cell.2006.02.023",
      mechanism: "α,β-Unsaturated Michael-acceptor aldehyde covalently modifies TRPA1 cysteine residues.",
    },
  ],
  citral: [
    {
      channel: "TRPA1",
      sensation: "crisp citrus sting / mild pungency",
      ec50Um: 45.0,
      doi: "10.1016/j.cell.2006.02.023",
      mechanism: "Conjugated terpene aldehyde engages TRPA1/TRPV3 at suprathreshold concentrations.",
    },
  ],
  "diallyl-sulfide": [
    {
      channel: "TRPA1",
      sensation: "alliaceous garlic bite / pungency",
      ec50Um: 25.0,
      doi: "10.1016/j.cell.2006.02.023",
      mechanism: "Organosulfur allyl compound activates TRPA1 and TRPV1 on trigeminal C-fibres.",
    },
  ],
  "methyl-salicylate": [
    {
      channel: "TRPV1",
      sensation: "wintergreen warmth / cooling-tingling",
      ec50Um: 60.0,
      doi: "10.1093/chemse/22.4.447",
      mechanism: "Modulates TRPV1/TRPM8/TRPA1 somatosensory channels, detectable even in anosmic subjects.",
    },
  ],
  isoeugenol: [
    {
      channel: "TRPV1",
      sensation: "warm, spicy clove-tingling",
      ec50Um: 55.0,
      doi: "10.1093/chemse/22.4.447",
      mechanism: "Vanilloid-ring methoxyphenol activates TRPV1/TRPA1 trigeminal endings.",
    },
  ],
  guaiacol: [
    {
      channel: "TRPV1",
      sensation: "smoky phenolic warmth",
      ec50Um: 120.0,
      doi: "10.1093/chemse/22.4.447",
      mechanism: "o-Methoxyphenol motif weakly engages vanilloid somatosensory fibres at high vapor levels.",
    },
  ],
  creosol: [
    {
      channel: "TRPV1",
      sensation: "warm smoky-spicy tingle",
      ec50Um: 110.0,
      doi: "10.1093/chemse/22.4.447",
      mechanism: "4-Methylguaiacol vanilloid ring co-activates somatosensory TRPV1 at high concentration.",
    },
  ],
  "propionic-acid": [
    {
      channel: "ASIC_TRPV1",
      sensation: "sharp, sour, vinegar-like nasal sting",
      ec50Um: 40.0,
      doi: "10.1093/chemse/22.4.447",
      mechanism: "Volatile short-chain carboxylic acid acidifies mucosal film, activating ASIC/TRPV1/TRPA1.",
    },
  ],
  "butyric-acid": [
    {
      channel: "ASIC_TRPV1",
      sensation: "acrid, sour irritation at high concentration",
      ec50Um: 65.0,
      doi: "10.1093/chemse/22.4.447",
      mechanism: "Short-chain fatty acid proton release stimulates trigeminal acid-sensing fibres.",
    },
  ],
  "isovaleric-acid": [
    {
      channel: "ASIC_TRPV1",
      sensation: "pungent acidic sharpness",
      ec50Um: 80.0,
      doi: "10.1093/chemse/22.4.447",
      mechanism: "Branched short-chain acid engages mucosal proton-sensitive trigeminal channels at high dose.",
    },
  ],
};

/** Evaluate CN V trigeminal activation & perceptual adaptation dynamics for any catalog or custom SMILES molecule. */
export function evaluateTrigeminalAndTemporal(opts: {
  odorantId?: string | null;
  smiles?: string | null;
  concMolar?: number;
  logKam?: number | null;
  mw?: number | null;
}): ChemosensorySubsystemReport {
  const { odorantId, smiles, concMolar = 1e-5, logKam, mw } = opts;
  const concUm = Math.max(0.01, concMolar * 1e6);
  const channels: TrigeminalActivation[] = [];

  if (odorantId && CURATED_TRIGEMINAL[odorantId]) {
    for (const c of CURATED_TRIGEMINAL[odorantId]) {
      const potency = Number((concUm / (concUm + c.ec50Um)).toFixed(2));
      channels.push({
        channel: c.channel,
        sensation: c.sensation,
        potency,
        provenance: "measured",
        isHypothesis: false,
        doi: c.doi,
        mechanism: c.mechanism,
      });
    }
  } else if (smiles) {
    const s = smiles.trim();
    // Structural SMARTS-like motif heuristics for novel/custom molecules (computational hypothesis)
    // 1) α,β-unsaturated carbonyl / isothiocyanate -> TRPA1 electrophile
    if (/C=CC=O|C=CC\(=O\)|N=C=S/.test(s)) {
      channels.push({
        channel: "TRPA1",
        sensation: "sharp, pungent irritation (electrophilic motif)",
        potency: Number((concUm / (concUm + 30)).toFixed(2)),
        provenance: "predicted",
        isHypothesis: true,
        doi: "10.1016/j.cell.2006.02.023",
        mechanism: "Computational hypothesis: conjugated electrophilic motif predicted to covalently gate TRPA1 cysteines.",
      });
    }
    // 2) Short carboxylic acid -> ASIC / TRPV1 stinging
    if (/C\(=O\)O($|\))|OC=O/.test(s) && !/C\(=O\)OC/.test(s) && (mw ?? 120) < 150) {
      channels.push({
        channel: "ASIC_TRPV1",
        sensation: "acidic, vinegar-like nasal sting",
        potency: Number((concUm / (concUm + 50)).toFixed(2)),
        provenance: "predicted",
        isHypothesis: true,
        doi: "10.1093/chemse/22.4.447",
        mechanism: "Computational hypothesis: low-MW carboxylic acid predicted to acidify nasal mucus and stimulate CN V fibres.",
      });
    }
    // 3) o-Methoxyphenol (vanilloid) -> TRPV1 warmth
    if (/COc1cc.*ccc1O|Oc1ccc.*cc1OC/.test(s)) {
      channels.push({
        channel: "TRPV1",
        sensation: "warm, clove-like spicy tingle",
        potency: Number((concUm / (concUm + 60)).toFixed(2)),
        provenance: "predicted",
        isHypothesis: true,
        doi: "10.1093/chemse/22.4.447",
        mechanism: "Computational hypothesis: o-methoxyphenol (vanilloid) motif predicted to engage somatosensory TRPV1/TRPA1.",
      });
    }
    // 4) p-Menthane alcohol / cyclic terpene ether -> TRPM8 cooling
    if (/CC1CCC\(C\(C\)C\)C\(O\)C1/.test(s)) {
      channels.push({
        channel: "TRPM8",
        sensation: "cooling minty freshness",
        potency: Number((concUm / (concUm + 10)).toFixed(2)),
        provenance: "predicted",
        isHypothesis: true,
        doi: "10.1016/s0092-8674(02)00652-9",
        mechanism: "Computational hypothesis: menthol-like p-menthane scaffold predicted to gate cold receptor TRPM8.",
      });
    }
  }

  const maxTrig = channels.reduce((m, c) => Math.max(m, c.potency), 0);
  const hasTrigeminal = channels.length > 0;

  // Temporal dynamics: onset depends on mucosal sorption (`logKam`), while continuous-exposure
  // perceptual habituation slows dramatically when CN V trigeminal fibres co-activate.
  const kam = logKam ?? -3.2;
  const onsetMs = Math.round(Math.max(120, Math.min(480, 190 - (kam + 3.0) * 38)));
  const peakSec = Number((onsetMs / 1000 + 0.85).toFixed(2));
  const habituationHalfLifeSec = hasTrigeminal && maxTrig >= 0.25
    ? Math.round(75 + 95 * maxTrig)
    : Math.round(22 + Math.min(28, ((mw ?? 150) - 90) * 0.14));

  const adaptationRegime =
    hasTrigeminal && maxTrig >= 0.25
      ? "slow_trigeminal_coactivation"
      : habituationHalfLifeSec <= 28
        ? "fast_phasic"
        : "intermediate_olfactory";

  const combinedPerceptSummary = hasTrigeminal
    ? `Dual chemosensory stimulus: CN I olfactory odor quality combined with CN V ${channels.map((c) => `${c.channel} (${c.sensation})`).join(" + ")}.`
    : "Pure CN I olfactory stimulus (no major TRPM8/TRPA1/TRPV1 trigeminal chemesthesis expected at physiological vapor levels).";

  const note =
    adaptationRegime === "slow_trigeminal_coactivation"
      ? `Continuous exposure adapts slowly (t½ ~${habituationHalfLifeSec} s): while CN I OSNs adapt via Ca²⁺–CaMKII/PDE1C within seconds, CN V ${channels[0].channel} somatosensory fibres resist rapid habituation and can temporally summate.`
      : `Pure olfactory adaptation (t½ ~${habituationHalfLifeSec} s under continuous exposure) driven by ciliary Ca²⁺–CaMKII feedback and piriform cortical habituation.`;

  return {
    hasTrigeminal,
    channels,
    combinedPerceptSummary,
    temporalDynamics: {
      onsetMs,
      peakSec,
      habituationHalfLifeSec,
      adaptationRegime,
      isComputationalHypothesis: true,
      validationNote:
        "Computational hypothesis: continuous adaptation time constants and motif-inferred CN V potencies require compound-specific human time–intensity and anosmic intranasal lateralization validation.",
      note,
    },
  };
}
