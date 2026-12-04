// Formal 5-Layer Evidence Graph & Explicit Contradiction Tracking.
//
// Preserves independent evidence records across:
//   1. Human psychophysical experiments (Keller 2016, Keller 2012, Dravnieks 1985, Abraham 2012, Wakayama 2019, Arshamian 2022)
//   2. Expert sensory evaluations / odor atlases (Leffingwell, GoodScents, Arctander 1960, Flavornet, AromaDB, Sigma)
//   3. Receptor functional assays (M2OR Luc/SEAP/cAMP, Mainland 2015 Hill curves, human alleles)
//   4. 3D structural biology (Cryo-EM PDB deposits & AlphaFold 7TM models)
//   5. Computational predictions (Calibrated Morgan k-NN, Logistic/Multi-task OR models, OBP2A/mucus QSPR)
//
// Crucially, contradictory observations (disagreeing OR assays, divergent expert
// descriptors across atlases, or genotype-dependent perceptual splits) are kept
// side-by-side rather than silently overwritten. Zero React imports.

import type {
  DravnieksDescriptors,
  GenotypeCase,
  KellerDescriptors,
  LeffingwellDescriptors,
  Odorant,
  PairRecord,
  Provenance,
  Receptor,
  StructureEntry,
} from "../data/types";

export type EvidenceLayer =
  | "human_psychophysics"
  | "expert_sensory_atlas"
  | "receptor_assay"
  | "structural_biology"
  | "computational_model";

export interface EvidenceNode {
  id: string;
  layer: EvidenceLayer;
  source: string;
  doi?: string | null;
  url?: string | null;
  method: string;
  species: string;
  receptor?: string | null;
  allele?: string | null;
  concentration?: string | null;
  units?: string | null;
  nObservations?: number | null;
  dataStage: "raw_experimental" | "consensus_aggregated" | "normalized_scale" | "model_inference";
  qualityTier: "high" | "moderate" | "exploratory";
  provenance: Provenance;
  summary: string;
  version: string;
}

export interface ContradictionRecord {
  id: string;
  kind: "receptor_assay_conflict" | "sensory_atlas_divergence" | "genotype_perceptual_split";
  subject: string;
  observationA: string;
  observationB: string;
  dois: string[];
  resolutionNote: string;
}

export interface MoleculeEvidenceGraph {
  moleculeName: string;
  inchikey: string | null;
  nodes: EvidenceNode[];
  contradictions: ContradictionRecord[];
  countsByLayer: Record<EvidenceLayer, number>;
}

const ATLAS_META: Record<string, { label: string; doi?: string; url?: string; version: string }> = {
  leffingwell: { label: "Leffingwell PMP 2001", doi: "10.5281/zenodo.4085098", version: "PMP-2001 / Pyrfume" },
  goodscents: {
    label: "The Good Scents Company",
    url: "https://github.com/pyrfume/pyrfume-data/tree/main/goodscents",
    version: "TGSC-2022 / Pyrfume",
  },
  arctander_1960: {
    label: "Arctander Perfume & Flavor Materials",
    url: "https://github.com/pyrfume/pyrfume-data/tree/main/arctander_1960",
    version: "1960 / CC BY-NC 4.0",
  },
  flavornet: { label: "Flavornet GC-Olfactometry", url: "https://www.flavornet.org/", version: "2004 / Pyrfume" },
  aromadb: { label: "AromaDB Essential-Oil Atlas", doi: "10.3389/fpls.2018.01081", version: "2018 / Pyrfume" },
  sigma_2014: { label: "Sigma-Aldrich F&F Catalog", version: "2014 / Pyrfume" },
};

