// One complete run: stimulus → nasal sorption context → receptor activation →
// OSN transduction → divisive bulb integration → cortical pathway decoding.
// Pure function of its inputs; the interface only animates the result along the timeline.

import type { GenotypeCase, OdorantPhysics } from "../data/types";
import type { ReceptorContext } from "./activation";
import { bulbLayout, lateralInhibition, populationSparseness, topShare, type GlomerulusPos } from "./bulb";
import { appraisalFactor, corticalFactor, detectionThresholdFactor, type PersonProfile } from "./modifiers";
import { airFromMucusMolar, type SniffRegime, type SorptionState } from "./sorption";
import { activationVector, type ReceptorActivation, type Stimulus } from "./stimulus";
import { PARAMS, osnEvokedRate, osnResponse, type KineticPhenotype, type StimulusWaveform, type Trace } from "./transduction";

export const POC_REGIONS = ["aon", "tubercle", "piriform-frontal", "piriform-temporal", "amygdala", "entorhinal"] as const;
export const DOWNSTREAM_REGIONS = ["ofc", "insula", "hippocampus", "amygdala-2", "hypothalamus"] as const;

/** Total OSN drive (sum of mean rates / max rate) needed for detection. Schematic. */
export const DETECTION_THRESHOLD = 0.05;
/** Half-saturation of the schematic cortical response to total bulb output. */
export const CORTEX_HALF = 0.5;

export interface SimulationOptions {
  physics?: OdorantPhysics | null;
  sniffRegime?: SniffRegime;
  waveform?: StimulusWaveform;
  receptorContext?: ReceptorContext;
}

export interface ReceptorRasterRow {
  receptor: string;
  a: number;
  rate: number;
  phenotype: KineticPhenotype;
  /** First odor-evoked spike latency relative to stimOn (ms), if any. */
  latencyMs: number | null;
  spikes: number[];
}

export interface SimulationResult {
  conc: number;
  sorption: SorptionState | null;
  acts: ReceptorActivation[];
  /** Responding receptors at this concentration, strongest first. */
  active: ReceptorActivation[];
  /** Tested competitive antagonists present for this odorant, if any. */
  antagonists: ReceptorActivation[];
  /** OSN trace for the strongest receptor (drives the transduction plots). */
  lead: { receptor: string; a: number; trace: Trace } | null;
  /** Per-receptor OSN spike trains for the top responding receptor types. */
  raster: ReceptorRasterRow[];
  /** Mean OSN firing rate (Hz) per receptor, aligned with `acts`. */
  rates: number[];
  bulbPos: GlomerulusPos[];
  bulbIn: number[];
  bulbOut: number[];
  sharpening: { before: number; after: number };
  sparseness: { before: number; after: number };
  drive: number;
  threshold: number;
  detected: boolean;
  cortex: Record<string, number>;
  /** Concentration-stabilised piriform identity readout (Bolding & Franks 2018). */
  piriformIdentity: number;
  appraisal: number;
}

const layoutCache = new Map<string, GlomerulusPos[]>();

// Pathway coupling weights from human olfactory network parcellation (Zhou et al.,
// eLife 2019, doi:10.7554/elife.47177) and recurrent piriform concentration
// invariance (Bolding & Franks, Science 2018, doi:10.1126/science.aat6904):
//  - AON and olfactory tubercle track total bulbar intensity S_bulb more closely;
//  - Piriform cortex uses global recurrent feedback inhibition to compress late
//    spike recruitment, yielding a more concentration-invariant identity signal S_pir;
//  - Downstream OFC/insula/hippocampus/amygdala combine piriform identity & bulbar drive.
const REGION_BLEND: Record<string, { bulbWeight: number; pirWeight: number; gain: number }> = {
  aon: { bulbWeight: 0.85, pirWeight: 0.15, gain: 1.0 },
  tubercle: { bulbWeight: 0.75, pirWeight: 0.25, gain: 0.95 },
  "piriform-frontal": { bulbWeight: 0.2, pirWeight: 0.8, gain: 1.0 },
  "piriform-temporal": { bulbWeight: 0.25, pirWeight: 0.75, gain: 0.98 },
  amygdala: { bulbWeight: 0.6, pirWeight: 0.4, gain: 0.94 },
  entorhinal: { bulbWeight: 0.35, pirWeight: 0.65, gain: 0.9 },
  ofc: { bulbWeight: 0.3, pirWeight: 0.7, gain: 0.96 },
  insula: { bulbWeight: 0.45, pirWeight: 0.55, gain: 0.92 },
  hippocampus: { bulbWeight: 0.3, pirWeight: 0.7, gain: 0.88 },
  "amygdala-2": { bulbWeight: 0.6, pirWeight: 0.4, gain: 0.94 },
  hypothalamus: { bulbWeight: 0.65, pirWeight: 0.35, gain: 0.85 },
};

