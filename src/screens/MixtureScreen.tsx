import { useMemo, useState } from "react";
import { useData } from "../data/load";
import { DRAWN_ID, predictedStimulus } from "../data/predictService";
import { formatConc } from "../model/activation";
import {
  MIXTURE_ID,
  antagonistSuppression,
  blendDescriptors,
  combineReceptors,
  componentDrive,
  computeTemporalMixtureTrajectory,
  mixtureStimulus,
  normaliseFractions,
  type ComponentVolatilityMeta,
  type MixtureComponent,
  type MixtureReceptor,
} from "../model/mixture";
import { simulate } from "../model/simulation";
import { go } from "../state/router";
import { useStore } from "../state/store";
import { catColor, tintRamp, usePalette } from "../ui/colors";
import { ConcentrationSlider } from "../ui/Controls";
import { Molecule } from "../ui/Molecule";
import { ReceptorGrid, GridLegend } from "../ui/ReceptorGrid";
import { Cite, Prov } from "../ui/Refs";
import { ExportButtons } from "../ui/ExportButtons";
import { ShareButton } from "../ui/ShareLink";

export function MixtureScreen() {
  const data = useData();
  const pal = usePalette();
  const logConc = useStore((s) => s.logConc);
  const profile = useStore((s) => s.profile);
  const parts = useStore((s) => s.mixture);
  const setMixture = useStore((s) => s.setMixture);
  const setOdorant = useStore((s) => s.setOdorant);
  const drawn = useStore((s) => s.drawn);
  const conc = 10 ** logConc;

  const components: MixtureComponent[] = useMemo(() => {
    const out: MixtureComponent[] = [];
    for (const p of parts) {
      const s = p.id === DRAWN_ID ? (drawn ? predictedStimulus(drawn.prediction, drawn.name) : undefined) : data.stimuli.get(p.id);
      if (s) out.push({ stimulus: s, fraction: p.fraction });
    }
    return out;
  }, [parts, data, drawn]);

  const normalised = useMemo(() => normaliseFractions(components), [components]);
  const combined = useMemo(() => combineReceptors(components), [components]);
  const stimulus = useMemo(() => (components.length ? mixtureStimulus(components) : null), [components]);
  const sim = useMemo(
    () => (stimulus ? simulate(stimulus, data.order, conc, profile, data.genotypeCases) : null),
    [stimulus, data, conc, profile],
  );
  const drives = useMemo(() => componentDrive(components, conc), [components, conc]);
  const descriptors = useMemo(() => blendDescriptors(components, drives), [components, drives]);

  const temporalTrajectory = useMemo(() => {
    if (components.length < 2) return [];
    const metaById = new Map<string, ComponentVolatilityMeta>();
    for (const c of components) {
      if (c.stimulus.id === DRAWN_ID && drawn) {
        metaById.set(DRAWN_ID, { smiles: drawn.smiles, mw: 155 });
      } else {
        const od = data.odorantIndex.get(c.stimulus.id);
        if (od) {
          metaById.set(od.id, {
            vpPa: od.physics?.vp_pa ?? null,
            mw: od.mw,
            logKam: od.physics?.log_kam ?? null,
            smiles: od.smiles,
          });
        }
      }
    }
    return computeTemporalMixtureTrajectory({ components, conc, metaById });
  }, [components, conc, data.odorantIndex, drawn]);

  // One hue per component, assigned in the order the components were added and
  // never cycled: the colour follows the component, so removing one does not
  // repaint the others. Past the last categorical slot a component stays
  // neutral grey rather than borrowing a colour that already means something.
  const colors = useMemo(() => {
    const byId = new Map<string, string>();
    const byLabel = new Map<string, string>();
    normalised.forEach((c, i) => {
      const color = catColor(pal, i);
      byId.set(c.stimulus.id, color);
      byLabel.set(c.stimulus.label, color);
    });
    return { byId, byLabel };
  }, [normalised, pal]);

  // Each component's hue as a sequential ramp, so a barcode can show both which
  // component drives a receptor and how strongly.
  const ramps = useMemo(() => {
    const m = new Map<string, (a: number) => string>();
    for (const [label, color] of colors.byLabel) m.set(label, tintRamp(pal, color));
    return m;
  }, [colors, pal]);

  // Contributions are sorted by share, so the first one is the main driver.
  const dominant = useMemo(() => {
    const m = new Map<string, MixtureReceptor>();
    for (const r of combined) m.set(r.receptor, r);
    return m;
  }, [combined]);

  const [colourBy, setColourBy] = useState<"activation" | "component">("activation");
  const patternValues = useMemo(() => {
    if (!sim) return [];
    return sim.acts.map((act) => {
      if (colourBy === "activation") return { mode: "activation" as const, act };
      const top = dominant.get(act.receptor)?.contributions[0];
      return {
        mode: "activation" as const,
        act,
        ramp: top ? ramps.get(top.component) : undefined,
        note: top ? `Driven mainly by ${top.component} (${Math.round(top.share * 100)}% of the drive here)` : undefined,
      };
    });
  }, [sim, colourBy, dominant, ramps]);

  const singles = useMemo(
    () =>
      components.map((c) => ({
        label: c.stimulus.label,
        sim: simulate(c.stimulus, data.order, conc, profile, data.genotypeCases),
      })),
    [components, data, conc, profile],
  );

  const choices = [
    ...data.odorants.map((o) => ({ id: o.id, name: o.name })),
    ...(drawn ? [{ id: DRAWN_ID, name: `${drawn.name} (drawn, predicted)` }] : []),
  ];
  const unused = choices.filter((c) => !parts.some((p) => p.id === c.id));

  const add = (id: string) => setMixture([...parts, { id, fraction: 1 }]);
  const remove = (id: string) => setMixture(parts.filter((p) => p.id !== id));
  const setFraction = (id: string, fraction: number) =>
    setMixture(parts.map((p) => (p.id === id ? { ...p, fraction } : p)));

  const runSimulation = () => {
    setOdorant(MIXTURE_ID);
    useStore.getState().setTime(0);
    go("/simulate");
  };

  // Receptors that respond via multiple components, or are suppressed by antagonism / partial agonism.
  const cooperative = combined.filter((r) => r.contributions.length > 1 || r.antagonists.length > 0);
  const suppressedList = combined.filter((r) => r.suppressed);

  const PRESETS: { label: string; note: string; parts: { id: string; fraction: number }[] }[] = [
    {
      label: "Bourgeonal + undecanal",
      note: "competitive antagonism at OR1D2",
      parts: [
        { id: "bourgeonal", fraction: 1 },
        { id: "undecanal", fraction: 1 },
      ],
    },
    {
      label: "(R)- + (S)-carvone",
      note: "enantiomer competition at OR1A1 & OR2W1",
      parts: [
        { id: "r-carvone", fraction: 1 },
        { id: "s-carvone", fraction: 1 },
      ],
    },
    {
      label: "Octanal + citral",
      note: "covalent OR6A2 + terpene aldehydes",
      parts: [
        { id: "octanal", fraction: 1 },
        { id: "citral", fraction: 1 },
      ],
    },
    {
      label: "(R)-carvone + guaiacol",
      note: "non-overlapping high-affinity drivers",
      parts: [
        { id: "r-carvone", fraction: 1 },
        { id: "guaiacol", fraction: 1 },
      ],
    },
    {
      label: "Octanal + vanillin",
      note: "volatile citrus top-note evaporation vs persistent vanilla dry-down",
      parts: [
        { id: "octanal", fraction: 1 },
        { id: "vanillin", fraction: 1 },
      ],
    },
  ];

  return (
    <div>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 12, flexWrap: "wrap", marginBottom: 12 }}>
        <h1 style={{ margin: 0 }}>Mixtures</h1>
        <div style={{ display: "flex", flexWrap: "wrap", gap: 6, alignItems: "center" }}>
          <span className="tiny muted">Presets:</span>
          {PRESETS.map((pr) => (
            <button key={pr.label} type="button" className="chip-btn" onClick={() => setMixture(pr.parts)} title={pr.note}>
              {pr.label}
            </button>
          ))}
        </div>
      </div>

      <div className="explorer" style={{ marginTop: 16 }}>
        <div style={{ minWidth: 0 }}>
          <div className="panel">
            <div className="panel-title">
              <h2>Components ({parts.length})</h2>
              {unused.length > 0 && (
                <select
                  value=""
                  onChange={(e) => e.target.value && add(e.target.value)}
                  aria-label="Add a component"
                >
                  <option value="">Add a component…</option>
                  {unused.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
                </select>
              )}
            </div>
            {parts.length === 0 && <p className="small muted">Add two or more odorants to build a mixture.</p>}
            {normalised.map((c, i) => {
              const part = parts[i];
              const od = part.id === DRAWN_ID ? null : data.odorantIndex.get(part.id);
              return (
                <div
                  key={part.id}
                  style={{ display: "grid", gridTemplateColumns: "3px 60px 1fr 200px 32px", gap: 12, alignItems: "center", padding: "8px 0", borderBottom: `1px solid ${pal.line}` }}
                >
                  <span
                    aria-hidden
                    style={{ alignSelf: "stretch", background: colors.byId.get(c.stimulus.id) ?? pal.muted, borderRadius: 2 }}
                  />
                  <div style={{ height: 50 }}>
                    <Molecule smiles={od?.smiles ?? drawn?.smiles ?? null} name={c.stimulus.label} width={120} height={80} />
                  </div>
                  <div>
                    <strong>{c.stimulus.label}</strong>
                    <div className="tiny muted">
                      {[...c.stimulus.responses.values()].filter((r) => r.pair.status === "agonist").length} receptors respond ·{" "}
                      {Math.round(c.fraction * 100)}% of the mixture · {formatConc(c.fraction * conc)}
                      {c.stimulus.provenance === "predicted" && " · predicted"}
                    </div>
                  </div>
                  <div className="range-row">
                    <input
                      type="range"
                      min={0}
                      max={10}
                      step={0.5}
                      value={part.fraction}
                      onChange={(e) => setFraction(part.id, Number(e.target.value))}
                      aria-label={`Share of ${c.stimulus.label}`}
                    />
                    <output>{Math.round(c.fraction * 100)}%</output>
                  </div>
                  <button className="btn btn-icon" onClick={() => remove(part.id)} aria-label={`Remove ${c.stimulus.label}`}>
                    ×
                  </button>
                </div>
              );
            })}
            <div style={{ maxWidth: 420, marginTop: 12 }}>
              <ConcentrationSlider />
            </div>
            {sim && (
              <div className="run-bar">
                <button className="btn btn-primary" onClick={runSimulation} disabled={!sim.active.length}>
                  Run the simulation with this mixture
                </button>
                <span className="tiny muted">
                  {sim.active.length} receptors respond at {formatConc(conc)} total
                </span>
              </div>
            )}
          </div>

          {sim && stimulus && (
            <div className="disclosure-stack" style={{ marginTop: 14 }}>
              {temporalTrajectory.length > 0 && (
                <details className="disclosure">
                  <summary>
                    <span className="disclosure-title">Temporal mixture evolution (0 s → 30 min)</span>
                    <span className="disclosure-meta">
                      <span>Top-to-base dry-down</span>
                      <span className="prov prov-schematic">Hypothesis</span>
                    </span>
                  </summary>
                  <div className="disclosure-body">
                    <div className="table-scroll">
                      <table className="data">
                        <thead>
                          <tr>
                            <th>Epoch</th>
                            <th>Perceptual drive balance</th>
                            <th>Dominant notes</th>
                            <th className="num">Suppressed ORs</th>
                          </tr>
                        </thead>
                        <tbody>
                          {temporalTrajectory.map((snap) => (
                            <tr key={snap.timeSec}>
                              <td>
                                <strong>{snap.phaseLabel}</strong>
                                <div className="tiny muted">{snap.phaseSubtitle}</div>
                              </td>
                              <td className="tiny">
                                <span className="share-bar" aria-hidden>
                                  {snap.componentShares.map((cs) => (
                                    <span
                                      key={cs.id}
                                      style={{
                                        width: `${cs.perceptualDriveShare * 100}%`,
                                        background: colors.byId.get(cs.id) ?? pal.muted,
                                      }}
                                    />
                                  ))}
                                </span>
                                {snap.componentShares.map((cs, idx) => (
                                  <span key={cs.id} style={{ whiteSpace: "nowrap" }}>
                                    {idx > 0 && " · "}
                                    <Swatch color={colors.byId.get(cs.id) ?? pal.muted} />
                                    {cs.label} <strong>{Math.round(cs.perceptualDriveShare * 100)}%</strong>{" "}
                                    <span className="muted">({cs.volatilityNote})</span>
                                  </span>
                                ))}
                              </td>
                              <td className="tiny">
                                {snap.topDescriptors.length > 0
                                  ? snap.topDescriptors
                                      .slice(0, 4)
                                      .map((d) => d.label)
                                      .join(", ")
                                  : "—"}
                              </td>
                              <td className="num">{snap.suppressedReceptorCount}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </div>
                </details>
              )}

              <details className="disclosure">
                <summary>
                  <span className="disclosure-title">432-receptor mixture barcode &amp; export</span>
                  <span className="disclosure-meta">
                    <span>{sim.active.length} active ORs</span>
                    <Prov kind={stimulus.provenance} />
                  </span>
                </summary>
                <div className="disclosure-body">
                  <div className="seg" style={{ marginBottom: 10 }} role="group" aria-label="Colour the barcode by">
                    <button aria-pressed={colourBy === "activation"} onClick={() => setColourBy("activation")}>
                      Colour by activation
                    </button>
                    <button aria-pressed={colourBy === "component"} onClick={() => setColourBy("component")}>
                      Colour by component
                    </button>
                  </div>
                  <ReceptorGrid
                    receptors={data.receptors}
                    values={patternValues}
                    columns={36}
                    cell={14}
                    onSelect={(g) => go(`/receptors/${g}`)}
                    label={`Mixture receptor pattern: ${sim.active.length} receptors respond at ${formatConc(conc)} total concentration.`}
                  />
                  <div style={{ marginTop: 8 }}>
                    {colourBy === "component" ? <ComponentLegend components={normalised} colors={colors.byId} /> : <GridLegend compact />}
                  </div>
                  <ExportButtons
                    acts={sim.acts}
                    meta={{
                      stimulus: normalised.map((c) => c.stimulus.label).join(" + "),
                      kind: "mixture",
                      provenance: stimulus.provenance,
                      concentration: conc,
                      components: normalised.map((c) => ({ name: c.stimulus.label, fraction: c.fraction })),
                      genotypes: profile.genotypes,
                    }}
                  />
                  <div className="export-row">
                    <ShareButton path="/mixtures" state={{ logConc, mixture: parts, genotypes: profile.genotypes }} />
                  </div>
                </div>
              </details>

              <details className="disclosure">
                <summary>
                  <span className="disclosure-title">Shared receptors &amp; competitive antagonism</span>
                  <span className="disclosure-meta">
                    <span>
                      {cooperative.length} shared
                      {suppressedList.length > 0 ? ` · ${suppressedList.length} suppressed` : ""}
                    </span>
                  </span>
                </summary>
                <div className="disclosure-body">
                  {cooperative.length ? (
                    <div className="table-scroll">
                      <table className="data">
                        <thead>
                          <tr>
                            <th>Receptor</th>
                            <th className="num">Mixture EC50</th>
                            <th className="num">e<sub>mix</sub></th>
                            <th className="num">Best single</th>
                            <th>Who binds &amp; drives it</th>
                          </tr>
                        </thead>
                        <tbody>
                          {cooperative.slice(0, 24).map((r) => {
                            const supPct = Math.round(antagonistSuppression(r, conc) * 100);
                            return (
                              <tr key={r.receptor}>
                                <td>
                                  <a className="mono" href={`#/receptors/${r.receptor}`}>
                                    {r.receptor}
                                  </a>
                                </td>
                                <td className="num">
                                  {r.ec50 !== null ? formatConc(r.ec50) : "–"}
                                  {r.qualitative && <abbr title="Rests partly on screening-only data"> ?</abbr>}
                                </td>
                                <td className="num">
                                  <span style={r.suppressed ? { color: "var(--accent)", fontWeight: 600 } : undefined}>
                                    {r.efficacy.toFixed(2)}
                                  </span>
                                  {r.antagonised && supPct > 0 && <span className="tiny muted"> (−{supPct}%)</span>}
                                </td>
                                <td className="num">{r.bestSingleEc50 !== null ? formatConc(r.bestSingleEc50) : "–"}</td>
                                <td className="tiny">
                                  <span className="share-bar" aria-hidden>
                                    {r.contributions.map((c) => (
                                      <span
                                        key={c.component}
                                        style={{ width: `${c.share * 100}%`, background: colors.byLabel.get(c.component) ?? pal.muted }}
                                      />
                                    ))}
                                  </span>
                                  {r.contributions.map((c, i) => (
                                    <span key={c.component} style={{ whiteSpace: "nowrap" }}>
                                      {i > 0 && " · "}
                                      <Swatch color={colors.byLabel.get(c.component) ?? pal.muted} />
                                      {c.component} <span className="muted">{Math.round(c.share * 100)}%</span>
                                    </span>
                                  ))}
                                  {r.antagonists.map((ant) => (
                                    <span key={ant.component} style={{ whiteSpace: "nowrap", color: "var(--accent)" }}>
                                      {" · "}
                                      <Swatch color={colors.byLabel.get(ant.component) ?? pal.accent} />
                                      {ant.component} (antagonist, {Math.round(ant.occupancyShare * 100)}%)
                                    </span>
                                  ))}
                                </td>
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    </div>
                  ) : (
                    <p className="small muted" style={{ margin: 0 }}>
                      No receptor is activated by more than one component at this ratio.
                    </p>
                  )}
                </div>
              </details>

              <details className="disclosure">
                <summary>
                  <span className="disclosure-title">Individual component patterns</span>
                  <span className="disclosure-meta">
                    <span>{singles.length} components</span>
                  </span>
                </summary>
                <div className="disclosure-body">
                  <div style={{ display: "grid", gap: 10 }}>
                    {singles.map((single) => (
                      <div key={single.label}>
                        <div className="plot-title">
                          <span>
                            <Swatch color={colors.byLabel.get(single.label) ?? pal.muted} />
                            {single.label}
                          </span>
                          <strong>{single.sim.active.length} respond</strong>
                        </div>
                        <ReceptorGrid
                          receptors={data.receptors}
                          values={single.sim.acts.map((act) => ({
                            mode: "activation" as const,
                            act,
                            ramp: ramps.get(single.label),
                          }))}
                          columns={44}
                          cell={8}
                          label={`${single.label} alone: ${single.sim.active.length} receptors respond`}
                          showClassLabels={false}
                        />
                      </div>
                    ))}
                  </div>
                </div>
              </details>
            </div>
          )}
        </div>

        <aside>
          {descriptors.length > 0 && (
            <div className="panel">
              <div className="panel-title">
                <h2>Blended odor profile</h2>
                <Prov kind="schematic" />
              </div>
              <div className="smell-words-lg" style={{ marginBottom: 12 }}>
                {descriptors.slice(0, 6).map((d, idx) => (
                  <span key={d.label} className={`smell-pill${idx < 3 ? " primary" : ""}`}>
                    {d.label} <small>{Math.round(d.weight * 100)}%</small>
                  </span>
                ))}
              </div>
              <div className="bars">
                {descriptors.slice(0, 8).map((d) => (
                  <div className="row" key={d.label}>
                    <span>{d.label}</span>
                    <span className="bar stack" title={`from ${d.from.join(", ")}`}>
                      {d.parts.map((part) => (
                        <span
                          key={part.component}
                          style={{
                            width: `${Math.min(100, part.weight * 100)}%`,
                            background: colors.byLabel.get(part.component) ?? pal.muted,
                          }}
                        />
                      ))}
                    </span>
                    <span className="num">{Math.round(d.weight * 100)}%</span>
                  </div>
                ))}
              </div>
              <div style={{ marginTop: 8 }}>
                <ComponentLegend components={normalised} colors={colors.byId} />
              </div>
            </div>
          )}

          <details className="disclosure" style={{ marginTop: descriptors.length > 0 ? 10 : 0 }}>
            <summary>
              <span className="disclosure-title">Competitive-binding model &amp; limits</span>
            </summary>
            <div className="disclosure-body">
              <p className="small">
                Agonists and antagonists compete for the same orthosteric site (<Cite doi="10.1073/pnas.1813230116" />;{" "}
                <Cite doi="10.7554/elife.34958" />):
              </p>
              <p className="mono tiny" style={{ background: "var(--surface-2)", padding: "7px 10px", borderRadius: "var(--radius)" }}>
                a = Σ(e<sub>i</sub>·C<sub>i</sub>/K<sub>i</sub>) / (1 + Σ(C<sub>j</sub>/K<sub>j</sub>))
              </p>
              <p className="tiny muted" style={{ marginBottom: 0 }}>
                Competitive antagonists (<Cite doi="10.1126/science.1080376" />) have e<sub>i</sub> = 0, lowering e<sub>mix</sub> and
                suppressing output. Blended odor notes are a drive-weighted summary rather than configural odor synthesis.
              </p>
            </div>
          </details>
        </aside>
      </div>
    </div>
  );
}

/** A component's colour chip. Always rendered beside the component's name, so
    identity is never carried by colour alone. */
function Swatch({ color }: { color: string }) {
  return (
    <span
      aria-hidden
      style={{
        display: "inline-block",
        width: 8,
        height: 8,
        borderRadius: 2,
        background: color,
        marginRight: 5,
        verticalAlign: "baseline",
      }}
    />
  );
}

function ComponentLegend({ components, colors }: { components: MixtureComponent[]; colors: Map<string, string> }) {
  const pal = usePalette();
  return (
    <div className="legend-row" role="list" aria-label="Mixture components">
      {components.map((c) => (
        <span role="listitem" key={c.stimulus.id}>
          <Swatch color={colors.get(c.stimulus.id) ?? pal.muted} />
          {c.stimulus.label}
        </span>
      ))}
    </div>
  );
}
