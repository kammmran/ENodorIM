import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import type { InferenceArtifacts, ScientificBenchmark } from "../../data/inferenceService";
import type { GenotypeCase, Odorant, OdorantPairs, Receptor, StructureEntry } from "../../data/types";
import { binaryEntropyBits, recommendExperiments } from "../activeLearning";
import { buildCatalogEvidenceGraph } from "../evidenceGraph";
import { byReceptor, scoreAll, type LearnedModel } from "../learned";
import { computeTemporalMixtureTrajectory } from "../mixture";
import { nearest, predictDescriptors, type PredictIndex } from "../predict";
import { stimulusFromData } from "../stimulus";
import { evaluateTrigeminalAndTemporal } from "../trigeminal";
import {
  assessApplicabilityDomain,
  buildCalibratedOdorProfile,
  calibrateProbability,
  canonicalSmilesPhysFeatures,
  predictHumanPerception,
} from "../uncertainty";

const load = <T>(f: string): T =>
  JSON.parse(readFileSync(new URL(`../../../data/processed/${f}`, import.meta.url), "utf8"));

const inf = load<InferenceArtifacts>("inference_artifacts.json");
const sb = load<ScientificBenchmark>("scientific_benchmark.json");
const odorants = load<{ odorants: Odorant[] }>("odorants.json").odorants;
const pairs = load<{ odorants: OdorantPairs[] }>("pairs.json").odorants;
const recJson = load<{ receptors: Receptor[]; structures: StructureEntry[] }>("receptors.json");
const cases = load<{ cases: GenotypeCase[] }>("genotypes.json").cases;

describe("Uncertainty calibration, split-conformal coverage & applicability domain", () => {
  it("reduces ECE via isotonic calibration and achieves finite-sample ~90% conformal coverage on held-out Murcko scaffolds", () => {
    expect(inf.calibration.calibrated_ece).toBeLessThan(inf.calibration.raw_ece);
    expect(inf.calibration.empirical_coverage_90).toBeGreaterThanOrEqual(0.87);
    expect(sb.odor_prediction.random_split.auroc).toBeGreaterThan(sb.odor_prediction.scaffold_split.auroc);

    // Monotone calibration check
    const pLow = calibrateProbability(0.1, inf.calibration);
    const pMid = calibrateProbability(0.4, inf.calibration);
    const pHigh = calibrateProbability(0.8, inf.calibration);
    expect(pLow).toBeLessThanOrEqual(pMid);
    expect(pMid).toBeLessThanOrEqual(pHigh);
  });

  it("classifies in-domain, borderline, OOD scaffolds, and flags non-volatile heavy/polar molecules", () => {
    const inDom = assessApplicabilityDomain({
      neighborSimilarities: [0.75, 0.65, 0.6],
      smiles: "COc1cc(C=O)ccc1O",
      spec: inf.applicability_domain,
    });
    expect(inDom.status).toBe("in_domain");
    expect(inDom.odorousLikelihood).toBe("odorous");

    const oodNonVolatile = assessApplicabilityDomain({
      neighborSimilarities: [0.18, 0.15],
      // Sucrose-like heavy polyhydroxylated molecule -> exceeds MW & TPSA volatility limit
      smiles: "OCC1OC(OC2(CO)OC(CO)C(O)C2O)C(O)C(O)C1O",
      spec: inf.applicability_domain,
    });
    expect(oodNonVolatile.status).toBe("out_of_domain");
    expect(oodNonVolatile.odorousLikelihood).toBe("low_volatility_warning");
    expect(oodNonVolatile.warnings.length).toBeGreaterThan(0);
  });

  it("decomposes descriptor confidence into sensory, receptor, and similarity shares summing to 1", () => {
    const dom = assessApplicabilityDomain({
      neighborSimilarities: [1.0],
      smiles: "CC1CCCC(=O)CCCCCCCCCC1",
      spec: inf.applicability_domain,
      isMeasuredCatalog: true,
    });
    const prof = buildCalibratedOdorProfile({
      rawDescriptors: [
        { label: "musk", weight: 0.72 },
        { label: "woody", weight: 0.22 },
      ],
      exactSensoryLabels: ["musk"],
      exactAtlasCount: 3,
      hasHumanPanel: true,
      activeReceptors: ["OR5AN1", "OR5A2"],
      associations: inf.receptor_perception,
      calibration: inf.calibration,
      domain: dom,
    });
    expect(prof.length).toBe(2);
    const musk = prof.find((d) => d.label === "musk")!;
    expect(musk.confidenceTier).toBe("high");
    expect(musk.inConformalSet90).toBe(true);
    expect(musk.linkedReceptors.some((r) => r.receptor === "OR5AN1" && r.causal)).toBe(true);
    const sumShares = musk.decomposition.sensory + musk.decomposition.receptor + musk.decomposition.similarity;
    expect(sumShares).toBeCloseTo(1.0, 2);
  });
});

