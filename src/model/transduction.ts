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

function stimulusWave(t: number, active: boolean, drive: number, stimOn: number, waveform: StimulusWaveform, sniffHz: number): number {
  if (!active || drive <= 0) return 0;
  if (waveform === "step") return drive;
  // Respiratory sniff wave: raised half-sine inhalation bouts + baseline mucosal retention
  const phase = ((t - stimOn) / 1000) * sniffHz * 2 * Math.PI;
  const inhalation = Math.max(0, Math.sin(phase));
  return drive * (0.25 + 0.75 * Math.pow(inhalation, 0.85));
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

function rhs(y: State7, s: number, P: TransductionParams): State7 {
  const [G, C, Ca, M, KII, V, W] = y;
  const cPos = Math.max(0, C);
  const caPos = Math.max(0, Ca);
  const mPos = Math.max(0, M);
  const kiiPos = Math.max(0, KII);
  const vClamped = Math.max(0, Math.min(1, V));
  const { iCNG, iTot } = currents(cPos, caPos, mPos, P);

  const dG = (s - G) / P.tauG;
  // ACIII synthesis attenuated by CaMKII; PDE1C breakdown accelerated by Ca²⁺–CaM
  const dC = (P.kSyn * Math.max(0, G)) / (1 + P.alphaCaMK * kiiPos) - P.kDeg * (1 + P.gammaPde * mPos) * cPos;
  const dCa = P.beta * iCNG - caPos / P.tauCa;
  const dM = (caPos - mPos) / P.tauCaM;
  const camkInf = (caPos * caPos) / (caPos * caPos + P.KCaMK * P.KCaMK);
  const dKII = (camkInf - kiiPos) / P.tauCaMK;
  // Conductance-based receptor potential: inward transduction current drives V -> 1 (vRevMv),
  // opposed by passive leak (-V) and somatic spike-frequency adaptation (-gAdapt * W * V).
  const gDrive = P.R * iTot;
  const dV = (-V + gDrive * (1 - vClamped) - P.gAdapt * Math.max(0, W) * vClamped) / P.tauM;
  const span = Math.max(0, Math.min(1, (vClamped - P.vTh) / (P.vSat - P.vTh)));
  const dW = (span - W) / P.tauAdapt;
  return [dG, dC, dCa, dM, dKII, dV, dW];
}

function rk4Substep(y: State7, t: number, dt: number, envAt: (tt: number) => number, P: TransductionParams): State7 {
  const k1 = rhs(y, envAt(t), P);
  const y2 = y.map((v, i) => v + 0.5 * dt * k1[i]) as State7;
  const k2 = rhs(y2, envAt(t + 0.5 * dt), P);
  const y3 = y.map((v, i) => v + 0.5 * dt * k2[i]) as State7;
  const k3 = rhs(y3, envAt(t + 0.5 * dt), P);
  const y4 = y.map((v, i) => v + dt * k3[i]) as State7;
  const k4 = rhs(y4, envAt(t + dt), P);
  return y.map((v, i) => Math.max(0, v + (dt / 6) * (k1[i] + 2 * k2[i] + 2 * k3[i] + k4[i]))) as State7;
}

function advanceStep(
  y: State7,
  t0: number,
  dt: number,
  drive: number,
  stimOn: number,
  stimOff: number,
  waveform: StimulusWaveform,
  P: TransductionParams,
): State7 {
  const t1 = t0 + dt;
  const knots = [t0];
  if (stimOn > t0 + 1e-12 && stimOn < t1 - 1e-12) knots.push(stimOn);
  if (stimOff > t0 + 1e-12 && stimOff < t1 - 1e-12) knots.push(stimOff);
  knots.push(t1);
  let cur = y;
  for (let k = 0; k < knots.length - 1; k++) {
    const a = knots[k];
    const b = knots[k + 1];
    const mid = 0.5 * (a + b);
    const active = mid >= stimOn && mid < stimOff;
    cur = rk4Substep(cur, a, b - a, (tt) => stimulusWave(tt, active, drive, stimOn, waveform, P.sniffHz), P);
  }
  return cur;
}

export function simulateOSN(a: number, opts: SimOptions = {}): Trace {
  const { tMax, stimOn, stimOff, dt, sampleEvery, waveform } = { ...SIM_DEFAULTS, ...opts };
  const P = { ...PARAMS, ...opts.params };
  const drive = Math.max(0, Math.min(1, a));
  let state: State7 = [0, 0, 0, 0, 0, 0, 0];
  let phase = 0;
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
  };

  const every = Math.max(1, Math.round(sampleEvery / dt));
  const steps = Math.round(tMax / dt);

  for (let i = 0; i <= steps; i++) {
    const t = i * dt;
    const [G, C, Ca, M, KII, V] = state;
    const vNorm = Math.max(0, Math.min(1, V));
    const { iCNG, iCl } = currents(C, Ca, M, P);
    const span = (vNorm - P.vTh) / (P.vSat - P.vTh);
    const rate = Math.min(P.fMax, 1000 / Math.max(1, P.refractoryMs)) * Math.max(0, Math.min(1, span));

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
    if (phase >= 1 && t - lastSpike >= P.refractoryMs - 1e-9) {
      out.spikes.push(t);
      lastSpike = t;
      phase -= 1;
    } else if (phase >= 1) {
      phase = 1;
    }

    if (i < steps) {
      state = advanceStep(state, t, dt, drive, stimOn, stimOff, waveform, P);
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

/** Mean firing rate (Hz) while the stimulus is on — the OSN output fed to the bulb. */
export function meanRate(trace: Trace): number {
  const n = trace.spikes.filter((s) => s >= trace.stimOn && s < trace.stimOff).length;
  return n / ((trace.stimOff - trace.stimOn) / 1000);
}

const responseCache = new Map<string, { trace: Trace; rate: number }>();

/** Memoised OSN response for a drive level (rounded to 0.001) and waveform. */
export function osnResponse(a: number, waveform: StimulusWaveform = "step"): { trace: Trace; rate: number } {
  const level = Math.round(Math.max(0, Math.min(1, a)) * 1000);
  const key = `${waveform}:${level}`;
  let hit = responseCache.get(key);
  if (!hit) {
    const trace = simulateOSN(level / 1000, { waveform });
    hit = { trace, rate: meanRate(trace) };
    responseCache.set(key, hit);
  }
  return hit;
}
