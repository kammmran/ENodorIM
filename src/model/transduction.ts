// Biophysical kinetic model of one olfactory sensory neuron (OSN), integrated
// with 4th-order Runge–Kutta (RK4).
//
// Cascade:
//   Receptor activation a (0–1) → Gαolf/ACIII activity G → intraciliary cAMP →
//   CNG channel (CNGA2/CNGA4/CNGB1b) opens → Na⁺, Ca²⁺ influx → intraciliary
//   Ca²⁺ opens ANO2 (TMEM16B) → Cl⁻ efflux amplifies depolarisation → somatic
//   action potentials with refractory period and spike-frequency adaptation.
//
// Layered Ca²⁺-mediated adaptation & termination (Dougherty et al., PNAS 2005,
// doi:10.1073/pnas.0504099102; De Palo et al., Sci Rep 2013, doi:10.1038/srep01251;
// Reisert & Zhao, J Gen Physiol 2011, doi:10.1085/jgp.201110645):
//   1. Fast CNG desensitisation: Ca²⁺–calmodulin (M, τ ≈ 200 ms) shifts the CNG
//      half-activation constant K_1/2 upward.
//   2. Ciliary cAMP feedback: Ca²⁺–CaM stimulates PDE1C hydrolysis (γ_PDE) and
//      slower CaMKII phosphorylation (KII, τ ≈ 550 ms) attenuates ACIII cAMP
//      synthesis (α_CaMK), causing cAMP itself to peak and adapt during a
//      sustained stimulus.
//   3. Extrusion: NCKX4 clears intraciliary Ca²⁺ after stimulus offset.
//
// Reproduces key physiological benchmarks from rodent/amphibian OSNs:
// Cl⁻ share up to ~90% of transduction current, first-spike latency ~35–130 ms,
// transient-to-sustained adaptation, and firing saturating ≤ 200 Hz.

export type StimulusWaveform = "step" | "sniff";
export type KineticPhenotype = "phasic" | "phasic-tonic" | "tonic";

export interface ReceptorKineticProfile {
  receptor: string;
  phenotype: KineticPhenotype;
  /** Epithelial sorption + OR activation onset offset (ms). */
  onsetLagMs: number;
  /** Constitutive GPCR basal drive (0 for quiet ORs, ~0.065–0.078 for constitutively active ORs). */
  basalDrive: number;
  params: Partial<TransductionParams>;
}

export interface TransductionParams {
  tauG: number; // ms — receptor → Gαolf → ACIII activation
  kSyn: number; // cAMP synthesis per ms per unit G
  kDeg: number; // basal PDE1C hydrolysis, per ms
  gammaPde: number; // Ca²⁺–CaM stimulation of PDE1C cAMP hydrolysis
  alphaCaMK: number; // CaMKII attenuation of ACIII cAMP synthesis
  tauCaMK: number; // ms — CaMKII phosphorylation time constant
  KCaMK: number; // Ca²⁺ half-activation for CaMKII
  K0: number; // cAMP for half-open CNG (unadapted)
  h: number; // CNG Hill cooperativity
  alphaCaM: number; // Ca²⁺–CaM shift of CNG cAMP sensitivity
  tauCaM: number; // ms — Ca²⁺–CaM association/dissociation
  beta: number; // Ca²⁺ influx per unit CNG current, per ms
  tauCa: number; // ms — NCKX4 Ca²⁺ extrusion time constant
  KCl: number; // Ca²⁺ for half-open ANO2
  nCl: number; // ANO2 Ca²⁺ Hill cooperativity
  gCl: number; // max Cl⁻ current relative to max CNG current (9 → Cl⁻ ≤ 90%)
  tauM: number; // ms — passive membrane time constant
  R: number; // conductance-normalised input gain
  gAdapt: number; // somatic spike-rate adaptation feedback
  tauAdapt: number; // ms — somatic adaptation time constant
  vRestMv: number; // resting membrane potential (mV)
  vRevMv: number; // effective transduction reversal potential (mV)
  vTh: number; // normalised spike threshold (0–1)
  vSat: number; // normalised depolarisation at maximal firing
  fMax: number; // maximal firing rate (Hz), bounded by refractory period
  refractoryMs: number; // absolute + relative spike refractory floor (ms)
  sniffHz: number; // respiratory sniff frequency when waveform === "sniff"
}

