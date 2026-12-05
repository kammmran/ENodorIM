import { useMemo, useState } from "react";
import { useData } from "../data/load";
import type { PairRecord } from "../data/types";
import { formatConc } from "../model/activation";
import { EVIDENCE_LABEL, STATE_LABEL, evidenceTier } from "../model/evidence";
import { formatPpm } from "../model/sorption";
import { go } from "../state/router";
import { useStore } from "../state/store";
import { ConcentrationSlider, OdorantSelect } from "../ui/Controls";
import { Molecule } from "../ui/Molecule";
import { PerceptPanel } from "../ui/Percept";
import { DoseResponse } from "../ui/Plots";
import { Cite, CiteList, Prov } from "../ui/Refs";
import { ExportButtons } from "../ui/ExportButtons";
import { ShareButton } from "../ui/ShareLink";
import { useSimulation } from "./simulationParts";

type SortKey = "status" | "ec50" | "receptor";
const STATUS_RANK: Record<string, number> = { agonist: 0, antagonist: 1, inconclusive: 2, non_agonist: 3 };

export function OdorantExplorer({ id }: { id?: string }) {
  const data = useData();
  const storeId = useStore((s) => s.odorantId);
  const setOdorant = useStore((s) => s.setOdorant);
  const logConc = useStore((s) => s.logConc);
  const profile = useStore((s) => s.profile);
  const odorantId = id && data.odorantIndex.has(id) ? id : storeId;
  const odorant = data.odorantIndex.get(odorantId)!;
  const pairs = data.pairs.get(odorantId)?.pairs ?? [];
  const sim = useSimulation(odorantId, logConc, profile);
  const [selected, setSelected] = useState<string | null>(null);
  const [sort, setSort] = useState<SortKey>("status");
  const curves = pairs
    .filter((p) => p.status === "agonist" && p.log_ec50 !== undefined)
    .map((p) => ({
      receptor: p.receptor,
      ec50: 10 ** p.log_ec50!,
      hillN: p.hill_n,
      efficacy: p.efficacy,
      drPoints: p.dr_points,
    }));
  const rows = useMemo(() => {
    const r = [...pairs];
    const ec = (p: PairRecord) => p.log_ec50 ?? p.log_ec50_gt ?? 99;
    if (sort === "status") r.sort((a, b) => STATUS_RANK[a.status] - STATUS_RANK[b.status] || ec(a) - ec(b) || a.receptor.localeCompare(b.receptor));
    if (sort === "ec50") r.sort((a, b) => ec(a) - ec(b));
    if (sort === "receptor") r.sort((a, b) => a.receptor.localeCompare(b.receptor, undefined, { numeric: true }));
    return r;
  }, [pairs, sort]);
  const n = (s: string) => pairs.filter((p) => p.status === s).length;
  return (
    <div>
      <h1>Odorant explorer</h1>
      <div className="toolbar">
        <OdorantSelect
          value={odorantId}
          onChange={(v) => {
            setOdorant(v);
            go(`/odorants/${v}`);
          }}
          id="ox-odorant"
        />
        <div style={{ minWidth: 300 }}>
          <ConcentrationSlider />
        </div>
      </div>
      <div className="explorer">
        <div style={{ minWidth: 0 }}>
          <div className="panel">
            <div className="odorant-head" style={{ gridTemplateColumns: "160px 1fr" }}>
              <div className="mol" style={{ width: 160, height: 120 }}>
                <Molecule smiles={odorant.smiles} name={odorant.name} width={200} height={150} />
              </div>
              <div>
                <h2 style={{ fontSize: "1.25rem", marginBottom: 4 }}>{odorant.name}</h2>
                <div className="tiny muted mono">
                  {odorant.formula} · {odorant.mw?.toFixed(1)} g/mol
                  {odorant.cid ? (
                    <>
                      {" · "}
                      <a href={`https://pubchem.ncbi.nlm.nih.gov/compound/${odorant.cid}`} target="_blank" rel="noreferrer">
                        CID {odorant.cid}
                      </a>
                    </>
                  ) : null}
                </div>
                <p className="small" style={{ marginTop: 8, marginBottom: 0 }}>
                  Tested on <strong>{pairs.length - n("inconclusive")}</strong> ORs: <strong>{n("agonist")}</strong> respond
                  {n("antagonist") > 0 ? `, ${n("antagonist")} antagonised` : ""}, {n("non_agonist")} non-responders
                  {n("inconclusive") > 0 ? `, ${n("inconclusive")} disagree` : ""}.
                </p>
              </div>
            </div>

            <details className="more">
              <summary>Chemical identifiers, nasal transport &amp; export</summary>
              <div className="body" style={{ maxWidth: "none" }}>
                <dl className="kv tiny">
                  <dt>InChIKey</dt>
                  <dd className="mono">{odorant.inchikey}</dd>
                  <dt>SMILES</dt>
                  <dd className="mono">{odorant.smiles}</dd>
                  {odorant.physics && (
                    <>
                      <dt>Air/mucus log K</dt>
                      <dd>
                        <span className="mono">{odorant.physics.log_kam.toFixed(2)}</span> ({odorant.physics.sorption_zone};{" "}
                        <Cite doi={odorant.physics.kam_doi} />)
                      </dd>
                      <dt>Lipophilicity</dt>
                      <dd>
                        cLogP <span className="mono">{odorant.physics.log_p.toFixed(2)}</span> · TPSA{" "}
                        <span className="mono">{odorant.physics.tpsa.toFixed(1)}</span> Å²
                      </dd>
                      {odorant.physics.vp_pa !== null && (
                        <>
                          <dt>Volatility</dt>
                          <dd>
                            <span className="mono">{odorant.physics.vp_pa.toPrecision(3)}</span> Pa
                            {odorant.physics.bp_c !== null && ` · BP ${odorant.physics.bp_c} °C`}
                          </dd>
                        </>
                      )}
                      {odorant.physics.odt_ppm !== null && odorant.physics.odt_doi && (
                        <>
                          <dt>Human ODT (air)</dt>
                          <dd>
                            <strong>{formatPpm(odorant.physics.odt_ppm)}</strong> (<Cite doi={odorant.physics.odt_doi} />)
                          </dd>
                        </>
                      )}
                    </>
                  )}
                </dl>
                {sim && (
                  <div style={{ marginTop: 10 }}>
                    <ExportButtons
                      acts={sim.acts}
                      meta={{
                        stimulus: odorant.name,
                        kind: "odorant",
                        provenance: odorant.provenance,
                        concentration: 10 ** logConc,
                        inchikey: odorant.inchikey,
                        smiles: odorant.smiles,
                        genotypes: profile.genotypes,
                      }}
                    />
                    <div className="export-row">
                      <ShareButton path={`/odorants/${odorant.id}`} state={{ odorantId: odorant.id, logConc }} />
                    </div>
                  </div>
                )}
              </div>
            </details>
          </div>

          <div className="disclosure-stack" style={{ marginTop: 14 }}>
            <details className="disclosure" open={curves.length > 0}>
              <summary>
                <span className="disclosure-title">Dose–response curves</span>
                <span className="disclosure-meta">
                  <span>{curves.length} measured EC50s</span>
                  <Prov kind="measured" />
                </span>
              </summary>
              <div className="disclosure-body">
                {curves.length ? (
                  <DoseResponse curves={curves} conc={10 ** logConc} selected={selected} onSelect={setSelected} />
                ) : (
                  <p className="small muted" style={{ margin: 0 }}>
                    No receptor has a numeric EC50 for this odorant; responses come from screening only.
                  </p>
                )}
              </div>
            </details>

            <details className="disclosure">
              <summary>
                <span className="disclosure-title">All tested human receptors</span>
                <span className="disclosure-meta">
                  <span>{pairs.length} pairs</span>
                </span>
              </summary>
              <div className="disclosure-body">
                <div className="table-scroll" style={{ maxHeight: 460 }}>
                  <table className="data">
                    <thead>
                      <tr>
                        <th>
                          <button onClick={() => setSort("receptor")}>Receptor{sort === "receptor" && " ↓"}</button>
                        </th>
                        <th>
                          <button onClick={() => setSort("status")}>Result{sort === "status" && " ↓"}</button>
                        </th>
                        <th>Evidence</th>
                        <th className="num">
                          <button onClick={() => setSort("ec50")}>EC50{sort === "ec50" && " ↓"}</button>
                        </th>
                        <th className="num">a now</th>
                        <th>Sources</th>
                      </tr>
                    </thead>
                    <tbody>
                      {rows.map((p) => {
                        const act = sim?.acts.find((x) => x.receptor === p.receptor);
                        const tier = evidenceTier(p);
                        return (
                          <tr key={p.receptor} style={p.receptor === selected ? { background: "var(--accent-wash)" } : undefined} onClick={() => setSelected(p.receptor)}>
                            <td>
                              <a className="mono" href={`#/receptors/${p.receptor}`}>
                                {p.receptor}
                              </a>
                            </td>
                            <td>{STATE_LABEL[p.status]}</td>
                            <td className="tiny">{tier ? EVIDENCE_LABEL[tier] : p.reason ?? "–"}</td>
                            <td className="num">
                              {p.log_ec50 !== undefined
                                ? formatConc(10 ** p.log_ec50)
                                : p.log_ic50 !== undefined
                                  ? `IC50 ${formatConc(10 ** p.log_ic50)}`
                                  : p.log_ec50_gt !== undefined
                                    ? `> ${formatConc(10 ** p.log_ec50_gt)}`
                                    : "–"}
                            </td>
                            <td className="num">{act && act.a > 0 ? act.a.toFixed(2) : "–"}</td>
                            <td className="tiny">
                              <CiteList dois={p.dois} max={2} />
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </div>
            </details>
          </div>
        </div>
        <aside className="panel">
          <h2>Percept</h2>
          {sim && <PerceptPanel odorant={odorant} sim={sim} profile={profile} />}
        </aside>
      </div>
    </div>
  );
}
