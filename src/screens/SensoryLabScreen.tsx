import { useEffect, useState } from "react";
import { useData } from "../data/load";
import { attachResearchAPI } from "../data/researchApi";
import {
  loadSensoryExperiments,
  saveSensoryExperiments,
  type SensoryExperimentRecord,
} from "../model/activeLearning";

function downloadText(filename: string, mime: string, text: string) {
  const blob = new Blob([text], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 500);
}

export function SensoryLabScreen() {
  const data = useData();
  const [records, setRecords] = useState<SensoryExperimentRecord[]>(() => loadSensoryExperiments());

  const [moleculeName, setMoleculeName] = useState("vanillin");
  const [smiles, setSmiles] = useState("COc1cc(C=O)ccc1O");
  const [panelistId, setPanelistId] = useState("P-01");
  const [concentration, setConcentration] = useState("1/1,000 v/v");
  const [solvent, setSolvent] = useState("propylene glycol");
  const [temperatureC, setTemperatureC] = useState(22);
  const [humidityPct, setHumidityPct] = useState(45);
  const [intensity, setIntensity] = useState(65);
  const [pleasantness, setPleasantness] = useState(72);
  const [trigeminalCooling, setTrigeminalCooling] = useState(0);
  const [trigeminalPungency, setTrigeminalPungency] = useState(5);
  const [descriptorText, setDescriptorText] = useState("vanilla, sweet, creamy");
  const [notes, setNotes] = useState("");

  const [apiCall, setApiCall] = useState<"lookup" | "predict" | "evidence" | "mixture">("lookup");
  const [apiArg, setApiArg] = useState("vanillin");
  const [apiOut, setApiOut] = useState<string>("");

  useEffect(() => {
    try {
      const raw = sessionStorage.getItem("enodorim_prefill_lab");
      if (raw) {
        const p = JSON.parse(raw) as { moleculeName?: string; smiles?: string };
        if (p.moleculeName) setMoleculeName(p.moleculeName);
        if (p.smiles) setSmiles(p.smiles);
        sessionStorage.removeItem("enodorim_prefill_lab");
      }
    } catch {
      /* ignore */
    }
  }, []);

  const addRecord = (e: React.FormEvent) => {
    e.preventDefault();
    const matched = data.odorants.find((o) => o.name.toLowerCase() === moleculeName.trim().toLowerCase());
    const rec: SensoryExperimentRecord = {
      id: `exp-${Date.now()}`,
      timestamp: new Date().toISOString(),
      moleculeName: moleculeName.trim() || "Unnamed stimulus",
      smiles: smiles.trim(),
      inchikey: matched?.inchikey ?? null,
      panelistId: panelistId.trim() || "P-01",
      concentration: concentration.trim(),
      solvent: solvent.trim(),
      temperatureC,
      humidityPct,
      intensity,
      pleasantness,
      trigeminalCooling,
      trigeminalPungency,
      descriptors: descriptorText
        .split(",")
        .map((s) => s.trim().toLowerCase())
        .filter(Boolean),
      notes: notes.trim(),
    };
    const next = [rec, ...records];
    setRecords(next);
    saveSensoryExperiments(next);
    setNotes("");
  };

  const exportJson = () => {
    downloadText("enodorim_sensory_experiments.json", "application/json", JSON.stringify(records, null, 2));
  };

  const exportCsv = () => {
    const header = [
      "id",
      "timestamp",
      "moleculeName",
      "smiles",
      "inchikey",
      "panelistId",
      "concentration",
      "solvent",
      "temperatureC",
      "humidityPct",
      "intensity",
      "pleasantness",
      "trigeminalCooling",
      "trigeminalPungency",
      "descriptors",
      "notes",
    ];
    const lines = [
      header.join(","),
      ...records.map((r) =>
        [
          r.id,
          r.timestamp,
          JSON.stringify(r.moleculeName),
          JSON.stringify(r.smiles),
          r.inchikey ?? "",
          JSON.stringify(r.panelistId),
          JSON.stringify(r.concentration),
          JSON.stringify(r.solvent),
          r.temperatureC,
          r.humidityPct,
          r.intensity,
          r.pleasantness,
          r.trigeminalCooling,
          r.trigeminalPungency,
          JSON.stringify(r.descriptors.join(";")),
          JSON.stringify(r.notes),
        ].join(","),
      ),
    ];
    downloadText("enodorim_sensory_experiments.csv", "text/csv", lines.join("\n"));
  };

  const runApiDemo = async () => {
    const api = attachResearchAPI(data);
    try {
      setApiOut("Running…");
      let res: unknown;
      if (apiCall === "lookup") res = api.lookupOdorant(apiArg);
      else if (apiCall === "evidence") res = api.getEvidenceGraph(apiArg);
      else if (apiCall === "mixture")
        res = api.computeMixture([
          { id: "bourgeonal", fraction: 1 },
          { id: "undecanal", fraction: 1 },
        ]).slice(0, 8);
      else res = await api.predictSmellFromSmiles(apiArg);
      setApiOut(JSON.stringify(res, null, 2));
    } catch (err) {
      setApiOut(`Error: ${err instanceof Error ? err.message : String(err)}`);
    }
  };

  return (
    <div style={{ display: "grid", gap: 18 }}>
      <div>
        <h1>Sensory Experiment Workspace &amp; Research API</h1>
        <p className="muted" style={{ maxWidth: "74ch" }}>
          Record standardized human psychophysical evaluations (including environmental temperature/humidity and separate
          CN V trigeminal ratings) with reproducible CSV/JSON export, or query ENodorIM programmatically via{" "}
          <code className="mono">window.ENodorIM</code>.
        </p>
      </div>

      <div className="explorer">
        {/* Sensory Evaluation Form */}
        <form className="panel" onSubmit={addRecord}>
          <h2>Record sensory evaluation</h2>
          <div className="compare-cols" style={{ marginBottom: 10 }}>
            <div className="field" style={{ margin: 0 }}>
              <label htmlFor="lab-mol">Molecule name</label>
              <input
                id="lab-mol"
                type="text"
                list="catalog-mol-names"
                value={moleculeName}
                onChange={(e) => {
                  const v = e.target.value;
                  setMoleculeName(v);
                  const found = data.odorants.find((o) => o.name.toLowerCase() === v.toLowerCase());
                  if (found?.smiles) setSmiles(found.smiles);
                }}
              />
              <datalist id="catalog-mol-names">
                {data.odorants.map((o) => (
                  <option key={o.id} value={o.name} />
                ))}
              </datalist>
            </div>
            <div className="field" style={{ margin: 0 }}>
              <label htmlFor="lab-smiles">SMILES</label>
              <input id="lab-smiles" type="text" className="mono" value={smiles} onChange={(e) => setSmiles(e.target.value)} />
            </div>
          </div>

          <div className="compare-cols" style={{ marginBottom: 10 }}>
            <div className="field" style={{ margin: 0 }}>
              <label htmlFor="lab-panelist">Panelist / Subject ID</label>
              <input id="lab-panelist" type="text" value={panelistId} onChange={(e) => setPanelistId(e.target.value)} />
            </div>
            <div className="field" style={{ margin: 0 }}>
              <label htmlFor="lab-conc">Concentration / Dilution &amp; Solvent</label>
              <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 6 }}>
                <input id="lab-conc" type="text" value={concentration} onChange={(e) => setConcentration(e.target.value)} />
                <input type="text" aria-label="Solvent" value={solvent} onChange={(e) => setSolvent(e.target.value)} />
              </div>
            </div>
          </div>

          <div className="compare-cols" style={{ marginBottom: 12 }}>
            <div className="field" style={{ margin: 0 }}>
              <label htmlFor="lab-temp">Ambient temperature (°C): {temperatureC} °C</label>
              <input id="lab-temp" type="range" min={10} max={40} value={temperatureC} onChange={(e) => setTemperatureC(Number(e.target.value))} />
            </div>
            <div className="field" style={{ margin: 0 }}>
              <label htmlFor="lab-hum">Relative humidity (%): {humidityPct}%</label>
              <input id="lab-hum" type="range" min={10} max={95} value={humidityPct} onChange={(e) => setHumidityPct(Number(e.target.value))} />
            </div>
          </div>

          <div className="compare-cols" style={{ marginBottom: 12 }}>
            <div className="field" style={{ margin: 0 }}>
              <label htmlFor="lab-int">Odor intensity (CN I): {intensity}/100</label>
              <input id="lab-int" type="range" min={0} max={100} value={intensity} onChange={(e) => setIntensity(Number(e.target.value))} />
            </div>
            <div className="field" style={{ margin: 0 }}>
              <label htmlFor="lab-pleas">Pleasantness (valence): {pleasantness}/100</label>
              <input id="lab-pleas" type="range" min={0} max={100} value={pleasantness} onChange={(e) => setPleasantness(Number(e.target.value))} />
            </div>
          </div>

          <div className="compare-cols" style={{ marginBottom: 12 }}>
            <div className="field" style={{ margin: 0 }}>
              <label htmlFor="lab-cool">Trigeminal cooling (CN V TRPM8): {trigeminalCooling}/100</label>
              <input id="lab-cool" type="range" min={0} max={100} value={trigeminalCooling} onChange={(e) => setTrigeminalCooling(Number(e.target.value))} />
            </div>
            <div className="field" style={{ margin: 0 }}>
              <label htmlFor="lab-pung">Trigeminal pungency/sting (CN V TRPA1/V1): {trigeminalPungency}/100</label>
              <input id="lab-pung" type="range" min={0} max={100} value={trigeminalPungency} onChange={(e) => setTrigeminalPungency(Number(e.target.value))} />
            </div>
          </div>

          <div className="field">
            <label htmlFor="lab-desc">Odor descriptors (comma-separated)</label>
            <input id="lab-desc" type="text" value={descriptorText} onChange={(e) => setDescriptorText(e.target.value)} />
          </div>

          <div className="field">
            <label htmlFor="lab-notes">Protocol / adaptation notes</label>
            <input id="lab-notes" type="text" placeholder="e.g. 2nd sniff after 15 s adaptation…" value={notes} onChange={(e) => setNotes(e.target.value)} />
          </div>

          <div className="run-bar">
            <button type="submit" className="btn btn-primary">
              Save sensory observation
            </button>
            <button type="button" className="btn" onClick={exportCsv} disabled={!records.length}>
              Export CSV ({records.length})
            </button>
            <button type="button" className="btn" onClick={exportJson} disabled={!records.length}>
              Export JSON
            </button>
          </div>
        </form>

        {/* Recorded Evaluations + Research API Playground */}
        <div style={{ display: "grid", gap: 16 }}>
          <section className="panel">
            <div className="panel-title">
              <h2>Recorded sensory notebook ({records.length})</h2>
              {records.length > 0 && (
                <button
                  type="button"
                  className="btn btn-small"
                  onClick={() => {
                    setRecords([]);
                    saveSensoryExperiments([]);
                  }}
                >
                  Clear all
                </button>
              )}
            </div>
            {records.length === 0 ? (
              <p className="small muted">No local observations recorded yet. Submit the form on the left to log a session.</p>
            ) : (
              <div className="table-scroll" style={{ maxHeight: 240 }}>
                <table className="data">
                  <thead>
                    <tr>
                      <th>Stimulus</th>
                      <th>Subject &amp; Env</th>
                      <th className="num">Int / Pleas</th>
                      <th className="num">CN V</th>
                      <th>Descriptors</th>
                    </tr>
                  </thead>
                  <tbody>
                    {records.map((r) => (
                      <tr key={r.id}>
                        <td className="tiny">
                          <strong>{r.moleculeName}</strong>
                          <div className="muted">{r.concentration}</div>
                        </td>
                        <td className="tiny muted">
                          {r.panelistId} · {r.temperatureC}°C, {r.humidityPct}% RH
                        </td>
                        <td className="num tiny mono">
                          {r.intensity} / {r.pleasantness}
                        </td>
                        <td className="num tiny mono">
                          C:{r.trigeminalCooling} P:{r.trigeminalPungency}
                        </td>
                        <td className="tiny">{r.descriptors.join(", ")}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>

          <section className="panel">
            <h2>Research API (<code className="mono">window.ENodorIM</code>)</h2>
            <p className="tiny muted">
              Available directly in the browser console or scripts: <code className="mono">lookupOdorant(id)</code>,{" "}
              <code className="mono">predictSmellFromSmiles(smiles)</code>, <code className="mono">getReceptorProfile(gene)</code>,{" "}
              <code className="mono">getEvidenceGraph(id)</code>, and <code className="mono">computeMixture(parts, conc)</code>.
            </p>
            <div style={{ display: "flex", gap: 8, flexWrap: "wrap", marginBottom: 8 }}>
              <select
                aria-label="API method"
                style={{ width: "auto" }}
                value={apiCall}
                onChange={(e) => {
                  const v = e.target.value as typeof apiCall;
                  setApiCall(v);
                  if (v === "lookup" || v === "evidence") setApiArg("vanillin");
                  else if (v === "predict") setApiArg("COc1cc(CC=C)ccc1O");
                }}
              >
                <option value="lookup">lookupOdorant(id)</option>
                <option value="predict">predictSmellFromSmiles(smiles)</option>
                <option value="evidence">getEvidenceGraph(id)</option>
                <option value="mixture">computeMixture(bourgeonal + undecanal)</option>
              </select>
              {apiCall !== "mixture" && (
                <input
                  type="text"
                  className="mono"
                  style={{ flex: 1, minWidth: 150 }}
                  value={apiArg}
                  onChange={(e) => setApiArg(e.target.value)}
                />
              )}
              <button type="button" className="btn btn-primary btn-small" onClick={() => void runApiDemo()}>
                Run API call
              </button>
            </div>
            {apiOut && (
              <pre
                className="mono tiny"
                style={{
                  background: "var(--surface-2)",
                  padding: 10,
                  borderRadius: 6,
                  maxHeight: 220,
                  overflow: "auto",
                  margin: 0,
                }}
              >
                {apiOut}
              </pre>
            )}
          </section>
        </div>
      </div>
    </div>
  );
}