export const PARAMS: TransductionParams = {
  tauG: 24,
  kSyn: 0.023,
  kDeg: 0.01,
  gammaPde: 0.65,
  alphaCaMK: 0.65,
  tauCaMK: 550,
  KCaMK: 0.32,
  K0: 0.5,
  h: 2,
  alphaCaM: 3.0,
  tauCaM: 220,
  beta: 0.01,
  tauCa: 95,
  KCl: 0.56,
  nCl: 2,
  gCl: 9,
  tauM: 11,
  R: 0.14,
  gAdapt: 0.16,
  tauAdapt: 180,
  vRestMv: -65,
  vRevMv: -5,
  vTh: 0.045,
  vSat: 0.78,
  fMax: 200,
  refractoryMs: 5,
  sniffHz: 2.5,
};

export interface SimOptions {
  tMax?: number; // ms
  stimOn?: number; // ms
  stimOff?: number; // ms
  dt?: number; // ms (RK4 integration step)
  sampleEvery?: number; // ms (output trace decimation)
  waveform?: StimulusWaveform;
  /**
   * Optional receptor symbol (e.g. "OR7D4", "OR10A2"). When supplied, applies
   * receptor-intrinsic transduction kinetics (constitutive basal GPCR activity,
   * onset latency, phasic/tonic adaptation) and a deterministic seeded
   * Erlang-3 refractory-renewal spike process so each receptor type exhibits
   * its own physiological spike-train barcode (Connelly et al. 2013,
   * doi:10.1152/jn.00910.2012; Reisert 2010, doi:10.1085/jgp.201010528;
   * Spors et al. 2006, doi:10.1523/jneurosci.3100-05.2006).
   * When omitted, uses the canonical deterministic reference neuron.
   */
  receptor?: string;
  params?: Partial<TransductionParams>;
}

export interface Trace {
  t: number[];
  g: number[];
  camp: number[];
  ca: number[];
  camk: number[];
  icng: number[];
  icl: number[];
  /** Normalised depolarisation (0–1) between vRestMv and vRevMv. */
  vm: number[];
  /** Biophysical membrane potential in mV (vRestMv to vRevMv). */
  vmMv: number[];
  rate: number[];
  spikes: number[];
  stimOn: number;
  stimOff: number;
  tMax: number;
  waveform: StimulusWaveform;
  phenotype?: KineticPhenotype;
}

export const SIM_DEFAULTS = {
  tMax: 1600,
  stimOn: 100,
  stimOff: 1100,
  dt: 0.5,
  sampleEvery: 4,
  waveform: "step" as StimulusWaveform,
};

type State7 = [number, number, number, number, number, number, number]; // [G, C, Ca, M, KII, V, W]

/** Deterministic 32-bit hash (FNV-1a + Murmur3 avalanche) for reproducible per-receptor traits & renewal seeds. */
function hash32(key: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < key.length; i++) {
    h ^= key.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  h ^= h >>> 16;
  h = Math.imul(h, 0x85ebca6b);
  h ^= h >>> 13;
  h = Math.imul(h, 0xc2b2ae35);
  h ^= h >>> 16;
  return h >>> 0;
}

/** Deterministic Mulberry32 uniform PRNG in (0, 1) — never calls Math.random(). */
function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    const u = ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    return Math.min(1 - 1e-7, Math.max(1e-7, u));
  };
}

/** Mean-1 Erlang-3 (Gamma k=3, θ=1/3) inter-spike phase threshold for physiological ISI variability. */
function erlang3Threshold(rng: () => number): number {
  return -(Math.log(rng()) + Math.log(rng()) + Math.log(rng())) / 3;
}

