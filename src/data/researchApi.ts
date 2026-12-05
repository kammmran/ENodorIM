// Documented Browser & Programmatic Research API (`window.ENodorIM`).
// Exposes molecule lookup, calibrated smell prediction, receptor pharmacology,
// trigeminal chemosensation, evidence graphs, and side-by-side molecule comparison.

import type { AppData } from "./load";
import { loadInferenceArtifacts } from "./inferenceService";
import { loadPredictBundle, predict } from "./predictService";
import { buildCatalogEvidenceGraph } from "../model/evidenceGraph";
import { combineReceptors, computeTemporalMixtureTrajectory } from "../model/mixture";
import { stimulusFromData } from "../model/stimulus";
import { evaluateTrigeminalAndTemporal } from "../model/trigeminal";
import { assessApplicabilityDomain, buildCalibratedOdorProfile, predictHumanPerception } from "../model/uncertainty";
import { loadRDKit, parseMolecule } from "../ui/rdkit";

export interface ENodorIMResearchAPI {
  version: string;
  listCatalogOdorants: () => { id: string; name: string; inchikey: string; smiles: string | null; mw: number | null }[];
  lookupOdorant: (idOrInChIKey: string) => unknown;
  predictSmellFromSmiles: (smiles: string) => Promise<unknown>;
  getReceptorProfile: (gene: string) => unknown;
  getEvidenceGraph: (odorantId: string) => unknown;
  computeMixture: (components: { id: string; fraction: number }[], concMolar?: number) => unknown[];
  computeTemporalMixture: (components: { id: string; fraction: number }[], concMolar?: number) => unknown[];
}

export function attachResearchAPI(data: AppData): ENodorIMResearchAPI {
  const api: ENodorIMResearchAPI = {
    version: "2.0.0",
    listCatalogOdorants: () =>
      data.odorants.map((o) => ({
        id: o.id,
        name: o.name,
        inchikey: o.inchikey,
        smiles: o.smiles,
        mw: o.mw,
      })),
    lookupOdorant: (q: string) => {
      const norm = q.trim().toLowerCase();
      const od =
        data.odorantIndex.get(norm) ??
        data.odorants.find((o) => o.inchikey.toLowerCase() === norm || o.name.toLowerCase() === norm);
      if (!od) return null;
      const pr = data.pairs.get(od.id);
      return {
        odorant: od,
        trigeminal: evaluateTrigeminalAndTemporal({
          odorantId: od.id,
          smiles: od.smiles,
          logKam: od.physics?.log_kam,
          mw: od.mw,
        }),
        agonists: pr?.pairs.filter((p) => p.status === "agonist") ?? [],
        testedCount: pr?.pairs.filter((p) => p.status !== "inconclusive").length ?? 0,
      };
    },
    predictSmellFromSmiles: async (smiles: string) => {
      const [rd, bundle, inf] = await Promise.all([loadRDKit(), loadPredictBundle(), loadInferenceArtifacts()]);
      const parsed = parseMolecule(rd, smiles.trim(), bundle.index.fingerprint.js_options);
      if (!parsed) throw new Error("Invalid SMILES structure");
      const pred = predict(bundle, parsed.smiles, parsed.fingerprint, parsed.inchikey);
      const domain = assessApplicabilityDomain({
        neighborSimilarities: pred.descriptorNeighbours.map((n) => n.similarity),
        smiles: parsed.smiles,
        spec: inf.applicability_domain,
      });
      const calibrated = buildCalibratedOdorProfile({
        rawDescriptors: pred.descriptors,
        exactSensoryLabels: pred.exactDescriptorMatch?.labels,
        exactAtlasCount: pred.exactDescriptorMatch?.sources.length ?? 0,
        activeReceptors: pred.receptors.filter((r) => r.score >= 0.5).map((r) => r.receptor),
        associations: inf.receptor_perception,
        calibration: inf.calibration,
        domain,
      });
      const humanPerception = inf.human_perception_model
        ? predictHumanPerception({
            smiles: parsed.smiles,
            fingerprint: parsed.fingerprint,
            learnedByReceptor: pred.learnedByReceptor,
            descriptors: pred.descriptors,
            model: inf.human_perception_model,
          })
        : null;
      return {
        smiles: parsed.smiles,
        inchikey: parsed.inchikey,
        applicabilityDomain: domain,
        calibratedDescriptors: calibrated,
        humanPerception,
        trigeminal: evaluateTrigeminalAndTemporal({ smiles: parsed.smiles }),
        predictedReceptors: pred.receptors.slice(0, 15),
      };
    },
    getReceptorProfile: (gene: string) => {
      const r = data.receptorIndex.get(gene.toUpperCase());
      return r ?? null;
    },
    getEvidenceGraph: (odorantId: string) => {
      const od = data.odorantIndex.get(odorantId);
      if (!od) return null;
      return buildCatalogEvidenceGraph({
        odorant: od,
        pairs: data.pairs.get(od.id)?.pairs ?? [],
        receptors: data.receptors,
        structures: data.structures,
        genotypeCases: data.genotypeCases,
        builtDate: data.meta.built,
      });
    },
    computeMixture: (components, concMolar = 1e-5) => {
      const resolved = components
        .map((c) => {
          const od = data.odorantIndex.get(c.id);
          if (!od) return null;
          return {
            stimulus: stimulusFromData(od, data.pairs.get(od.id)),
            fraction: c.fraction,
            conc: concMolar * c.fraction,
          };
        })
        .filter((x): x is NonNullable<typeof x> => Boolean(x));
      return combineReceptors(resolved);
    },
    computeTemporalMixture: (components, concMolar = 1e-5) => {
      const metaById = new Map();
      const resolved = components
        .map((c) => {
          const od = data.odorantIndex.get(c.id);
          if (!od) return null;
          metaById.set(od.id, {
            vpPa: od.physics?.vp_pa,
            mw: od.mw,
            logKam: od.physics?.log_kam,
            smiles: od.smiles,
          });
          return {
            stimulus: stimulusFromData(od, data.pairs.get(od.id)),
            fraction: c.fraction,
          };
        })
        .filter((x): x is NonNullable<typeof x> => Boolean(x));
      return computeTemporalMixtureTrajectory({ components: resolved, conc: concMolar, metaById });
    },
  };

  if (typeof window !== "undefined") {
    (window as unknown as { ENodorIM: ENodorIMResearchAPI }).ENodorIM = api;
  }
  return api;
}
