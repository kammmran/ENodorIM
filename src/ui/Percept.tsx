import type { DravnieksDescriptors, KellerDescriptors, LeffingwellDescriptors, Odorant } from "../data/types";
import { useData } from "../data/load";
import { appraisalFactor, detectionThresholdFactor, type PersonProfile } from "../model/modifiers";
import type { SimulationResult } from "../model/simulation";
import { genotypeCasesFor } from "../model/stimulus";
import { Cite, Prov } from "./Refs";

// What people reported smelling (from perception datasets), never computed
// from the animation; plus the schematic model outputs and genotype notes.

const KELLER_DOI = "10.1186/s12868-016-0287-2";

const ATLAS_NAMES: Record<string, string> = {
  leffingwell: "Leffingwell PMP 2001",
  goodscents: "GoodScents",
  arctander_1960: "Arctander 1960",
  flavornet: "Flavornet",
  aromadb: "AromaDB",
};

export function PerceptPanel({ odorant, sim, profile }: { odorant: Odorant; sim: SimulationResult; profile: PersonProfile }) {
  const { genotypeCases } = useData();
  const atlases = odorant.descriptors.filter(
    (d): d is LeffingwellDescriptors => d.source in ATLAS_NAMES,
  );
  const leff = atlases[0];
  const drav = odorant.descriptors.find((d): d is DravnieksDescriptors => d.source === "dravnieks_1985");
  const keller =
    odorant.descriptors.find((d): d is KellerDescriptors => d.source === "keller_2016") ??
    odorant.descriptors.find((d): d is KellerDescriptors => d.source === "keller_2012");
  const cases = genotypeCasesFor(odorant.id, genotypeCases);
  const unpleasant = keller?.pleasantness != null && keller.pleasantness < 40;
  const thr = detectionThresholdFactor(profile);
  const appr = appraisalFactor(profile);
  return (
    <div className="percept">
      <div>
        <div className="eyebrow">What people report</div>
        {leff ? (
          <>
            <div className="words" style={{ marginTop: 6 }}>
              {[...new Set(atlases.flatMap((a) => a.labels))].slice(0, 10).map((w) => (
                <span key={w} className="word">
                  {w}
                </span>
              ))}
            </div>
            <div className="source-line">
              {leff.match === "predicted" ? (
                <>
                  <Prov kind="predicted" /> Similarity-weighted words from the most similar molecules across 6 odor atlases —
                  not a measurement of this molecule
                </>
              ) : (
                <>
                  <Prov kind="measured" /> Expert labels ({atlases.map((a) => ATLAS_NAMES[a.source]).join(" · ")})
                  {atlases.every((a) => a.match !== "exact") && " · source gives no stereochemistry"}
                </>
              )}
            </div>
          </>
        ) : null}
      </div>
      {!leff && !keller && !drav && <p className="small muted">No openly licensed descriptor data for this odorant.</p>}

      {keller && (keller.pleasantness !== null || keller.intensity !== null) && (
        <div className="tiny muted">
          Panel mean ({keller.n_panelists} subjects):{" "}
          {keller.pleasantness !== null && <>Pleasantness <strong>{keller.pleasantness.toFixed(0)}/100</strong> · </>}
          {keller.intensity !== null && <>Intensity <strong>{keller.intensity.toFixed(0)}/100</strong></>}
        </div>
      )}

      <details className="more">
        <summary>Panel distributions, genetics &amp; model outputs</summary>
        <div className="body" style={{ display: "grid", gap: 12 }}>
          {keller && (
            <div>
              <div className="bars">
                {[
                  ["Intensity", keller.intensity],
                  ["Pleasantness", keller.pleasantness],
                ].map(([k, v]) => (
                  <div className="row" key={k as string}>
                    <span>{k}</span>
                    <span className="bar">
                      <span style={{ width: `${v ?? 0}%`, background: "var(--ink-2)" }} />
                    </span>
                    <span className="num">{v === null ? "–" : (v as number).toFixed(0)}/100</span>
                  </div>
                ))}
                {Object.entries(keller.descriptors)
                  .slice(0, 5)
                  .map(([k, v]) => (
                    <div className="row" key={k}>
                      <span>{k}</span>
                      <span className="bar">
                        <span style={{ width: `${v.share * 100}%` }} />
                      </span>
                      <span className="num">{Math.round(v.share * 100)}%</span>
                    </div>
                  ))}
              </div>
              <div className="source-line">
                <Prov kind="measured" /> {keller.n_panelists} panelists ({keller.source === "keller_2012" ? "Keller et al. 2012" : `dilution ${keller.dilution}`}).{" "}
                <Cite doi={keller.source === "keller_2012" ? "10.1186/1471-2202-13-122" : KELLER_DOI} />
              </div>
            </div>
          )}
          {drav && (
            <div>
              <div className="bars">
                {Object.entries(drav.applicability)
                  .slice(0, 5)
                  .map(([k, v]) => (
                    <div className="row" key={k}>
                      <span>{k.toLowerCase()}</span>
                      <span className="bar">
                        <span style={{ width: `${Math.min(100, v)}%`, background: "var(--series-2)" }} />
                      </span>
                      <span className="num">{v.toFixed(0)}%</span>
                    </div>
                  ))}
              </div>
              <div className="source-line">
                <Prov kind="measured" /> Dravnieks (1985) percent applicability
              </div>
            </div>
          )}
          {cases.map((c) => {
            const g = profile.genotypes[c.id] ?? c.genotypes[0].id;
            const per = c.genotypes.find((x) => x.id === g)?.perception;
            return (
              <div key={c.id} className="note accent">
                <strong className="mono">{c.receptor}</strong> genotype <strong>{g}</strong>. {per && <>{per} </>}
                {c.perception} <Cite doi={c.doi} />
              </div>
            );
          })}
          <div>
            <div className="eyebrow">Model outputs</div>
            <div className="bars" style={{ marginTop: 6 }}>
              <div className="row">
                <span>Detection</span>
                <span className="bar" aria-hidden>
                  <span style={{ width: `${Math.min(100, (sim.drive / (sim.threshold * 4)) * 100)}%`, background: "var(--act-2)" }} />
                  <span style={{ position: "absolute", left: "25%", top: -3, bottom: -3, width: 2, background: "var(--ink)" }} />
                </span>
                <span className="num">{sim.detected ? "above" : "below"}</span>
              </div>
              <div className="row">
                <span>Late appraisal</span>
                <span className="bar" aria-hidden>
                  <span style={{ width: `${sim.appraisal * 100}%`, background: "var(--act-2)" }} />
                </span>
                <span className="num">{sim.appraisal.toFixed(2)}</span>
              </div>
            </div>
            <div className="source-line">
              <Prov kind="schematic" /> Drive {sim.drive.toFixed(2)} vs threshold {sim.threshold.toFixed(3)}
              {thr !== 1 && <> · threshold ×{thr.toFixed(2)}</>}
              {appr !== 1 && <> · appraisal ×{appr.toFixed(2)}</>}
            </div>
          </div>
          {unpleasant && (
            <p className="tiny muted" style={{ margin: 0 }}>
              Motor-cortex avoidance response 300–400 ms after onset (<Cite doi="10.1073/pnas.2101209118" />).
            </p>
          )}
        </div>
      </details>
    </div>
  );
}
