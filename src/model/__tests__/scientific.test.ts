import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import type { GenotypeCase, Odorant, OdorantPairs, PairRecord, Receptor, StructureEntry } from "../../data/types";
import { hill, pairActivation } from "../activation";
import { populationSparseness } from "../bulb";
import { antagonistSuppression, combineReceptors, mixtureStimulus } from "../mixture";
import { DEFAULT_PROFILE } from "../modifiers";
import { simulate } from "../simulation";
import { airFromMucusMolar, cleftRetention, mucusFromAirPpm } from "../sorption";
import { stimulusFromData } from "../stimulus";
import { peak, simulateOSN } from "../transduction";

const load = <T>(f: string): T => JSON.parse(readFileSync(new URL(`../../../data/processed/${f}`, import.meta.url), "utf8"));
const recJson = load<{ receptors: Receptor[]; structures: StructureEntry[] }>("receptors.json");
const receptors = recJson.receptors;
const structures = recJson.structures;
const odorants = load<{ odorants: Odorant[] }>("odorants.json").odorants;
const pairs = load<{ odorants: OdorantPairs[] }>("pairs.json").odorants;
const cases = load<{ cases: GenotypeCase[] }>("genotypes.json").cases;
const order = receptors.map((r) => r.gene);

const stim = (id: string) => stimulusFromData(odorants.find((o) => o.id === id)!, pairs.find((p) => p.odorant === id));

describe("expanded experimental datasets & 2026 cryo-EM structures", () => {
  it("ships 42 odorants with nasal transport physics, pre-rendered SVGs, and 13 experimental OR cryo-EM structures", () => {
    expect(odorants.length).toBe(42);
    for (const o of odorants) {
      expect(o.physics).toBeTruthy();
      expect(Number.isFinite(o.physics!.log_kam)).toBe(true);
      expect(["measured", "predicted"]).toContain(o.physics!.kam_provenance);
      expect(o.svg?.startsWith("<svg")).toBe(true);
    }
    const furaneol = odorants.find((o) => o.id === "furaneol")!;
    expect(furaneol.descriptors.length).toBeGreaterThan(0);
    const andro = odorants.find((o) => o.id === "androstenone")!;
    expect(andro.descriptors.some((d) => d.source === "keller_2012")).toBe(true);
    expect(structures.length).toBeGreaterThanOrEqual(13);
    const s9 = structures.find((s) => s.pdb === "9LE0")!;
    expect(s9).toBeTruthy();
    expect(s9.bundled).toBe(true);
    const lys = s9.contacts?.find((c) => c.residue === "LYS" && c.number === 157);
    expect(lys).toBeTruthy();
    expect(lys!.kind).toBe("covalent (Schiff base)");
    expect(lys!.generic_number).toBe("4.60x60");
  });

  it("includes continuous Hill/efficacy fits from Mainland 2015 DR.tsv", () => {
    const allPairs = pairs.flatMap((o) => o.pairs);
    const withHill = allPairs.filter((p) => p.hill_n !== undefined && p.efficacy !== undefined);
    expect(withHill.length).toBeGreaterThan(10);
    for (const p of withHill) {
      expect(p.hill_n!).toBeGreaterThanOrEqual(0.4);
      expect(p.hill_n!).toBeLessThanOrEqual(3.0);
      expect(p.efficacy!).toBeGreaterThanOrEqual(0.15);
      expect(p.efficacy!).toBeLessThanOrEqual(1.0);
      expect(p.dr_points?.length ?? 0).toBeGreaterThanOrEqual(4);
    }
  });
});

