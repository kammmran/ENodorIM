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
    <div style={{ marginTop: 12 }}>
      {domain.warnings.length > 0 && (
        <div className="note accent tiny" style={{ marginBottom: 8 }}>
          {domain.warnings[0]}
        </div>
      )}

      {shown.length > 0 && (
        <details className="more">
          <summary>
            Confidence &amp; {Math.round(targetCoverage * 100)}% conformal set ({confCount} notes · {domain.status.replace(/_/g, " ")})
          </summary>
          <div className="body" style={{ maxWidth: "none" }}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8, flexWrap: "wrap", marginBottom: 8 }}>
              <span className="tiny muted">
                Isotonic-calibrated probabilities · {domain.summary}
              </span>
              <DomainBadge domain={domain} />
            </div>
            <div className="table-scroll" style={{ maxHeight: "none" }}>
              <table className="data">
                <thead>
                  <tr>
                    <th>Descriptor</th>
                    <th className="num">Calibrated P</th>
                    <th className="num">90% Interval</th>
                    <th>Conformal</th>
                    <th>Evidence source</th>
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
                          <span className="tiny muted">outside</span>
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
            </div>
          </div>
        </details>
      )}
    </div>
  );
}

export function HumanPerceptionCard({ perception }: { perception: HumanPerceptionPrediction | null }) {
  if (!perception) return null;
  return (
    <div className="smell-facts-strip" style={{ marginTop: 12 }}>
      <div className="smell-fact" title="Multi-modal model trained on Keller & Vosshall 2016 (n = 478) with 90% split-conformal interval">
        <span className="eyebrow">Predicted pleasantness</span>
        <strong>
          {perception.pleasantness.toFixed(0)} / 100{" "}
          <span className="tiny muted" style={{ fontWeight: 400 }}>
            ({perception.valenceLabel})
          </span>
        </strong>
        <span className="tiny muted">
          90% interval [{perception.pleasantnessCi90[0].toFixed(0)}, {perception.pleasantnessCi90[1].toFixed(0)}] · SD ±
          {perception.pleasantnessPopulationSd.toFixed(0)}
        </span>
      </div>

      <div className="smell-fact" title="Multi-modal model trained on Keller & Vosshall 2016 (n = 478) with 90% split-conformal interval">
        <span className="eyebrow">Predicted intensity</span>
        <strong>
          {perception.intensity.toFixed(0)} / 100{" "}
          <span className="tiny muted" style={{ fontWeight: 400 }}>
            ({perception.intensityLabel})
          </span>
        </strong>
        <span className="tiny muted">
          90% interval [{perception.intensityCi90[0].toFixed(0)}, {perception.intensityCi90[1].toFixed(0)}] · SD ±
          {perception.intensityPopulationSd.toFixed(0)}
        </span>
      </div>
    </div>
  );
}

