import { useData } from "../data/load";
import { RELIABLE_AUC } from "../model/learned";
import { MODIFIERS } from "../model/modifiers";
import { MIN_SUPPORT, SCORE_THRESHOLD } from "../model/predict";
import { CORTEX_HALF, DETECTION_THRESHOLD } from "../model/simulation";
import { PARAMS } from "../model/transduction";
import { Cite, Prov } from "../ui/Refs";

const pct = (x: number) => `${Math.round(x * 100)}%`;

export function HowItWorks() {
  const data = useData();
  const coding = data.receptors.filter((r) => r.locus_type === "gene with protein product").length;
  const withAgonist = data.receptors.filter((r) => r.n_agonists > 0).length;
  const tested = data.receptors.filter((r) => r.n_tested > 0).length;
  const { neighbours: nn, model } = data.prediction;
  const refs = [...data.references].sort(
    (a, b) => (a.authors ?? "").localeCompare(b.authors ?? "") || (a.year ?? 0) - (b.year ?? 0),
  );

  return (
    <div style={{ maxWidth: 860, margin: "0 auto" }}>
      <h1 style={{ marginBottom: 8 }}>Methods &amp; Citations</h1>
      <p className="small muted" style={{ marginBottom: 16 }}>
        Every datum in ENodorIM is tagged <Prov kind="measured" />, <Prov kind="predicted" />, or{" "}
        <Prov kind="schematic" /> (<span className="prov prov-schematic">Hypothesis</span>) and linked to its primary
        publication. Open any section below for details.
      </p>

      <div className="disclosure-stack">
        <details className="disclosure">
          <summary>
            <span className="disclosure-title">1. Data sources &amp; curation rules</span>
            <span className="disclosure-meta">
              <span>M2OR · 6 odor atlases · 13 cryo-EM PDBs · 5 human panels</span>
            </span>
          </summary>
          <div className="disclosure-body small">
            <ul>
              <li>
                <strong>Receptor–odorant pairs:</strong> M2OR (<Cite doi="10.1093/nar/gkad886" />), file{" "}
                <span className="mono">{data.meta.m2or_file}</span>, filtered to <em>Homo sapiens</em> single compounds.
                Dose–response overrides screening; conflicting experiments remain <em>inconclusive</em> rather than
                dropped.
              </li>
              <li>
                <strong>Receptors:</strong> {data.receptors.length} loci ({coding} protein-coding in HGNC{" "}
                <Cite doi="10.1093/nar/gkac888" />; {tested} tested; {withAgonist} with ≥1 agonist). Natural haplotypes
                are preserved separately from reference alleles.
              </li>
              <li>
                <strong>3D Structures:</strong> Experimental cryo-EM structures (<span className="mono">8F76</span>{" "}
                OR51E2 <Cite doi="10.1038/s41586-023-05798-y" />, <span className="mono">9LE0</span> OR6A2–octanal
                Schiff base <Cite doi="10.1016/j.cell.2025.12.017" />, OR52cs <Cite doi="10.1038/s41467-023-43983-9" />,
                consORs <Cite doi="10.1038/s41586-024-08126-0" />, ConsOR5 <Cite doi="10.1016/j.cell.2025.12.018" />)
                plus AlphaFold DB (<Cite doi="10.1093/nar/gkad1011" />) and GPCRdb numbering (
                <Cite doi="10.1093/nar/gkae1065" />).
              </li>
              <li>
                <strong>Sensory atlases &amp; human panels:</strong> 7,135 stereochemically distinct molecules across
                Leffingwell, GoodScents, Arctander 1960, Flavornet, AromaDB (<Cite doi="10.3389/fpls.2018.01081" />),
                and Sigma F&amp;F, plus independent human cohorts: Keller &amp; Vosshall 2016 (
                <Cite doi="10.1186/s12868-016-0287-2" />), Keller et al. 2012 (<Cite doi="10.1186/1471-2202-13-122" />),
                Dravnieks 1985, Abraham et al. 2012 (<Cite doi="10.1093/chemse/bjr094" />), Wakayama et al. 2019 (
                <Cite doi="10.1021/acs.iecr.9b01225" />), and Arshamian et al. 2022 (
                <Cite doi="10.1016/j.cub.2022.02.062" />).
              </li>
            </ul>
          </div>
        </details>

        <details className="disclosure">
          <summary>
            <span className="disclosure-title">2. Biophysical &amp; neural pathway simulation</span>
            <span className="disclosure-meta">
              <span>Nasal OBP2A sorption → Hill GPCR → RK4 OSN → Bulb → Piriform</span>
            </span>
          </summary>
          <div className="disclosure-body small">
            <p>
              <strong>Nasal sorption:</strong> Air-to-mucus partitioning (<Cite doi="10.1523/jneurosci.3736-13.2014" />)
              incorporates two-phase lipocalin <strong>OBP2A</strong> solubilization (<span className="mono">R² = 0.935</span>{" "}
              against FreeSolv <Cite doi="10.1007/s10822-014-9747-x" />; <Cite doi="10.1021/bi015916c" />), 25 °C vapor
              saturation limits (<Cite doi="10.1073/pnas.2116576119" />), and UGT2A1/CYP metabolic clearance (
              <Cite doi="10.1371/journal.pone.0249029" />).
            </p>
            <p>
              <strong>OSN transduction &amp; central coding:</strong> Receptor occupancy <span className="mono">a = e·Cⁿ/(EC50ⁿ+Cⁿ)</span>{" "}
              drives a 4th-order Runge–Kutta cascade (<span className="mono">τG = {PARAMS.tauG} ms</span>, CaMKII{" "}
              <span className="mono">τ = {PARAMS.tauCaMK} ms</span>, CNG Hill {PARAMS.h}, ANO2 Cl⁻ amplification up to{" "}
              {Math.round((PARAMS.gCl / (PARAMS.gCl + 1)) * 100)}%; <Cite doi="10.1073/pnas.0504099102" />), followed by
              glomerular divisive normalization (<Cite doi="10.1016/j.neuron.2010.04.009" />) and piriform feedback
              truncation (half-saturation {CORTEX_HALF}, detection threshold {DETECTION_THRESHOLD};{" "}
              <Cite doi="10.1126/science.aat6904" />).
            </p>
          </div>
        </details>

        <details className="disclosure">
          <summary>
            <span className="disclosure-title">3. Calibrated prediction, conformal sets &amp; human perception</span>
            <span className="disclosure-meta">
              <span>Morgan-2048 · Isotonic + Split Conformal · Ridge Perception Engine</span>
            </span>
          </summary>
          <div className="disclosure-body small">
            <p>
              Unmeasured structures are fingerprinted in-browser (chiral radius-{nn.fingerprint.radius},{" "}
              {nn.fingerprint.n_bits}-bit Morgan) against {nn.reference_molecules} M2OR ligands (support ≥{" "}
              {MIN_SUPPORT.toFixed(1)}, responder threshold {SCORE_THRESHOLD}; hold-one-out top-1 accuracy{" "}
              <strong>{pct(nn.top1_accuracy)}</strong>) and {model.trained} L2 logistic OR heads (mean AUC{" "}
              {model.mean_model_auc.toFixed(3)}, reliable gate ≥ {RELIABLE_AUC}).
            </p>
            <p style={{ marginBottom: 0 }}>
              Odor descriptor probabilities are calibrated via scaffold-disjoint isotonic regression with exact
              finite-sample 90% split-conformal sets, paired with a multi-modal ridge regression model predicting human
              pleasantness, intensity, and inter-individual SD with 90% conformal intervals.
            </p>
          </div>
        </details>

        <details className="disclosure">
          <summary>
            <span className="disclosure-title">4. Individual genetic &amp; demographic modifiers</span>
            <span className="disclosure-meta">
              <span>OR7D4 · OR2J3 · OR10G4 · Age</span>
            </span>
          </summary>
          <div className="disclosure-body small">
            <table className="data">
              <thead>
                <tr>
                  <th>Level</th>
                  <th>Finding</th>
                  <th>Applied as</th>
                  <th>Source</th>
                </tr>
              </thead>
              <tbody>
                {MODIFIERS.map((m) => (
                  <tr key={m.id}>
                    <td>{m.level}</td>
                    <td>
                      {m.finding}
                      <div className="tiny muted">{m.evidence}</div>
                    </td>
                    <td className="tiny">
                      <Prov kind={m.kind} /> {m.comment}
                    </td>
                    <td className="tiny">{m.doi ? <Cite doi={m.doi} /> : "—"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </details>

        <details className="disclosure">
          <summary>
            <span className="disclosure-title">5. Mixtures, epistemic limits &amp; citing</span>
            <span className="disclosure-meta">
              <span>Orthosteric competition · Computational hypotheses · Exports</span>
            </span>
          </summary>
          <div className="disclosure-body small">
            <ul>
              <li>
                <strong>Mixtures:</strong> Competitive orthosteric occupancy{" "}
                <span className="mono">a = Σ(e_i·C_i/K_i)/(1 + Σ(C_j/K_j))</span> (<Cite doi="10.1073/pnas.1813230116" />
                ; <Cite doi="10.7554/elife.34958" />) captures partial-agonist overshadowing and competitive antagonism
                (<Cite doi="10.1126/science.1080376" />). Temporal dry-down trajectories (`0 s → 30 min`) and motif-based
                CN V predictions are explicitly badged as computational hypotheses pending experimental validation.
              </li>
              <li>
                <strong>Limits:</strong> Heterologous cell assays differ from native nasal cilia; untested pairs are
                preserved as <span className="mono">null</span> in CSV/JSON exports rather than zero; static PDB/AlphaFold
                contacts do not model MD conformational free energy.
              </li>
              <li>
                <strong>Citing:</strong> Cite primary measurement DOIs alongside ENodorIM 2.0 (<span className="mono">CITATION.cff</span>{" "}
                &amp; <span className="mono">docs/ENodorIM_2.0_Methods_Paper.md</span>).
              </li>
            </ul>
          </div>
        </details>

        <details className="disclosure">
          <summary>
            <span className="disclosure-title">6. Primary bibliography</span>
            <span className="disclosure-meta">
              <span>{refs.length} verified sources</span>
            </span>
          </summary>
          <div className="disclosure-body">
            <ol className="refs" style={{ margin: 0 }}>
              {refs.map((r) => (
                <li key={r.doi ?? r.id}>
                  {r.authors} ({r.year}). {r.title}. <em>{r.journal}</em>
                  {r.volume ? ` ${r.volume}` : ""}
                  {r.page ? `:${r.page}` : ""}.{" "}
                  {r.doi ? (
                    <a href={`https://doi.org/${r.doi}`} target="_blank" rel="noreferrer">
                      doi:{r.doi}
                    </a>
                  ) : (
                    r.url && (
                      <a href={r.url} target="_blank" rel="noreferrer">
                        {r.url}
                      </a>
                    )
                  )}
                </li>
              ))}
            </ol>
          </div>
        </details>
      </div>
    </div>
  );
}