describe("Stage 0: nasal airflow & air–mucus sorption", () => {
  it("exhibits Mozell/Scott chromatographic airflow rescues for strongly sorbed polar odorants", () => {
    // Hydrophilic odorant (vanillin, log K_am < -5): active sniffing substantially boosts cleft delivery
    const vanillin = odorants.find((o) => o.id === "vanillin")!;
    expect(vanillin.physics!.log_kam).toBeLessThan(-4);
    const rRest = cleftRetention(vanillin.physics!.log_kam, "rest");
    const rSniff = cleftRetention(vanillin.physics!.log_kam, "sniff");
    expect(rSniff).toBeGreaterThan(rRest * 1.4);

    // Weakly sorbed hydrophobic odorant (log K_am = -1.5): retention ≈ 1 regardless of flow
    expect(cleftRetention(-1.5, "rest")).toBeCloseTo(1, 6);
    expect(cleftRetention(-1.5, "sniff")).toBeCloseTo(1, 6);
  });

  it("round-trips air ppm <-> mucus molarity below vapor saturation and solubilizes lipophilic musks via OBP2A/mucus", () => {
    const octanal = odorants.find((o) => o.id === "octanal")!;
    expect(octanal.physics!.ome_substrate).toBe("aldehyde");
    const fwd = mucusFromAirPpm(0.05, octanal.physics!, "sniff");
    expect(fwd.exceedsVaporSaturation).toBe(false);
    expect(fwd.omeSurvival).toBeLessThan(1);
    const inv = airFromMucusMolar(fwd.mucusConcM, octanal.physics!, "sniff")!;
    expect(inv.airPpm).toBeCloseTo(0.05, 6);
    expect(inv.odtRatio).not.toBeNull();
    expect(inv.odtRatio!).toBeGreaterThan(1);

    // Muscone (3.2 µM) & androstenone (12 µM): 2-phase OBP2A/mucus lipid solubilization keeps implied air well below 25 °C vapor saturation
    const muscone = odorants.find((o) => o.id === "muscone")!;
    const mSorp = airFromMucusMolar(3.2e-6, muscone.physics!, "rest")!;
    expect(mSorp.obpEnrichment).toBeGreaterThan(1000);
    expect(mSorp.airPpm).toBeLessThan(0.2);
    expect(mSorp.exceedsVaporSaturation).toBe(false);

    const andro = odorants.find((o) => o.id === "androstenone")!;
    const aSorp = airFromMucusMolar(12e-6, andro.physics!, "rest")!;
    expect(aSorp.exceedsVaporSaturation).toBe(false);

    // Enantiomers (R)- and (S)-carvone share identical achiral bulk air-mucus log K_am from Scott 2014
    const rCarv = odorants.find((o) => o.id === "r-carvone")!;
    const sCarv = odorants.find((o) => o.id === "s-carvone")!;
    expect(rCarv.physics!.log_kam).toBeCloseTo(sCarv.physics!.log_kam, 3);
  });
});

describe("In-vivo ciliary gain & out-of-sample ML imputation for untested ORs", () => {
  it("activates OR5A2, OR5AN1, and screening-agonist OR1A1 smoothly for 3.2 µM muscone in in_vivo cilia mode", () => {
    const musc = stim("muscone");
    const vitro = simulate(musc, order, 3.2e-6, DEFAULT_PROFILE, cases, { receptorContext: "in_vitro" });
    const vivo = simulate(musc, order, 3.2e-6, DEFAULT_PROFILE, cases, { receptorContext: "in_vivo" });
    const getA = (res: typeof vivo, g: string) => res.acts.find((x) => x.receptor === g)!.a;

    expect(getA(vitro, "OR1A1")).toBe(0); // step cutoff in raw screening mode
    expect(getA(vivo, "OR1A1")).toBeGreaterThan(0.15); // smooth mass-action response in in-vivo cilia mode
    expect(getA(vivo, "OR5AN1")).toBeGreaterThan(getA(vitro, "OR5AN1"));
    expect(getA(vivo, "OR5A2")).toBeGreaterThan(getA(vitro, "OR5A2"));
  });

  it("imputes only untested ORs with predicted provenance and never overwrites measured M2OR pairs", () => {
    const od = odorants.find((o) => o.id === "bourgeonal")!;
    const pr = pairs.find((p) => p.odorant === "bourgeonal")!;
    const baseStim = stimulusFromData(od, pr, false);
    const impStim = stimulusFromData(od, pr, true);

    expect(impStim.responses.size).toBeGreaterThan(baseStim.responses.size);
    for (const [gene, model] of baseStim.responses) {
      expect(impStim.responses.get(gene)!.provenance).toBe("measured");
      expect(impStim.responses.get(gene)!.state).toBe(model.state);
    }
    for (const [gene, model] of impStim.responses) {
      if (!baseStim.responses.has(gene)) {
        expect(model.provenance).toBe("predicted");
      }
    }
  });
});