const profileCache = new Map<string, ReceptorKineticProfile>();

/**
 * Receptor-specific transduction kinetics grounded in mammalian OSN recordings
 * across defined ORs (Connelly, Savigner & Ma, J Neurophysiol 2013,
 * doi:10.1152/jn.00910.2012; Reisert, J Gen Physiol 2010, doi:10.1085/jgp.201010528;
 * Spors et al., J Neurosci 2006, doi:10.1523/jneurosci.3100-05.2006;
 * Ghatpande & Reisert, J Physiol 2011, doi:10.1113/jphysiol.2010.203687):
 *  - Class I ORs (families 51, 52, 56; dorsal zone) vs Class II ORs (families 1–14)
 *    differ in epithelial arrival lag;
 *  - Individual OR genes vary in constitutive GPCR basal activity (spontaneous
 *    firing 0–3.5 Hz), Gαolf activation rate (tauG), phasic vs tonic Ca²⁺–CaM
 *    adaptation, and post-stimulus PDE1C/NCKX4 clearance.
 */
export function receptorKineticProfile(receptor: string): ReceptorKineticProfile {
  const hit = profileCache.get(receptor);
  if (hit) return hit;

  const rng = mulberry32(hash32(`or-kinetics:${receptor}`));
  const famMatch = /^OR(\d+)/i.exec(receptor.trim());
  const family = famMatch ? Number(famMatch[1]) : 0;
  const isClassI = family === 51 || family === 52 || family === 56;

  const uLag = rng();
  const uPhen = rng();
  const uSub = rng();
  const uOff = rng();
  const uBasal = rng();
  const uCeil = rng();

  const onsetLagMs = isClassI ? 4 + 22 * uLag : 10 + 48 * uLag;

  let phenotype: KineticPhenotype;
  let tauG: number;
  let alphaCaM: number;
  let tauCaM: number;
  let gAdapt: number;
  let tauAdapt: number;
  let alphaCaMK: number;

  if (uPhen < 0.34) {
    phenotype = "phasic";
    tauG = 14 + 9 * uSub;
    alphaCaM = 3.9 + 1.3 * uSub;
    tauCaM = 145 + 55 * (1 - uSub);
    gAdapt = 0.32 + 0.2 * uSub;
    tauAdapt = 125 + 45 * (1 - uSub);
    alphaCaMK = 0.8 + 0.35 * uSub;
  } else if (uPhen < 0.7) {
    phenotype = "phasic-tonic";
    tauG = 21 + 12 * uSub;
    alphaCaM = 2.6 + 1.1 * uSub;
    tauCaM = 200 + 65 * uSub;
    gAdapt = 0.14 + 0.15 * uSub;
    tauAdapt = 170 + 50 * uSub;
    alphaCaMK = 0.55 + 0.25 * uSub;
  } else {
    phenotype = "tonic";
    tauG = 31 + 17 * uSub;
    alphaCaM = 1.75 + 0.8 * uSub;
    tauCaM = 270 + 85 * uSub;
    gAdapt = 0.06 + 0.08 * uSub;
    tauAdapt = 230 + 70 * uSub;
    alphaCaMK = 0.35 + 0.2 * uSub;
  }

  const kDeg = 0.0076 + 0.0064 * uOff;
  const tauCa = 78 + 58 * (1 - uOff);
  // ~45% low-constitutive ORs (silent at rest), ~55% constitutively active ORs (~1–3.5 Hz spontaneous spikes)
  const basalDrive = uBasal < 0.45 ? 0 : 0.064 + 0.014 * ((uBasal - 0.45) / 0.55);
  const fMax = Math.round(168 + 32 * uCeil);
  const refractoryMs = 4.6 + 1.1 * (1 - uCeil);

  const prof: ReceptorKineticProfile = {
    receptor,
    phenotype,
    onsetLagMs,
    basalDrive,
    params: { tauG, alphaCaM, tauCaM, gAdapt, tauAdapt, alphaCaMK, kDeg, tauCa, fMax, refractoryMs },
  };
  profileCache.set(receptor, prof);
  return prof;
}