describe("Separate CN V trigeminal subsystem & temporal habituation", () => {
  it("separates TRPM8 cooling and TRPA1 pungency from pure CN I olfactory ligands", () => {
    const menthol = evaluateTrigeminalAndTemporal({ odorantId: "l-menthol", concMolar: 1e-4 });
    expect(menthol.hasTrigeminal).toBe(true);
    expect(menthol.channels.some((c) => c.channel === "TRPM8")).toBe(true);

    const decenal = evaluateTrigeminalAndTemporal({ odorantId: "trans-2-decenal", concMolar: 1e-4 });
    expect(decenal.channels.some((c) => c.channel === "TRPA1")).toBe(true);

    const vanillin = evaluateTrigeminalAndTemporal({ odorantId: "vanillin", concMolar: 1e-5, mw: 152.1 });
    expect(vanillin.hasTrigeminal).toBe(false);
    expect(menthol.temporalDynamics.habituationHalfLifeSec).toBeGreaterThan(
      vanillin.temporalDynamics.habituationHalfLifeSec,
    );
  });
});

describe("Evidence graph, contradiction tracking & active learning", () => {
  it("preserves M2OR inconclusive conflicts and OR7D4 genotype splits in the evidence graph", () => {
    const andro = odorants.find((o) => o.id === "androstenone")!;
    const androPairs = pairs.find((p) => p.odorant === "androstenone")!.pairs;
    const graph = buildCatalogEvidenceGraph({
      odorant: andro,
      pairs: androPairs,
      receptors: recJson.receptors,
      structures: recJson.structures,
      genotypeCases: cases,
      builtDate: "2026-12-05",
    });
    expect(graph.nodes.length).toBeGreaterThan(5);
    expect(graph.contradictions.some((c) => c.kind === "receptor_assay_conflict")).toBe(true);
    expect(graph.contradictions.some((c) => c.kind === "genotype_perceptual_split")).toBe(true);
  });

  it("computes exact Shannon binary entropy and prioritizes high-gain untested assays", () => {
    expect(binaryEntropyBits(0.5)).toBeCloseTo(1.0, 5);
    expect(binaryEntropyBits(0.99)).toBeLessThan(0.1);

    const recs = recommendExperiments({
      moleculeName: "test-musk",
      testedReceptors: new Set(["OR1A1"]),
      inconclusiveReceptors: ["OR5A2"],
      candidatePredictions: [
        { receptor: "OR5AN1", prob: 0.52, auc: 0.85 },
        { receptor: "OR2W1", prob: 0.95, auc: 0.72 },
      ],
      topDescriptors: ["musk"],
      associations: inf.receptor_perception,
      hasHumanPanel: false,
    });
    expect(recs.length).toBeGreaterThanOrEqual(2);
    expect(recs[0].rank).toBe(1);
    expect(recs.some((r) => r.target === "OR5A2")).toBe(true);
    expect(recs.some((r) => r.target === "OR5AN1")).toBe(true);
  });
});

