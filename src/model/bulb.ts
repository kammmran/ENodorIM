// Olfactory bulb circuit model: glomerular convergence, periglomerular/short-axon
// global divisive normalisation, and mitral–granule contrast enhancement.
//
// Axons of OSNs expressing the same OR converge on ~16 glomeruli per bulb in
// humans (>5,500 glomeruli total; Maresh et al. 2008, doi:10.1371/journal.pone.0002640).
// Because the human OR → glomerulus spatial map is unknown, positions here are
// a family-ordered schematic layout.
//
// Crucially, interglomerular gain control in the mammalian/insect bulb operates
// broadly via short-axon and periglomerular interneuron networks implementing
// divisive normalisation (Olsen, Bhandawat & Wilson, Neuron 2010,
// doi:10.1016/j.neuron.2010.04.009; Banerjee et al., Neuron 2015,
// doi:10.1016/j.neuron.2015.06.019; Cleland & Sethupathy 2006), followed by
// granule-cell lateral inhibition that sharpens contrast without wiping out
// broadly activating odorants.

export interface GlomerulusPos {
  receptor: string;
  x: number; // 0–1
  y: number; // 0–1
}

/** Place glomeruli on concentric elliptical rings in receptor (family) order. */
export function bulbLayout(order: string[], rings = 4): GlomerulusPos[] {
  const n = order.length;
  const perRing: number[] = [];
  const weights = Array.from({ length: rings }, (_, r) => 1 - r * 0.18);
  const wsum = weights.reduce((a, b) => a + b, 0);
  let left = n;
  for (let r = 0; r < rings; r++) {
    const k = r === rings - 1 ? left : Math.round((n * weights[r]) / wsum);
    perRing.push(k);
    left -= k;
  }
  const out: GlomerulusPos[] = [];
  let idx = 0;
  for (let r = 0; r < rings; r++) {
    const rx = 0.46 - r * 0.075;
    const ry = 0.42 - r * 0.075;
    for (let k = 0; k < perRing[r]; k++) {
      const th = (2 * Math.PI * k) / perRing[r] - Math.PI / 2 + (r % 2) * (Math.PI / perRing[r]);
      out.push({ receptor: order[idx++], x: 0.5 + rx * Math.cos(th), y: 0.5 + ry * Math.sin(th) });
    }
  }
  return out;
}

export interface InhibitionOptions {
  /** Strength of mitral–granule surround/contrast subtraction (0 = off). */
  w?: number;
  /** Width of local surround kernel in layout units. */
  sigma?: number;
  /** Strength of short-axon/periglomerular global divisive pool (Olsen & Wilson 2010). */
  divisiveGain?: number;
  /** Reference pool size for global divisive normalisation. */
  poolScale?: number;
}

export function lateralInhibition(input: number[], pos: GlomerulusPos[], opts: InhibitionOptions = {}): number[] {
  const w = opts.w ?? 0.42;
  const s2 = 2 * (opts.sigma ?? 0.12) ** 2;
  const divGain = opts.divisiveGain ?? 0.85;
  const poolScale = opts.poolScale ?? 12;
  const n = input.length;
  const out = new Array<number>(n).fill(0);

  const activeIdx: number[] = [];
  let totalIn = 0;
  for (let i = 0; i < n; i++) {
    if (input[i] > 0) {
      activeIdx.push(i);
      totalIn += input[i];
    }
  }
  if (!activeIdx.length) return out;

  // Stage 1: Global divisive normalisation across the glomerular population
  // (short-axon / periglomerular network; layout-independent gain control).
  const divDenom = 1 + divGain * (totalIn / poolScale);
  const norm = input.map((x) => (x > 0 ? x / divDenom : 0));
  const meanActive = norm.reduce((s, x) => s + x, 0) / activeIdx.length;

  // Stage 2: Mitral–granule contrast enhancement combining local surround and
  // non-topographic population mean inhibition (bounded so strong glomeruli survive).
  for (const i of activeIdx) {
    let num = 0;
    let den = 0;
    for (let j = 0; j < n; j++) {
      if (j === i) continue;
      const dx = pos[i].x - pos[j].x;
      const dy = pos[i].y - pos[j].y;
      const k = Math.exp(-(dx * dx + dy * dy) / s2);
      den += k;
      num += k * norm[j];
    }
    const localSurround = den > 0 ? num / den : 0;
    const inhib = w * (0.55 * localSurround * Math.min(3, Math.max(1, activeIdx.length / 4)) + 0.45 * meanActive);
    out[i] = Math.max(0, norm[i] - inhib);
  }
  return out;
}

/** Fraction of total activity carried by the strongest k glomeruli. */
export function topShare(values: number[], k = 3): number {
  const total = values.reduce((a, b) => a + b, 0);
  if (total <= 0) return 0;
  const top = [...values]
    .sort((a, b) => b - a)
    .slice(0, k)
    .reduce((a, b) => a + b, 0);
  return top / total;
}

/**
 * Treves–Rolls population sparseness in [0, 1] (0 = uniform across all channels,
 * 1 = single active channel). Standard metric in olfactory bulb & piriform coding.
 */
export function populationSparseness(values: number[]): number {
  const n = values.length;
  if (n <= 1) return 0;
  let sum = 0;
  let sumSq = 0;
  for (const v of values) {
    const x = Math.max(0, v);
    sum += x;
    sumSq += x * x;
  }
  if (sum <= 0 || sumSq <= 0) return 0;
  const ratio = (sum / n) ** 2 / (sumSq / n);
  return Math.max(0, Math.min(1, (1 - ratio) / (1 - 1 / n)));
}