function stimulusWave(
  t: number,
  active: boolean,
  drive: number,
  basalDrive: number,
  stimOn: number,
  waveform: StimulusWaveform,
  sniffHz: number,
): number {
  if (!active || drive <= 0) return basalDrive;
  const span = 1 - basalDrive;
  if (waveform === "step") return basalDrive + span * drive;
  // Respiratory sniff wave: raised half-sine inhalation bouts + baseline mucosal retention
  const phase = ((t - stimOn) / 1000) * sniffHz * 2 * Math.PI;
  const inhalation = Math.max(0, Math.sin(phase));
  return basalDrive + span * drive * (0.25 + 0.75 * Math.pow(inhalation, 0.85));
}

function currents(C: number, Ca: number, M: number, P: TransductionParams): { iCNG: number; iCl: number; iTot: number } {
  const cPos = Math.max(0, C);
  const caPos = Math.max(0, Ca);
  const mPos = Math.max(0, M);
  const K = P.K0 * (1 + P.alphaCaM * mPos);
  const ch = Math.pow(cPos, P.h);
  const iCNG = ch > 0 ? ch / (ch + Math.pow(K, P.h)) : 0;
  const can = Math.pow(caPos, P.nCl);
  const iCl = can > 0 ? P.gCl * (can / (can + Math.pow(P.KCl, P.nCl))) : 0;
  return { iCNG, iCl, iTot: iCNG + iCl };
}

const _k1: State7 = [0, 0, 0, 0, 0, 0, 0];
const _k2: State7 = [0, 0, 0, 0, 0, 0, 0];
const _k3: State7 = [0, 0, 0, 0, 0, 0, 0];
const _k4: State7 = [0, 0, 0, 0, 0, 0, 0];
const _tmp: State7 = [0, 0, 0, 0, 0, 0, 0];

function rhsInto(y: State7, s: number, P: TransductionParams, out: State7): void {
  const G = y[0];
  const cPos = y[1] > 0 ? y[1] : 0;
  const caPos = y[2] > 0 ? y[2] : 0;
  const mPos = y[3] > 0 ? y[3] : 0;
  const kiiPos = y[4] > 0 ? y[4] : 0;
  const V = y[5];
  const W = y[6];
  const vClamped = V < 0 ? 0 : V > 1 ? 1 : V;

  const K = P.K0 * (1 + P.alphaCaM * mPos);
  const ch = P.h === 2 ? cPos * cPos : Math.pow(cPos, P.h);
  const kh = P.h === 2 ? K * K : Math.pow(K, P.h);
  const iCNG = ch > 0 ? ch / (ch + kh) : 0;
  const can = P.nCl === 2 ? caPos * caPos : Math.pow(caPos, P.nCl);
  const kcln = P.nCl === 2 ? P.KCl * P.KCl : Math.pow(P.KCl, P.nCl);
  const iCl = can > 0 ? P.gCl * (can / (can + kcln)) : 0;
  const iTot = iCNG + iCl;

  out[0] = (s - G) / P.tauG;
  out[1] = (P.kSyn * (G > 0 ? G : 0)) / (1 + P.alphaCaMK * kiiPos) - P.kDeg * (1 + P.gammaPde * mPos) * cPos;
  out[2] = P.beta * iCNG - caPos / P.tauCa;
  out[3] = (caPos - mPos) / P.tauCaM;
  const ca2 = caPos * caPos;
  const kiiInf = ca2 / (ca2 + P.KCaMK * P.KCaMK);
  out[4] = (kiiInf - kiiPos) / P.tauCaMK;
  const gDrive = P.R * iTot;
  out[5] = (-V + gDrive * (1 - vClamped) - P.gAdapt * (W > 0 ? W : 0) * vClamped) / P.tauM;
  const rawSpan = (vClamped - P.vTh) / (P.vSat - P.vTh);
  const span = rawSpan < 0 ? 0 : rawSpan > 1 ? 1 : rawSpan;
  out[6] = (span - W) / P.tauAdapt;
}

