import { useEffect, useState } from "react";
import { useData } from "../data/load";
import { CENSORED_LEVEL, QUALITATIVE_LEVEL } from "../model/activation";
import { RELIABLE_AUC } from "../model/learned";
import { MODIFIERS } from "../model/modifiers";
import { MIN_SUPPORT, SCORE_THRESHOLD } from "../model/predict";
import { CORTEX_HALF, DETECTION_THRESHOLD } from "../model/simulation";
import { PARAMS } from "../model/transduction";
import { Cite, Prov } from "../ui/Refs";

const pct = (x: number) => `${Math.round(x * 100)}%`;

// The contents of this page, declared rather than scraped from the DOM, so the
// order and wording of the rail are reviewable next to the prose they point at.
const SECTIONS: { id: string; title: string; subs?: { id: string; title: string }[] }[] = [
  { id: "top", title: "Overview" },
  { id: "data", title: "Where the data comes from" },
  {
    id: "simulation",
    title: "The simulation",
    subs: [
      { id: "sorption", title: "Nasal airflow & sorption" },
      { id: "activation", title: "Receptor activation" },
      { id: "neuron", title: "Sensory neuron" },
      { id: "bulb", title: "Olfactory bulb" },
      { id: "cortex", title: "Cortex and perception" },
    ],
  },
  { id: "who", title: "Who is smelling" },
  {
    id: "prediction",
    title: "Predicting an unmeasured molecule",
    subs: [
      { id: "neighbours", title: "Nearest neighbours" },
      { id: "learned", title: "A learned model" },
    ],
  },
  { id: "mixtures", title: "Mixtures" },
  { id: "limits", title: "Limits" },
  { id: "citing", title: "Citing this and the data" },
  { id: "exports", title: "Taking results away" },
  { id: "references", title: "References" },
];

const ALL_IDS = SECTIONS.flatMap((s) => [s.id, ...(s.subs ?? []).map((x) => x.id)]);

/**
 * Which heading the reader is in: the last one whose top has passed the header.
 * Read on scroll rather than with an IntersectionObserver, because a long
 * section can leave no heading on screen at all, and then nothing would be
 * marked.
 */
function useActiveHeading(ids: string[]): string {
  const [active, setActive] = useState(ids[0]);
  useEffect(() => {
    let frame = 0;
    const measure = () => {
      frame = 0;
      let current = ids[0];
      for (const id of ids) {
        const el = document.getElementById(id);
        if (el && el.getBoundingClientRect().top <= 96) current = id;
      }
      setActive(current);
    };
    const onScroll = () => {
      if (!frame) frame = requestAnimationFrame(measure);
    };
    measure();
    window.addEventListener("scroll", onScroll, { passive: true });
    window.addEventListener("resize", onScroll);
    return () => {
      if (frame) cancelAnimationFrame(frame);
      window.removeEventListener("scroll", onScroll);
      window.removeEventListener("resize", onScroll);
    };
  }, [ids]);
  return active;
}