export function simulate(
  stim: Stimulus,
  order: string[],
  conc: number,
  profile: PersonProfile,
  cases: GenotypeCase[],
  opts: SimulationOptions = {},
): SimulationResult {
  const waveform = opts.waveform ?? "step";
  const sorption = airFromMucusMolar(conc, opts.physics, opts.sniffRegime ?? "rest");
  const acts = activationVector(stim, order, conc, profile, cases, opts.receptorContext ?? "in_vitro");
  const active = acts.filter((x) => x.a > 0).sort((p, q) => q.a - p.a || p.receptor.localeCompare(q.receptor));
  const antagonists = acts.filter((x) => x.state === "antagonist");
  const topSet = new Set(active.slice(0, 12).map((x) => x.receptor));
  const rates = acts.map((x) => {
    if (!(x.a > 0)) return 0;
    return topSet.has(x.receptor) ? osnResponse(x.a, waveform, x.receptor).rate : osnEvokedRate(x.a, waveform, x.receptor);
  });

  const key = order.join(",");
  let bulbPos = layoutCache.get(key);
  if (!bulbPos) {
    bulbPos = bulbLayout(order);
    layoutCache.set(key, bulbPos);
  }
  const bulbIn = rates.map((r) => r / PARAMS.fMax);
  const bulbOut = lateralInhibition(bulbIn, bulbPos);
  const drive = bulbIn.reduce((s, x) => s + x, 0);
  const threshold = DETECTION_THRESHOLD * detectionThresholdFactor(profile);

  const outSum = bulbOut.reduce((s, x) => s + x, 0);
  const sBulb = outSum / (outSum + CORTEX_HALF);

  // Piriform recurrent feedback truncation (Bolding & Franks 2018): earliest/strongest
  // glomerular inputs fire piriform cells before global feedback inhibition suppresses
  // slower, concentration-recruited tail inputs.
  const sortedOut = [...bulbOut].filter((x) => x > 0).sort((a, b) => b - a);
  const early = sortedOut.slice(0, 6).reduce((s, x) => s + x, 0);
  const late = sortedOut.slice(6).reduce((s, x) => s + x, 0);
  const piriformIdentity = early > 0 ? early / (early + 0.22 + 0.35 * late) : 0;

  const cortex: Record<string, number> = {};
  for (const r of [...POC_REGIONS, ...DOWNSTREAM_REGIONS]) {
    const b = REGION_BLEND[r] ?? { bulbWeight: 1, pirWeight: 0, gain: 1 };
    const base = b.gain * (b.bulbWeight * sBulb + b.pirWeight * piriformIdentity);
    cortex[r] = Math.min(1, base * corticalFactor(profile, r === "amygdala-2" ? "amygdala" : r));
  }

  const lead = active[0]
    ? { receptor: active[0].receptor, a: active[0].a, trace: osnResponse(active[0].a, waveform, active[0].receptor).trace }
    : null;

  const raster: ReceptorRasterRow[] = active.slice(0, 12).map((x) => {
    const { trace, rate } = osnResponse(x.a, waveform, x.receptor);
    const firstEvoked = trace.spikes.find((s) => s >= trace.stimOn);
    return {
      receptor: x.receptor,
      a: x.a,
      rate,
      phenotype: trace.phenotype ?? "phasic-tonic",
      latencyMs: firstEvoked !== undefined ? firstEvoked - trace.stimOn : null,
      spikes: trace.spikes,
    };
  });

  return {
    conc,
    sorption,
    acts,
    active,
    antagonists,
    lead,
    raster,
    rates,
    bulbPos,
    bulbIn,
    bulbOut,
    sharpening: { before: topShare(bulbIn, 3), after: topShare(bulbOut, 3) },
    sparseness: { before: populationSparseness(bulbIn), after: populationSparseness(bulbOut) },
    drive,
    threshold,
    detected: drive >= threshold,
    cortex,
    piriformIdentity,
    appraisal: Math.min(1, (0.5 * sBulb + 0.5 * piriformIdentity) * appraisalFactor(profile)),
  };
}