describe("Stage 1 & Phase 3: Hill cooperativity, partial agonism & competitive mixture antagonism", () => {
  it("scales plateau by partial-agonist efficacy and slope by Hill n", () => {
    expect(hill(1e-2, 1e-5, 1.5, 0.4)).toBeCloseTo(0.4, 3);
    expect(hill(1e-5, 1e-5, 2.2, 0.6)).toBeCloseTo(0.3, 10);
    // Antagonist alone evokes zero activation
    const antPair: PairRecord = {
      receptor: "OR1D2",
      status: "antagonist",
      quality: "ec50",
      provenance: "measured",
      log_ic50: -5.6,
      n_positive: 0,
      n_experiments: 1,
      dois: [],
      assays: [],
    };
    const act = pairActivation(antPair, 1e-4);
    expect(act.a).toBe(0);
    expect(act.ic50).toBeCloseTo(10 ** -5.6, 8);
  });

  it("suppresses OR1D2 when undecanal (antagonist) competes with bourgeonal (Spehr et al. 2003)", () => {
    const bourg = stim("bourgeonal");
    const undec = stim("undecanal");
    const mix = [
      { stimulus: bourg, fraction: 0.5 },
      { stimulus: undec, fraction: 0.5 },
    ];
    const combined = combineReceptors(mix);
    const or1d2 = combined.find((r) => r.receptor === "OR1D2")!;
    expect(or1d2).toBeTruthy();
    expect(or1d2.antagonised).toBe(true);
    expect(or1d2.suppressed).toBe(true);
    expect(or1d2.efficacy).toBeLessThan(0.1); // ~2.5 µM antagonist strongly outcompetes screening potency
    expect(antagonistSuppression(or1d2, 1e-4)).toBeGreaterThan(0.8);

    // Increasing undecanal fraction monotonically decreases OR1D2 activation in the full simulation
    const aAt = (fUndec: number) => {
      const s = mixtureStimulus([
        { stimulus: bourg, fraction: 1 - fUndec },
        { stimulus: undec, fraction: fUndec },
      ]);
      const res = simulate(s, order, 1e-3, DEFAULT_PROFILE, cases);
      return res.acts.find((x) => x.receptor === "OR1D2")!.a;
    };
    expect(aAt(0.1)).toBeGreaterThan(aAt(0.5));
    expect(aAt(0.5)).toBeGreaterThan(aAt(0.9));
  });

  it("produces partial-agonist overshadowing when a low-efficacy binder competes with a full agonist", () => {
    const makeStim = (id: string, logEc50: number, efficacy: number) =>
      stimulusFromData(
        {
          id,
          name: id,
          inchikey: id,
          m2or_inchikey: id,
          m2or_match: "exact",
          m2or_name: id,
          stereo_alternatives_in_m2or: [],
          cid: null,
          smiles: null,
          formula: null,
          mw: null,
          iupac: null,
          descriptors: [],
          provenance: "measured",
        },
        {
          odorant: id,
          pairs: [
            {
              receptor: "OR1A1",
              status: "agonist",
              quality: "ec50",
              provenance: "measured",
              log_ec50: logEc50,
              efficacy,
              n_positive: 1,
              n_experiments: 1,
              dois: [],
              assays: [],
            },
          ],
          variant_pairs: [],
        },
      );
    const full = makeStim("full", -5, 1.0);
    const partial = makeStim("partial", -6, 0.2); // 10× higher affinity, 0.2 efficacy
    const r = combineReceptors([
      { stimulus: full, fraction: 0.5 },
      { stimulus: partial, fraction: 0.5 },
    ])[0];
    expect(r.suppressed).toBe(true);
    // Exact Singh et al. 2019 identity: e_mix = (1*0.5/1e-5 + 0.2*0.5/1e-6) / (0.5/1e-5 + 0.5/1e-6) = (5e4 + 1e5) / 5.5e5 = 3/11
    expect(r.efficacy).toBeCloseTo(3 / 11, 6);
  });
});

