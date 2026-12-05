import { useState } from "react";
import type { AssayRecommendation } from "../model/activeLearning";
import type { EvidenceLayer, MoleculeEvidenceGraph } from "../model/evidenceGraph";
import type { ChemosensorySubsystemReport } from "../model/trigeminal";
import type {
  CalibratedDescriptor,
  DomainAssessment,
  HumanPerceptionPrediction,
  ReceptorPerceptionAssoc,
} from "../model/uncertainty";
import { go } from "../state/router";
import { Cite, Prov } from "./Refs";

const LAYER_LABELS: Record<EvidenceLayer, string> = {
  human_psychophysics: "Human psychophysics",
  expert_sensory_atlas: "Expert sensory atlases",
  receptor_assay: "Receptor assays",
  structural_biology: "3D structures",
  computational_model: "Computational models",
};

export function DomainBadge({ domain }: { domain: DomainAssessment }) {
  const cls =
    domain.status === "in_domain"
      ? "prov prov-measured"
      : domain.status === "borderline"
        ? "prov prov-predicted"
        : "prov prov-ood";
  const label =
    domain.status === "in_domain"
      ? "In Domain"
      : domain.status === "borderline"
        ? "Borderline AD"
        : "Out of Domain (OOD)";
  return (
    <span className={cls} title={domain.summary}>
      {label}
    </span>
  );
}

