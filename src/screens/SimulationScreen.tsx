import { useState } from "react";
import { DRAWN_ID } from "../data/predictService";
import { MIXTURE_ID } from "../model/mixture";
import { useStore } from "../state/store";
import { ConcentrationSlider, OdorantSelect, PersonSelector, SniffControls } from "../ui/Controls";
import { SidePanel, StageRail, StageView, usePlayback, useSimulation, useTimelineKeys } from "./simulationParts";

export function SimulationScreen() {
  const odorantId = useStore((s) => s.odorantId);
  const logConc = useStore((s) => s.logConc);
  const profile = useStore((s) => s.profile);
  const sniffRegime = useStore((s) => s.sniffRegime);
  const waveform = useStore((s) => s.waveform);
  const receptorContext = useStore((s) => s.receptorContext);
  const imputeUntested = useStore((s) => s.imputeUntested);
  const setOdorant = useStore((s) => s.setOdorant);
  const [showOptions, setShowOptions] = useState(false);

  const sim = useSimulation(odorantId, logConc, profile);
  usePlayback();
  useTimelineKeys();

  const hasCustomOptions =
    sniffRegime !== "rest" ||
    waveform !== "step" ||
    receptorContext !== "in_vivo" ||
    imputeUntested ||
    profile.age !== "young" ||
    Object.keys(profile.genotypes).length > 0;

  if (!sim) {
    return (
      <div className="panel">
        <h2>Nothing to simulate yet</h2>
        <p className="small">
          This view was opened for a drawn molecule, but no prediction is loaded.{" "}
          <a href="#/draw">Predict a molecule</a> or pick one on the <a href="#/">start page</a>.
        </p>
      </div>
    );
  }

  return (
    <div className="sim-screen">
      <section className="sim-topbar" aria-label="Simulation controls">
        <div className="sim-topbar-row">
          <OdorantSelect value={odorantId} onChange={setOdorant} id="sim-odorant" />
          <ConcentrationSlider odorantId={odorantId} inlineHint />
          <div className="sim-topbar-actions">
            <a
              className="btn"
              href={odorantId === MIXTURE_ID ? "#/mixtures" : odorantId === DRAWN_ID ? "#/draw" : "#/"}
            >
              ← Smell profile
            </a>
            <span className="tag" title="Physiological mode">
              {receptorContext === "in_vivo" ? "In-vivo cilia" : "Cell assay"}
              {sniffRegime === "sniff" ? " · Sniff" : ""}
            </span>
            <button
              type="button"
              className="btn"
              aria-expanded={showOptions}
              onClick={() => setShowOptions((v) => !v)}
            >
              {showOptions ? "Hide options" : "Options"}
              {hasCustomOptions ? " •" : ""}
            </button>
          </div>
        </div>
        {showOptions && (
          <div className="sim-options-panel">
            <div>
              <h3 className="small" style={{ marginBottom: 8 }}>
                Airflow &amp; sniff waveform
              </h3>
              <SniffControls />
            </div>
            <div>
              <h3 className="small" style={{ marginBottom: 8 }}>
                Who is smelling? (genotype &amp; age)
              </h3>
              <PersonSelector odorantId={odorantId} showNotes={false} />
            </div>
          </div>
        )}
      </section>

      <div className="sim-layout">
        <div className="sim-main">
          <p className="rotate-hint note">Turn the device to landscape for the simulation view.</p>
          <StageRail />
          <StageView sim={sim} odorantId={odorantId} profile={profile} />
        </div>
        <aside className="side" aria-label="Receptor activation and live plots">
          <SidePanel sim={sim} odorantId={odorantId} profile={profile} />
        </aside>
      </div>
    </div>
  );
}
