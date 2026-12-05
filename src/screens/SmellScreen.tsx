import { Suspense, lazy, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { loadInferenceArtifacts, type InferenceArtifacts } from "../data/inferenceService";
import { useData } from "../data/load";
import {
  DRAWN_ID,
  combinedScore,
  loadPredictBundle,
  predict,
  searchDescriptorLibrary,
  type PredictBundle,
  type Prediction,
} from "../data/predictService";
import type { DravnieksDescriptors, KellerDescriptors, LeffingwellDescriptors, Odorant } from "../data/types";
import { recommendExperiments } from "../model/activeLearning";
import { formatConc } from "../model/activation";
import { EVIDENCE_LABEL } from "../model/evidence";
import { buildCatalogEvidenceGraph } from "../model/evidenceGraph";
import { SCORE_THRESHOLD, type IndexMolecule } from "../model/predict";
import { simulate } from "../model/simulation";
import { formatPpm } from "../model/sorption";
import { genotypeCasesFor } from "../model/stimulus";
import { evaluateTrigeminalAndTemporal } from "../model/trigeminal";
import { assessApplicabilityDomain, buildCalibratedOdorProfile, predictHumanPerception } from "../model/uncertainty";
import { useStimulus } from "../data/useOdorant";
import { go } from "../state/router";
import { useStore } from "../state/store";
import { usePalette } from "../ui/colors";
import { ConcentrationSlider, Seg } from "../ui/Controls";
import { ExportButtons } from "../ui/ExportButtons";
import {
  ActiveLearningCard,
  CalibratedConfidenceCard,
  DomainBadge,
  EvidenceGraphAndContradictionsCard,
  HumanPerceptionCard,
  ReceptorExplainabilityCard,
  TrigeminalAndTemporalCard,
} from "../ui/InferencePanels";
import { Molecule } from "../ui/Molecule";
import { GridLegend, ReceptorGrid } from "../ui/ReceptorGrid";
import { Cite, Prov } from "../ui/Refs";
import { loadRDKit, parseMolecule } from "../ui/rdkit";

const LazySketcher = lazy(() => import("../ui/Sketcher").then((m) => ({ default: m.Sketcher })));
const LazyInlineSimulation = lazy(() =>
  import("./InlineSimulation").then((m) => ({ default: m.InlineSimulation })),
);

const KELLER_DOI = "10.1186/s12868-016-0287-2";
const KELLER_2012_DOI = "10.1186/1471-2202-13-122";

const ATLAS_LABELS: Record<string, string> = {
  leffingwell: "Leffingwell",
  goodscents: "GoodScents",
  arctander_1960: "Arctander 1960",
  flavornet: "Flavornet",
  aromadb: "AromaDB",
  sigma_2014: "Sigma F&F",
};

const LITERATURE_SMELL: Record<string, { words: string[]; source: string; doi?: string }> = {
  androstenone: {
    words: ["urinous", "sweaty", "woody", "floral (genotype-dependent)"],
    source: "Human psychophysics across OR7D4 genotypes (Keller et al. 2007)",
    doi: "10.1038/nature06162",
  },
  bourgeonal: {
    words: ["lily of the valley", "floral", "fresh", "watery"],
    source: "Canonical muguet aldehyde (Spehr et al. 2003; Olsson & Laska 2010)",
    doi: "10.1126/science.1080376",
  },
  "s-carvone": {
    words: ["caraway", "spicy", "herbal", "rye"],
    source: "Enantiomer-specific odor quality (+)-carvone vs (−)-carvone spearmint",
  },
};

const EXAMPLES: { name: string; smiles: string; note: string }[] = [
  { name: "Eugenol", smiles: "COc1cc(CC=C)ccc1O", note: "clove, spicy" },
  { name: "Linalool", smiles: "CC(C)=CCCC(C)(O)C=C", note: "lavender, floral" },
  { name: "2-Phenylethanol", smiles: "OCCc1ccccc1", note: "rose, honey" },
  { name: "Menthol", smiles: "CC1CCC(C(C)C)C(O)C1", note: "peppermint, cooling" },
  { name: "Isoamyl acetate", smiles: "CC(C)CCOC(C)=O", note: "banana, pear" },
  { name: "Hexanal", smiles: "CCCCCC=O", note: "fresh-cut grass" },
  { name: "Coumarin", smiles: "O=c1ccc2ccccc2o1", note: "tonka, sweet hay" },
];

type Status =
  | { kind: "idle" }
  | { kind: "loading"; what: string }
  | { kind: "error"; message: string }
  | { kind: "ready" };

function topSmellWords(o: Odorant, max = 6): string[] {
  const counts = new Map<string, number>();
  const rank = new Map<string, number>();
  for (const d of o.descriptors) {
    if ("labels" in d) {
      d.labels.forEach((w, idx) => {
        const k = w.toLowerCase();
        counts.set(k, (counts.get(k) ?? 0) + 1);
        if (!rank.has(k)) rank.set(k, idx);
      });
    }
  }
  if (counts.size > 0) {
    return [...counts.keys()]
      .sort((a, b) => (counts.get(b)! - counts.get(a)!) || (rank.get(a)! - rank.get(b)!))
      .slice(0, max);
  }
  const keller =
    o.descriptors.find((d): d is KellerDescriptors => d.source === "keller_2016") ??
    o.descriptors.find((d): d is KellerDescriptors => d.source === "keller_2012");
  if (keller && Object.keys(keller.descriptors).length) return Object.keys(keller.descriptors).slice(0, max);
  const drav = o.descriptors.find((d): d is DravnieksDescriptors => d.source === "dravnieks_1985");
  if (drav) return Object.keys(drav.applicability).map((w) => w.toLowerCase()).slice(0, max);
  const lit = LITERATURE_SMELL[o.id];
  if (lit) return lit.words.slice(0, max);
  return [];
}

export function SmellScreen({ initialMode = "catalog" }: { initialMode?: "catalog" | "custom" }) {
  const data = useData();
  const pal = usePalette();
  const storeOdorantId = useStore((s) => s.odorantId);
  const logConc = useStore((s) => s.logConc);
  const profile = useStore((s) => s.profile);
  const sniffRegime = useStore((s) => s.sniffRegime);
  const waveform = useStore((s) => s.waveform);
  const receptorContext = useStore((s) => s.receptorContext);
  const drawn = useStore((s) => s.drawn);
  const setOdorant = useStore((s) => s.setOdorant);
  const setDrawn = useStore((s) => s.setDrawn);
  const setGenotype = useStore((s) => s.setGenotype);

  const catalogId = data.odorantIndex.has(storeOdorantId) ? storeOdorantId : "vanillin";

  const [sourceMode, setSourceMode] = useState<"catalog" | "custom">(
    initialMode === "custom" || storeOdorantId === DRAWN_ID ? "custom" : "catalog",
  );
  const [customTab, setCustomTab] = useState<"draw" | "smiles" | "search">("draw");
  const [catalogFilter, setCatalogFilter] = useState("");

  const [smilesInput, setSmilesInput] = useState(drawn?.smiles ?? EXAMPLES[0].smiles);
  const [customName, setCustomName] = useState(drawn?.name ?? EXAMPLES[0].name);
  const [prediction, setPrediction] = useState<Prediction | null>(drawn?.prediction ?? null);
  const [status, setStatus] = useState<Status>({ kind: drawn?.prediction ? "ready" : "idle" });
  const [libQuery, setLibQuery] = useState("");
  const [libHits, setLibHits] = useState<IndexMolecule[]>([]);
  const [atlasMolCount, setAtlasMolCount] = useState<number>(7135);
  const [infArt, setInfArt] = useState<InferenceArtifacts | null>(null);
  const [showSimDrawer, setShowSimDrawer] = useState(false);

  const bundleRef = useRef<PredictBundle | null>(null);

  useEffect(() => {
    loadInferenceArtifacts().then(setInfArt, () => {});
  }, []);

  useEffect(() => {
    if (initialMode === "custom") setSourceMode("custom");
  }, [initialMode]);

  const runPredict = useCallback(
    async (smiles: string, label: string) => {
      const trimmed = smiles.trim();
      if (!trimmed) {
        setPrediction(null);
        setStatus({ kind: "idle" });
        return;
      }
      try {
        setStatus({
          kind: "loading",
          what: bundleRef.current ? "Computing smell & receptor profile" : "Loading 6-atlas smell library (7,135 molecules)",
        });
        const [rd, bundle] = await Promise.all([
          loadRDKit(),
          bundleRef.current ? Promise.resolve(bundleRef.current) : loadPredictBundle(),
        ]);
        bundleRef.current = bundle;
        setAtlasMolCount(bundle.index.descriptors.count);
        const parsed = parseMolecule(rd, trimmed, bundle.index.fingerprint.js_options);
        if (!parsed) {
          setPrediction(null);
          setStatus({
            kind: "error",
            message: "Could not parse that chemical structure. Check the SMILES syntax or sketch it on the canvas.",
          });
          return;
        }
        const p = predict(bundle, parsed.smiles, parsed.fingerprint, parsed.inchikey);
        const resolvedName =
          label && label !== "Drawn molecule" && label !== "Custom molecule"
            ? label
            : p.exactDescriptorMatch?.name ?? p.knownAs?.name ?? (label || "Custom molecule");
        setPrediction(p);
        setDrawn({ name: resolvedName, smiles: parsed.smiles, prediction: p });
        setStatus({ kind: "ready" });
      } catch (e) {
        setStatus({ kind: "error", message: e instanceof Error ? e.message : String(e) });
      }
    },
    [setDrawn],
  );

  // Run prediction automatically when switching into custom mode or editing SMILES.
  useEffect(() => {
    if (sourceMode !== "custom") return;
    if (customTab === "draw" && prediction && prediction.smiles === smilesInput.trim()) return;
    const delay = customTab === "smiles" ? 380 : 60;
    const t = setTimeout(() => void runPredict(smilesInput, customName), delay);
    return () => clearTimeout(t);
  }, [sourceMode, customTab, smilesInput, customName, prediction, runPredict]);

  // Load 3,522-molecule search index when user opens the library search tab.
  useEffect(() => {
    if (sourceMode !== "custom" || customTab !== "search") return;
    let cancelled = false;
    const load = async () => {
      const b = bundleRef.current ?? (await loadPredictBundle());
      bundleRef.current = b;
      if (!cancelled) {
        setAtlasMolCount(b.index.descriptors.count);
        setLibHits(searchDescriptorLibrary(b, libQuery, 12));
      }
    };
    void load();
    return () => {
      cancelled = true;
    };
  }, [sourceMode, customTab, libQuery]);

  const filteredCatalog = useMemo(() => {
    const q = catalogFilter.trim().toLowerCase();
    if (!q) return data.odorants;
    return data.odorants.filter((o) => {
      if (o.name.toLowerCase().includes(q)) return true;
      return topSmellWords(o, 12).some((w) => w.toLowerCase().includes(q));
    });
  }, [data.odorants, catalogFilter]);

  const activeTargetId = sourceMode === "custom" ? DRAWN_ID : catalogId;
  const catalogOdorant = data.odorantIndex.get(catalogId) ?? data.odorants[0];
  const stimulus = useStimulus(activeTargetId);

  const sim = useMemo(() => {
    if (!stimulus) return null;
    const phys = sourceMode === "catalog" ? (catalogOdorant.physics ?? null) : null;
    return simulate(stimulus, data.order, 10 ** logConc, profile, data.genotypeCases, {
      physics: phys,
      sniffRegime,
      waveform,
      receptorContext,
    });
  }, [stimulus, sourceMode, catalogOdorant, data.order, data.genotypeCases, logConc, profile, sniffRegime, waveform, receptorContext]);

  const matchingCatalogOdorant = useMemo(() => {
    if (sourceMode !== "custom" || !prediction?.inchikey) return null;
    return data.odorants.find((o) => o.inchikey === prediction.inchikey) ?? null;
  }, [sourceMode, prediction, data.odorants]);

  const selectCatalog = (id: string) => {
    setSourceMode("catalog");
    setOdorant(id);
    if (window.location.hash.startsWith("#/draw")) go("/");
  };

  const openFullSimulator = () => {
    setOdorant(sourceMode === "custom" ? DRAWN_ID : catalogId);
    useStore.getState().setTime(0);
    go("/simulate");
  };

  // Catalog sensory descriptors across all atlases & human panels
  const catalogAtlases = catalogOdorant.descriptors.filter(
    (d): d is LeffingwellDescriptors => "labels" in d,
  );
  const keller =
    catalogOdorant.descriptors.find((d): d is KellerDescriptors => d.source === "keller_2016") ??
    catalogOdorant.descriptors.find((d): d is KellerDescriptors => d.source === "keller_2012");
  const drav = catalogOdorant.descriptors.find((d): d is DravnieksDescriptors => d.source === "dravnieks_1985");
  const phys = catalogOdorant.physics ?? null;
  const cases = sourceMode === "catalog" ? genotypeCasesFor(catalogOdorant.id, data.genotypeCases) : [];

  // Custom predicted receptors
  const predictedReceptors = useMemo(() => {
    if (!prediction) return [];
    return prediction.receptors
      .map((r) => ({ ...r, combined: combinedScore(prediction, r.receptor, r.score) }))
      .filter((r) => r.combined.score >= SCORE_THRESHOLD)
      .sort((a, b) => b.combined.score - a.combined.score);
  }, [prediction]);

  const gridValues = useMemo(() => {
    if (!sim) return [];
    return sim.acts.map((act) => ({ mode: "activation" as const, act }));
  }, [sim]);

  // Scientific inference layer: Applicability Domain, Calibrated Probabilities, Conformal Set,
  // CN V Trigeminal subsystem, Evidence Graph & Active Learning
  const domainAssessment = useMemo(() => {
    if (sourceMode === "catalog") {
      return assessApplicabilityDomain({
        neighborSimilarities: [1.0],
        smiles: catalogOdorant.smiles,
        mw: catalogOdorant.mw,
        tpsa: phys?.tpsa ?? null,
        transportProb: phys?.transport_prob ?? null,
        spec: infArt?.applicability_domain,
        isMeasuredCatalog: true,
      });
    }
    return assessApplicabilityDomain({
      neighborSimilarities: prediction?.descriptorNeighbours.map((n) => n.similarity) ?? [],
      smiles: smilesInput,
      spec: infArt?.applicability_domain,
      isMeasuredCatalog: false,
    });
  }, [sourceMode, catalogOdorant, phys, prediction, smilesInput, infArt]);

  const activeReceptorGenes = useMemo(
    () =>
      sourceMode === "catalog"
        ? (sim?.active.map((x) => x.receptor) ?? [])
        : predictedReceptors.map((r) => r.receptor),
    [sourceMode, sim, predictedReceptors],
  );

  const calibratedProfile = useMemo(() => {
    if (sourceMode === "catalog") {
      const words = topSmellWords(catalogOdorant, 8);
      return buildCalibratedOdorProfile({
        rawDescriptors: words.map((w, i) => ({ label: w, weight: Math.max(0.25, 0.78 - i * 0.08) })),
        exactSensoryLabels: words,
        exactAtlasCount: catalogAtlases.length,
        hasHumanPanel: Boolean(keller || drav),
        activeReceptors: activeReceptorGenes,
        associations: infArt?.receptor_perception ?? [],
        calibration: infArt?.calibration,
        domain: domainAssessment,
      });
    }
    if (!prediction) return [];
    return buildCalibratedOdorProfile({
      rawDescriptors: prediction.descriptors,
      exactSensoryLabels: prediction.exactDescriptorMatch?.labels,
      exactAtlasCount: prediction.exactDescriptorMatch?.sources.length ?? 0,
      hasHumanPanel: false,
      activeReceptors: activeReceptorGenes,
      associations: infArt?.receptor_perception ?? [],
      calibration: infArt?.calibration,
      domain: domainAssessment,
    });
  }, [sourceMode, catalogOdorant, catalogAtlases, keller, drav, prediction, activeReceptorGenes, infArt, domainAssessment]);

  const trigeminalReport = useMemo(
    () =>
      sourceMode === "catalog"
        ? evaluateTrigeminalAndTemporal({
            odorantId: catalogOdorant.id,
            smiles: catalogOdorant.smiles,
            concMolar: 10 ** logConc,
            logKam: phys?.log_kam,
            mw: catalogOdorant.mw,
          })
        : evaluateTrigeminalAndTemporal({
            smiles: smilesInput,
            concMolar: 10 ** logConc,
          }),
    [sourceMode, catalogOdorant, phys, smilesInput, logConc],
  );

  const humanPerception = useMemo(() => {
    if (sourceMode !== "custom" || !prediction?.fingerprint || !infArt?.human_perception_model) return null;
    return predictHumanPerception({
      smiles: prediction.smiles,
      fingerprint: prediction.fingerprint,
      learnedByReceptor: prediction.learnedByReceptor,
      descriptors: prediction.descriptors,
      model: infArt.human_perception_model,
    });
  }, [sourceMode, prediction, infArt]);

  const catalogEvidenceGraph = useMemo(() => {
    if (sourceMode !== "catalog") return null;
    const pr = data.pairs.get(catalogOdorant.id);
    return buildCatalogEvidenceGraph({
      odorant: catalogOdorant,
      pairs: pr?.pairs ?? [],
      receptors: data.receptors,
      structures: data.structures,
      genotypeCases: data.genotypeCases,
      builtDate: data.meta.built,
    });
  }, [sourceMode, catalogOdorant, data]);

  const assayRecommendations = useMemo(() => {
    if (sourceMode === "catalog") {
      const pr = data.pairs.get(catalogOdorant.id);
      const testedSet = new Set((pr?.pairs ?? []).filter((p) => p.status !== "inconclusive").map((p) => p.receptor));
      const inconc = (pr?.pairs ?? []).filter((p) => p.status === "inconclusive").map((p) => p.receptor);
      const imputedCands = (pr?.imputed_pairs ?? []).map((ip) => ({
        receptor: ip.receptor,
        prob: ip.efficacy ?? 0.55,
      }));
      return recommendExperiments({
        moleculeName: catalogOdorant.name,
        testedReceptors: testedSet,
        inconclusiveReceptors: inconc,
        candidatePredictions: imputedCands,
        topDescriptors: topSmellWords(catalogOdorant, 5),
        associations: infArt?.receptor_perception ?? [],
        hasHumanPanel: Boolean(keller || drav),
      });
    }
    if (!prediction) return [];
    const testedInExact = new Set<string>();
    const cands = prediction.receptors.map((r) => {
      const comb = combinedScore(prediction, r.receptor, r.score);
      const lm = prediction.learnedByReceptor.get(r.receptor);
      return { receptor: r.receptor, prob: comb.score, auc: lm?.auc ?? null };
    });
    return recommendExperiments({
      moleculeName: customName || "Custom molecule",
      testedReceptors: testedInExact,
      candidatePredictions: cands,
      topDescriptors: calibratedProfile.slice(0, 4).map((d) => d.label),
      associations: infArt?.receptor_perception ?? [],
      hasHumanPanel: false,
    });
  }, [sourceMode, catalogOdorant, data.pairs, keller, drav, prediction, customName, calibratedProfile, infArt]);

  return (
    <div className="smell-workspace">
      <div className="smell-grid">
        {/* LEFT COLUMN: Select or Draw a Molecule */}
        <section className="panel smell-picker" aria-label="Choose or draw a molecule">
          <div className="picker-head">
            <Seg<"catalog" | "custom">
              label="Molecule source"
              value={sourceMode}
              options={[
                { value: "catalog", label: `Select molecule (${data.odorants.length})` },
                { value: "custom", label: "Draw or custom SMILES" },
              ]}
              onChange={(m) => {
                setSourceMode(m);
                if (m === "catalog") setOdorant(catalogId);
              }}
            />
          </div>

          {sourceMode === "catalog" ? (
            <div>
              <div className="field" style={{ marginBottom: 10 }}>
                <label htmlFor="mol-filter" className="sr-only">
                  Filter molecules by name or smell
                </label>
                <input
                  id="mol-filter"
                  type="search"
                  placeholder="Filter by name or smell (e.g. vanilla, mint, woody, musky)…"
                  value={catalogFilter}
                  onChange={(e) => setCatalogFilter(e.target.value)}
                />
              </div>

              <div className="catalog-pick-list" role="listbox" aria-label="Measured odorants">
                {filteredCatalog.map((o) => {
                  const selected = o.id === catalogId;
                  const notes = topSmellWords(o, 3).join(", ") || "experimental odorant";
                  return (
                    <button
                      key={o.id}
                      type="button"
                      role="option"
                      aria-selected={selected}
                      className={`pick-card${selected ? " active" : ""}`}
                      onClick={() => selectCatalog(o.id)}
                    >
                      <div className="pick-mol">
                        <Molecule smiles={o.smiles} name={o.name} width={92} height={62} />
                      </div>
                      <div className="pick-meta">
                        <strong>{o.name}</strong>
                        <span>{notes}</span>
                      </div>
                    </button>
                  );
                })}
                {filteredCatalog.length === 0 && (
                  <p className="small muted" style={{ gridColumn: "1 / -1", padding: "8px 2px" }}>
                    No catalog molecule matches "{catalogFilter}".{" "}
                    <button
                      type="button"
                      className="linklike"
                      onClick={() => {
                        setSourceMode("custom");
                        setCustomTab("search");
                        setLibQuery(catalogFilter);
                      }}
                    >
                      Search {atlasMolCount.toLocaleString()} fragrance molecules →
                    </button>
                  </p>
                )}
              </div>
            </div>
          ) : (
            <div>
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8, marginBottom: 10, flexWrap: "wrap" }}>
                <Seg<"draw" | "smiles" | "search">
                  label="Custom molecule input"
                  value={customTab}
                  options={[
                    { value: "draw", label: "Draw 2D" },
                    { value: "smiles", label: "Paste SMILES" },
                    { value: "search", label: `Search ${atlasMolCount.toLocaleString()}` },
                  ]}
                  onChange={setCustomTab}
                />
              </div>

              {customTab === "draw" && (
                <div>
                  <Suspense
                    fallback={
                      <div className="sketcher">
                        <div className="placeholder">Loading 2D molecule sketcher…</div>
                      </div>
                    }
                  >
                    <LazySketcher
                      smiles={smilesInput}
                      onChange={(smi) => {
                        setSmilesInput(smi);
                        setCustomName("Drawn molecule");
                        void runPredict(smi, "Drawn molecule");
                      }}
                    />
                  </Suspense>
                  <p className="tiny muted" style={{ marginTop: 6, marginBottom: 0 }}>
                    Draw rings, chains, or functional groups (OH, CHO, COOH, esters) — smell updates live on the right.
                  </p>
                </div>
              )}

              {customTab === "smiles" && (
                <div style={{ display: "grid", gap: 10 }}>
                  <div className="field" style={{ margin: 0 }}>
                    <label htmlFor="custom-smiles">SMILES structure</label>
                    <input
                      id="custom-smiles"
                      type="text"
                      className="mono"
                      placeholder="COc1cc(CC=C)ccc1O"
                      value={smilesInput}
                      onChange={(e) => setSmilesInput(e.target.value)}
                      spellCheck={false}
                      autoComplete="off"
                    />
                  </div>
                  <div className="field" style={{ margin: 0 }}>
                    <label htmlFor="custom-name">Display name</label>
                    <input
                      id="custom-name"
                      type="text"
                      value={customName}
                      onChange={(e) => setCustomName(e.target.value)}
                    />
                  </div>
                </div>
              )}

              {customTab === "search" && (
                <div>
                  <div className="field" style={{ marginBottom: 8 }}>
                    <label htmlFor="lib-search">
                      Search {atlasMolCount.toLocaleString()} odor-profiled molecules by name or smell
                    </label>
                    <input
                      id="lib-search"
                      type="search"
                      placeholder="e.g. menthol, banana, jasmine, coffee, citral, limonene…"
                      value={libQuery}
                      onChange={(e) => setLibQuery(e.target.value)}
                    />
                  </div>
                  <div className="lib-results">
                    {libHits.map((m) => (
                      <button
                        key={m.inchikey}
                        type="button"
                        className={`lib-row${prediction?.inchikey === m.inchikey ? " active" : ""}`}
                        onClick={() => {
                          setSmilesInput(m.smiles);
                          setCustomName(m.name);
                          void runPredict(m.smiles, m.name);
                        }}
                      >
                        <strong>{m.name}</strong>
                        <span>{(m.labels ?? []).slice(0, 4).join(", ")}</span>
                      </button>
                    ))}
                  </div>
                </div>
              )}

              <div className="example-strip">
                <span className="tiny muted">Try:</span>
                {EXAMPLES.map((ex) => (
                  <button
                    key={ex.name}
                    type="button"
                    className="chip-btn"
                    title={ex.note}
                    onClick={() => {
                      setSmilesInput(ex.smiles);
                      setCustomName(ex.name);
                      void runPredict(ex.smiles, ex.name);
                    }}
                  >
                    {ex.name}
                  </button>
                ))}
              </div>
            </div>
          )}
        </section>

        {/* RIGHT COLUMN: Direct Smell Profile + Receptors + Optional Simulation */}
        <div className="smell-results">
          {sourceMode === "catalog" ? (
            <>
              <section className="panel smell-hero" aria-label={`How ${catalogOdorant.name} smells`}>
                <div className="smell-mol-header">
                  <div className="smell-mol-box">
                    <Molecule smiles={catalogOdorant.smiles} name={catalogOdorant.name} width={164} height={112} />
                  </div>
                  <div className="smell-title-block">
                    <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
                      <span className="eyebrow">How it smells</span>
                      <Prov kind="measured" />
                      <DomainBadge domain={domainAssessment} />
                      <button
                        type="button"
                        className="chip-btn"
                        onClick={() => go(`/compare?a=${catalogOdorant.id}`)}
                        title="Compare side-by-side with another molecule"
                      >
                        Compare ⇄
                      </button>
                    </div>
                    <h1>{catalogOdorant.name}</h1>
                    <div className="tiny muted mono">
                      {catalogOdorant.formula && <>{catalogOdorant.formula} · </>}
                      {catalogOdorant.mw && <>{catalogOdorant.mw.toFixed(1)} g/mol · </>}
                      {catalogOdorant.smiles}
                    </div>
                  </div>
                </div>

                {/* Big unmistakable primary smell notes */}
                <div className="smell-banner">
                  <div className="eyebrow" style={{ marginBottom: 8 }}>
                    Primary odor character
                  </div>
                  {topSmellWords(catalogOdorant, 8).length > 0 ? (
                    <div className="smell-words-lg">
                      {topSmellWords(catalogOdorant, 8).map((w, i) => (
                        <span key={w} className={`smell-pill${i < 3 ? " primary" : ""}`}>
                          {w}
                        </span>
                      ))}
                    </div>
                  ) : (
                    <p className="small muted" style={{ margin: 0 }}>
                      Experimental receptor ligand (no open odor-panel descriptor words in Pyrfume).
                    </p>
                  )}
                  {catalogAtlases.length > 0 ? (
                    <div className="source-line" style={{ marginTop: 8 }}>
                      Consensus across{" "}
                      <strong>{catalogAtlases.map((a) => ATLAS_LABELS[a.source] ?? a.source).join(" · ")}</strong>
                      {catalogAtlases.every((a) => a.match !== "exact") && " (racemic/constitution match)"}
                    </div>
                  ) : LITERATURE_SMELL[catalogOdorant.id] ? (
                    <div className="source-line" style={{ marginTop: 8 }}>
                      {LITERATURE_SMELL[catalogOdorant.id].source}
                      {LITERATURE_SMELL[catalogOdorant.id].doi && (
                        <>
                          {" "}
                          (<Cite doi={LITERATURE_SMELL[catalogOdorant.id].doi!} />)
                        </>
                      )}
                    </div>
                  ) : null}
                </div>

                {/* Human Odor Threshold, Intensity, Cross-Cultural Pleasantness & Volatility */}
                {phys && (phys.odt_ppm != null || phys.wakayama_imax != null || phys.arshamian_pleasantness != null || phys.bp_c != null) && (
                  <div className="smell-facts-strip">
                    {phys.odt_ppm != null && (
                      <div className="smell-fact">
                        <span className="eyebrow">Human threshold (air)</span>
                        <strong>{formatPpm(phys.odt_ppm)}</strong>
                        <span className="tiny muted">
                          Abraham 2012 {phys.odt_doi && <Cite doi={phys.odt_doi} />}
                        </span>
                      </div>
                    )}
                    {phys.wakayama_imax != null && (
                      <div className="smell-fact">
                        <span className="eyebrow">Max intensity (Imax)</span>
                        <strong>{phys.wakayama_imax.toFixed(0)} / 100</strong>
                        <span className="tiny muted">
                          Wakayama 2019 <Cite doi="10.1021/acs.iecr.9b01225" />
                        </span>
                      </div>
                    )}
                    {phys.arshamian_pleasantness != null && (
                      <div className="smell-fact">
                        <span className="eyebrow">9-culture pleasantness</span>
                        <strong>{phys.arshamian_pleasantness.toFixed(0)} / 100</strong>
                        <span className="tiny muted">
                          Arshamian 2022 <Cite doi="10.1016/j.cub.2022.02.062" />
                        </span>
                      </div>
                    )}
                    {phys.bp_c != null && (
                      <div className="smell-fact">
                        <span className="eyebrow">Volatility (bp)</span>
                        <strong>{phys.bp_c.toFixed(0)} °C</strong>
                        <span className="tiny muted">
                          {phys.sorption_zone}
                        </span>
                      </div>
                    )}
                  </div>
                )}

                {/* Collapsible Human Panel Profiles & Individual Genetics */}
                {(keller || drav || cases.length > 0) && (
                  <details className="more" style={{ marginTop: 12 }}>
                    <summary>
                      Human panel profiles{cases.length > 0 ? ` & ${cases.map((c) => c.receptor).join("/")} genetics` : ""}
                    </summary>
                    <div className="body" style={{ maxWidth: "none" }}>
                      {(keller || drav) && (
                        <div className="smell-metrics-grid" style={{ marginTop: 4, paddingTop: 8 }}>
                          {keller && (
                            <div>
                              <div className="eyebrow" style={{ marginBottom: 8 }}>
                                Human panel ratings (n = {keller.n_panelists})
                              </div>
                              <div className="bars">
                                {[
                                  ["Pleasantness", keller.pleasantness],
                                  ["Intensity", keller.intensity],
                                ]
                                  .filter(([, val]) => val !== null)
                                  .map(([label, val]) => (
                                    <div className="row" key={label as string}>
                                      <span>{label}</span>
                                      <span className="bar">
                                        <span style={{ width: `${val ?? 0}%`, background: "var(--accent)" }} />
                                      </span>
                                      <span className="num">{`${(val as number).toFixed(0)}/100`}</span>
                                    </div>
                                  ))}
                                {Object.entries(keller.descriptors)
                                  .slice(0, 5)
                                  .map(([word, d]) => (
                                    <div className="row" key={word}>
                                      <span>{word}</span>
                                      <span className="bar">
                                        <span style={{ width: `${d.share * 100}%` }} />
                                      </span>
                                      <span className="num">{Math.round(d.share * 100)}%</span>
                                    </div>
                                  ))}
                              </div>
                              <div className="source-line" style={{ marginTop: 6 }}>
                                {keller.source === "keller_2012" ? (
                                  <>
                                    Keller et al. 2012 (<Cite doi={KELLER_2012_DOI} />)
                                  </>
                                ) : (
                                  <>
                                    Keller &amp; Vosshall 2016 (<Cite doi={KELLER_DOI} />)
                                  </>
                                )}
                              </div>
                            </div>
                          )}

                          {drav && (
                            <div>
                              <div className="eyebrow" style={{ marginBottom: 8 }}>
                                Odor character profile (Dravnieks)
                              </div>
                              <div className="bars">
                                {Object.entries(drav.applicability)
                                  .slice(0, 6)
                                  .map(([word, pct]) => (
                                    <div className="row" key={word}>
                                      <span>{word.toLowerCase()}</span>
                                      <span className="bar">
                                        <span style={{ width: `${Math.min(100, pct)}%`, background: "var(--series-2)" }} />
                                      </span>
                                      <span className="num">{pct.toFixed(0)}%</span>
                                    </div>
                                  ))}
                              </div>
                              <div className="source-line" style={{ marginTop: 6 }}>
                                Dravnieks <em>Atlas of Odor Character Profiles</em> (1985)
                              </div>
                            </div>
                          )}
                        </div>
                      )}

                      {cases.map((c) => {
                        const current = profile.genotypes[c.id] ?? c.genotypes[0].id;
                        const per = c.genotypes.find((x) => x.id === current)?.perception;
                        return (
                          <div key={c.id} className="note accent" style={{ marginTop: 12 }}>
                            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 10, flexWrap: "wrap", marginBottom: 6 }}>
                              <span>
                                <strong>Why people smell this differently</strong> — receptor{" "}
                                <a className="mono" href={`#/receptors/${c.receptor}`}>
                                  {c.receptor}
                                </a>
                              </span>
                              <Seg
                                label={`${c.receptor} genotype`}
                                value={current}
                                options={c.genotypes.map((g) => ({ value: g.id, label: g.id }))}
                                onChange={(g) => setGenotype(c.id, g)}
                              />
                            </div>
                            <div>
                              {per && <strong>{per} </strong>}
                              {c.perception} <Cite doi={c.doi} />
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </details>
                )}

                <CalibratedConfidenceCard calibrated={calibratedProfile} domain={domainAssessment} />
              </section>

              {/* Secondary Card: Human Receptors Detecting This Molecule */}
              {sim && (
                <section className="panel" aria-label="Human olfactory receptors">
                  <div className="panel-title">
                    <div>
                      <h2>Receptors detecting {catalogOdorant.name}</h2>
                      <span className="tiny muted">
                        {sim.active.length} active of {sim.acts.filter((x) => x.state !== "untested").length} tested human ORs at{" "}
                        {formatConc(sim.conc)} · {sim.detected ? "above detection threshold" : "below detection threshold"}
                      </span>
                    </div>
                    <Prov kind="measured" />
                  </div>

                  <div style={{ maxWidth: 460, marginBottom: 12 }}>
                    <ConcentrationSlider odorantId={catalogOdorant.id} inlineHint />
                  </div>

                  {sim.active.length > 0 ? (
                    <ul className="active-list" style={{ maxWidth: 560 }}>
                      {sim.active.slice(0, 6).map((x) => (
                        <li key={x.receptor}>
                          <button className="gene" onClick={() => go(`/receptors/${x.receptor}`)}>
                            {x.receptor}
                          </button>
                          <span className="meter" aria-hidden>
                            <span style={{ width: `${x.a * 100}%`, background: pal.ramp(x.a) }} />
                          </span>
                          <span className="tiny num" title={x.evidence ? EVIDENCE_LABEL[x.evidence] : ""}>
                            {x.a.toFixed(2)}
                            {x.ec50 ? ` · EC50 ${formatConc(x.ec50)}` : ""}
                          </span>
                        </li>
                      ))}
                    </ul>
                  ) : (
                    <p className="small muted">No measured receptor responds at {formatConc(sim.conc)}. Raise the concentration slider above.</p>
                  )}

                  <details className="more" style={{ marginTop: 12 }}>
                    <summary>Show full 432-receptor barcode &amp; data export</summary>
                    <div className="body" style={{ maxWidth: "none", paddingTop: 10 }}>
                      <ReceptorGrid
                        receptors={data.receptors}
                        values={gridValues}
                        columns={36}
                        cell={11}
                        onSelect={(g) => go(`/receptors/${g}`)}
                        label={`Receptor barcode for ${catalogOdorant.name}`}
                        showClassLabels
                      />
                      <div style={{ marginTop: 8 }}>
                        <GridLegend compact />
                      </div>
                      <ExportButtons
                        acts={sim.acts}
                        meta={{
                          stimulus: catalogOdorant.name,
                          kind: "odorant",
                          provenance: "measured",
                          concentration: sim.conc,
                          inchikey: catalogOdorant.inchikey,
                          smiles: catalogOdorant.smiles,
                          genotypes: profile.genotypes,
                        }}
                      />
                    </div>
                  </details>
                </section>
              )}
            </>
          ) : (
            /* CUSTOM / DRAWN MOLECULE SMELL RESULT */
            <>
              <section className="panel smell-hero" aria-label="Predicted smell of drawn or custom molecule">
                <div className="smell-mol-header">
                  <div className="smell-mol-box">
                    {smilesInput.trim() ? (
                      <Molecule smiles={smilesInput} name={customName} width={164} height={112} />
                    ) : (
                      <span className="tiny muted">Draw or paste a molecule</span>
                    )}
                  </div>
                  <div className="smell-title-block">
                    <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
                      <span className="eyebrow">How it smells</span>
                      <Prov kind={prediction?.exactDescriptorMatch ? "measured" : "predicted"} />
                    </div>
                    <h1>{prediction?.exactDescriptorMatch?.name ?? (customName || "Custom molecule")}</h1>
                    {prediction && (
                      <div className="tiny muted mono">
                        {prediction.smiles}
                        {prediction.inchikey && <> · {prediction.inchikey}</>}
                      </div>
                    )}
                  </div>
                </div>

                {status.kind === "loading" && <p className="small muted">{status.what}…</p>}
                {status.kind === "error" && (
                  <p className="note accent small" style={{ marginTop: 8 }}>
                    {status.message}
                  </p>
                )}

                {matchingCatalogOdorant && (
                  <div className="note accent small" style={{ marginBottom: 12 }}>
                    This molecule is in our full receptor catalog as <strong>{matchingCatalogOdorant.name}</strong>.{" "}
                    <button
                      type="button"
                      className="linklike"
                      onClick={() => selectCatalog(matchingCatalogOdorant.id)}
                    >
                      View full human panel &amp; M2OR dataset →
                    </button>
                  </div>
                )}

                {prediction && status.kind === "ready" && (
                  <>
                    {/* Exact recorded expert odor labels if in the 6-atlas library */}
                    {prediction.exactDescriptorMatch ? (
                      <div className="smell-banner">
                        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 8 }}>
                          <span className="eyebrow">Recorded expert odor notes</span>
                          <Prov kind="measured" />
                        </div>
                        <div className="smell-words-lg">
                          {prediction.exactDescriptorMatch.labels.map((w, i) => (
                            <span key={w} className={`smell-pill${i < 3 ? " primary" : ""}`}>
                              {w}
                            </span>
                          ))}
                        </div>
                        <div className="source-line" style={{ marginTop: 8 }}>
                          Exact match in{" "}
                          <strong>
                            {prediction.exactDescriptorMatch.sources.map((s) => ATLAS_LABELS[s] ?? s).join(" · ")}
                          </strong>
                        </div>
                      </div>
                    ) : (
                      <div className="smell-banner">
                        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 8 }}>
                          <span className="eyebrow">Predicted odor character</span>
                          <Prov kind="predicted" />
                        </div>
                        {prediction.descriptors.length > 0 ? (
                          <div className="smell-words-lg">
                            {prediction.descriptors.slice(0, 6).map((d, i) => (
                              <span key={d.label} className={`smell-pill${i < 3 ? " primary" : ""}`}>
                                {d.label} <small>{Math.round(d.weight * 100)}%</small>
                              </span>
                            ))}
                          </div>
                        ) : (
                          <p className="small muted" style={{ margin: 0 }}>
                            No close structural neighbour in the {atlasMolCount.toLocaleString()}-molecule odor library.
                          </p>
                        )}
                      </div>
                    )}

                    <HumanPerceptionCard perception={humanPerception} />
                    <CalibratedConfidenceCard calibrated={calibratedProfile} domain={domainAssessment} />

                    {/* Collapsible descriptor weights & nearest structural neighbours */}
                    {(prediction.descriptors.length > 0 || prediction.descriptorNeighbours.length > 0) && (
                      <details className="more">
                        <summary>
                          Descriptor weights &amp; nearest reference molecules ({prediction.descriptorNeighbours.length})
                        </summary>
                        <div className="body" style={{ maxWidth: "none" }}>
                          {prediction.descriptors.length > 0 && (
                            <div style={{ marginBottom: 14 }}>
                              <div className="bars" style={{ maxWidth: 520 }}>
                                {prediction.descriptors.slice(0, 7).map((d) => (
                                  <div className="row" key={d.label}>
                                    <span>{d.label}</span>
                                    <span className="bar">
                                      <span style={{ width: `${Math.min(100, d.weight * 100)}%` }} />
                                    </span>
                                    <span className="num">{Math.round(d.weight * 100)}%</span>
                                  </div>
                                ))}
                              </div>
                              <div className="source-line" style={{ marginTop: 6 }}>
                                Tanimoto similarity-weighted profile across {prediction.descriptorNeighbours.length} neighbours in
                                the {atlasMolCount.toLocaleString()}-molecule 6-atlas library.
                              </div>
                            </div>
                          )}

                          {prediction.descriptorNeighbours.length > 0 && (
                            <div>
                              <div className="eyebrow" style={{ marginBottom: 8 }}>
                                Nearest structural neighbours
                              </div>
                              <div className="neighbour-cards">
                                {prediction.descriptorNeighbours.slice(0, 4).map((n) => (
                                  <button
                                    key={n.molecule.inchikey}
                                    type="button"
                                    className="neighbour-card"
                                    onClick={() => {
                                      setSmilesInput(n.molecule.smiles);
                                      setCustomName(n.molecule.name);
                                      void runPredict(n.molecule.smiles, n.molecule.name);
                                    }}
                                  >
                                    <div className="neighbour-mol">
                                      <Molecule smiles={n.molecule.smiles} name={n.molecule.name} width={104} height={64} />
                                    </div>
                                    <div className="neighbour-info">
                                      <strong>{n.molecule.name}</strong>
                                      <span className="tiny muted mono">{Math.round(n.similarity * 100)}% similar</span>
                                      <span className="tiny">{(n.molecule.labels ?? []).slice(0, 4).join(", ")}</span>
                                    </div>
                                  </button>
                                ))}
                              </div>
                            </div>
                          )}
                        </div>
                      </details>
                    )}
                  </>
                )}
              </section>

              {/* Predicted Human Receptors for Custom Molecule */}
              {prediction && status.kind === "ready" && (
                <section className="panel" aria-label="Predicted human olfactory receptors">
                  <div className="panel-title">
                    <div>
                      <h2>Predicted human receptors</h2>
                      <span className="tiny muted">
                        {predictedReceptors.length} OR{predictedReceptors.length === 1 ? "" : "s"} above threshold (654 M2OR reference
                        ligands + 31 cross-validated receptor models)
                      </span>
                    </div>
                    <Prov kind="predicted" />
                  </div>

                  {prediction.exactReceptorMatch && (
                    <p className="note small" style={{ marginBottom: 10 }}>
                      <strong>Recorded in M2OR</strong> ({prediction.exactReceptorMatch.name}, tested on{" "}
                      {prediction.exactReceptorMatch.n_tested} ORs):{" "}
                      {prediction.exactReceptorMatch.agonists.length > 0
                        ? prediction.exactReceptorMatch.agonists.map((a) => a.r).join(", ")
                        : "no agonists found in tested subset"}
                      .
                    </p>
                  )}

                  {predictedReceptors.length > 0 ? (
                    <ul className="active-list" style={{ maxWidth: 560 }}>
                      {predictedReceptors.slice(0, 6).map((r) => (
                        <li key={r.receptor}>
                          <button className="gene" onClick={() => go(`/receptors/${r.receptor}`)}>
                            {r.receptor}
                          </button>
                          <span className="meter" aria-hidden>
                            <span style={{ width: `${r.combined.score * 100}%`, background: pal.ramp(r.combined.score) }} />
                          </span>
                          <span className="tiny num">
                            {r.combined.score.toFixed(2)} ({r.combined.from})
                            {r.logEc50 !== null ? ` · ~${formatConc(10 ** r.logEc50)}` : ""}
                          </span>
                        </li>
                      ))}
                    </ul>
                  ) : (
                    <p className="small muted">
                      No individual receptor exceeded the confidence threshold ({SCORE_THRESHOLD}), though odor notes above are
                      inferred from the broader 3,522-molecule smell library.
                    </p>
                  )}

                  {sim && predictedReceptors.length > 0 && (
                    <details className="more" style={{ marginTop: 12 }}>
                      <summary>Show predicted 432-receptor barcode &amp; export</summary>
                      <div className="body" style={{ maxWidth: "none", paddingTop: 10 }}>
                        <ReceptorGrid
                          receptors={data.receptors}
                          values={gridValues}
                          columns={36}
                          cell={11}
                          onSelect={(g) => go(`/receptors/${g}`)}
                          label={`Predicted receptor pattern for ${customName}`}
                          showClassLabels
                        />
                        <div style={{ marginTop: 8 }}>
                          <GridLegend compact />
                        </div>
                      </div>
                    </details>
                  )}
                </section>
              )}
            </>
          )}

          {/* MINIMALIST COLLAPSIBLE RESEARCH & SIMULATION DRAWERS */}
          <div className="disclosure-stack">
            {(sourceMode === "catalog" || (prediction && status.kind === "ready")) && (
              <TrigeminalAndTemporalCard report={trigeminalReport} />
            )}

            {infArt && activeReceptorGenes.length > 0 && (
              <ReceptorExplainabilityCard
                activeReceptors={activeReceptorGenes}
                associations={infArt.receptor_perception}
              />
            )}

            {catalogEvidenceGraph && <EvidenceGraphAndContradictionsCard graph={catalogEvidenceGraph} />}

            {assayRecommendations.length > 0 && (
              <ActiveLearningCard
                recommendations={assayRecommendations}
                moleculeName={sourceMode === "catalog" ? catalogOdorant.name : customName}
                smiles={sourceMode === "catalog" ? catalogOdorant.smiles : smilesInput}
              />
            )}

            {sim && (sourceMode === "catalog" || predictedReceptors.length > 0) && (
              <details
                className="disclosure"
                open={showSimDrawer}
                onToggle={(e) => setShowSimDrawer((e.currentTarget as HTMLDetailsElement).open)}
              >
                <summary>
                  <span className="disclosure-title">Step-by-step neural pathway simulation</span>
                  <span className="disclosure-meta">
                    <span>7-stage schematic model</span>
                    <button
                      type="button"
                      className="btn btn-small"
                      onClick={(e) => {
                        e.preventDefault();
                        openFullSimulator();
                      }}
                    >
                      Full screen →
                    </button>
                  </span>
                </summary>
                {showSimDrawer && (
                  <div className="disclosure-body">
                    <Suspense fallback={<div className="skel skel-stage" />}>
                      <LazyInlineSimulation sim={sim} odorantId={activeTargetId} profile={profile} />
                    </Suspense>
                  </div>
                )}
              </details>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
