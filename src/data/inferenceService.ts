import type {
  ApplicabilityDomainSpec,
  CalibrationSpec,
  HumanPerceptionModelSpec,
  ReceptorPerceptionAssoc,
} from "../model/uncertainty";

export interface OdorSpacePoint {
  inchikey: string;
  catalog_id: string | null;
  name: string;
  smiles: string;
  labels: string[];
  family: string;
  receptors: string[];
  is_catalog: boolean;
  mw: number | null;
  log_p: number | null;
  x: number;
  y: number;
}

export interface InferenceArtifacts {
  meta: {
    built: string;
    version: string;
    odor_molecules: number;
    receptor_molecules: number;
    catalog_odorants: number;
  };
  calibration: CalibrationSpec;
  applicability_domain: ApplicabilityDomainSpec;
  causal_genetics: {
    receptor: string;
    descriptor: string;
    secondary: string[];
    ligand: string;
    doi: string;
    mechanism: string;
  }[];
  receptor_perception: ReceptorPerceptionAssoc[];
  human_perception_model?: HumanPerceptionModelSpec;
  odor_space: {
    method: string;
    explained_variance_ratio: number[];
    families: string[];
    points: OdorSpacePoint[];
  };
}

export interface ScientificBenchmark {
  meta: {
    version: string;
    built: string;
    dataset_version: string;
    note: string;
  };
  odor_prediction: {
    n_molecules: number;
    n_labels_evaluated: number;
    random_split: { auroc: number; auprc: number; macro_f1: number; top3_hit_rate: number };
    scaffold_split: { auroc: number; auprc: number; macro_f1: number; top3_hit_rate: number };
    scaffold_drop_auroc: number;
    calibration: {
      raw_ece: number;
      calibrated_ece: number;
      raw_brier: number;
      calibrated_brier: number;
      conformal_target_coverage: number;
      conformal_empirical_coverage: number;
      conformal_mean_set_size: number;
      conformal_median_set_size?: number;
      conformal_iqr_set_size?: [number, number];
      conformal_p90_set_size?: number;
      compact_set_le5_share?: number;
      class_conditional_coverage?: {
        descriptor: string;
        n_heldout_positives: number;
        scaffold_auroc: number;
        set_coverage_90: number;
        class_in_set_recall_90: number;
        mean_set_size: number;
      }[];
      scaffold_family_breakdown?: {
        family: string;
        label: string;
        n_molecules: number;
        n_unique_scaffolds: number;
        scaffold_auroc: number | null;
        top3_hit_rate: number;
        conformal_90_coverage: number;
        mean_set_size: number;
      }[];
    };
  };
  human_perception?: {
    cohort: string;
    doi: string;
    targets: Record<
      string,
      {
        n_molecules: number;
        pearson_r: number;
        spearman_rho: number;
        p_two_sided: number;
        mae: number;
        rmse: number;
        q_hat_90: number;
        conformal_90_coverage: number;
      }
    >;
  };
  external_validation?: {
    note: string;
    descriptor_panels: {
      id: string;
      cohort: string;
      doi: string;
      n_molecules: number;
      n_dimensions: number;
      auroc: number;
      top3_hit_rate: number;
      spearman_rho: number;
      p_two_sided: number;
    }[];
    psychophysical_cohorts: {
      id: string;
      cohort: string;
      doi: string;
      target: string;
      n_molecules: number;
      n_novel_skeletons: number;
      spearman_rho: number;
      p_two_sided: number;
      mae: number | null;
    }[];
  };
  receptor_prediction: {
    n_molecules: number;
    random_split: {
      n_receptors_scored: number;
      models: {
        id: string;
        label: string;
        auroc: number;
        auroc_sd: number;
        auprc: number;
        macro_f1: number;
        delta_vs_single_task: number;
        wilcoxon_stat: number | null;
        p_two_sided: number | null;
      }[];
    };
    scaffold_split: {
      n_receptors_scored: number;
      models: {
        id: string;
        label: string;
        auroc: number;
        auroc_sd: number;
        auprc: number;
        macro_f1: number;
        delta_vs_single_task: number;
        wilcoxon_stat: number | null;
        p_two_sided: number | null;
      }[];
    };
  };
  genotype_variation: {
    n_loci: number;
    n_haplotypes: number;
    loci: string[];
    spearman_rho: number;
    p_two_sided: number;
    directional_concordance: string;
  };
  mixture_interactions: {
    benchmark: string;
    competitive_binding_rmse: number;
    additive_null_rmse: number;
    rmse_reduction_pct: number;
  };
  generalization_by_domain: {
    regime: string;
    n_molecules: number;
    mean_max_tanimoto: number;
    top3_hit_rate: number;
    conformal_90_coverage: number;
  }[];
}

let infPromise: Promise<InferenceArtifacts> | null = null;
let sciBenchPromise: Promise<ScientificBenchmark> | null = null;

export function loadInferenceArtifacts(): Promise<InferenceArtifacts> {
  if (!infPromise) {
    const u = new URL("data/inference_artifacts.json", document.baseURI).href;
    infPromise = fetch(u).then((r) => {
      if (!r.ok) throw new Error(`inference_artifacts.json (${r.status})`);
      return r.json() as Promise<InferenceArtifacts>;
    });
  }
  return infPromise;
}

export function loadScientificBenchmark(): Promise<ScientificBenchmark> {
  if (!sciBenchPromise) {
    const u = new URL("data/scientific_benchmark.json", document.baseURI).href;
    sciBenchPromise = fetch(u).then((r) => {
      if (!r.ok) throw new Error(`scientific_benchmark.json (${r.status})`);
      return r.json() as Promise<ScientificBenchmark>;
    });
  }
  return sciBenchPromise;
}
