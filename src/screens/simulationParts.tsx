import { useEffect, useMemo, useRef, useState } from "react";
import { useData } from "../data/load";
import { useMixtureComponents, useOdorant, useStimulus } from "../data/useOdorant";
import { MIXTURE_ID, combineReceptors } from "../model/mixture";
import { formatConc } from "../model/activation";
import { EVIDENCE_LABEL } from "../model/evidence";
import type { PersonProfile } from "../model/modifiers";
import { simulate, type SimulationResult } from "../model/simulation";
import { STAGES, TOTAL_DURATION, locate, physiologicalTime, stageStart } from "../model/timeline";
import { PARAMS } from "../model/transduction";
import { BindingScene } from "../scenes/BindingScene";
import { BulbScene } from "../scenes/BulbScene";
import { CortexScene } from "../scenes/CortexScene";
import { FiringScene } from "../scenes/FiringScene";
import { PerceptionScene } from "../scenes/PerceptionScene";
import { SniffScene } from "../scenes/SniffScene";
import { TransductionScene } from "../scenes/TransductionScene";
import type { SceneComponent, SceneMixture, SceneProps } from "../scenes/common";
import { STAGE_TEXT } from "../scenes/content";
import { useStore } from "../state/store";
import { go } from "../state/router";
import { catColor, usePalette, useReducedMotion, type Palette } from "../ui/colors";
import { Seg } from "../ui/Controls";
import { NextIcon, PauseIcon, PlayIcon, PrevIcon, RestartIcon } from "../ui/Icons";
import { LinePlot, SpikeRaster } from "../ui/Plots";
import { PerceptPanel } from "../ui/Percept";
import { ReceptorGrid, GridLegend } from "../ui/ReceptorGrid";
import { Prov } from "../ui/Refs";
import { ExportButtons } from "../ui/ExportButtons";
import { ShareButton } from "../ui/ShareLink";
import { Molecule } from "../ui/Molecule";

export function useSimulation(odorantId: string, logConc: number, profile: PersonProfile): SimulationResult | null {
  const data = useData();
  const stimulus = useStimulus(odorantId);
  const odorant = useOdorant(odorantId);
  const sniffRegime = useStore((s) => s.sniffRegime);
  const waveform = useStore((s) => s.waveform);
  const receptorContext = useStore((s) => s.receptorContext);
  return useMemo(
    () =>
      stimulus
        ? simulate(stimulus, data.order, 10 ** logConc, profile, data.genotypeCases, {
            physics: odorant?.physics ?? null,
            sniffRegime,
            waveform,
            receptorContext,
          })
        : null,
    [data, stimulus, odorant, logConc, profile, sniffRegime, waveform, receptorContext],
  );
}