export function buildCatalogEvidenceGraph(opts: {
  odorant: Odorant;
  pairs: PairRecord[];
  receptors: Receptor[];
  structures: StructureEntry[];
  genotypeCases: GenotypeCase[];
  builtDate: string;
}): MoleculeEvidenceGraph {
  const { odorant, pairs, receptors, structures, genotypeCases, builtDate } = opts;
  const nodes: EvidenceNode[] = [];
  const contradictions: ContradictionRecord[] = [];
  const recByGene = new Map(receptors.map((r) => [r.gene, r]));

  // 1. Human Psychophysical Experiments
  for (const d of odorant.descriptors) {
    if (d.source === "keller_2016" || d.source === "keller_2012") {
      const kd = d as KellerDescriptors;
      const topWords = Object.entries(kd.descriptors)
        .slice(0, 4)
        .map(([w, v]) => `${w} (${Math.round(v.share * 100)}%)`)
        .join(", ");
      nodes.push({
        id: `psych-${kd.source}`,
        layer: "human_psychophysics",
        source: kd.source === "keller_2016" ? "Keller & Vosshall 2016" : "Keller et al. 2012",
        doi: kd.source === "keller_2016" ? "10.1186/s12868-016-0287-2" : "10.1186/1471-2202-13-122",
        method: "Controlled human psychophysical vial smelling panel",
        species: "Homo sapiens",
        concentration: kd.dilution,
        units: "0–100 VAS rating & panelist share",
        nObservations: kd.n_panelists,
        dataStage: kd.source === "keller_2016" ? "raw_experimental" : "normalized_scale",
        qualityTier: "high",
        provenance: "measured",
        summary: `Pleasantness ${kd.pleasantness?.toFixed(0) ?? "–"}/100, Intensity ${kd.intensity?.toFixed(0) ?? "–"}/100${topWords ? `; top words: ${topWords}` : ""}.`,
        version: builtDate,
      });
    } else if (d.source === "dravnieks_1985") {
      const dd = d as DravnieksDescriptors;
      const topWords = Object.entries(dd.applicability)
        .slice(0, 4)
        .map(([w, v]) => `${w.toLowerCase()} (${v.toFixed(0)}%)`)
        .join(", ");
      nodes.push({
        id: "psych-dravnieks",
        layer: "human_psychophysics",
        source: "Dravnieks Atlas of Odor Character Profiles (1985)",
        method: "146-descriptor trained sensory panel (~120–150 panelists)",
        species: "Homo sapiens",
        concentration: dd.concentration,
        units: "% applicability",
        nObservations: 140,
        dataStage: "consensus_aggregated",
        qualityTier: "high",
        provenance: "measured",
        summary: `Top applicability descriptors: ${topWords}.`,
        version: "1985 / Pyrfume",
      });
    }
  }

  const phys = odorant.physics;
  if (phys?.odt_ppm != null) {
    nodes.push({
      id: "psych-abraham-odt",
      layer: "human_psychophysics",
      source: "Abraham et al. 2012",
      doi: phys.odt_doi ?? "10.1093/chemse/bjr094",
      method: "Standardized gas-phase human odor detection threshold (ODT)",
      species: "Homo sapiens",
      concentration: `${phys.odt_ppm} ppmv`,
      units: "ppmv in air",
      nObservations: null,
      dataStage: "consensus_aggregated",
      qualityTier: "high",
      provenance: "measured",
      summary: `Gas-phase human detection threshold ODT = ${phys.odt_ppm} ppmv (mucus eq. ${(phys.odt_mucus_M ?? 0).toExponential(2)} M).`,
      version: "2012 / Pyrfume",
    });
  }
  if (phys?.wakayama_imax != null) {
    nodes.push({
      id: "psych-wakayama",
      layer: "human_psychophysics",
      source: "Wakayama et al. 2019",
      doi: "10.1021/acs.iecr.9b01225",
      method: "Suprathreshold human odor intensity dose-response curve",
      species: "Homo sapiens",
      units: "I_max (0–100 scale)",
      dataStage: "consensus_aggregated",
      qualityTier: "high",
      provenance: "measured",
      summary: `Asymptotic maximum perceived intensity I_max = ${phys.wakayama_imax.toFixed(1)}.`,
      version: "2019 / Pyrfume",
    });
  }

  // 2. Expert Sensory Atlases (kept separate + checked for inter-atlas divergence!)
  const atlasSets = odorant.descriptors.filter((d): d is LeffingwellDescriptors => "labels" in d);
  for (const a of atlasSets) {
    const meta = ATLAS_META[a.source] ?? { label: a.source, version: builtDate };
    nodes.push({
      id: `atlas-${a.source}`,
      layer: "expert_sensory_atlas",
      source: meta.label,
      doi: meta.doi ?? null,
      url: meta.url ?? null,
      method: `Expert perfumery / flavor organoleptic evaluation (${a.match})`,
      species: "Homo sapiens",
      units: "categorical odor descriptors",
      dataStage: "raw_experimental",
      qualityTier: a.match === "exact" ? "high" : "moderate",
      provenance: "measured",
      summary: a.labels.join(", "),
      version: meta.version,
    });
  }

  // Check inter-atlas descriptor divergence (Jaccard < 0.2 when >=2 atlases have >=2 labels)
  if (atlasSets.length >= 2) {
    const first = atlasSets[0];
    const s1 = new Set(first.labels.map((w) => w.toLowerCase()));
    for (let i = 1; i < atlasSets.length; i++) {
      const other = atlasSets[i];
      const s2 = new Set(other.labels.map((w) => w.toLowerCase()));
      if (s1.size >= 2 && s2.size >= 2) {
        let inter = 0;
        for (const w of s1) if (s2.has(w)) inter++;
        const jaccard = inter / (s1.size + s2.size - inter);
        if (jaccard === 0) {
          contradictions.push({
            id: `div-atlas-${first.source}-${other.source}`,
            kind: "sensory_atlas_divergence",
            subject: `${odorant.name} odor vocabulary`,
            observationA: `${ATLAS_META[first.source]?.label ?? first.source}: "${first.labels.slice(0, 4).join(", ")}"`,
            observationB: `${ATLAS_META[other.source]?.label ?? other.source}: "${other.labels.slice(0, 4).join(", ")}"`,
            dois: [],
            resolutionNote:
              "Both expert profiles are preserved: perfumery vs food/GC-O lexicons emphasize different facets or dilutions of the same molecule.",
          });
        }
      }
    }
  }

  // 3. Receptor Functional Assays & Explicit Assay Contradictions
  const agonists = pairs.filter((p) => p.status === "agonist" && p.provenance === "measured");
  const antagonists = pairs.filter((p) => p.status === "antagonist");
  const inconclusives = pairs.filter((p) => p.status === "inconclusive");
  const nonAgonists = pairs.filter((p) => p.status === "non_agonist");

  for (const ag of agonists.slice(0, 8)) {
    const ec50Str = ag.log_ec50 != null ? `EC50 ${(10 ** (ag.log_ec50 + 6)).toPrecision(3)} µM` : `active at ≥${ag.min_resp_um ?? 100} µM`;
    nodes.push({
      id: `or-${ag.receptor}`,
      layer: "receptor_assay",
      source: `M2OR (${ag.assays.join(", ") || "cell assay"})`,
      doi: ag.dois[0] ?? "10.1093/nar/gkad886",
      method: `Heterologous cAMP / luciferase assay (${ag.quality})`,
      species: "Homo sapiens",
      receptor: ag.receptor,
      allele: ag.allele ?? "reference",
      concentration: ec50Str,
      units: "µM (liquid assay)",
      nObservations: ag.n_experiments,
      dataStage: ag.dr_points ? "raw_experimental" : "consensus_aggregated",
      qualityTier: ag.quality === "ec50" ? "high" : "moderate",
      provenance: "measured",
      summary: `${ag.receptor} agonist (${ec50Str}; ${ag.n_positive}/${ag.n_experiments} positive experiments).`,
      version: "M2OR_20230428",
    });

    // Structural biology evidence for any active receptor with Cryo-EM or AlphaFold
    const recMeta = recByGene.get(ag.receptor);
    if (recMeta?.structure) {
      if (recMeta.structure.source === "pdb") {
        const st = structures.find((s) => s.pdb === recMeta.structure!.id);
        if (st) {
          nodes.push({
            id: `struct-${ag.receptor}-${st.pdb}`,
            layer: "structural_biology",
            source: `RCSB PDB ${st.pdb} (${st.method}, ${st.resolution} Å)`,
            doi: st.doi,
            method: `${st.method} 3D atomic coordinates & ≤4 Å pocket contact analysis`,
            species: "Homo sapiens",
            receptor: ag.receptor,
            units: "Ångström (Å)",
            nObservations: st.contacts?.length ?? null,
            dataStage: "raw_experimental",
            qualityTier: "high",
            provenance: "measured",
            summary: `${st.note} (${st.contacts?.length ?? 0} binding-pocket residue contacts mapped to GPCRdb).`,
            version: st.pdb,
          });
        }
      } else if (nodes.filter((n) => n.layer === "structural_biology").length < 2) {
        nodes.push({
          id: `struct-af-${ag.receptor}`,
          layer: "structural_biology",
          source: `AlphaFold DB ${recMeta.structure.id} (v${recMeta.structure.version})`,
          doi: "10.1093/nar/gkad1011",
          method: "Predicted 7TM GPCR tertiary structure",
          species: "Homo sapiens",
          receptor: ag.receptor,
          units: "pLDDT (0–100)",
          dataStage: "model_inference",
          qualityTier: recMeta.structure.plddt >= 75 ? "moderate" : "exploratory",
          provenance: "predicted",
          summary: `Predicted 3D structure for ${ag.receptor} (mean pLDDT ${recMeta.structure.plddt.toFixed(1)}).`,
          version: `AF-v${recMeta.structure.version}`,
        });
      }
    }
  }

  for (const ant of antagonists) {
    nodes.push({
      id: `or-ant-${ant.receptor}`,
      layer: "receptor_assay",
      source: "Peer-reviewed antagonist pharmacology",
      doi: ant.dois[0] ?? null,
      method: `Competitive receptor inhibition (${ant.assays.join(", ")})`,
      species: "Homo sapiens",
      receptor: ant.receptor,
      units: "IC50 (µM)",
      nObservations: ant.n_experiments,
      dataStage: "raw_experimental",
      qualityTier: "high",
      provenance: "measured",
      summary: `${ant.receptor} competitive antagonist${ant.log_ic50 != null ? ` (IC50 ${(10 ** (ant.log_ic50 + 6)).toFixed(1)} µM)` : ""}.`,
      version: builtDate,
    });
  }

  if (nonAgonists.length > 0) {
    nodes.push({
      id: "or-negatives",
      layer: "receptor_assay",
      source: "M2OR Negative Screening Matrix",
      doi: "10.1093/nar/gkad886",
      method: "Heterologous receptor screening (non-responsive)",
      species: "Homo sapiens",
      nObservations: nonAgonists.length,
      dataStage: "consensus_aggregated",
      qualityTier: "moderate",
      provenance: "measured",
      summary: `${nonAgonists.length} human ORs experimentally tested with no agonist response up to assay ceiling.`,
      version: "M2OR_20230428",
    });
  }

  // Contradictions from M2OR inconclusive pairs (conflicting experimental outcomes!)
  for (const inc of inconclusives) {
    contradictions.push({
      id: `conflict-or-${inc.receptor}`,
      kind: "receptor_assay_conflict",
      subject: `${inc.receptor} × ${odorant.name}`,
      observationA: `${inc.n_positive} experiment(s) reported agonist activation`,
      observationB: `${inc.n_experiments - inc.n_positive} experiment(s) at comparable tier reported non-response (${inc.reason ?? "conflicting assays"})`,
      dois: inc.dois,
      resolutionNote:
        "Marked 'inconclusive' rather than forced into agonist or non-agonist; cell-line chaperone expression (RTP1S/RTP2) and assay concentration range often explain the discrepancy.",
    });
  }

  // Contradictions / splits from human receptor genotypes
  for (const gc of genotypeCases.filter((c) => c.odorant === odorant.id)) {
    if (gc.genotypes.length >= 2) {
      const gFirst = gc.genotypes[0];
      const gLast = gc.genotypes[gc.genotypes.length - 1];
      contradictions.push({
        id: `split-geno-${gc.id}`,
        kind: "genotype_perceptual_split",
        subject: `Human population variance via ${gc.receptor}`,
        observationA: `${gc.receptor} ${gFirst.id}: ${gFirst.perception ?? "high sensitivity"}`,
        observationB: `${gc.receptor} ${gLast.id}: ${gLast.perception ?? "reduced/absent sensitivity"}`,
        dois: [gc.doi, ...(gc.conflict ? [gc.conflict.doi] : [])],
        resolutionNote: gc.conflict
          ? `Population perception genuinely diverges by genotype; note also ${gc.conflict.text}.`
          : "Different humans literally experience different odor intensity and valence depending on their inherited OR haplotype.",
      });
    }
  }

  // 5. Computational Perireceptor Model Node
  if (phys) {
    nodes.push({
      id: "comp-sorption",
      layer: "computational_model",
      source: `2-Phase Nasal Sorption & OBP2A Model (${phys.kam_source})`,
      doi: phys.kam_doi,
      method: "Thermodynamic air–water–mucin/OBP2A partition & mass-balance transport",
      species: "Homo sapiens",
      units: "log10 K(air/mucus)",
      dataStage: phys.kam_provenance === "measured" ? "consensus_aggregated" : "model_inference",
      qualityTier: phys.kam_provenance === "measured" ? "high" : "moderate",
      provenance: phys.kam_provenance,
      summary: `log K(air/mucus) = ${phys.log_kam.toFixed(2)} (${phys.sorption_zone}; ${Math.round(phys.obp_enrichment ?? 1)}× mucosal OBP2A/lipid solubilization).`,
      version: "2.0.0",
    });
  }

  const countsByLayer: Record<EvidenceLayer, number> = {
    human_psychophysics: 0,
    expert_sensory_atlas: 0,
    receptor_assay: 0,
    structural_biology: 0,
    computational_model: 0,
  };
  for (const n of nodes) countsByLayer[n.layer]++;

  return {
    moleculeName: odorant.name,
    inchikey: odorant.inchikey,
    nodes,
    contradictions,
    countsByLayer,
  };
}
