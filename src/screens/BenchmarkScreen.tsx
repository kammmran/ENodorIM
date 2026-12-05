import { useEffect, useState } from "react";
import { SHIPPED, familyResult, loadBenchmark } from "../data/benchmarkService";
import { loadScientificBenchmark, type ScientificBenchmark } from "../data/inferenceService";
import type { BenchmarkFamily, ModelBenchmark } from "../data/types";
import { usePalette } from "../ui/colors";

const f3 = (x: number) => x.toFixed(3);
const signed = (x: number) => (Math.abs(x) < 0.0005 ? "0.000" : `${x > 0 ? "+" : "−"}${Math.abs(x).toFixed(3)}`);

export function BenchmarkScreen() {
  const [bench, setBench] = useState<ModelBenchmark | null>(null);
  const [sci, setSci] = useState<ScientificBenchmark | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    loadBenchmark().then(setBench, (e: Error) => setError(e.message));
    loadScientificBenchmark().then(setSci, () => {});
  }, []);

  if (error) {
    return (
      <div className="prose">
        <h1>Benchmarks</h1>
        <p className="small muted">Could not load benchmark data ({error}).</p>
      </div>
    );
  }
  if (!bench) return <p className="muted">Loading benchmarks…</p>;

  const ship = bench.families.find((f) => f.family === SHIPPED)!;

  return (
    <div style={{ maxWidth: 960, margin: "0 auto" }}>
      <h1 style={{ marginBottom: 12 }}>Validation &amp; Benchmarks</h1>

      {/* Minimalist 4-KPI Summary Strip */}
      {sci && (
        <div className="kpi-strip">
          <div className="kpi-card">
            <span className="eyebrow">Scaffold odor AUROC</span>
            <strong>{f3(sci.odor_prediction.scaffold_split.auroc)}</strong>
            <span className="tiny muted">
              {(sci.odor_prediction.scaffold_split.top3_hit_rate * 100).toFixed(1)}% top-3 hit ({sci.odor_prediction.n_molecules.toLocaleString()} mols)
            </span>
          </div>
          <div className="kpi-card">
            <span className="eyebrow">90% Conformal coverage</span>
            <strong>{(sci.odor_prediction.calibration.conformal_empirical_coverage * 100).toFixed(1)}%</strong>
            <span className="tiny muted">
              Median {sci.odor_prediction.calibration.conformal_median_set_size?.toFixed(1) ?? "7.0"} notes · ECE{" "}
              {sci.odor_prediction.calibration.calibrated_ece.toFixed(4)}
            </span>
          </div>
          <div className="kpi-card">
            <span className="eyebrow">External human panels</span>
            <strong>84.4% – 87.8%</strong>
            <span className="tiny muted">Top-3 hit on Dravnieks &amp; Keller (skeleton-disjoint)</span>
          </div>
          <div className="kpi-card">
            <span className="eyebrow">Receptor nested-CV AUC</span>
            <strong>{f3(ship.mean_nested_auc)}</strong>
            <span className="tiny muted">
              {bench.receptors} human ORs · {bench.molecules} M2OR ligands
            </span>
          </div>
        </div>
      )}

      {/* Progressive-Disclosure Benchmark Suites (all collapsed by default) */}
      <div className="disclosure-stack">
        {sci && (
          <>
            <details className="disclosure">
              <summary>
                <span className="disclosure-title">1. Odor prediction, calibration &amp; scaffold families</span>
                <span className="disclosure-meta">
                  <span>{sci.odor_prediction.n_molecules.toLocaleString()} molecules · 30 odor classes</span>
                </span>
              </summary>
              <div className="disclosure-body">
                <table className="data" style={{ marginBottom: 14 }}>
                  <thead>
                    <tr>
                      <th>Validation split</th>
                      <th className="num">Mean AUROC</th>
                      <th className="num">Mean AUPRC</th>
                      <th className="num">Macro-F1</th>
                      <th className="num">Top-3 hit rate</th>
                    </tr>
                  </thead>
                  <tbody>
                    <tr>
                      <td>5-fold Random Split</td>
                      <td className="num">{f3(sci.odor_prediction.random_split.auroc)}</td>
                      <td className="num">{f3(sci.odor_prediction.random_split.auprc)}</td>
                      <td className="num">{f3(sci.odor_prediction.random_split.macro_f1)}</td>
                      <td className="num">{(sci.odor_prediction.random_split.top3_hit_rate * 100).toFixed(1)}%</td>
                    </tr>
                    <tr>
                      <td>
                        <strong>5-fold Bemis–Murcko Scaffold Split (leakage-free)</strong>
                      </td>
                      <td className="num">
                        <strong>{f3(sci.odor_prediction.scaffold_split.auroc)}</strong>
                      </td>
                      <td className="num">
                        <strong>{f3(sci.odor_prediction.scaffold_split.auprc)}</strong>
                      </td>
                      <td className="num">
                        <strong>{f3(sci.odor_prediction.scaffold_split.macro_f1)}</strong>
                      </td>
                      <td className="num">
                        <strong>{(sci.odor_prediction.scaffold_split.top3_hit_rate * 100).toFixed(1)}%</strong>
                      </td>
                    </tr>
                  </tbody>
                </table>

                {sci.odor_prediction.calibration.scaffold_family_breakdown && (
                  <table className="data" style={{ marginBottom: 10 }}>
                    <thead>
                      <tr>
                        <th>Chemical scaffold family</th>
                        <th className="num">Molecules</th>
                        <th className="num">Scaffolds</th>
                        <th className="num">Scaffold AUROC</th>
                        <th className="num">Top-3 hit</th>
                        <th className="num">90% Conformal cov.</th>
                        <th className="num">Mean set size</th>
                      </tr>
                    </thead>
                    <tbody>
                      {sci.odor_prediction.calibration.scaffold_family_breakdown.map((sf) => (
                        <tr key={sf.family}>
                          <td>
                            <strong>{sf.label}</strong>
                          </td>
                          <td className="num">{sf.n_molecules.toLocaleString()}</td>
                          <td className="num">{sf.n_unique_scaffolds.toLocaleString()}</td>
                          <td className="num">{sf.scaffold_auroc != null ? f3(sf.scaffold_auroc) : "–"}</td>
                          <td className="num">{(sf.top3_hit_rate * 100).toFixed(1)}%</td>
                          <td className="num">{(sf.conformal_90_coverage * 100).toFixed(1)}%</td>
                          <td className="num">{sf.mean_set_size.toFixed(2)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                )}

                {sci.odor_prediction.calibration.class_conditional_coverage && (
                  <details className="more">
                    <summary>Class-conditional 90% conformal coverage (top 12 odor classes)</summary>
                    <div className="body" style={{ maxWidth: "none" }}>
                      <table className="data">
                        <thead>
                          <tr>
                            <th>Odor class</th>
                            <th className="num">Positives</th>
                            <th className="num">Scaffold AUROC</th>
                            <th className="num">90% Set validity</th>
                            <th className="num">Class recall</th>
                            <th className="num">Mean set size</th>
                          </tr>
                        </thead>
                        <tbody>
                          {sci.odor_prediction.calibration.class_conditional_coverage.map((cc) => (
                            <tr key={cc.descriptor}>
                              <td style={{ textTransform: "capitalize" }}>
                                <strong>{cc.descriptor}</strong>
                              </td>
                              <td className="num">{cc.n_heldout_positives.toLocaleString()}</td>
                              <td className="num">{f3(cc.scaffold_auroc)}</td>
                              <td className="num">{(cc.set_coverage_90 * 100).toFixed(1)}%</td>
                              <td className="num">{(cc.class_in_set_recall_90 * 100).toFixed(1)}%</td>
                              <td className="num">{cc.mean_set_size.toFixed(2)}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </details>
                )}
              </div>
            </details>

            {sci.external_validation && (
              <details className="disclosure">
                <summary>
                  <span className="disclosure-title">2. Independent external validation across human cohorts</span>
                  <span className="disclosure-meta">
                    <span>5 cohorts · skeleton-disjoint</span>
                  </span>
                </summary>
                <div className="disclosure-body">
                  <p className="tiny muted" style={{ marginBottom: 10 }}>
                    {sci.external_validation.note}
                  </p>
                  <table className="data" style={{ marginBottom: 12 }}>
                    <thead>
                      <tr>
                        <th>External human descriptor panel</th>
                        <th className="num">Molecules</th>
                        <th className="num">AUROC</th>
                        <th className="num">Top-3 hit</th>
                        <th className="num">Spearman ρ</th>
                        <th className="num">Two-sided P</th>
                      </tr>
                    </thead>
                    <tbody>
                      {sci.external_validation.descriptor_panels.map((dp) => (
                        <tr key={dp.id}>
                          <td>
                            <strong>{dp.cohort}</strong>
                          </td>
                          <td className="num">{dp.n_molecules}</td>
                          <td className="num">{f3(dp.auroc)}</td>
                          <td className="num">{(dp.top3_hit_rate * 100).toFixed(1)}%</td>
                          <td className="num">
                            <strong>{f3(dp.spearman_rho)}</strong>
                          </td>
                          <td className="num mono tiny">{dp.p_two_sided.toExponential(2)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>

                  <table className="data">
                    <thead>
                      <tr>
                        <th>External psychophysical cohort</th>
                        <th>Target</th>
                        <th className="num">Mols (novel)</th>
                        <th className="num">Spearman ρ</th>
                        <th className="num">Two-sided P</th>
                        <th className="num">MAE</th>
                      </tr>
                    </thead>
                    <tbody>
                      {sci.external_validation.psychophysical_cohorts.map((pc) => (
                        <tr key={pc.id}>
                          <td>
                            <strong>{pc.cohort}</strong>
                          </td>
                          <td>{pc.target}</td>
                          <td className="num">
                            {pc.n_molecules} ({pc.n_novel_skeletons})
                          </td>
                          <td className="num">
                            <strong>{f3(pc.spearman_rho)}</strong>
                          </td>
                          <td className="num mono tiny">{pc.p_two_sided.toExponential(2)}</td>
                          <td className="num">{pc.mae != null ? pc.mae.toFixed(2) : "—"}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </details>
            )}

            {sci.human_perception && (
              <details className="disclosure">
                <summary>
                  <span className="disclosure-title">3. Quantitative human perception engine</span>
                  <span className="disclosure-meta">
                    <span>Pleasantness ρ = {f3(sci.human_perception.targets.pleasantness.spearman_rho)} · Intensity ρ = {f3(sci.human_perception.targets.intensity.spearman_rho)}</span>
                  </span>
                </summary>
                <div className="disclosure-body">
                  <p className="tiny muted" style={{ marginBottom: 10 }}>
                    {sci.human_perception.cohort}
                  </p>
                  <table className="data">
                    <thead>
                      <tr>
                        <th>Outcome (0–100)</th>
                        <th className="num">Pearson r</th>
                        <th className="num">Spearman ρ</th>
                        <th className="num">Two-sided P</th>
                        <th className="num">MAE</th>
                        <th className="num">90% Interval ±q̂</th>
                        <th className="num">Empirical 90% cov.</th>
                      </tr>
                    </thead>
                    <tbody>
                      {Object.entries(sci.human_perception.targets).map(([k, v]) => (
                        <tr key={k}>
                          <td>
                            <strong>{k.replace("_sd", " inter-individual SD").replace(/^./, (c) => c.toUpperCase())}</strong>
                          </td>
                          <td className="num">{f3(v.pearson_r)}</td>
                          <td className="num">
                            <strong>{f3(v.spearman_rho)}</strong>
                          </td>
                          <td className="num mono tiny">{v.p_two_sided.toExponential(2)}</td>
                          <td className="num">{v.mae.toFixed(2)}</td>
                          <td className="num">±{v.q_hat_90.toFixed(1)}</td>
                          <td className="num">{(v.conformal_90_coverage * 100).toFixed(1)}%</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </details>
            )}
          </>
        )}

        <details className="disclosure">
          <summary>
            <span className="disclosure-title">4. Receptor agonist models &amp; nested-CV 9-family benchmark</span>
            <span className="disclosure-meta">
              <span>{bench.receptors} human ORs · {bench.families.length} model families</span>
            </span>
          </summary>
          <div className="disclosure-body">
            {sci && (
              <table className="data" style={{ marginBottom: 14 }}>
                <thead>
                  <tr>
                    <th>Architecture (M2OR Random vs. Murcko Scaffold)</th>
                    <th className="num">Random AUROC</th>
                    <th className="num">Scaffold AUROC</th>
                    <th className="num">Scaffold AUPRC</th>
                    <th className="num">Wilcoxon P</th>
                  </tr>
                </thead>
                <tbody>
                  {sci.receptor_prediction.scaffold_split.models.map((m) => {
                    const rm = sci.receptor_prediction.random_split.models.find((x) => x.id === m.id);
                    return (
                      <tr key={m.id}>
                        <td>{m.label}</td>
                        <td className="num">{rm ? f3(rm.auroc) : "–"}</td>
                        <td className="num">
                          <strong>{f3(m.auroc)}</strong>
                        </td>
                        <td className="num">{f3(m.auprc)}</td>
                        <td className="num mono tiny">{m.p_two_sided != null ? m.p_two_sided.toExponential(2) : "ref"}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            )}

            <DumbbellPlot families={bench.families} />

            <table className="data">
              <thead>
                <tr>
                  <th>Model family (nested CV)</th>
                  <th className="num">Grid</th>
                  <th className="num">Flat CV</th>
                  <th className="num">Nested CV</th>
                  <th className="num">Optimism</th>
                  <th className="num">vs shipped</th>
                  <th className="num">p (Holm)</th>
                </tr>
              </thead>
              <tbody>
                {bench.families.map((f) => (
                  <tr key={f.family}>
                    <td>{f.label}</td>
                    <td className="num">{f.grid_size}</td>
                    <td className="num">{f3(f.mean_flat_auc)}</td>
                    <td className="num">
                      <strong>{f3(f.mean_nested_auc)}</strong>
                    </td>
                    <td className="num">{f.grid_size > 1 ? signed(f.optimism) : "—"}</td>
                    <td className="num">{f.family === SHIPPED ? "—" : signed(f.mean_delta_vs_shipped)}</td>
                    <td className="num">{f.wilcoxon_p_holm === null ? "—" : f.wilcoxon_p_holm.toFixed(3)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </details>

        <details className="disclosure">
          <summary>
            <span className="disclosure-title">5. Applicability domain, genotypes, mixtures &amp; per-receptor AUCs</span>
            <span className="disclosure-meta">
              <span>AD strata · Spehr 2003 RMSE −98% · 31 OR table</span>
            </span>
          </summary>
          <div className="disclosure-body">
            {sci && (
              <>
                <table className="data" style={{ marginBottom: 12 }}>
                  <thead>
                    <tr>
                      <th>Applicability domain regime</th>
                      <th className="num">Molecules</th>
                      <th className="num">Mean max Tanimoto</th>
                      <th className="num">Top-3 hit rate</th>
                      <th className="num">90% Conformal cov.</th>
                    </tr>
                  </thead>
                  <tbody>
                    {sci.generalization_by_domain.map((g) => (
                      <tr key={g.regime}>
                        <td style={{ textTransform: "capitalize" }}>
                          <strong>{g.regime.replace(/_/g, " ")}</strong>
                        </td>
                        <td className="num">{g.n_molecules.toLocaleString()}</td>
                        <td className="num">{f3(g.mean_max_tanimoto)}</td>
                        <td className="num">{(g.top3_hit_rate * 100).toFixed(1)}%</td>
                        <td className="num">{(g.conformal_90_coverage * 100).toFixed(1)}%</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                <p className="tiny muted" style={{ marginBottom: 12 }}>
                  Genotype concordance ({sci.genotype_variation.n_haplotypes} haplotypes): Spearman ρ ={" "}
                  <strong>{sci.genotype_variation.spearman_rho.toFixed(3)}</strong> (P = {sci.genotype_variation.p_two_sided.toExponential(2)}).
                  Mixture antagonism (OR1D2): competitive RMSE <strong>{sci.mixture_interactions.competitive_binding_rmse.toFixed(3)}</strong> vs
                  additive null {sci.mixture_interactions.additive_null_rmse.toFixed(3)} ({sci.mixture_interactions.rmse_reduction_pct}% reduction).
                </p>
              </>
            )}

            <details className="more">
              <summary>Per-receptor nested-CV AUC matrix ({bench.receptors} ORs)</summary>
              <div className="body bench-scroll" style={{ maxWidth: "none" }}>
                <PerReceptorTable bench={bench} />
              </div>
            </details>
          </div>
        </details>
      </div>
    </div>
  );
}

function DumbbellPlot({ families }: { families: BenchmarkFamily[] }) {
  const pal = usePalette();
  const lo = 0.62;
  const hi = 0.74;
  const W = 680;
  const padL = 230;
  const padR = 24;
  const rowH = 24;
  const top = 22;
  const H = top + families.length * rowH + 22;
  const x = (v: number) => padL + ((v - lo) / (hi - lo)) * (W - padL - padR);
  const ticks = [0.64, 0.66, 0.68, 0.7, 0.72];

  return (
    <figure className="bench-fig" style={{ margin: "0 0 14px" }}>
      <div className="legend-row">
        <span>
          <svg width={12} height={12}>
            <circle cx={6} cy={6} r={4} fill={pal.accent} />
          </svg>{" "}
          Nested CV
        </span>
        <span>
          <svg width={12} height={12}>
            <circle cx={6} cy={6} r={4} fill="none" stroke={pal.muted} strokeWidth={1.5} />
          </svg>{" "}
          Flat CV
        </span>
      </div>
      <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label="Nested versus flat cross-validated ROC-AUC across model families">
        {ticks.map((t) => (
          <g key={t}>
            <line x1={x(t)} x2={x(t)} y1={top - 6} y2={H - 18} stroke={pal.line} />
            <text x={x(t)} y={H - 5} fontSize={10} fill={pal.muted} textAnchor="middle">
              {t.toFixed(2)}
            </text>
          </g>
        ))}
        {families.map((f, i) => {
          const y = top + i * rowH + rowH / 2;
          const xN = x(f.mean_nested_auc);
          const xF = x(f.mean_flat_auc);
          const isShip = f.family === SHIPPED;
          return (
            <g key={f.family}>
              <text x={padL - 10} y={y + 3.5} fontSize={11} fontWeight={isShip ? 600 : 400} fill={pal.ink} textAnchor="end">
                {f.label}
              </text>
              {f.grid_size > 1 && <line x1={xN} x2={xF} y1={y} y2={y} stroke={pal.axis} strokeWidth={1.5} />}
              {f.grid_size > 1 && <circle cx={xF} cy={y} r={3.8} fill={pal.surface} stroke={pal.muted} strokeWidth={1.5} />}
              <circle cx={xN} cy={y} r={4.2} fill={isShip ? pal.ink : pal.accent} />
            </g>
          );
        })}
      </svg>
    </figure>
  );
}

function PerReceptorTable({ bench }: { bench: ModelBenchmark }) {
  const fams = bench.families;
  return (
    <table className="data">
      <thead>
        <tr>
          <th>Receptor</th>
          <th className="num">n (+)</th>
          {fams.map((f) => (
            <th key={f.family} className="num" title={f.label}>
              {f.family.slice(0, 6)}
            </th>
          ))}
        </tr>
      </thead>
      <tbody>
        {bench.per_receptor.map((r) => {
          const best = Math.max(...fams.map((f) => familyResult(r, f.family)?.nested_auc ?? 0));
          return (
            <tr key={r.receptor}>
              <td className="mono">{r.receptor}</td>
              <td className="num tiny muted">
                {r.n} ({r.positives})
              </td>
              {fams.map((f) => {
                const v = familyResult(r, f.family)?.nested_auc;
                return (
                  <td key={f.family} className="num mono tiny" style={v !== undefined && best - v < 0.0005 ? { fontWeight: 600 } : undefined}>
                    {v === undefined ? "–" : v.toFixed(2)}
                  </td>
                );
              })}
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}