describe("Stages 2–3: RK4 biophysical OSN convergence, cAMP adaptation & sniff waveform", () => {
  it("exhibits 4th-order Runge–Kutta temporal convergence across 3 refined timesteps (ASME V&V 20)", () => {
    // 3-grid refinement r = 2: dt = 2.0 ms (coarse), 1.0 ms (medium), 0.5 ms (fine)
    const qoi = (dt: number) => {
      const tr = simulateOSN(0.6, { dt, sampleEvery: 4 });
      const idx = tr.t.findIndex((t) => t === 600);
      return tr.camp[idx];
    };
    const f3 = qoi(2.0);
    const f2 = qoi(1.0);
    const f1 = qoi(0.5);
    const e32 = Math.abs(f3 - f2);
    const e21 = Math.abs(f2 - f1);
    const pObs = Math.log(e32 / e21) / Math.log(2);
    // Theoretical RK4 order is 4.0; observed order on smooth ODE interval must exceed 3.5
    expect(pObs).toBeGreaterThan(3.5);
    const gciFine = (1.25 * e21) / (Math.pow(2, pObs) - 1) / Math.abs(f1);
    expect(gciFine).toBeLessThan(1e-4);
  });

  it("adapts intraciliary cAMP during a sustained stimulus via CaMKII and Ca²⁺–CaM/PDE1C feedback", () => {
    const tr = simulateOSN(0.8);
    const pk = peak(tr.camp);
    const endIdx = tr.t.findIndex((t) => t >= tr.stimOff - 8);
    expect(tr.camp[endIdx]).toBeLessThan(0.88 * pk);
    expect(peak(tr.camk)).toBeGreaterThan(0.1);
    // Biophysical Vm starts at -65 mV and depolarises toward -5 mV
    expect(tr.vmMv[0]).toBe(-65);
    expect(peak(tr.vmMv)).toBeGreaterThan(-40);
    expect(peak(tr.vmMv)).toBeLessThanOrEqual(-5);
  });

  it("modulates OSN firing rhythmically under 2.5 Hz respiratory sniff pulses", () => {
    const stepTr = simulateOSN(0.5, { waveform: "step" });
    const sniffTr = simulateOSN(0.5, { waveform: "sniff" });
    expect(sniffTr.spikes.length).toBeGreaterThan(0);
    expect(sniffTr.spikes.length).toBeLessThan(stepTr.spikes.length);
  });

  it("generates distinct, reproducible spike-train barcodes for each receptor type even at equal screening drive", () => {
    // Androstenone has 1 dose-response agonist (OR7D4) + many screening-only agonists sharing a = 0.5
    // (OR10A2, OR10Q1, OR1A2, OR1M1, OR1S2, OR2M5, OR4A4P). Every receptor row must have its own
    // physiological spike barcode, onset latency, and refractory-renewal ISI variability.
    const run1 = simulate(stim("androstenone"), order, 1e-4, DEFAULT_PROFILE, cases);
    const run2 = simulate(stim("androstenone"), order, 1e-4, DEFAULT_PROFILE, cases);
    const top8 = run1.raster.slice(0, 8);
    expect(top8.length).toBe(8);

    // Pairwise distinct spike-train barcodes across all 8 receptors
    const signatures = new Set(top8.map((r) => r.spikes.map((s) => s.toFixed(1)).join(",")));
    expect(signatures.size).toBe(8);

    // Spans multiple kinetic phenotypes and distinct first-spike latencies among equal-drive (a = 0.5) ORs
    const equalDrive = top8.filter((r) => Math.abs(r.a - 0.5) < 1e-6);
    expect(equalDrive.length).toBeGreaterThanOrEqual(6);
    const latencies = new Set(equalDrive.map((r) => r.latencyMs));
    expect(latencies.size).toBeGreaterThanOrEqual(4);
    const phenotypes = new Set(run1.raster.map((r) => r.phenotype));
    expect(phenotypes.size).toBeGreaterThanOrEqual(2);

    // Every receptor obeys absolute refractory floor (>= 4.5 ms) and exhibits non-clockwork ISI variability
    for (const row of top8) {
      const evoked = row.spikes.filter((s) => s >= 100 && s < 1100);
      expect(evoked.length).toBeGreaterThan(5);
      const isis = evoked.slice(1).map((s, i) => s - evoked[i]);
      expect(Math.min(...isis)).toBeGreaterThanOrEqual(4.5);
      const meanIsi = isis.reduce((a, b) => a + b, 0) / isis.length;
      const sdIsi = Math.sqrt(isis.reduce((a, b) => a + (b - meanIsi) ** 2, 0) / isis.length);
      expect(sdIsi / meanIsi).toBeGreaterThan(0.12);
    }

    // 100% deterministic across repeated runs (safe for timeline scrubbing)
    expect(run1.raster.map((r) => r.spikes)).toEqual(run2.raster.map((r) => r.spikes));
  });
});

describe("Stages 4–6: divisive bulbar normalisation & piriform concentration invariance", () => {
  it("preserves top glomeruli on broadly tuned odorants (isoeugenol, 62 agonists) while raising sparseness", () => {
    const res = simulate(stim("isoeugenol"), order, 1e-3, DEFAULT_PROFILE, cases);
    expect(res.active.length).toBeGreaterThan(40);
    const activeBulbOut = res.bulbOut.filter((x) => x > 0);
    // Previously active.length/4 wiped out almost all glomeruli; divisive normalisation preserves strong channels
    expect(activeBulbOut.length).toBeGreaterThan(0);
    expect(res.sparseness.after).toBeGreaterThan(res.sparseness.before);
    expect(populationSparseness(res.bulbOut)).toBeCloseTo(res.sparseness.after, 10);
  });

  it("makes piriform cortical identity more concentration-invariant than raw AON/bulbar drive", () => {
    const low = simulate(stim("r-carvone"), order, 3e-5, DEFAULT_PROFILE, cases);
    const high = simulate(stim("r-carvone"), order, 1e-3, DEFAULT_PROFILE, cases);
    const driveRatio = high.drive / low.drive;
    const aonRatio = high.cortex.aon / low.cortex.aon;
    const pirRatio = high.cortex["piriform-frontal"] / low.cortex["piriform-frontal"];
    expect(driveRatio).toBeGreaterThan(2);
    // Piriform recurrent inhibition compresses concentration-driven growth relative to AON and OSN drive
    expect(pirRatio).toBeLessThan(aonRatio);
    expect(pirRatio).toBeLessThan(driveRatio);
  });
});