export function CalibratedConfidenceCard({
  calibrated,
  domain,
  targetCoverage = 0.9,
}: {
  calibrated: CalibratedDescriptor[];
  domain: DomainAssessment;
  targetCoverage?: number;
}) {
  if (!calibrated.length && !domain.warnings.length) return null;
  const shown = calibrated.slice(0, 7);
  const confCount = calibrated.filter((d) => d.inConformalSet90).length;

  return (
    <div style={{ marginTop: 16, paddingTop: 14, borderTop: "1px solid var(--line)" }}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8, flexWrap: "wrap", marginBottom: 8 }}>
        <div>
          <span className="eyebrow">Calibrated odor confidence &amp; {Math.round(targetCoverage * 100)}% split-conformal set</span>
          <div className="tiny muted">
            Isotonic-calibrated probabilities · {confCount} descriptor{confCount === 1 ? "" : "s"} in finite-sample{" "}
            {Math.round(targetCoverage * 100)}% conformal prediction set ({domain.summary})
          </div>
        </div>
        <DomainBadge domain={domain} />
      </div>

      {domain.warnings.map((w, i) => (
        <div key={i} className="note accent small" style={{ marginBottom: 10 }}>
          {w}
        </div>
      ))}

      {shown.length > 0 && (
        <div className="table-scroll" style={{ maxHeight: "none" }}>
          <table className="data">
            <thead>
              <tr>
                <th>Descriptor</th>
                <th className="num">Calibrated P</th>
                <th className="num">90% Interval</th>
                <th>Conformal</th>
                <th>Confidence &amp; evidence decomposition</th>
              </tr>
            </thead>
            <tbody>
              {shown.map((d) => (
                <tr key={d.label}>
                  <td>
                    <strong style={{ textTransform: "capitalize" }}>{d.label}</strong>
                  </td>
                  <td className="num">
                    <strong>{(d.calibratedProb * 100).toFixed(0)}%</strong>
                  </td>
                  <td className="num tiny muted">
                    [{(d.ci90[0] * 100).toFixed(0)}%, {(d.ci90[1] * 100).toFixed(0)}%]
                  </td>
                  <td>
                    {d.inConformalSet90 ? (
                      <span className="tag" style={{ border: "1px solid var(--accent)", color: "var(--ink)" }}>
                        ✓ 90% set
                      </span>
                    ) : (
                      <span className="tiny muted">outside set</span>
                    )}
                  </td>
                  <td className="tiny">
                    <div>{d.explanation}</div>
                    <div className="decomp-bar" title={`Sensory ${Math.round(d.decomposition.sensory * 100)}% · Receptor ${Math.round(d.decomposition.receptor * 100)}% · Similarity ${Math.round(d.decomposition.similarity * 100)}%`}>
                      {d.decomposition.sensory > 0 && (
                        <span style={{ width: `${d.decomposition.sensory * 100}%`, background: "var(--cat-3)" }} />
                      )}
                      {d.decomposition.receptor > 0 && (
                        <span style={{ width: `${d.decomposition.receptor * 100}%`, background: "var(--accent)" }} />
                      )}
                      {d.decomposition.similarity > 0 && (
                        <span style={{ width: `${d.decomposition.similarity * 100}%`, background: "var(--series-1)" }} />
                      )}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          <div className="legend-row" style={{ marginTop: 6 }}>
            <span>Confidence source bar:</span>
            <span>
              <i className="swatch" style={{ background: "var(--cat-3)" }} /> Direct sensory/atlas
            </span>
            <span>
              <i className="swatch" style={{ background: "var(--accent)" }} /> Receptor pharmacology
            </span>
            <span>
              <i className="swatch" style={{ background: "var(--series-1)" }} /> Molecular similarity
            </span>
          </div>
        </div>
      )}
    </div>
  );
}

export function HumanPerceptionCard({ perception }: { perception: HumanPerceptionPrediction | null }) {
  if (!perception) return null;
  return (
    <div style={{ marginTop: 16, paddingTop: 14, borderTop: "1px solid var(--line)" }}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8, flexWrap: "wrap", marginBottom: 8 }}>
        <div>
          <span className="eyebrow">Quantitative human psychophysical prediction</span>
          <div className="tiny muted">
            Multi-modal ridge model (volatility basis + 31 M2OR OR heads + 30 odor basis + 256 Morgan bits) trained on Keller &amp; Vosshall 2016 (
            <Cite doi="10.1186/s12868-016-0287-2" />, n = 478) · exact finite-sample 90% split-conformal intervals
          </div>
        </div>
        <Prov kind="predicted" />
      </div>

      <div className="smell-facts-strip" style={{ marginTop: 4 }}>
        <div className="smell-fact">
          <span className="eyebrow">Predicted pleasantness (0–100)</span>
          <strong>
            {perception.pleasantness.toFixed(0)} / 100{" "}
            <span className="tiny muted" style={{ fontWeight: 400 }}>
              ({perception.valenceLabel})
            </span>
          </strong>
          <div className="bars" style={{ marginTop: 4, marginBottom: 4 }}>
            <div className="row" style={{ gridTemplateColumns: "1fr" }}>
              <span className="bar">
                <span style={{ width: `${perception.pleasantness}%`, background: "var(--accent)" }} />
              </span>
            </div>
          </div>
          <span className="tiny muted">
            90% conformal interval: <strong>[{perception.pleasantnessCi90[0].toFixed(0)}, {perception.pleasantnessCi90[1].toFixed(0)}]</strong> ·
            Inter-individual SD: ±{perception.pleasantnessPopulationSd.toFixed(1)}
          </span>
        </div>

        <div className="smell-fact">
          <span className="eyebrow">Predicted intensity (0–100)</span>
          <strong>
            {perception.intensity.toFixed(0)} / 100{" "}
            <span className="tiny muted" style={{ fontWeight: 400 }}>
              ({perception.intensityLabel})
            </span>
          </strong>
          <div className="bars" style={{ marginTop: 4, marginBottom: 4 }}>
            <div className="row" style={{ gridTemplateColumns: "1fr" }}>
              <span className="bar">
                <span style={{ width: `${perception.intensity}%`, background: "var(--series-1)" }} />
              </span>
            </div>
          </div>
          <span className="tiny muted">
            90% conformal interval: <strong>[{perception.intensityCi90[0].toFixed(0)}, {perception.intensityCi90[1].toFixed(0)}]</strong> ·
            Inter-individual SD: ±{perception.intensityPopulationSd.toFixed(1)}
          </span>
        </div>
      </div>
    </div>
  );
}