export function TrigeminalAndTemporalCard({ report }: { report: ChemosensorySubsystemReport }) {
  const summaryMeta = report.hasTrigeminal
    ? `${report.channels.map((c) => c.channel.replace("_", "/")).join(", ")} · t½ ~${report.temporalDynamics.habituationHalfLifeSec} s`
    : `Pure CN I · t½ ~${report.temporalDynamics.habituationHalfLifeSec} s`;

  return (
    <details className="disclosure" aria-label="Trigeminal chemosensation and temporal perception">
      <summary>
        <span className="disclosure-title">Trigeminal (CN V) &amp; temporal adaptation</span>
        <span className="disclosure-meta">
          <span>{summaryMeta}</span>
          <span className="prov prov-schematic">Hypothesis</span>
        </span>
      </summary>
      <div className="disclosure-body">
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
                    <span className="prov prov-schematic">Hypothesis</span>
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
            <span className="eyebrow">Perceptual onset</span>
            <strong>~{report.temporalDynamics.onsetMs} ms</strong>
            <span className="tiny muted">Mucosal sorption + OSN latency</span>
          </div>
          <div className="smell-fact">
            <span className="eyebrow">Peak intensity</span>
            <strong>~{report.temporalDynamics.peakSec} s</strong>
            <span className="tiny muted">First-sniff cortical peak</span>
          </div>
          <div className="smell-fact">
            <span className="eyebrow">Habituation half-life</span>
            <strong>t½ ~{report.temporalDynamics.habituationHalfLifeSec} s</strong>
            <span className="tiny muted">
              {report.temporalDynamics.adaptationRegime === "slow_trigeminal_coactivation"
                ? "Slow (CN V resists rapid adaptation)"
                : "Continuous exposure adaptation"}
            </span>
          </div>
        </div>
        <p className="tiny muted" style={{ marginTop: 8, marginBottom: 0 }}>
          {report.temporalDynamics.validationNote}
        </p>
      </div>
    </details>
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
  const causalCount = relevant.filter((r) => r.evidence_tier === "causal_human_genetics").length;

  return (
    <details className="disclosure" aria-label="Receptor to perception explainability">
      <summary>
        <span className="disclosure-title">Receptor → perception links</span>
        <span className="disclosure-meta">
          <span>
            {relevant.length} pair{relevant.length === 1 ? "" : "s"}
            {causalCount > 0 ? ` · ${causalCount} causal genetics` : ""}
          </span>
          <Prov kind="measured" />
        </span>
      </summary>
      <div className="disclosure-body">
        <div className="table-scroll">
          <table className="data">
            <thead>
              <tr>
                <th>Receptor</th>
                <th>Associated odor</th>
                <th>Kind</th>
                <th className="num">Odds ratio (95% CI)</th>
                <th className="num">FDR q</th>
                <th>Evidence</th>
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
                        <span className="prov prov-predicted">Causal</span>
                      ) : (
                        <span className="prov prov-measured">Correlational</span>
                      )}
                    </td>
                    <td className="num">
                      <strong>{r.odds_ratio.toFixed(1)}×</strong>{" "}
                      <span className="tiny muted">
                        [{r.ci_95[0].toFixed(1)}, {r.ci_95[1].toFixed(1)}]
                      </span>
                    </td>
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
      </div>
    </details>
  );
}

export function EvidenceGraphAndContradictionsCard({ graph }: { graph: MoleculeEvidenceGraph }) {
  const [filterLayer, setFilterLayer] = useState<EvidenceLayer | "all">("all");
  const filtered = filterLayer === "all" ? graph.nodes : graph.nodes.filter((n) => n.layer === filterLayer);

  return (
    <details className="disclosure" aria-label="Evidence graph and contradiction tracking">
      <summary>
        <span className="disclosure-title">Evidence graph &amp; source provenance</span>
        <span className="disclosure-meta">
          <span>
            {graph.nodes.length} records
            {graph.contradictions.length > 0
              ? ` · ${graph.contradictions.length} disagreement${graph.contradictions.length === 1 ? "" : "s"}`
              : ""}
          </span>
        </span>
      </summary>
      <div className="disclosure-body">
        {graph.contradictions.length > 0 && (
          <div style={{ display: "grid", gap: 8, marginBottom: 12 }}>
            {graph.contradictions.map((c) => (
              <div key={c.id} className="note accent small">
                <div style={{ fontWeight: 600, marginBottom: 2 }}>{c.subject}</div>
                <div>
                  <strong>A:</strong> {c.observationA} &nbsp;|&nbsp; <strong>B:</strong> {c.observationB}
                </div>
                <div className="tiny muted" style={{ marginTop: 2 }}>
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

        <div className="table-scroll" style={{ maxHeight: 260 }}>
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
                  </td>
                  <td className="tiny">{n.summary}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </details>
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
    <details className="disclosure" aria-label="Active learning experimental recommendations">
      <summary>
        <span className="disclosure-title">Suggested next experiments (active learning)</span>
        <span className="disclosure-meta">
          <span>Top: {recommendations[0].target}</span>
        </span>
      </summary>
      <div className="disclosure-body">
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8, marginBottom: 10 }}>
          <span className="tiny muted">Ranked by expected information gain (Shannon entropy × receptor–percept leverage)</span>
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
            Log sensory test →
          </button>
        </div>

        <div className="table-scroll" style={{ maxHeight: "none" }}>
          <table className="data">
            <thead>
              <tr>
                <th>#</th>
                <th>Target</th>
                <th className="num">Info Gain</th>
                <th>Protocol &amp; rationale</th>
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
                  </td>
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
      </div>
    </details>
  );
}
