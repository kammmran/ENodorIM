import { useEffect, useMemo, useState } from "react";
import { loadInferenceArtifacts, type InferenceArtifacts } from "../data/inferenceService";
import { useData } from "../data/load";
import { go } from "../state/router";

export function LiteratureScreen() {
  const data = useData();
  const [query, setQuery] = useState("");
  const [inf, setInf] = useState<InferenceArtifacts | null>(null);

  useEffect(() => {
    loadInferenceArtifacts().then(setInf, () => {});
  }, []);

  // Build reverse index: DOI -> { receptors, odorants, descriptors }
  const enrichedRefs = useMemo(() => {
    const recMap = new Map<string, Set<string>>();
    const odMap = new Map<string, Set<string>>();
    const descMap = new Map<string, Set<string>>();

    for (const r of data.receptors) {
      for (const ag of r.agonists) {
        for (const d of ag.dois) {
          const k = d.toLowerCase();
          if (!recMap.has(k)) recMap.set(k, new Set());
          recMap.get(k)!.add(r.gene);
        }
      }
    }
    for (const [odId, pr] of data.pairs.entries()) {
      const odName = data.odorantIndex.get(odId)?.name ?? odId;
      for (const p of pr.pairs) {
        if (p.status === "agonist" || p.status === "antagonist") {
          for (const d of p.dois) {
            const k = d.toLowerCase();
            if (!odMap.has(k)) odMap.set(k, new Set());
            odMap.get(k)!.add(odName);
          }
        }
      }
    }
    for (const cg of inf?.causal_genetics ?? []) {
      const k = cg.doi.toLowerCase();
      if (!recMap.has(k)) recMap.set(k, new Set());
      recMap.get(k)!.add(cg.receptor);
      if (!descMap.has(k)) descMap.set(k, new Set());
      descMap.get(k)!.add(cg.descriptor);
      cg.secondary.forEach((s) => descMap.get(k)!.add(s));
    }

    return data.references.map((ref) => {
      const key = (ref.doi ?? "").toLowerCase();
      return {
        ref,
        receptors: [...(recMap.get(key) ?? [])].sort(),
        odorants: [...(odMap.get(key) ?? [])].sort(),
        descriptors: [...(descMap.get(key) ?? [])].sort(),
      };
    });
  }, [data, inf]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return enrichedRefs;
    return enrichedRefs.filter(({ ref, receptors, odorants, descriptors }) => {
      return (
        (ref.title ?? "").toLowerCase().includes(q) ||
        (ref.authors ?? "").toLowerCase().includes(q) ||
        (ref.journal ?? "").toLowerCase().includes(q) ||
        (ref.cited_for ?? "").toLowerCase().includes(q) ||
        (ref.doi ?? "").toLowerCase().includes(q) ||
        String(ref.year ?? "").includes(q) ||
        receptors.some((r) => r.toLowerCase().includes(q)) ||
        odorants.some((o) => o.toLowerCase().includes(q)) ||
        descriptors.some((d) => d.toLowerCase().includes(q))
      );
    });
  }, [enrichedRefs, query]);

  return (
    <div>
      <h1>Literature Intelligence</h1>
      <p className="muted" style={{ maxWidth: "74ch" }}>
        Search {data.references.length} verified primary publications, psychophysical atlases, and cryo-EM / functional assay
        sources by molecule, human receptor gene, odor descriptor, author, or DOI.
      </p>

      <div className="toolbar">
        <div className="field" style={{ flex: 1, minWidth: 280 }}>
          <label htmlFor="lit-search">Filter publications &amp; experimental evidence</label>
          <input
            id="lit-search"
            type="search"
            placeholder="e.g. OR7D4, OR6A2, androstenone, vanillin, muscone, TRPM8, cryo-EM, Keller, Mainland…"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
        </div>
        <div className="tiny muted" style={{ paddingBottom: 8 }}>
          Showing <strong>{filtered.length}</strong> of {data.references.length} verified references
        </div>
      </div>

      <div className="panel">
        <div className="table-scroll" style={{ maxHeight: 620 }}>
          <table className="data">
            <thead>
              <tr>
                <th>Publication</th>
                <th>Year</th>
                <th>Role / Evidence domain</th>
                <th>Linked receptors &amp; odorants</th>
                <th>Source link</th>
              </tr>
            </thead>
            <tbody>
              {filtered.map(({ ref, receptors, odorants, descriptors }, idx) => {
                const link = ref.doi ? `https://doi.org/${ref.doi}` : ref.url;
                return (
                  <tr key={ref.doi ?? ref.id ?? idx}>
                    <td style={{ maxWidth: 380 }}>
                      <strong>{ref.title ?? ref.cited_for ?? ref.doi}</strong>
                      <div className="tiny muted">
                        {ref.authors} {ref.journal && <>· <em>{ref.journal}</em></>}
                      </div>
                    </td>
                    <td className="num mono tiny">{ref.year ?? "–"}</td>
                    <td className="tiny">
                      {ref.cited_for ? <span>{ref.cited_for}</span> : <span className="muted">{ref.source_type ?? "receptor assay"}</span>}
                      {descriptors.length > 0 && (
                        <div className="muted">causal odor notes: {descriptors.join(", ")}</div>
                      )}
                    </td>
                    <td className="tiny">
                      {receptors.slice(0, 6).map((g) => (
                        <button
                          key={g}
                          type="button"
                          className="chip-btn mono"
                          style={{ marginRight: 4, marginBottom: 3, padding: "1px 7px" }}
                          onClick={() => go(`/receptors/${g}`)}
                        >
                          {g}
                        </button>
                      ))}
                      {receptors.length > 6 && <span className="muted">+{receptors.length - 6} ORs </span>}
                      {odorants.length > 0 && (
                        <div className="muted" style={{ marginTop: 2 }}>
                          {odorants.slice(0, 4).join(", ")}
                          {odorants.length > 4 && ` +${odorants.length - 4}`}
                        </div>
                      )}
                    </td>
                    <td className="tiny mono" style={{ whiteSpace: "nowrap" }}>
                      {link ? (
                        <a href={link} target="_blank" rel="noreferrer">
                          {ref.doi ? ref.doi : "open ↗"}
                        </a>
                      ) : (
                        "–"
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