export function TrigeminalAndTemporalCard({ report }: { report: ChemosensorySubsystemReport }) {
  const anyMeasuredTrig = report.hasTrigeminal && report.channels.some((c) => !c.isHypothesis && c.provenance === "measured");
  return (
    <section className="panel" aria-label="Trigeminal chemosensation and temporal perception">
      <div className="panel-title">
        <div>
          <h2>Trigeminal chemosensation (CN V) &amp; temporal adaptation</h2>
          <span className="tiny muted">
            Separate somatosensory ion-channel subsystem (TRPM8, TRPA1, TRPV1, ASIC) vs. CN I olfactory GPCRs
          </span>
        </div>
        <div style={{ display: "flex", gap: 6, alignItems: "center", flexWrap: "wrap" }}>
          {anyMeasuredTrig && <Prov kind="measured" />}
          <span
            className="prov prov-schematic"
            title={report.temporalDynamics.validationNote}
          >
            Computational Hypothesis
          </span>
        </div>
      </div>

      <p className="small" style={{ marginBottom: 10 }}>
        {report.combinedPerceptSummary}
      </p>

      {report.hasTrigeminal && (
        <div className="smell-facts-strip" style={{ marginTop: 0, marginBottom: 12 }}>
          {report.channels.map((ch) => (
            <div key={ch.channel} className="smell-fact">
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 6 }}>
                <span className="eyebrow">{ch.channel.replace("_", " / ")}</span>
                {ch.isHypothesis ? (
                  <span className="prov prov-schematic" title="Motif-inferred somatosensory hypothesis">
                    Hypothesis
                  </span>
                ) : (
                  <Prov kind={ch.provenance} />
                )}
              </div>
              <strong style={{ textTransform: "capitalize" }}>{ch.sensation}</strong>
              <span className="tiny muted">
                Drive {(ch.potency * 100).toFixed(0)}% · {ch.mechanism} <Cite doi={ch.doi} />
              </span>
            </div>
          ))}
        </div>
      )}

      <div className="smell-facts-strip" style={{ marginTop: 0 }}>
        <div className="smell-fact">
          <span className="eyebrow">Perceptual onset (hypothesis)</span>
          <strong>~{report.temporalDynamics.onsetMs} ms</strong>
          <span className="tiny muted">Mucosal sorption + OSN latency</span>
        </div>
        <div className="smell-fact">
          <span className="eyebrow">Peak intensity (hypothesis)</span>
          <strong>~{report.temporalDynamics.peakSec} s</strong>
          <span className="tiny muted">First-sniff cortical peak</span>
        </div>
        <div className="smell-fact">
          <span className="eyebrow">Habituation half-life (hypothesis)</span>
          <strong>t½ ~{report.temporalDynamics.habituationHalfLifeSec} s</strong>
          <span className="tiny muted">
            {report.temporalDynamics.adaptationRegime === "slow_trigeminal_coactivation"
              ? "Slow (CN V resists rapid adaptation)"
              : "Continuous exposure adaptation"}
          </span>
        </div>
      </div>
      <p className="tiny muted" style={{ marginTop: 8, marginBottom: 0 }}>
        {report.temporalDynamics.note} <em>{report.temporalDynamics.validationNote}</em>
      </p>
    </section>
  );
}

