import { useState } from "react";
import type { KellerDescriptors, LeffingwellDescriptors, Odorant } from "../data/types";
import { useData } from "../data/load";
import { go } from "../state/router";
import { useStore } from "../state/store";
import { useReducedMotion } from "../ui/colors";
import { Molecule } from "../ui/Molecule";

const FEATURED_IDS = ["androstenone", "octanal", "propionic-acid", "r-carvone", "bourgeonal", "vanillin"];

function words(o: Odorant): string {
  const leff = o.descriptors.find((d): d is LeffingwellDescriptors => d.source === "leffingwell");
  if (leff) return leff.labels.slice(0, 3).join(", ");
  const keller = o.descriptors.find((d): d is KellerDescriptors => d.source === "keller_2016");
  if (keller) return Object.keys(keller.descriptors).slice(0, 3).join(", ");
  return "experimental odorant";
}

export function StartScreen() {
  const data = useData();
  const odorantId = useStore((s) => s.odorantId);
  const setOdorant = useStore((s) => s.setOdorant);
  const reduced = useReducedMotion();
  const [showAll, setShowAll] = useState(false);

  const launch = (id?: string) => {
    if (id) setOdorant(id);
    useStore.getState().setTime(0);
    useStore.getState().setPlaying(!reduced);
    go("/simulate");
  };

  const featured = FEATURED_IDS.map((id) => data.odorantIndex.get(id)).filter((o): o is Odorant => Boolean(o));
  const shown = showAll ? data.odorants : featured;

  return (
    <div>
      <section className="hero-card">
        <div className="hero-copy">
          <span className="eyebrow">Human Olfactory Receptor Simulator</span>
          <h1>Follow a molecule from inhaled air to smell</h1>
          <p>
            Pick an odorant to watch how human olfactory receptors respond (measured in cell-based M2OR assays), how sensory
            neurons fire action potentials, and how the olfactory bulb and cortex decode the pattern.
          </p>
        </div>
        <div className="hero-actions">
          <button type="button" className="btn btn-primary" onClick={() => launch()}>
            Open simulator →
          </button>
          <a className="btn" href="#/mixtures">
            Mix odorants
          </a>
        </div>
      </section>

      <section aria-labelledby="pick">
        <div className="section-head">
          <h2 id="pick">{showAll ? `All odorants (${data.odorants.length})` : "Pick an odorant to simulate"}</h2>
          <button type="button" className="btn btn-small" onClick={() => setShowAll((v) => !v)}>
            {showAll ? "Show featured (6)" : `Show all ${data.odorants.length} odorants`}
          </button>
        </div>
        <div className="odorant-grid">
          {shown.map((o) => {
            const pr = data.pairs.get(o.id);
            const ag = pr?.pairs.filter((p) => p.status === "agonist").length ?? 0;
            const tested = pr?.pairs.filter((p) => p.status !== "inconclusive").length ?? 0;
            return (
              <button
                key={o.id}
                type="button"
                className="odorant-card"
                aria-pressed={o.id === odorantId}
                onClick={() => launch(o.id)}
              >
                <div className="mol">
                  <Molecule smiles={o.smiles} name={o.name} width={160} height={96} />
                </div>
                <h3>{o.name}</h3>
                <div className="words">{words(o)}</div>
                <div className="data">
                  {ag} active OR{ag === 1 ? "" : "s"} · {tested} tested
                </div>
              </button>
            );
          })}
        </div>
      </section>

      <section className="quick-links" aria-label="More tools">
        <a className="quick-card" href="#/mixtures">
          <strong>Mixtures &amp; antagonism</strong>
          <span>Combine odorants and see competitive receptor binding and OR1D2 inhibition.</span>
        </a>
        <a className="quick-card" href="#/draw">
          <strong>Predict any molecule</strong>
          <span>Paste a SMILES or sketch a structure to predict receptor activity.</span>
        </a>
        <a className="quick-card" href="#/receptors">
          <strong>Explore 432 receptors</strong>
          <span>Inspect 3D cryo-EM structures (8F76, 9LE0), AlphaFold models, and EC50 curves.</span>
        </a>
      </section>
    </div>
  );
}