function rk4StepInPlace(
  y: State7,
  t: number,
  dt: number,
  active: boolean,
  drive: number,
  basalDrive: number,
  stimOn: number,
  waveform: StimulusWaveform,
  P: TransductionParams,
): void {
  const s1 = stimulusWave(t, active, drive, basalDrive, stimOn, waveform, P.sniffHz);
  const sMid = stimulusWave(t + 0.5 * dt, active, drive, basalDrive, stimOn, waveform, P.sniffHz);
  const s4 = stimulusWave(t + dt, active, drive, basalDrive, stimOn, waveform, P.sniffHz);
  const h2 = 0.5 * dt;
  const h6 = dt / 6;

  rhsInto(y, s1, P, _k1);
  for (let i = 0; i < 7; i++) _tmp[i] = y[i] + h2 * _k1[i];
  rhsInto(_tmp, sMid, P, _k2);
  for (let i = 0; i < 7; i++) _tmp[i] = y[i] + h2 * _k2[i];
  rhsInto(_tmp, sMid, P, _k3);
  for (let i = 0; i < 7; i++) _tmp[i] = y[i] + dt * _k3[i];
  rhsInto(_tmp, s4, P, _k4);
  for (let i = 0; i < 7; i++) {
    const next = y[i] + h6 * (_k1[i] + 2 * _k2[i] + 2 * _k3[i] + _k4[i]);
    y[i] = next > 0 ? next : 0;
  }
}

function advanceStepInPlace(
  y: State7,
  t0: number,
  dt: number,
  drive: number,
  basalDrive: number,
  stimOn: number,
  stimOff: number,
  waveform: StimulusWaveform,
  P: TransductionParams,
): void {
  const t1 = t0 + dt;
  const splitOn = stimOn > t0 + 1e-12 && stimOn < t1 - 1e-12;
  const splitOff = stimOff > t0 + 1e-12 && stimOff < t1 - 1e-12;
  if (!splitOn && !splitOff) {
    const mid = t0 + 0.5 * dt;
    rk4StepInPlace(y, t0, dt, mid >= stimOn && mid < stimOff, drive, basalDrive, stimOn, waveform, P);
    return;
  }
  let a = t0;
  if (splitOn) {
    const mid = 0.5 * (a + stimOn);
    rk4StepInPlace(y, a, stimOn - a, mid >= stimOn && mid < stimOff, drive, basalDrive, stimOn, waveform, P);
    a = stimOn;
  }
  if (splitOff && stimOff > a + 1e-12) {
    const mid = 0.5 * (a + stimOff);
    rk4StepInPlace(y, a, stimOff - a, mid >= stimOn && mid < stimOff, drive, basalDrive, stimOn, waveform, P);
    a = stimOff;
  }
  if (t1 > a + 1e-12) {
    const mid = 0.5 * (a + t1);
    rk4StepInPlace(y, a, t1 - a, mid >= stimOn && mid < stimOff, drive, basalDrive, stimOn, waveform, P);
  }
}

function instantRate(state: State7, P: TransductionParams): { vNorm: number; iCNG: number; iCl: number; rate: number } {
  const [, C, Ca, M, , V] = state;
  const vNorm = Math.max(0, Math.min(1, V));
  const { iCNG, iCl } = currents(C, Ca, M, P);
  const span = (vNorm - P.vTh) / (P.vSat - P.vTh);
  const rate = Math.min(P.fMax, 1000 / Math.max(1, P.refractoryMs)) * Math.max(0, Math.min(1, span));
  return { vNorm, iCNG, iCl, rate };
}

