import { useData } from "../data/load";
import { DRAWN_ID } from "../data/predictService";
import { formatConc, type ReceptorContext } from "../model/activation";
import { activeModifiers, type AgeBand, type PersonProfile } from "../model/modifiers";
import { airFromMucusMolar, formatPpm, type SniffRegime } from "../model/sorption";
import { genotypeCasesFor } from "../model/stimulus";
import type { StimulusWaveform } from "../model/transduction";
import { useStore, type Theme } from "../state/store";
import { Cite, Prov } from "./Refs";

export function Seg<T extends string>({
  value,
  options,
  onChange,
  label,
}: {
  value: T;
  options: { value: T; label: string }[];
  onChange: (v: T) => void;
  label: string;
}) {
  return (
    <div className="seg" role="group" aria-label={label}>
      {options.map((o) => (
        <button key={o.value} type="button" aria-pressed={o.value === value} onClick={() => onChange(o.value)}>
          {o.label}
        </button>
      ))}
    </div>
  );
}

const SEED_IDS = new Set([
  "propionic-acid",
  "muscone",
  "androstenone",
  "guaiacol",
  "vanillin",
  "beta-ionone",
  "cis-3-hexenol",
  "bourgeonal",
  "isovaleric-acid",
  "s-citronellol",
  "r-carvone",
  "s-carvone",
]);

export function ConcentrationSlider({
  odorantId,
  compact = false,
  inlineHint = false,
}: {
  odorantId?: string;
  compact?: boolean;
  inlineHint?: boolean;
}) {
  const { odorantIndex } = useData();
  const storeOdorantId = useStore((s) => s.odorantId);
  const logConc = useStore((s) => s.logConc);
  const sniffRegime = useStore((s) => s.sniffRegime);
  const setLogConc = useStore((s) => s.setLogConc);
  const od = odorantIndex.get(odorantId ?? storeOdorantId);
  const conc = 10 ** logConc;
  const sorp = airFromMucusMolar(conc, od?.physics, sniffRegime);
  const hintContent = sorp ? (
    <>
      ~{formatPpm(sorp.airPpm)} in air · {Math.round(sorp.cleftRetention * 100)}% cleft delivery
      {sorp.exceedsVaporSaturation && " · above 25 °C vapor limit"}
    </>
  ) : (
    "10 nM – 10 mM liquid-phase assay concentration"
  );
  return (
    <div className="field">
      <div className="field-head">
        <label htmlFor="conc">Concentration</label>
        {!compact && inlineHint && (
          <span className={`hint-inline${sorp?.exceedsVaporSaturation ? " warn" : ""}`}>{hintContent}</span>
        )}
      </div>
      <div className="range-row">
        <input
          id="conc"
          type="range"
          min={-8}
          max={-2}
          step={0.05}
          value={logConc}
          onChange={(e) => setLogConc(Number(e.target.value))}
          aria-valuetext={formatConc(conc)}
        />
        <output htmlFor="conc">{formatConc(conc)}</output>
      </div>
      {!compact && !inlineHint && <span className="hint">{hintContent}</span>}
    </div>
  );
}

export function SniffControls() {
  const sniffRegime = useStore((s) => s.sniffRegime);
  const waveform = useStore((s) => s.waveform);
  const receptorContext = useStore((s) => s.receptorContext);
  const imputeUntested = useStore((s) => s.imputeUntested);
  const setSniffRegime = useStore((s) => s.setSniffRegime);
  const setWaveform = useStore((s) => s.setWaveform);
  const setReceptorContext = useStore((s) => s.setReceptorContext);
  const setImputeUntested = useStore((s) => s.setImputeUntested);
  return (
    <div style={{ display: "grid", gap: 10 }}>
      <div className="field" style={{ margin: 0 }}>
        <span className="label">Receptor sensitivity</span>
        <Seg<ReceptorContext>
          label="Receptor sensitivity mode"
          value={receptorContext}
          options={[
            { value: "in_vivo", label: "In-vivo cilia (15×)" },
            { value: "in_vitro", label: "Raw cell assay" },
          ]}
          onChange={setReceptorContext}
        />
      </div>
      <div className="field" style={{ margin: 0 }}>
        <span className="label">Untested ORs in M2OR</span>
        <Seg<"blank" | "impute">
          label="Untested receptor handling"
          value={imputeUntested ? "impute" : "blank"}
          options={[
            { value: "blank", label: "Measured only" },
            { value: "impute", label: "+ Predict untested (ML)" },
          ]}
          onChange={(v) => setImputeUntested(v === "impute")}
        />
      </div>
      <div className="field" style={{ margin: 0 }}>
        <span className="label">Nasal airflow</span>
        <Seg<SniffRegime>
          label="Nasal airflow regime"
          value={sniffRegime}
          options={[
            { value: "rest", label: "Rest (150 mL/s)" },
            { value: "sniff", label: "Sniff (480 mL/s)" },
          ]}
          onChange={setSniffRegime}
        />
      </div>
      <div className="field" style={{ margin: 0 }}>
        <span className="label">Neuron stimulus drive</span>
        <Seg<StimulusWaveform>
          label="Neuron stimulus waveform"
          value={waveform}
          options={[
            { value: "step", label: "Sustained step" },
            { value: "sniff", label: "Sniff pulses (2.5 Hz)" },
          ]}
          onChange={setWaveform}
        />
      </div>
    </div>
  );
}

