import { useEffect, useMemo, useState } from "react";
import { loadInferenceArtifacts, type InferenceArtifacts, type OdorSpacePoint } from "../data/inferenceService";
import { useData } from "../data/load";
import type { DravnieksDescriptors, KellerDescriptors, LeffingwellDescriptors, Odorant } from "../data/types";
import { formatConc } from "../model/activation";
import { DEFAULT_PROFILE } from "../model/modifiers";
import { simulate } from "../model/simulation";
import { formatPpm } from "../model/sorption";
import { stimulusFromData } from "../model/stimulus";
import { evaluateTrigeminalAndTemporal } from "../model/trigeminal";
import { go } from "../state/router";
import { useStore } from "../state/store";
import { usePalette } from "../ui/colors";
import { Seg } from "../ui/Controls";
import { Molecule } from "../ui/Molecule";
import { Prov } from "../ui/Refs";

const FAMILY_COLORS: Record<string, string> = {
  floral: "#d55181",
  fruity: "#eb6834",
  citrus: "#eda100",
  "woody & balsamic": "#8c564b",
  "sweet & gourmand": "#a63d14",
  "green & herbal": "#1baf7a",
  "spicy & smoky": "#b83b5e",
  "musky & animalic": "#6a5acd",
  "sulfurous & pungent": "#5c7cfa",
  "other volatile": "#8d8b84",
};

const COMPARE_PRESETS: { label: string; note: string; a: string; b: string }[] = [
  { label: "(R)- vs (S)-carvone", note: "chiral enantiomers: spearmint vs caraway", a: "r-carvone", b: "s-carvone" },
  { label: "Androstenone vs Androstadienone", note: "human OR7D4 steroid chemosignals", a: "androstenone", b: "androstadienone" },
  { label: "Bourgeonal vs Undecanal", note: "OR1D2 agonist vs competitive antagonist", a: "bourgeonal", b: "undecanal" },
  { label: "Muscone vs Pentadecalactone", note: "macrocyclic ketone vs lactone musk (OR5AN1)", a: "muscone", b: "pentadecalactone" },
  { label: "Vanillin vs Guaiacol", note: "sweet vanilla vs smoky phenol (OR10G4)", a: "vanillin", b: "guaiacol" },
  { label: "(−)-Menthol vs 1,8-Cineole", note: "TRPM8 cooling terpenes", a: "l-menthol", b: "eucalyptol" },
];

function extractWords(o: Odorant): string[] {
  const s = new Set<string>();
  for (const d of o.descriptors) {
    if ("labels" in d) (d as LeffingwellDescriptors).labels.slice(0, 8).forEach((w) => s.add(w.toLowerCase()));
    else if ("descriptors" in d) Object.keys((d as KellerDescriptors).descriptors).slice(0, 5).forEach((w) => s.add(w.toLowerCase()));
    else if ("applicability" in d) Object.keys((d as DravnieksDescriptors).applicability).slice(0, 5).forEach((w) => s.add(w.toLowerCase()));
  }
  if (s.size === 0) {
    if (o.id === "bourgeonal") ["lily of the valley", "floral", "fresh"].forEach((w) => s.add(w));
    if (o.id === "s-carvone") ["caraway", "spicy", "herbal"].forEach((w) => s.add(w));
  }
  return [...s];
}