export function simulateOSN(a: number, opts: SimOptions = {}): Trace {
  const { tMax, stimOn, stimOff, dt, sampleEvery, waveform, receptor } = { ...SIM_DEFAULTS, ...opts };
  const kin = receptor ? receptorKineticProfile(receptor) : null;
  const P = { ...PARAMS, ...(kin?.params ?? {}), ...opts.params };
  const drive = Math.max(0, Math.min(1, a));
  const basalDrive = kin ? kin.basalDrive : 0;
  const effStimOn = stimOn + (kin ? kin.onsetLagMs : 0);
  const effStimOff = stimOff + (kin ? kin.onsetLagMs * 0.55 : 0);

  const state: State7 = [0, 0, 0, 0, 0, 0, 0];
  if (basalDrive > 0) {
    // Pre-equilibrate constitutive GPCR/cAMP/Ca²⁺ baseline for 800 ms prior to t = 0
    const preDt = 4;
    for (let k = 0; k < 200; k++) {
      rk4StepInPlace(state, k * preDt, preDt, false, 0, basalDrive, 0, "step", P);
    }
  }

  const rng = receptor ? mulberry32(hash32(`osn-spikes:${receptor}:${waveform}`)) : null;
  let phase = rng ? rng() * 0.85 : 0;
  let threshold = rng ? erlang3Threshold(rng) : 1;
  let lastSpike = -Infinity;

  const out: Trace = {
    t: [],
    g: [],
    camp: [],
    ca: [],
    camk: [],
    icng: [],
    icl: [],
    vm: [],
    vmMv: [],
    rate: [],
    spikes: [],
    stimOn,
    stimOff,
    tMax,
    waveform,
    ...(kin ? { phenotype: kin.phenotype } : {}),
  };

  const every = Math.max(1, Math.round(sampleEvery / dt));
  const steps = Math.round(tMax / dt);

  for (let i = 0; i <= steps; i++) {
    const t = i * dt;
    const [G, C, Ca, , KII] = state;
    const { vNorm, iCNG, iCl, rate } = instantRate(state, P);

    if (i % every === 0) {
      out.t.push(t);
      out.g.push(G);
      out.camp.push(C);
      out.ca.push(Ca);
      out.camk.push(KII);
      out.icng.push(iCNG);
      out.icl.push(iCl);
      out.vm.push(vNorm);
      out.vmMv.push(P.vRestMv + (P.vRevMv - P.vRestMv) * vNorm);
      out.rate.push(rate);
    }

    phase += (rate * dt) / 1000;
    if (phase >= threshold && t - lastSpike >= P.refractoryMs - 1e-9) {
      out.spikes.push(t);
      lastSpike = t;
      phase -= threshold;
      threshold = rng ? erlang3Threshold(rng) : 1;
    } else if (phase >= threshold) {
      phase = threshold;
    }

    if (i < steps) {
      advanceStepInPlace(state, t, dt, drive, basalDrive, effStimOn, effStimOff, waveform, P);
    }
  }
  return out;
}

/** Index of the sample at or before time t (ms). */
export function sampleIndex(trace: Trace, t: number): number {
  const step = trace.t.length > 1 ? trace.t[1] - trace.t[0] : 1;
  return Math.max(0, Math.min(trace.t.length - 1, Math.floor(t / step)));
}

export function peak(xs: number[]): number {
  if (xs.length === 0) return 0;
  let m = xs[0];
  for (let i = 1; i < xs.length; i++) if (xs[i] > m) m = xs[i];
  return m;
}

/** Mean firing rate (Hz) of one OSN spike train while the stimulus is on. */
export function meanRate(trace: Trace): number {
  const n = trace.spikes.filter((s) => s >= trace.stimOn && s < trace.stimOff).length;
  return n / ((trace.stimOff - trace.stimOn) / 1000);
}