export function ReceptorExplainabilityCard({
  activeReceptors,
  associations,
}: {
  activeReceptors: string[];
  associations: ReceptorPerceptionAssoc[];
}) {
  const activeSet = new Set(activeReceptors);
  const relevant = associations.filter((a) => activeSet.has(a.receptor)).slice(0, 10);
  if (!relevant.length) return null;

  return (
    <section className="panel" aria-label="Receptor to perception explainability">
      <div className="panel-title">
        <div>
          <h2>Receptor → perception explainability</h2>
          <span className="tiny muted">
            Empirical association between activated human ORs and odor descriptors (separating causal genetics from co-tuning correlation)
          </span>
        </div>
        <Prov kind="measured" />
      </div>

      <div className="table-scroll">
        <table className="data">
          <thead>
            <tr>
              <th>Receptor</th>
              <th>Associated odor</th>
              <th>Inference kind</th>
              <th className="num">Odds ratio (95% CI)</th>
              <th className="num">Fisher P (2-sided)</th>
              <th className="num">BH-FDR q</th>
              <th>Supporting ligands / mechanism</th>
            </tr>
          </thead>
          <tbody>
            {relevant.map((r) => {
              const isCausal = r.evidence_tier === "causal_human_genetics";
              return (
                <tr key={`${r.receptor}-${r.descriptor}`}>
                  <td>
                    <button className="linklike mono" onClick={() => go(`/receptors/${r.receptor}`)}>
                      {r.receptor}
                    </button>
                  </td>
                  <td>
                    <strong style={{ textTransform: "capitalize" }}>{r.descriptor}</strong>
                  </td>
                  <td>
                    {isCausal ? (
                      <span className="prov prov-predicted" title="Demonstrated in human loss/gain-of-function genetic studies">
                        Causal (Genetics)
                      </span>
                    ) : (
                      <span className="prov prov-measured" title="Statistical enrichment across tested M2OR ligands; may reflect shared scaffold co-tuning">
                        Correlational
                      </span>
                    )}
                  </td>
                  <td className="num">
                    <strong>{r.odds_ratio.toFixed(1)}×</strong>{" "}
                    <span className="tiny muted">
                      [{r.ci_95[0].toFixed(1)}, {r.ci_95[1].toFixed(1)}]
                    </span>
                  </td>
                  <td className="num mono tiny">{r.p_fisher_two_sided.toExponential(1)}</td>
                  <td className="num mono tiny">{r.fdr_q.toFixed(3)}</td>
                  <td className="tiny">
                    {r.causal_note ? (
                      <>
                        {r.causal_note} {r.causal_doi && <Cite doi={r.causal_doi} />}
                      </>
                    ) : (
                      <>
                        {r.a_ag_desc}/{r.a_ag_desc + r.b_ag_nodesc} agonists carry "{r.descriptor}" (e.g.{" "}
                        {r.supporting_molecules.slice(0, 3).join(", ")})
                      </>
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </section>
  );
}

export function EvidenceGraphAndContradictionsCard({ graph }: { graph: MoleculeEvidenceGraph }) {
  const [filterLayer, setFilterLayer] = useState<EvidenceLayer | "all">("all");
  const filtered = filterLayer === "all" ? graph.nodes : graph.nodes.filter((n) => n.layer === filterLayer);

  return (
    <section className="panel" aria-label="Evidence graph and contradiction tracking">
      <div className="panel-title">
        <div>
          <h2>Formal evidence graph &amp; contradiction tracker</h2>
          <span className="tiny muted">
            {graph.nodes.length} structured evidence records across 5 layers · {graph.contradictions.length} explicit disagreement
            {graph.contradictions.length === 1 ? "" : "s"} preserved
          </span>
        </div>
      </div>

      {graph.contradictions.length > 0 && (
        <div style={{ display: "grid", gap: 8, marginBottom: 14 }}>
          {graph.contradictions.map((c) => (
            <div key={c.id} className="note accent small">
              <div style={{ fontWeight: 600, marginBottom: 3 }}>
                Explicit disagreement preserved — {c.subject}
              </div>
              <div>
                <strong>A:</strong> {c.observationA} &nbsp;|&nbsp; <strong>B:</strong> {c.observationB}
              </div>
              <div className="tiny muted" style={{ marginTop: 3 }}>
                {c.resolutionNote}{" "}
                {c.dois.map((d) => (
                  <span key={d} style={{ marginRight: 6 }}>
                    <Cite doi={d} />
                  </span>
                ))}
              </div>
            </div>
          ))}
        </div>
      )}

      <details className="more" open={graph.contradictions.length === 0}>
        <summary>Inspect all {graph.nodes.length} evidence records (DOI, method, units, N, data stage)</summary>
        <div className="body" style={{ maxWidth: "none", paddingTop: 10 }}>
          <div style={{ display: "flex", flexWrap: "wrap", gap: 6, marginBottom: 10 }}>
            <button
              type="button"
              className={`chip-btn${filterLayer === "all" ? " active" : ""}`}
              onClick={() => setFilterLayer("all")}
            >
              All ({graph.nodes.length})
            </button>
            {(Object.keys(LAYER_LABELS) as EvidenceLayer[]).map((lay) =>
              graph.countsByLayer[lay] > 0 ? (
                <button
                  key={lay}
                  type="button"
                  className={`chip-btn${filterLayer === lay ? " active" : ""}`}
                  onClick={() => setFilterLayer(lay)}
                >
                  {LAYER_LABELS[lay]} ({graph.countsByLayer[lay]})
                </button>
              ) : null,
            )}
          </div>

          <div className="table-scroll" style={{ maxHeight: 280 }}>
            <table className="data">
              <thead>
                <tr>
                  <th>Layer</th>
                  <th>Source</th>
                  <th>Method &amp; target</th>
                  <th>Stage &amp; N</th>
                  <th>Finding</th>
                </tr>
              </thead>
              <tbody>
                {filtered.map((n) => (
                  <tr key={n.id}>
                    <td className="tiny">
                      <span className="tag">{LAYER_LABELS[n.layer]}</span>
                    </td>
                    <td className="tiny">
                      <strong>{n.source}</strong>
                      {n.doi && (
                        <div>
                          <Cite doi={n.doi} />
                        </div>
                      )}
                      {!n.doi && n.url && (
                        <div>
                          <a href={n.url} target="_blank" rel="noreferrer">
                            source ↗
                          </a>
                        </div>
                      )}
                    </td>
                    <td className="tiny">
                      {n.method}
                      {n.receptor && (
                        <div className="mono">
                          {n.receptor} ({n.allele ?? "ref"})
                        </div>
                      )}
                    </td>
                    <td className="tiny muted">
                      {n.dataStage.replace(/_/g, " ")}
                      {n.nObservations != null && <div>n = {n.nObservations}</div>}
                      {n.units && <div>{n.units}</div>}
                    </td>
                    <td className="tiny">{n.summary}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </details>
    </section>
  );
}

export function ActiveLearningCard({
  recommendations,
  moleculeName,
  smiles,
}: {
  recommendations: AssayRecommendation[];
  moleculeName: string;
  smiles: string | null;
}) {
  if (!recommendations.length) return null;

  return (
    <section className="panel" aria-label="Active learning experimental recommendations">
      <div className="panel-title">
        <div>
          <h2>Active learning: recommended next experiments</h2>
          <span className="tiny muted">
            Prioritized by Expected Information Gain (Shannon binary entropy H(p) × receptor–percept leverage)
          </span>
        </div>
        <button
          type="button"
          className="btn btn-small"
          onClick={() => {
            try {
              sessionStorage.setItem(
                "enodorim_prefill_lab",
                JSON.stringify({ moleculeName, smiles: smiles ?? "" }),
              );
            } catch {
              /* ignore */
            }
            go("/lab");
          }}
        >
          Record sensory evaluation →
        </button>
      </div>

      <div className="table-scroll" style={{ maxHeight: "none" }}>
        <table className="data">
          <thead>
            <tr>
              <th>Priority</th>
              <th>Target</th>
              <th className="num">Entropy H(p)</th>
              <th className="num">Info Gain</th>
              <th>Recommended protocol &amp; scientific rationale</th>
            </tr>
          </thead>
          <tbody>
            {recommendations.map((rec) => (
              <tr key={`${rec.kind}-${rec.target}`}>
                <td className="mono">#{rec.rank}</td>
                <td>
                  {rec.kind === "receptor_functional_assay" ? (
                    <button className="linklike mono" onClick={() => go(`/receptors/${rec.target}`)}>
                      {rec.target}
                    </button>
                  ) : (
                    <strong>{rec.target}</strong>
                  )}
                  {rec.linkedDescriptors.length > 0 && (
                    <div className="tiny muted">links: {rec.linkedDescriptors.join(", ")}</div>
                  )}
                </td>
                <td className="num mono tiny">{rec.uncertaintyBits.toFixed(2)} bits</td>
                <td className="num">
                  <strong>{rec.expectedInfoGain.toFixed(2)}</strong>
                </td>
                <td className="tiny">
                  <div>
                    <strong>{rec.protocol}</strong>
                  </div>
                  <div className="muted">{rec.rationale}</div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}