export function OdorantSelect({ value, onChange, id = "odorant", label = "Odorant" }: { value: string; onChange: (v: string) => void; id?: string; label?: string }) {
  const { odorants } = useData();
  const drawn = useStore((s) => s.drawn);
  const seeds = odorants.filter((o) => SEED_IDS.has(o.id));
  const extras = odorants.filter((o) => !SEED_IDS.has(o.id));
  return (
    <div className="field">
      <label htmlFor={id}>{label}</label>
      <select id={id} value={value} onChange={(e) => onChange(e.target.value)}>
        {drawn && (
          <optgroup label="Drawn molecule (predicted)">
            <option value={DRAWN_ID}>{drawn.name || "Drawn molecule"}</option>
          </optgroup>
        )}
        <optgroup label="Test odorants">
          {seeds.map((o) => (
            <option key={o.id} value={o.id}>
              {o.name}
            </option>
          ))}
        </optgroup>
        <optgroup label="Fragrance materials with the most receptor data">
          {extras.map((o) => (
            <option key={o.id} value={o.id}>
              {o.name}
            </option>
          ))}
        </optgroup>
      </select>
    </div>
  );
}

export function PersonSelector({ odorantId, showNotes = true }: { odorantId: string; showNotes?: boolean }) {
  const { genotypeCases } = useData();
  const profile = useStore((s) => s.profile);
  const setProfile = useStore((s) => s.setProfile);
  const setGenotype = useStore((s) => s.setGenotype);
  const cases = genotypeCasesFor(odorantId, genotypeCases);
  const set = (p: Partial<PersonProfile>) => setProfile(p);
  return (
    <div>
      {cases.map((c) => {
        const current = profile.genotypes[c.id] ?? c.genotypes[0].id;
        return (
          <div className="field genotype-field" key={c.id}>
            <span className="label">
              Receptor genotype — <span className="mono">{c.receptor}</span>
            </span>
            <Seg
              label={`${c.receptor} genotype`}
              value={current}
              options={c.genotypes.map((g) => ({ value: g.id, label: g.id }))}
              onChange={(g) => setGenotype(c.id, g)}
            />
            <span className="hint">
              {Object.entries(c.alleles).map(([k, a]) => (
                <span key={k}>
                  <strong>{k}</strong>
                  {a.haplotype && <span className="mono"> {a.haplotype}</span>}: {a.note}{" "}
                </span>
              ))}
              Alleles measured in <Cite doi={c.doi} />. This changes the receptor response itself.
              {c.curation && <> {c.curation}</>}
            </span>
          </div>
        );
      })}
      <div className="field">
        <span className="label">Age band</span>
        <Seg<AgeBand>
          label="Age band"
          value={profile.age}
          options={[
            { value: "young", label: "Young adult" },
            { value: "older", label: "Older adult" },
          ]}
          onChange={(v) => set({ age: v })}
        />
      </div>
      {showNotes && <ModifierNotes profile={profile} />}
    </div>
  );
}

export function ModifierNotes({ profile }: { profile: PersonProfile }) {
  const mods = activeModifiers(profile).filter((m) => m.id !== "receptor-genotype");
  if (!mods.length) return <p className="small muted">No age effects selected. Receptor responses are the same for everyone with the same genotype.</p>;
  return (
    <details className="more" open>
      <summary>Evidence for the selected profile ({mods.length})</summary>
      <ul className="modifier-list body">
        {mods.map((m) => (
          <li key={m.id}>
            <div>
              <strong>{m.level}.</strong> {m.finding}
            </div>
            <div className="tiny">
              <Prov kind={m.kind} /> {m.evidence} {m.doi && <Cite doi={m.doi} />}
            </div>
          </li>
        ))}
      </ul>
    </details>
  );
}

export function ThemeToggle() {
  const theme = useStore((s) => s.theme);
  const setTheme = useStore((s) => s.setTheme);
  const order: Theme[] = ["system", "light", "dark"];
  const labels: Record<Theme, string> = { system: "Theme: Auto", light: "Theme: Light", dark: "Theme: Dark" };
  const next = order[(order.indexOf(theme) + 1) % order.length];
  return (
    <button
      type="button"
      className="theme-btn"
      onClick={() => setTheme(next)}
      title="Switch colour theme (Auto → Light → Dark)"
      aria-label={`Colour theme (${labels[theme]}). Click to switch.`}
    >
      {labels[theme]}
    </button>
  );
}