export function CompareAndMapScreen() {
  const data = useData();
  const pal = usePalette();
  const logConc = useStore((s) => s.logConc);
  const setOdorant = useStore((s) => s.setOdorant);

  const [view, setView] = useState<"compare" | "map">("compare");
  const [molA, setMolA] = useState("r-carvone");
  const [molB, setMolB] = useState("s-carvone");

  const [inf, setInf] = useState<InferenceArtifacts | null>(null);
  const [famFilter, setFamFilter] = useState<string>("all");
  const [mapQuery, setMapQuery] = useState("");
  const [selectedPt, setSelectedPt] = useState<OdorSpacePoint | null>(null);

  useEffect(() => {
    const q = window.location.hash.split("?")[1];
    if (q) {
      const sp = new URLSearchParams(q);
      const a = sp.get("a");
      const b = sp.get("b");
      if (a && data.odorantIndex.has(a)) setMolA(a);
      if (b && data.odorantIndex.has(b)) setMolB(b);
    }
    loadInferenceArtifacts().then((art) => {
      setInf(art);
      setSelectedPt(art.odor_space.points[0] ?? null);
    }, () => {});
  }, [data.odorantIndex]);

  const odA = data.odorantIndex.get(molA) ?? data.odorants[0];
  const odB = data.odorantIndex.get(molB) ?? data.odorants[1];

  const conc = 10 ** logConc;
  const simA = useMemo(
    () =>
      simulate(stimulusFromData(odA, data.pairs.get(odA.id)), data.order, conc, DEFAULT_PROFILE, data.genotypeCases, {
        physics: odA.physics ?? null,
      }),
    [odA, data, conc],
  );
  const simB = useMemo(
    () =>
      simulate(stimulusFromData(odB, data.pairs.get(odB.id)), data.order, conc, DEFAULT_PROFILE, data.genotypeCases, {
        physics: odB.physics ?? null,
      }),
    [odB, data, conc],
  );

  const wordsA = useMemo(() => extractWords(odA), [odA]);
  const wordsB = useMemo(() => extractWords(odB), [odB]);
  const sharedWords = wordsA.filter((w) => wordsB.includes(w));
  const onlyA = wordsA.filter((w) => !wordsB.includes(w));
  const onlyB = wordsB.filter((w) => !wordsA.includes(w));

  const trigA = useMemo(
    () => evaluateTrigeminalAndTemporal({ odorantId: odA.id, smiles: odA.smiles, concMolar: conc, logKam: odA.physics?.log_kam, mw: odA.mw }),
    [odA, conc],
  );
  const trigB = useMemo(
    () => evaluateTrigeminalAndTemporal({ odorantId: odB.id, smiles: odB.smiles, concMolar: conc, logKam: odB.physics?.log_kam, mw: odB.mw }),
    [odB, conc],
  );

  const recDiffs = useMemo(() => {
    const mapB = new Map(simB.acts.map((x) => [x.receptor, x]));
    const rows = [];
    for (const xa of simA.acts) {
      const xb = mapB.get(xa.receptor)!;
      if (xa.a > 0.02 || xb.a > 0.02) {
        rows.push({
          receptor: xa.receptor,
          a: xa.a,
          b: xb.a,
          stateA: xa.state,
          stateB: xb.state,
          delta: xa.a - xb.a,
          absDelta: Math.abs(xa.a - xb.a),
        });
      }
    }
    return rows.sort((p, q) => q.absDelta - p.absDelta || Math.max(q.a, q.b) - Math.max(p.a, p.b));
  }, [simA, simB]);

  const filteredPoints = useMemo(() => {
    if (!inf) return [];
    const q = mapQuery.trim().toLowerCase();
    return inf.odor_space.points.filter((pt) => {
      if (famFilter !== "all" && pt.family !== famFilter) return false;
      if (!q) return true;
      return (
        pt.name.toLowerCase().includes(q) ||
        pt.labels.some((l) => l.toLowerCase().includes(q)) ||
        pt.receptors.some((r) => r.toLowerCase().includes(q))
      );
    });
  }, [inf, famFilter, mapQuery]);

  return (
    <div>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 12, flexWrap: "wrap", marginBottom: 14 }}>
        <h1 style={{ margin: 0 }}>Compare &amp; Odor Map</h1>
        <Seg<"compare" | "map">
          label="Workspace mode"
          value={view}
          options={[
            { value: "compare", label: "Side-by-side" },
            { value: "map", label: "Odor Space Map (400)" },
          ]}
          onChange={setView}
        />
      </div>

      {view === "compare" ? (
        <div style={{ display: "grid", gap: 16 }}>
          <div className="panel" style={{ padding: "12px 16px" }}>
            <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: 6, marginBottom: 12 }}>
              <span className="tiny muted" style={{ fontWeight: 600 }}>
                Benchmark pairs:
              </span>
              {COMPARE_PRESETS.map((pr) => (
                <button
                  key={pr.label}
                  type="button"
                  className="chip-btn"
                  title={pr.note}
                  onClick={() => {
                    setMolA(pr.a);
                    setMolB(pr.b);
                  }}
                >
                  {pr.label}
                </button>
              ))}
            </div>

            <div className="compare-cols">
              <div className="field" style={{ margin: 0 }}>
                <label htmlFor="cmp-a">Molecule A</label>
                <select id="cmp-a" value={molA} onChange={(e) => setMolA(e.target.value)}>
                  {data.odorants.map((o) => (
                    <option key={o.id} value={o.id}>
                      {o.name}
                    </option>
                  ))}
                </select>
              </div>
              <div className="field" style={{ margin: 0 }}>
                <label htmlFor="cmp-b">Molecule B</label>
                <select id="cmp-b" value={molB} onChange={(e) => setMolB(e.target.value)}>
                  {data.odorants.map((o) => (
                    <option key={o.id} value={o.id}>
                      {o.name}
                    </option>
                  ))}
                </select>
              </div>
            </div>
          </div>

          {/* Side-by-side Molecule Structure & Sensory Cards */}
          <div className="compare-cols">
            {[
              { od: odA, sim: simA, words: wordsA, unique: onlyA, trig: trigA, tag: "A" },
              { od: odB, sim: simB, words: wordsB, unique: onlyB, trig: trigB, tag: "B" },
            ].map(({ od, sim, unique, trig, tag }) => (
              <section key={`${tag}-${od.id}`} className="panel">
                <div className="smell-mol-header" style={{ gridTemplateColumns: "140px minmax(0, 1fr)" }}>
                  <div className="smell-mol-box" style={{ height: 100 }}>
                    <Molecule smiles={od.smiles} name={od.name} width={140} height={94} />
                  </div>
                  <div>
                    <div style={{ display: "flex", gap: 6, alignItems: "center" }}>
                      <span className="eyebrow">Molecule {tag}</span>
                      <Prov kind="measured" />
                    </div>
                    <h2 style={{ fontSize: "1.2rem", margin: "2px 0 4px" }}>{od.name}</h2>
                    <div className="tiny muted mono">
                      {od.formula} · {od.mw?.toFixed(1)} g/mol
                    </div>
                    <button
                      type="button"
                      className="linklike tiny"
                      style={{ marginTop: 4 }}
                      onClick={() => {
                        setOdorant(od.id);
                        go("/");
                      }}
                    >
                      Open in Smell Finder →
                    </button>
                  </div>
                </div>

                <div className="eyebrow" style={{ marginBottom: 6 }}>
                  Distinctive odor notes ({unique.length})
                </div>
                <div className="smell-words-lg" style={{ marginBottom: 12 }}>
                  {unique.length > 0 ? (
                    unique.map((w) => (
                      <span key={w} className="smell-pill primary" style={{ fontSize: "0.84rem", padding: "3px 10px" }}>
                        {w}
                      </span>
                    ))
                  ) : (
                    <span className="tiny muted">All primary notes shared with counterpart</span>
                  )}
                </div>

                <div className="tiny muted" style={{ marginBottom: 6 }}>
                  <strong>{sim.active.length}</strong> active of {sim.acts.filter((x) => x.state !== "untested").length} tested human ORs at {formatConc(conc)}
                </div>

                <details className="more">
                  <summary>Physicochemical &amp; trigeminal details</summary>
                  <div className="body">
                    <dl className="kv">
                      <dt>log P / log K(air/mucus)</dt>
                      <dd className="mono tiny">
                        {od.physics?.log_p.toFixed(2) ?? "–"} / {od.physics?.log_kam.toFixed(2) ?? "–"}
                      </dd>
                      <dt>Human threshold (air)</dt>
                      <dd>{od.physics?.odt_ppm != null ? formatPpm(od.physics.odt_ppm) : "not measured"}</dd>
                      <dt>CN V Trigeminal</dt>
                      <dd>
                        {trig.hasTrigeminal
                          ? trig.channels.map((c) => `${c.channel} (${c.sensation})`).join(", ")
                          : "Pure CN I olfactory"}
                      </dd>
                    </dl>
                  </div>
                </details>
              </section>
            ))}
          </div>

          <div className="panel" style={{ padding: "12px 16px" }}>
            <span className="tiny muted">Shared odor notes: </span>
            <strong className="small">{sharedWords.length > 0 ? sharedWords.join(", ") : "none (distinct odor profiles)"}</strong>
          </div>

          {/* Collapsible Differential Receptor Table */}
          <details className="disclosure">
            <summary>
              <span className="disclosure-title">Shared vs. discriminating human receptors</span>
              <span className="disclosure-meta">
                <span>{recDiffs.length} active ORs</span>
                <Prov kind="measured" />
              </span>
            </summary>
            <div className="disclosure-body">
              {recDiffs.length > 0 ? (
                <div className="table-scroll">
                  <table className="data">
                    <thead>
                      <tr>
                        <th>Receptor</th>
                        <th className="num">{odA.name} (A)</th>
                        <th className="num">{odB.name} (B)</th>
                        <th className="num">Δ (A − B)</th>
                        <th>Selectivity</th>
                      </tr>
                    </thead>
                    <tbody>
                      {recDiffs.slice(0, 18).map((r) => (
                        <tr key={r.receptor}>
                          <td>
                            <a className="mono" href={`#/receptors/${r.receptor}`}>
                              {r.receptor}
                            </a>
                          </td>
                          <td className="num mono">
                            {r.stateA === "untested" ? <span className="muted">untested</span> : r.a.toFixed(2)}
                          </td>
                          <td className="num mono">
                            {r.stateB === "untested" ? <span className="muted">untested</span> : r.b.toFixed(2)}
                          </td>
                          <td className="num mono">
                            <strong style={{ color: Math.abs(r.delta) >= 0.25 ? "var(--accent)" : "var(--ink-2)" }}>
                              {r.delta >= 0 ? `+${r.delta.toFixed(2)}` : r.delta.toFixed(2)}
                            </strong>
                          </td>
                          <td className="tiny muted">
                            {r.stateA === "untested" || r.stateB === "untested"
                              ? "Tested on only one molecule"
                              : r.delta > 0.2
                                ? `Selective for ${odA.name}`
                                : r.delta < -0.2
                                  ? `Selective for ${odB.name}`
                                  : "Co-activated by both"}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ) : (
                <p className="small muted">Neither molecule activates measured receptors at {formatConc(conc)}.</p>
              )}
            </div>
          </details>
        </div>
      ) : (
        /* 2D INTERACTIVE ODOR SPACE EXPLORER */
        <div className="explorer">
          <section className="panel" style={{ minWidth: 0 }}>
            <div style={{ display: "flex", flexWrap: "wrap", gap: 8, alignItems: "center", justifyContent: "space-between", marginBottom: 10 }}>
              <input
                type="search"
                placeholder="Search map by molecule, odor note, or OR gene (e.g. OR5AN1, rose, coffee)…"
                value={mapQuery}
                onChange={(e) => setMapQuery(e.target.value)}
                style={{ maxWidth: 380 }}
              />
              <span className="tiny muted">
                Showing {filteredPoints.length} of {inf?.odor_space.points.length ?? 400} landmark molecules (diamonds = 42 M2OR catalog)
              </span>
            </div>

            <div style={{ display: "flex", flexWrap: "wrap", gap: 5, marginBottom: 12 }}>
              <button
                type="button"
                className={`chip-btn${famFilter === "all" ? " active" : ""}`}
                onClick={() => setFamFilter("all")}
              >
                All families
              </button>
              {(inf?.odor_space.families ?? []).map((fam) => (
                <button
                  key={fam}
                  type="button"
                  className={`chip-btn${famFilter === fam ? " active" : ""}`}
                  onClick={() => setFamFilter(fam)}
                >
                  <i className="swatch" style={{ background: FAMILY_COLORS[fam] ?? "#888" }} /> {fam}
                </button>
              ))}
            </div>

            <svg
              viewBox="0 0 680 440"
              className="odor-map-svg"
              role="img"
              aria-label="2D chemical-perceptual odor space map of 400 molecules"
            >
              <line x1={340} y1={16} x2={340} y2={424} stroke={pal.line} strokeDasharray="3 3" />
              <line x1={16} y1={220} x2={664} y2={220} stroke={pal.line} strokeDasharray="3 3" />
              <text x={656} y={214} fontSize={9.5} fill={pal.muted} textAnchor="end">
                SVD-1 (chemical–perceptual axis 1)
              </text>
              <text x={346} y={28} fontSize={9.5} fill={pal.muted}>
                SVD-2
              </text>

              {filteredPoints.map((pt) => {
                const cx = 340 + pt.x * 275;
                const cy = 220 - pt.y * 175;
                const col = FAMILY_COLORS[pt.family] ?? "#8d8b84";
                const isSel = selectedPt?.inchikey === pt.inchikey;
                return (
                  <g
                    key={pt.inchikey}
                    style={{ cursor: "pointer" }}
                    onClick={() => setSelectedPt(pt)}
                  >
                    {isSel && <circle cx={cx} cy={cy} r={10} fill="none" stroke={pal.ink} strokeWidth={1.6} />}
                    {pt.is_catalog ? (
                      <rect
                        x={cx - 4.5}
                        y={cy - 4.5}
                        width={9}
                        height={9}
                        transform={`rotate(45 ${cx} ${cy})`}
                        fill={col}
                        stroke={pal.surface}
                        strokeWidth={1.2}
                      />
                    ) : (
                      <circle cx={cx} cy={cy} r={4.2} fill={col} fillOpacity={0.82} stroke={pal.surface} strokeWidth={0.9} />
                    )}
                    <title>{`${pt.name} — ${pt.labels.slice(0, 4).join(", ")}${pt.receptors.length ? ` (${pt.receptors.join(", ")})` : ""}`}</title>
                  </g>
                );
              })}
            </svg>
          </section>

          <aside className="side">
            {selectedPt ? (
              <div className="panel">
                <span className="eyebrow">{selectedPt.family}</span>
                <h2 style={{ fontSize: "1.15rem", marginTop: 4 }}>{selectedPt.name}</h2>
                <div className="smell-mol-box" style={{ height: 110, margin: "10px 0" }}>
                  <Molecule smiles={selectedPt.smiles} name={selectedPt.name} width={170} height={104} />
                </div>

                <div className="smell-words-lg" style={{ marginBottom: 12 }}>
                  {selectedPt.labels.map((w) => (
                    <span key={w} className="smell-pill" style={{ fontSize: "0.8rem", padding: "3px 10px" }}>
                      {w}
                    </span>
                  ))}
                </div>

                <details className="more">
                  <summary>Structure &amp; receptor metadata</summary>
                  <div className="body">
                    <dl className="kv">
                      <dt>MW / log P</dt>
                      <dd className="mono tiny">
                        {selectedPt.mw ?? "–"} g/mol · logP {selectedPt.log_p ?? "–"}
                      </dd>
                      <dt>Known OR agonists</dt>
                      <dd className="mono tiny">
                        {selectedPt.receptors.length > 0 ? selectedPt.receptors.join(", ") : "not screened in M2OR"}
                      </dd>
                      <dt>SMILES</dt>
                      <dd className="mono tiny" style={{ wordBreak: "break-all" }}>
                        {selectedPt.smiles}
                      </dd>
                    </dl>
                  </div>
                </details>

                <div className="run-bar" style={{ marginTop: 14 }}>
                  {selectedPt.catalog_id ? (
                    <>
                      <button
                        type="button"
                        className="btn btn-primary btn-small"
                        onClick={() => {
                          setOdorant(selectedPt.catalog_id!);
                          go("/");
                        }}
                      >
                        Open in Smell Finder →
                      </button>
                      <button
                        type="button"
                        className="btn btn-small"
                        onClick={() => {
                          setMolA(selectedPt.catalog_id!);
                          setView("compare");
                        }}
                      >
                        Compare as A
                      </button>
                    </>
                  ) : (
                    <button
                      type="button"
                      className="btn btn-primary btn-small"
                      onClick={() => {
                        useStore.getState().setDrawn(null);
                        go("/draw");
                      }}
                    >
                      Predict custom SMILES →
                    </button>
                  )}
                </div>
              </div>
            ) : (
              <div className="panel">
                <p className="small muted">Click any molecule in the 2D Odor Space Map to inspect its structure, smell, and receptors.</p>
              </div>
            )}
          </aside>
        </div>
      )}
    </div>
  );
}