export function usePlayback() {
  const playing = useStore((s) => s.playing);
  useEffect(() => {
    if (!playing) return;
    let raf = 0;
    let last = performance.now();
    const tick = (now: number) => {
      const s = useStore.getState();
      const next = s.time + ((now - last) / 1000) * s.speed;
      last = now;
      if (next >= TOTAL_DURATION) {
        s.setTime(TOTAL_DURATION);
        s.setPlaying(false);
        return;
      }
      s.setTime(next);
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [playing]);
}

export function useTimelineKeys() {
  useEffect(() => {
    const on = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement;
      if (["INPUT", "SELECT", "TEXTAREA", "BUTTON"].includes(el.tagName) || el.isContentEditable) return;
      if (el.getAttribute("role") === "slider") return;
      const s = useStore.getState();
      const { index } = locate(s.time);
      if (e.key === " ") {
        e.preventDefault();
        if (s.time >= TOTAL_DURATION) s.setTime(0);
        s.setPlaying(!s.playing);
      } else if (e.key === "ArrowRight") {
        e.preventDefault();
        s.setTime(e.shiftKey ? s.time + 1 : stageStart(Math.min(STAGES.length - 1, index + 1)));
      } else if (e.key === "ArrowLeft") {
        e.preventDefault();
        const st = stageStart(index);
        s.setTime(e.shiftKey ? s.time - 1 : s.time - st > 0.5 ? st : stageStart(Math.max(0, index - 1)));
      } else if (e.key === "Home") s.setTime(0);
      else if (e.key === "End") s.setTime(TOTAL_DURATION);
    };
    window.addEventListener("keydown", on);
    return () => window.removeEventListener("keydown", on);
  }, []);
}

export function StageRail() {
  const time = useStore((s) => s.time);
  const setTime = useStore((s) => s.setTime);
  const { index } = locate(time);
  return (
    <ol className="stage-rail" aria-label="Stages">
      {STAGES.map((st, i) => (
        <li key={st.id}>
          <button
            aria-current={i === index ? "step" : undefined}
            data-state={i < index ? "done" : undefined}
            onClick={() => setTime(stageStart(i) + 0.001)}
            title={st.label}
          >
            <span className="n">{i}</span>
            <span className="label">{st.rail}</span>
          </button>
        </li>
      ))}
    </ol>
  );
}

export function Scrubber() {
  const time = useStore((s) => s.time);
  const playing = useStore((s) => s.playing);
  const speed = useStore((s) => s.speed);
  const { setTime, setPlaying, setSpeed } = useStore.getState();
  const track = useRef<HTMLDivElement>(null);
  const { index, stage } = locate(time);
  const pct = (t: number) => `${(t / TOTAL_DURATION) * 100}%`;
  const fromPointer = (clientX: number) => {
    const r = track.current!.getBoundingClientRect();
    setTime(((clientX - r.left) / r.width) * TOTAL_DURATION);
  };
  return (
    <div className="scrubber">
      <button className="btn btn-icon" aria-label="Previous stage" onClick={() => setTime(stageStart(Math.max(0, time - stageStart(index) > 0.5 ? index : index - 1)))}>
        <PrevIcon />
      </button>
      <button
        className="btn btn-icon btn-primary"
        aria-label={playing ? "Pause" : "Play"}
        onClick={() => {
          if (time >= TOTAL_DURATION) setTime(0);
          setPlaying(!playing);
        }}
      >
        {playing ? <PauseIcon /> : <PlayIcon />}
      </button>
      <button className="btn btn-icon" aria-label="Next stage" onClick={() => setTime(stageStart(Math.min(STAGES.length - 1, index + 1)))}>
        <NextIcon />
      </button>
      <div
        ref={track}
        className="track"
        role="slider"
        tabIndex={0}
        aria-label="Timeline"
        aria-valuemin={0}
        aria-valuemax={Math.round(TOTAL_DURATION)}
        aria-valuenow={Math.round(time)}
        aria-valuetext={`${stage.label}, ${time.toFixed(1)} of ${TOTAL_DURATION} seconds`}
        onPointerDown={(e) => {
          (e.target as HTMLElement).setPointerCapture?.(e.pointerId);
          setPlaying(false);
          fromPointer(e.clientX);
        }}
        onPointerMove={(e) => e.buttons === 1 && fromPointer(e.clientX)}
        onKeyDown={(e) => {
          if (e.key === "ArrowRight" || e.key === "ArrowUp") {
            e.preventDefault();
            setTime(time + (e.shiftKey ? 5 : 1));
          } else if (e.key === "ArrowLeft" || e.key === "ArrowDown") {
            e.preventDefault();
            setTime(time - (e.shiftKey ? 5 : 1));
          } else if (e.key === "Home") setTime(0);
          else if (e.key === "End") setTime(TOTAL_DURATION);
        }}
      >
        {STAGES.map((st, i) => (
          <div
            key={st.id}
            className={`seg-bar${i < index ? " done" : ""}`}
            style={{ left: `calc(${pct(stageStart(i))} + 1px)`, width: `calc(${pct(st.duration)} - 2px)` }}
          />
        ))}
        <div className="fill" style={{ left: 0, width: pct(time) }} />
        <div className="knob" style={{ left: pct(time) }} />
      </div>
      <span className="clock">
        {index}/{STAGES.length - 1} · {time.toFixed(1)} s
      </span>
      <label className="speed">
        <span className="sr-only">Speed</span>
        <select value={speed} onChange={(e) => setSpeed(Number(e.target.value))}>
          {[0.5, 1, 2, 4].map((v) => (
            <option key={v} value={v}>
              {v}×
            </option>
          ))}
        </select>
      </label>
      <button className="btn btn-icon" aria-label="Restart" onClick={() => setTime(0)}>
        <RestartIcon />
      </button>
    </div>
  );
}

/**
 * Mixture components with one hue each, for the scenes that draw individual
 * molecules. Colours are assigned by position in the mixture, the same order
 * the mixtures screen uses, so a component keeps its colour across both screens.
 */
function useSceneMixture(odorantId: string, pal: Palette): SceneMixture | undefined {
  const parts = useMixtureComponents();
  return useMemo(() => {
    if (odorantId !== MIXTURE_ID || parts.length === 0) return undefined;
    const components: SceneComponent[] = parts.map((c, i) => ({
      id: c.stimulus.id,
      label: c.stimulus.label,
      fraction: c.fraction,
      color: catColor(pal, i),
    }));
    const byId = new Map(components.map((c) => [c.id, c]));
    const byLabel = new Map(components.map((c) => [c.label, c.id]));
    const shares = new Map<string, { id: string; share: number }[]>();
    for (const r of combineReceptors(parts)) {
      shares.set(
        r.receptor,
        r.contributions.map((c) => ({ id: byLabel.get(c.component) ?? c.component, share: c.share })),
      );
    }
    return { components, shares, byId };
  }, [odorantId, parts, pal]);
}

/** The scene for the current stage, its caption and details. */
export function StageView({ sim, odorantId, profile, compact = false }: { sim: SimulationResult; odorantId: string; profile: PersonProfile; compact?: boolean }) {
  const time = useStore((s) => s.time);
  const pal = usePalette();
  const reduced = useReducedMotion();
  const { stage, p } = locate(time);
  const odorant = useOdorant(odorantId)!;
  const mixture = useSceneMixture(odorantId, pal);
  const props: SceneProps = { p, tau: physiologicalTime(time), sim, odorant, mixture, reduced, pal };
  const text = STAGE_TEXT[stage.id];
  const scene = (() => {
    switch (stage.id) {
      case "sniff":
        return <SniffScene {...props} />;
      case "binding":
        return <BindingScene {...props} />;
      case "transduction":
        return <TransductionScene {...props} />;
      case "firing":
        return <FiringScene {...props} />;
      case "bulb":
        return <BulbScene {...props} />;
      case "cortex":
        return <CortexScene {...props} />;
      case "perception":
        return <PerceptionScene {...props} />;
    }
  })();
  return (
    <section className="scene-frame" aria-label={`Stage: ${stage.label}`}>
      <div className="scene-head">
        <h2>{stage.label}</h2>
        <span className="tiny muted">{odorant.name} · {formatConc(sim.conc)}</span>
      </div>
      <div className="scene-canvas">
        {stage.id === "perception" && !compact ? (
          <div className="perception-split">
            {scene}
            <div>
              <PerceptPanel odorant={odorant} sim={sim} profile={profile} />
            </div>
          </div>
        ) : (
          scene
        )}
      </div>
      {!compact && <Scrubber />}
      <div className="caption">
        <div className="caption-row">
          <p>{text.caption}</p>
          <span className="timescale">{text.timescale}</span>
        </div>
        {!compact && (
          <details className="more">
            <summary>Details and sources</summary>
            <div className="body">{text.details}</div>
          </details>
        )}
      </div>
    </section>
  );
}

/** Clean tabbed inspector: Receptor barcode & top hits vs. live single-OSN traces. */
export function SidePanel({ sim, odorantId, profile }: { sim: SimulationResult; odorantId: string; profile: PersonProfile }) {
  const data = useData();
  const time = useStore((s) => s.time);
  const pal = usePalette();
  const odorant = useOdorant(odorantId)!;
  const tau = physiologicalTime(time);
  const lead = sim.lead;
  const [tab, setTab] = useState<"receptors" | "neuron">("receptors");
  const values = useMemo(() => sim.acts.map((act) => ({ mode: "activation" as const, act })), [sim]);
  const tested = sim.acts.filter((x) => x.state !== "untested").length;
  const stimSpan: [number, number] = [100, 1100];

  return (
    <div className="panel">
      <div className="odorant-head" style={{ marginBottom: 14 }}>
        <div className="mol">
          <Molecule smiles={odorant.smiles} name={odorant.name} width={150} height={110} />
        </div>
        <div>
          <h2>{odorant.name}</h2>
          <div className="tiny muted" style={{ marginTop: 2 }}>
            {sim.active.length} active of {tested} tested ORs
            {odorant.id !== MIXTURE_ID && odorant.provenance === "measured" && (
              <>
                {" · "}
                <a href={`#/odorants/${odorant.id}`}>Table →</a>
              </>
            )}
          </div>
        </div>
      </div>

      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 14, gap: 8 }}>
        <Seg<"receptors" | "neuron">
          label="Inspector view"
          value={tab}
          options={[
            { value: "receptors", label: `Receptors (${sim.active.length})` },
            { value: "neuron", label: "Neuron traces" },
          ]}
          onChange={setTab}
        />
        <Prov kind={tab === "receptors" ? odorant.provenance : "schematic"} />
      </div>

      {tab === "receptors" ? (
        <div>
          <ReceptorGrid
            receptors={data.receptors}
            values={values}
            columns={33}
            cell={9}
            onSelect={(g) => go(`/receptors/${g}`)}
            label={`Receptor activation pattern for ${odorant.name}: ${sim.active.length} of ${sim.acts.length} receptors ${
              odorant.provenance === "predicted" ? "predicted to respond" : "respond"
            } at ${formatConc(sim.conc)}.`}
            showClassLabels
          />
          <div style={{ marginTop: 8 }}>
            <GridLegend compact />
          </div>

          {sim.active.length > 0 && (
            <div style={{ marginTop: 14, paddingTop: 12, borderTop: "1px solid var(--line)" }}>
              <div className="tiny muted" style={{ fontWeight: 600, marginBottom: 4 }}>
                Top responding receptors
              </div>
              <ul className="active-list">
                {sim.active.slice(0, 8).map((x) => (
                  <li key={x.receptor}>
                    <button className="gene" onClick={() => go(`/receptors/${x.receptor}`)}>
                      {x.receptor}
                    </button>
                    <span className="meter" aria-hidden>
                      <span style={{ width: `${x.a * 100}%`, background: pal.ramp(x.a) }} />
                    </span>
                    <span className="tiny num" title={x.evidence ? EVIDENCE_LABEL[x.evidence] : ""}>
                      {x.a.toFixed(2)}
                      {x.ec50 ? ` · ${formatConc(x.ec50)}` : ""}
                    </span>
                  </li>
                ))}
              </ul>
              {sim.active.length > 8 && (
                <details className="more">
                  <summary>Show all {sim.active.length} responding receptors</summary>
                  <ul className="active-list">
                    {sim.active.slice(8, 48).map((x) => (
                      <li key={x.receptor}>
                        <button className="gene" onClick={() => go(`/receptors/${x.receptor}`)}>
                          {x.receptor}
                        </button>
                        <span className="meter" aria-hidden>
                          <span style={{ width: `${x.a * 100}%`, background: pal.ramp(x.a) }} />
                        </span>
                        <span className="tiny num">{x.a.toFixed(2)}</span>
                      </li>
                    ))}
                  </ul>
                </details>
              )}
            </div>
          )}

          <details className="more" style={{ marginTop: 14, paddingTop: 10, borderTop: "1px solid var(--line)" }}>
            <summary>Export &amp; share</summary>
            <div className="body">
              {odorant.inchikey && <div className="ids" style={{ marginBottom: 6 }}>InChIKey: {odorant.inchikey}</div>}
              <ExportButtons
                acts={sim.acts}
                meta={{
                  stimulus: odorant.name,
                  kind: odorant.id === MIXTURE_ID ? "mixture" : odorant.provenance === "predicted" ? "drawn molecule" : "odorant",
                  provenance: odorant.provenance,
                  concentration: sim.conc,
                  inchikey: odorant.inchikey || null,
                  smiles: odorant.smiles,
                  genotypes: profile.genotypes,
                }}
              />
              <div className="export-row">
                <ShareButton
                  path="/simulate"
                  state={{ odorantId: odorant.id, logConc: Math.log10(sim.conc), genotypes: profile.genotypes }}
                />
              </div>
            </div>
          </details>
        </div>
      ) : lead ? (
        <div className="plots">
          <div className="tiny muted">
            Lead sensory neuron: <strong className="mono" style={{ color: "var(--ink)" }}>{lead.receptor}</strong> ({Math.round(tau)} ms)
          </div>
          <LinePlot
            t={lead.trace.t}
            series={[
              { label: "cAMP", values: lead.trace.camp, color: pal.series1 },
              { label: "CaMKII", values: lead.trace.camk, color: pal.ink2 },
            ]}
            cursor={tau}
            tMax={1600}
            stim={stimSpan}
            title="cAMP & CaMKII"
          />
          <LinePlot
            t={lead.trace.t}
            series={[{ label: "Ca²⁺", values: lead.trace.ca, color: pal.series2 }]}
            cursor={tau}
            tMax={1600}
            stim={stimSpan}
            title="Ciliary Ca²⁺"
          />
          <LinePlot
            t={lead.trace.t}
            series={[
              { label: "CNG", values: lead.trace.icng, color: pal.series2 },
              { label: "Cl⁻", values: lead.trace.icl, color: pal.series1 },
            ]}
            cursor={tau}
            tMax={1600}
            stim={stimSpan}
            title="Inward current"
            yMax={PARAMS.gCl + 1}
          />
          <LinePlot
            t={lead.trace.t}
            series={[{ label: "Vm", values: lead.trace.vm, color: pal.ink }]}
            cursor={tau}
            tMax={1600}
            stim={stimSpan}
            title="Membrane potential"
            yMax={1}
            format={(v) => `${Math.round(PARAMS.vRestMv + (PARAMS.vRevMv - PARAMS.vRestMv) * v)} mV`}
          />
          <SpikeRaster rows={[{ label: lead.receptor, spikes: lead.trace.spikes }]} cursor={tau} tMax={1600} stim={stimSpan} />
        </div>
      ) : (
        <p className="small muted">No receptor responds at this concentration. Raise the concentration slider above.</p>
      )}
    </div>
  );
}