function Contents() {
  const active = useActiveHeading(ALL_IDS);
  return (
    <nav className="toc" aria-label="Contents">
      <span className="eyebrow">Contents</span>
      <ol>
        {SECTIONS.map((s) => (
          <li key={s.id}>
            <a href={`#${s.id}`} aria-current={active === s.id ? "true" : undefined}>
              {s.title}
            </a>
            {s.subs && (
              <ol>
                {s.subs.map((sub) => (
                  <li className="sub" key={sub.id}>
                    <a href={`#${sub.id}`} aria-current={active === sub.id ? "true" : undefined}>
                      {sub.title}
                    </a>
                  </li>
                ))}
              </ol>
            )}
          </li>
        ))}
      </ol>
    </nav>
  );
}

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
    <div className="doc-layout">
      <Contents />
      <div className="prose">
        <h1 id="top">How this works</h1>
        <p>
          The simulation follows an odorant through three stages — olfactory GPCRs as the initiating event, neuronal
          integration, and decoding into conscious perception. Only the receptor step is driven by measured receptor data;
          every later stage shows what that pattern leads to. Every value on the site is labelled{" "}
          <Prov kind="measured" />, <Prov kind="predicted" /> or <Prov kind="schematic" />, and nothing is shown without a
          source.
        </p>

        <h2 id="data">Where the data comes from</h2>
        <ul>
          <li>
            <strong>Receptor–odorant pairs</strong> come from M2OR (<Cite doi="10.1093/nar/gkad886" />), file{" "}
            <span className="mono">{data.meta.m2or_file}</span> (Apache-2.0), filtered to <em>Homo sapiens</em> and single
            compounds. Many experiments are combined into one result per pair using M2OR's published rules: dose–response
            beats screening, and contradictory results leave a pair <em>inconclusive</em> — shown as “results disagree”
            rather than quietly dropped.
          </li>
          <li>
            <strong>Receptors:</strong> {data.receptors.length} names, of which {coding} are protein-coding OR genes in HGNC
            (<Cite doi="10.1093/nar/gkac888" />). {tested} have been tested with at least one molecule and {withAgonist} have
            at least one known agonist. M2OR spells the same gene several ways, so every name is mapped to an HGNC symbol by
            symbol, alias, UniProt accession, then sequence. Natural haplotypes (OR7D4 WM and the like) are kept as separate
            alleles rather than merged into the gene.
          </li>
          <li>
            <strong>Structures:</strong> 13 experimental cryo-EM structures from RCSB PDB — including bundled{" "}
            <span className="mono">8F76</span> for native human OR51E2 (<Cite doi="10.1038/s41586-023-05798-y" />) and{" "}
            <span className="mono">9LE0</span> for pocket-matched human OR6A2 bound to octanal via a reversible covalent Schiff
            base at Lys157<sup>4.60</sup> with mini-Gαolf (<Cite doi="10.1016/j.cell.2025.12.017" />), plus OR52cs (
            <Cite doi="10.1038/s41467-023-43983-9" />), consOR1/2/4/51 (<Cite doi="10.1038/s41586-024-08126-0" />) and ConsOR5 (
            <Cite doi="10.1016/j.cell.2025.12.018" />) — otherwise AlphaFold DB models clearly labelled predicted (
            <Cite doi="10.1093/nar/gkad1011" />). Binding-pocket contacts are measured directly from the deposited mmCIF
            coordinates; generic residue numbers come from GPCRdb (<Cite doi="10.1093/nar/gkae1065" />).
          </li>
          <li>
            <strong>Physicochemical transport &amp; human thresholds:</strong> nasal air–mucus partition coefficients (
            <Cite doi="10.1523/jneurosci.3736-13.2014" />), experimental hydration free energies (<Cite doi="10.1007/s10822-014-9747-x" />),
            vapor pressures and boiling points (<Cite doi="10.1073/pnas.2116576119" />), and human gas-phase odor detection
            thresholds (<Cite doi="10.1093/chemse/bjr094" />).
          </li>
          <li>
            <strong>Percepts:</strong> Leffingwell expert labels (CC BY-NC), Dravnieks' atlas (1985) and Keller &amp;
            Vosshall 2016 panel ratings (<Cite doi="10.1186/s12868-016-0287-2" />), matched by exact InChIKey — a different
            stereoisomer is never substituted, because enantiomers can smell different. The Good Scents Company data were not
            used, having no licence.
          </li>
        </ul>

        <h2 id="simulation">The simulation</h2>

        <h3 id="sorption">
          Nasal airflow, OBP2A solubilisation &amp; mucosal clearance <Prov kind="measured" /> <Prov kind="schematic" />
        </h3>
        <p>
          Inhaled volatile molecules partition from air into olfactory cleft mucus according to{" "}
          <span className="mono">K_am = C_air / C_mucus = 10^(log K_am)</span> (<Cite doi="10.1523/jneurosci.3736-13.2014" />). Unlike
          pure water (<Cite doi="10.1007/s10822-014-9747-x" />), human olfactory mucus contains mucin glycoproteins, lipids, and
          lipocalin <strong>OBP2A</strong> (<Cite doi="10.1021/bi015916c" />; <Cite doi="10.1038/s41598-018-35102-2" />;{" "}
          <Cite doi="10.1038/s41598-023-27937-1" />), concentrating hydrophobic musks, terpenes, and steroids according to a
          calibrated two-phase relation (<span className="mono">R² = 0.935</span> across molecules measured in both mucus and water)
          so micromolar mucosal concentrations are achieved well below gas-phase vapor saturation (<Cite doi="10.1073/pnas.2116576119" />
          ). Reactive aldehydes, esters, and phenols also undergo partial first-pass clearance by mucosal odorant-metabolising enzymes
          (ALDH, CES, UGT2A1, CYP; <Cite doi="10.1371/journal.pone.0249029" />; <Cite doi="10.1038/s41598-017-10862-5" />), while
          vigorous sniffing (480 mL/s vs 150 mL/s) reduces upstream turbinate sorption loss.
        </p>

        <h3 id="activation">
          Receptor activation &amp; in-vivo ciliary sensitivity <Prov kind="measured" /> <Prov kind="schematic" />
        </h3>
        <p>
          With a measured EC50: <span className="mono">a = e · Cⁿ / (EC50ⁿ + Cⁿ)</span>, using <span className="mono">n = 1</span>{" "}
          and <span className="mono">e = 1</span> unless continuous multi-point dose–response curves in{" "}
          <span className="mono">mainland_2015/DR.tsv</span> (<Cite doi="10.1038/sdata.2015.2" />) provide a fitted Hill slope{" "}
          <span className="mono">n</span> and relative maximal efficacy <span className="mono">e ∈ (0, 1]</span>. Because native OSN
          cilia and glomerular convergence (~5,000–10,000 OSNs/OR) are ~10–30× more sensitive than open-plate heterologous Hana3A/HEK293T
          assays (<Cite doi="10.1016/j.neuron.2006.10.019" />; <Cite doi="10.7554/elife.80470" />), users can toggle between{" "}
          <strong>In-vivo cilia (15× gain, smooth screening curves)</strong> and <strong>Raw cell assay</strong> ({QUALITATIVE_LEVEL}{" "}
          step at screening threshold; {CENSORED_LEVEL} for censored EC50s), and optionally overlay out-of-sample{" "}
          <Prov kind="predicted" /> ML imputations strictly on untested receptors. Competitive antagonists (undecanal at OR1D2;{" "}
          <Cite doi="10.1126/science.1080376" />) give zero response alone and carry their IC50 into mixture competition.
        </p>

        <h3 id="neuron">
          Sensory neuron <Prov kind="schematic" />
        </h3>
        <p>
          A coupled biophysical ODE cascade integrated by 4th-order Runge–Kutta (RK4): receptor drive (sustained step or 2.5 Hz
          respiratory sniff pulses) → Gαolf and adenylyl cyclase III (τ = {PARAMS.tauG} ms) → intraciliary cAMP (ACIII synthesis
          attenuated by slow CaMKII feedback, τ = {PARAMS.tauCaMK} ms; breakdown by Ca²⁺–calmodulin-stimulated PDE1C) → CNG channel
          opening (Hill {PARAMS.h}, desensitised by Ca²⁺–calmodulin, τ = {PARAMS.tauCaM} ms) → intraciliary Ca²⁺ (NCKX4 extrusion,
          τ = {PARAMS.tauCa} ms) → ANO2 chloride efflux carrying up to {Math.round((PARAMS.gCl / (PARAMS.gCl + 1)) * 100)}% of the
          transduction current → conductance-based membrane potential ({PARAMS.vRestMv} mV to {PARAMS.vRevMv} mV) with somatic
          spike-frequency adaptation and a {PARAMS.refractoryMs} ms refractory bound (≤ {PARAMS.fMax} Hz). Across receptor types,
          individual OSNs differ in OR-driven constitutive basal activity (<Cite doi="10.1085/jgp.201010528" />;{" "}
          <Cite doi="10.1152/jn.00910.2012" />), glomerular onset latency (<Cite doi="10.1523/jneurosci.3100-05.2006" />), phasic vs tonic
          adaptation (<Cite doi="10.1113/jphysiol.2010.203687" />), and Erlang-3 refractory-renewal inter-spike variability, while
          glomerular convergence averages over the OSN pool. Formulations follow <Cite doi="10.1073/pnas.0504099102" />,{" "}
          <Cite doi="10.1038/srep01251" /> and <Cite doi="10.1085/jgp.201110645" />.
        </p>

        <h3 id="bulb">
          Olfactory bulb <Prov kind="schematic" />
        </h3>
        <p>
          One glomerulus per receptor type receives that neuron type's mean firing rate. Processing proceeds in two stages:
          layout-independent global divisive normalisation across the glomerular pool via short-axon and periglomerular
          interneurons (<Cite doi="10.1016/j.neuron.2010.04.009" />; <Cite doi="10.1016/j.neuron.2015.06.019" />), followed by
          mitral–granule contrast enhancement that increases Treves–Rolls population sparseness without erasing broadly tuned
          odorants. Humans have more than 5,500 glomeruli per bulb, roughly 16 per receptor type (
          <Cite doi="10.1371/journal.pone.0002640" />); the spatial layout is schematic.
        </p>

        <h3 id="cortex">
          Cortex and perception <Prov kind="schematic" />
        </h3>
        <p>
          Anterior olfactory nucleus and olfactory tubercle track total bulbar output (half-saturation {CORTEX_HALF}), whereas
          piriform cortex applies recurrent global feedback inhibition that truncates late glomerular recruitment to yield a more
          concentration-invariant sparse identity code (<Cite doi="10.1126/science.aat6904" />; pathway connectivity from{" "}
          <Cite doi="10.7554/elife.47177" />). Detection compares total neuron drive against a threshold of {DETECTION_THRESHOLD}.
          The words shown as the percept always come from human perception datasets and are never computed from the animation.
        </p>

        <h2 id="who">Who is smelling</h2>
        <p>
          Every multiplier lives in one file, <span className="mono">src/model/modifiers.ts</span>, each with its source and a
          comment explaining the value. Only receptor genotype changes receptor activation, and it does so using allele data
          measured within a single paper, so a genotype effect is never confounded with differences between laboratories.
          Age applies one small, clearly illustrative shift <em>after</em> the receptor stage, to regions named in the study
          it comes from. The receptor step itself is identical for everyone with the same genotype.
        </p>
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

        <h2 id="prediction">
          Predicting a molecule nobody has measured <Prov kind="predicted" />
        </h2>
        <p>
          The <a href="#/draw">Draw a molecule</a> screen predicts receptors and odor words for a structure with no
          measurements. The molecule is fingerprinted in the browser — Morgan, radius {nn.fingerprint.radius},{" "}
          {nn.fingerprint.n_bits} bits, <strong>chirality included</strong>, because the measured data show enantiomers
          activating receptors differently and a predictor that treated (R)- and (S)-carvone as one molecule would contradict
          the site's own pairs. Python and the browser produce bit-identical fingerprints, so the reference set is
          precomputed and only the query molecule is fingerprinted at run time.
        </p>
        <p>
          Two methods run side by side, and the site shows both rather than presenting one as the answer.
        </p>
        <h3 id="neighbours">Nearest neighbours</h3>
        <p>
          Tanimoto similarity against {nn.reference_molecules} measured molecules from M2OR. A receptor's score is the
          similarity-weighted share of similar molecules that respond, <em>counting only those actually tested on it</em> — so
          a receptor nobody tested stays unknown instead of being predicted negative. A receptor appears only when neighbours
          carrying at least {MIN_SUPPORT.toFixed(1)} summed similarity were tested on it, and is called a responder above a
          score of {SCORE_THRESHOLD}. Odor words come the same way, from {nn.descriptor_molecules} molecules with expert
          labels. Every prediction lists the molecules it came from.
        </p>
        <p>
          Holding out each of the {nn.molecules_scored} reference molecules with enough ground truth and scoring only the
          receptors it was really tested on: the top-ranked receptor is a true agonist for{" "}
          <strong>{pct(nn.top1_accuracy)}</strong> of molecules (n = {nn.top1_n}), with precision {nn.precision.toFixed(2)}{" "}
          and recall {nn.recall.toFixed(2)}.
        </p>
        <h3 id="learned">A learned model</h3>
        <p>
          A per-receptor L2 logistic regression on fingerprint bits, trained for the {model.trained} receptors with enough
          measured molecules on both sides. It is cross-validated against the neighbour baseline on{" "}
          <strong>identical folds</strong> ({model.scheme}):
        </p>
        <table className="data">
          <thead>
            <tr>
              <th>Across {model.receptors} receptors</th>
              <th className="num">Learned model</th>
              <th className="num">Nearest neighbours</th>
            </tr>
          </thead>
          <tbody>
            <tr>
              <td>Mean ROC-AUC</td>
              <td className="num">{model.mean_model_auc.toFixed(3)}</td>
              <td className="num">{model.mean_knn_auc.toFixed(3)}</td>
            </tr>
            <tr>
              <td>Mean average precision</td>
              <td className="num">{model.mean_model_ap.toFixed(3)}</td>
              <td className="num">{model.mean_knn_ap.toFixed(3)}</td>
            </tr>
            <tr>
              <td>Better on</td>
              <td className="num">{model.model_better} receptors</td>
              <td className="num">{model.knn_better} receptors</td>
            </tr>
          </tbody>
        </table>
        <p>
          The learned model is only marginally ahead, and the margin should not be over-read. A fuller{" "}
          <a href="#/benchmark">benchmark</a> re-runs nine model families — regularisation grids, random forests, extra
          trees, linear and RBF support vector machines, naive Bayes and the neighbour baseline — under{" "}
          <strong>nested</strong> cross-validation, where the hyperparameter search happens inside the validation rather
          than on the same folds that grade it. None of them reliably beats the fixed configuration shipped here, tuning
          adds about 0.03 AUC of flat-CV score that does not survive nesting, and re-shuffling the folds moves a single
          receptor by about as much. On this dataset the limit is the data, not the algorithm — which is why the comparison
          is published instead of quietly claiming a win.
        </p>
        <p>
          What varies enormously is the <em>receptor</em>. The best model reaches AUC {model.best_auc.toFixed(2)} for{" "}
          <a href={`#/receptors/${model.best_receptor}`} className="mono">
            {model.best_receptor}
          </a>
          , while several sit at chance. A single headline number would hide that, so every prediction carries its own
          receptor's cross-validated AUC, values below {RELIABLE_AUC} are marked unreliable, and the simulation uses the
          learned score only above that line.
        </p>
        <p>
          The planned replacement is a learned model with more capacity — a graph neural network with a protein language
          model for receptors (
          <a href="https://openreview.net/forum?id=q9VherQJd8_" target="_blank" rel="noreferrer">
            Hladiš et al. 2023
          </a>
          ) and OpenPOM for odor descriptors — behind the same interface. On the evidence above, more data would help it more
          than a better architecture will.
        </p>

        <h2 id="mixtures">
          Mixtures <Prov kind="schematic" />
        </h2>
        <p>
          On the <a href="#/mixtures">mixtures</a> screen, agonists and competitive antagonists compete for the orthosteric pocket
          of each receptor (<Cite doi="10.1073/pnas.1813230116" />; <Cite doi="10.7554/elife.34958" />). For ligands at
          concentrations C<sub>i</sub> = f<sub>i</sub>·C with binding potencies K<sub>i</sub> (EC50 or antagonist IC50) and
          intrinsic efficacies e<sub>i</sub> ∈ [0, 1], activation is Σ(e<sub>i</sub>·C<sub>i</sub>/K<sub>i</sub>) / (1 + Σ(C
          <sub>j</sub>/K<sub>j</sub>)), which collapses to an effective Hill curve with EC50<sub>mix</sub> = 1 / Σ(f<sub>j</sub>/K
          <sub>j</sub>) and maximal efficacy e<sub>mix</sub> = Σ(e<sub>i</sub>·f<sub>i</sub>/K<sub>i</sub>) / Σ(f<sub>j</sub>/K
          <sub>j</sub>).
        </p>
        <p>Three consequences are visible on screen:</p>
        <ul>
          <li>
            At a fixed <em>total</em> concentration an equal-efficacy mixture is never more potent than its best single component,
            because adding a weaker partner dilutes the stronger one.
          </li>
          <li>
            When a competitive antagonist (e<sub>i</sub> = 0, such as undecanal at OR1D2; <Cite doi="10.1126/science.1080376" />) or
            a partial agonist (e<sub>i</sub> &lt; 1) competes with a full agonist, e<sub>mix</sub> drops below 1 and suppresses
            receptor activation even when the agonist's own concentration is held constant.
          </li>
          <li>
            A component's share of a receptor's drive follows its potency and efficacy there, not its share of the mixture.
          </li>
        </ul>

        <h2 id="limits">Limits</h2>
        <ul>
          <li>
            Receptor–odorant data come from cell-based assays (HEK293T, Hana3A and others, with luciferase, cAMP or Ca²⁺
            read-outs). They show which receptors <em>can</em> respond, not what happens in a living nose.
          </li>
          <li>Most human receptors have no known ligand. “Not tested” is not “does not respond”; the site shows them separately.</li>
          <li>Assay concentrations are not concentrations in air or nasal mucus.</li>
          <li>Transduction details and timings are mostly from rodent and amphibian neurons.</li>
          <li>The glomerular map, region activity levels and the person-related shifts after the receptor stage are schematic or illustrative.</li>
          <li>Mainland et al. 2015 EC50 values are whole-log values (±0.5 log), and are flagged wherever shown.</li>
          <li>
            Nine EC50 values for OR51E2 are fitted below 1 nM, under the range those assays test; they are kept but marked,
            because they are extrapolations of a curve fit rather than measured potencies.
          </li>
          <li>
            Predictions are a similarity baseline and a small linear model, useful for ranking and weak at recall. Treat the
            top of a predicted list as a hypothesis worth testing, not a result.
          </li>
          <li>
            The mixture model only ever lets a receptor respond <em>more</em> as components are added. Real mixtures show
            suppression and masking, at the receptor and further along, and can smell of something no component smells of.
            None of that is modelled, and the blended words are a weighted display of the components' own reported words, not
            a prediction of how the mixture is perceived.
          </li>
        </ul>

        <h2 id="citing">Citing this and the data behind it</h2>
        <p>
          The site is a presentation of other people's measurements. If you use a figure or an exported pattern, cite the data
          sources — that is what the work rests on:
        </p>
        <ul>
          <li>
            <strong>Receptor–odorant data:</strong> Lalis, M., Hladiš, M., Abi Khalil, S., Briand, L., Fiorucci, S. &amp;
            Topin, J. M2OR: a database of olfactory receptor–odorant pairs. <em>Nucleic Acids Research</em> (2024).{" "}
            <Cite doi="10.1093/nar/gkad886" />
          </li>
          <li>
            <strong>Odor descriptors &amp; human psychophysics:</strong> merged 6-atlas odor library (Leffingwell PMP 2001,
            GoodScents, Arctander 1960 CC BY-NC 4.0, Flavornet, AromaDB <Cite doi="10.3389/fpls.2018.01081" />, and Sigma F&amp;F
            via Pyrfume), Dravnieks' <em>Atlas of Odor Character Profiles</em> (1985), Keller &amp; Vosshall 2016 (
            <Cite doi="10.1186/s12868-016-0287-2" />), Keller et al. 2012 (<Cite doi="10.1186/1471-2202-13-122" />), Abraham et al.
            2012 human thresholds (<Cite doi="10.1093/chemse/bjr094" />), Wakayama et al. 2019 intensity curves (
            <Cite doi="10.1021/acs.iecr.9b01225" />), and Arshamian et al. 2022 cross-cultural pleasantness (
            <Cite doi="10.1016/j.cub.2022.02.062" />).
          </li>
          <li>
            <strong>Receptor identity and structures:</strong> HGNC (<Cite doi="10.1093/nar/gkac888" />), UniProt (
            <Cite doi="10.1093/nar/gkae1010" />), GPCRdb (<Cite doi="10.1093/nar/gkae1065" />), AlphaFold DB (
            <Cite doi="10.1093/nar/gkad1011" />) and the primary citation of each PDB entry.
          </li>
          <li>
            Whichever genotype, structure or EC50 you quote, the specific paper is linked next to it on the page it appears
            on — cite that, not this site, for the measurement itself.
          </li>
        </ul>
        <p className="small muted">
          For the tool: “From molecule to smell”, an interactive olfactory receptor simulator. Data built {data.meta.built} from M2OR{" "}
          <span className="mono">{data.meta.m2or_file}</span>.
        </p>

        <h2 id="exports">Taking results away</h2>
        <p>
          Every view that computes a receptor pattern offers it as <strong>CSV</strong> or <strong>JSON</strong>. Both carry
          all {data.receptors.length} receptors, the concentration, the InChIKey or mixture composition, and the provenance of
          each value. Receptors nobody has tested export as an empty cell (CSV) or <span className="mono">null</span> (JSON)
          rather than a zero, so “no data” never silently becomes “no response” in a downstream analysis.
        </p>
        <p>
          The <strong>Copy link to this view</strong> button produces a URL that restores the odorant, concentration, genotype
          or mixture, so an exact figure can be shared or cited.
        </p>

        <h2 id="references">References</h2>
        <ol className="refs">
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
              {r.cited_for && <span className="muted"> — {r.cited_for}</span>}
            </li>
          ))}
        </ol>
      </div>
    </div>
  );
}