/**
 * Ensemble odor-evoked firing rate (Hz) across the convergent OSN population
 * expressing one OR (~5,000–10,000 OSNs per receptor type), averaging out
 * single-neuron renewal ISI variability and subtracting spontaneous baseline rate.
 */
export function ensembleEvokedRate(trace: Trace): number {
  const basal = trace.rate[0] ?? 0;
  let sum = 0;
  let count = 0;
  for (let i = 0; i < trace.t.length; i++) {
    if (trace.t[i] >= trace.stimOn && trace.t[i] < trace.stimOff) {
      sum += Math.max(0, trace.rate[i] - basal);
      count++;
    }
  }
  return count > 0 ? sum / count : 0;
}

const rateCache = new Map<string, number>();

/**
 * Fast zero-allocation ensemble evoked firing rate (Hz) for background active
 * receptors that do not need full decimated Trace arrays (~50× faster on broad
 * odorants like androstenone or isoeugenol).
 */
export function osnEvokedRate(a: number, waveform: StimulusWaveform = "step", receptor?: string): number {
  const level = Math.round(Math.max(0, Math.min(1, a)) * 1000);
  if (level <= 0) return 0;
  const fullKey = `${receptor ?? "_ref"}:${waveform}:${level}`;
  const cachedFull = responseCache.get(fullKey);
  if (cachedFull) return cachedFull.rate;
  const hit = rateCache.get(fullKey);
  if (hit !== undefined) return hit;

  const kin = receptor ? receptorKineticProfile(receptor) : null;
  const P = { ...PARAMS, ...(kin?.params ?? {}) };
  const drive = level / 1000;
  const basalDrive = kin ? kin.basalDrive : 0;
  const stimOn = SIM_DEFAULTS.stimOn;
  const stimOff = SIM_DEFAULTS.stimOff;
  const effStimOn = stimOn + (kin ? kin.onsetLagMs : 0);
  const effStimOff = stimOff + (kin ? kin.onsetLagMs * 0.55 : 0);
  const state: State7 = [0, 0, 0, 0, 0, 0, 0];
  if (basalDrive > 0) {
    for (let k = 0; k < 160; k++) rk4StepInPlace(state, k * 5, 5, false, 0, basalDrive, 0, "step", P);
  }
  const basal = instantRate(state, P).rate;
  const dt = 2;
  const steps = Math.round(stimOff / dt);
  let sum = 0;
  let count = 0;
  for (let i = 0; i <= steps; i++) {
    const t = i * dt;
    if (t >= stimOn && t < stimOff) {
      const r = instantRate(state, P).rate;
      sum += r > basal ? r - basal : 0;
      count++;
    }
    if (i < steps) advanceStepInPlace(state, t, dt, drive, basalDrive, effStimOn, effStimOff, waveform, P);
  }
  const rate = count > 0 ? sum / count : 0;
  if (rateCache.size > 12000) rateCache.clear();
  rateCache.set(fullKey, rate);
  return rate;
}

const responseCache = new Map<string, { trace: Trace; rate: number }>();

/**
 * Memoised OSN response for a drive level (rounded to 0.001), waveform, and
 * optional receptor identity. When `receptor` is supplied, uses receptor-specific
 * transduction kinetics + seeded Erlang-3 renewal spike train for `trace`, and
 * convergent population evoked rate for glomerular input `rate`.
 */
export function osnResponse(
  a: number,
  waveform: StimulusWaveform = "step",
  receptor?: string,
): { trace: Trace; rate: number } {
  const level = Math.round(Math.max(0, Math.min(1, a)) * 1000);
  const key = `${receptor ?? "_ref"}:${waveform}:${level}`;
  let hit = responseCache.get(key);
  if (!hit) {
    if (responseCache.size > 6000) responseCache.clear();
    const trace = simulateOSN(level / 1000, { waveform, receptor });
    const rate = receptor ? ensembleEvokedRate(trace) : meanRate(trace);
    hit = { trace, rate };
    responseCache.set(key, hit);
  }
  return hit;
}