describe("ENodorIM 2.0 conformal usefulness, external validation, perception engine & temporal mixtures", () => {
  it("exports conformal set-size quantiles, class-conditional coverage, and 4 scaffold families", () => {
    const cal = sb.odor_prediction.calibration;
    expect(cal.conformal_median_set_size).toBeGreaterThan(0);
    expect(cal.conformal_iqr_set_size?.length).toBe(2);
    expect((cal.class_conditional_coverage ?? []).length).toBe(12);
    expect((cal.scaffold_family_breakdown ?? []).length).toBe(4);
  });

  it("reports zero-leakage external validation across Dravnieks 1985, Wakayama 2019, Keller 2012, and Arshamian 2022", () => {
    expect(sb.external_validation).toBeDefined();
    const drav = sb.external_validation!.descriptor_panels.find((p) => p.id === "dravnieks_1985")!;
    expect(drav.auroc).toBeGreaterThan(0.65);
    expect(drav.top3_hit_rate).toBeGreaterThan(0.8);

    const wakNovel = sb.external_validation!.psychophysical_cohorts.find((c) => c.id === "wakayama_2019_novel")!;
    expect(wakNovel.n_novel_skeletons).toBeGreaterThan(150);
    expect(wakNovel.spearman_rho).toBeGreaterThan(0.25);

    const arsh = sb.external_validation!.psychophysical_cohorts.find((c) => c.id === "arshamian_2022_global")!;
    expect(arsh.spearman_rho).toBeGreaterThan(0.6);
  });

  it("predicts continuous human pleasantness, intensity, SD, and 90% conformal intervals from packed Morgan fingerprints", () => {
    const pIndex = load<PredictIndex>("predict_index.json");
    const pModel = load<LearnedModel>("predict_model.json");
    const fpBin = new Uint8Array(readFileSync(new URL("../../../data/processed/predict_fp.bin", import.meta.url)));
    const nb = pIndex.fingerprint.n_bytes;

    const scoreMol = (inchikeyPrefix: string) => {
      const idx = pIndex.descriptors.molecules.findIndex((m) => m.inchikey.startsWith(inchikeyPrefix));
      expect(idx).toBeGreaterThanOrEqual(0);
      const mol = pIndex.descriptors.molecules[idx];
      const off = (pIndex.descriptors.offset + idx) * nb;
      const fp = fpBin.slice(off, off + nb);
      const learned = byReceptor(scoreAll(pModel, fp));
      const dn = nearest(fp, fpBin, pIndex.descriptors.molecules, pIndex.descriptors.offset, nb, {
        k: 25,
        exclude: mol.inchikey,
      });
      return predictHumanPerception({
        smiles: mol.smiles,
        fingerprint: fp,
        learnedByReceptor: learned,
        descriptors: predictDescriptors(dn),
        model: inf.human_perception_model!,
      });
    };

    // Vanillin (MWOOGOJBHIARFG) vs Isovaleric acid (GWYFCOCPABKNJV)
    const vanillinPercept = scoreMol("MWOOGOJBHIARFG");
    const isovalericPercept = scoreMol("GWYFCOCPABKNJV");

    expect(vanillinPercept.pleasantness).toBeGreaterThan(isovalericPercept.pleasantness + 10);
    expect(vanillinPercept.pleasantnessCi90[0]).toBeLessThanOrEqual(vanillinPercept.pleasantness);
    expect(vanillinPercept.pleasantnessCi90[1]).toBeGreaterThanOrEqual(vanillinPercept.pleasantness);
    expect(vanillinPercept.intensityCi90[0]).toBeLessThanOrEqual(vanillinPercept.intensity);
    expect(vanillinPercept.intensityCi90[1]).toBeGreaterThanOrEqual(vanillinPercept.intensity);
    expect(canonicalSmilesPhysFeatures("COc1cc(C=O)ccc1O", new Uint8Array(nb)).length).toBe(12);
  });

  it("models dynamic temporal mixture shift from volatile top notes (0 s) to low-VP base notes (30 min) with hypothesis tags", () => {
    const oct = odorants.find((o) => o.id === "octanal")!;
    const van = odorants.find((o) => o.id === "vanillin")!;
    const octStim = stimulusFromData(oct, pairs.find((p) => p.odorant === "octanal"));
    const vanStim = stimulusFromData(van, pairs.find((p) => p.odorant === "vanillin"));

    const metaById = new Map([
      ["octanal", { vpPa: oct.physics?.vp_pa ?? 157, mw: oct.mw, logKam: oct.physics?.log_kam, smiles: oct.smiles }],
      ["vanillin", { vpPa: van.physics?.vp_pa ?? 0.0157, mw: van.mw, logKam: van.physics?.log_kam, smiles: van.smiles }],
    ]);

    const traj = computeTemporalMixtureTrajectory({
      components: [
        { stimulus: octStim, fraction: 1 },
        { stimulus: vanStim, fraction: 1 },
      ],
      conc: 1e-4,
      metaById,
    });

    expect(traj.length).toBe(4);
    expect(traj[0].hypothesisStatus).toBe("computational_hypothesis");
    const van0 = traj[0].componentShares.find((c) => c.id === "vanillin")!.perceptualDriveShare;
    const van30m = traj[3].componentShares.find((c) => c.id === "vanillin")!.perceptualDriveShare;
    expect(van30m).toBeGreaterThan(van0);

    // Check explicit hypothesis flag on motif-based CN V prediction
    const motifTrig = evaluateTrigeminalAndTemporal({ smiles: "C=CC=O" });
    expect(motifTrig.channels[0].isHypothesis).toBe(true);
    expect(motifTrig.temporalDynamics.isComputationalHypothesis).toBe(true);
  });
});
