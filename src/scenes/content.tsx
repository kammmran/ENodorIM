import type { ReactNode } from "react";
import { Cite } from "../ui/Refs";
import type { StageId } from "../model/timeline";

// Plain-language caption, time scale and details for each stage. Every
// number here has a source; model choices are labelled schematic.

export interface StageText {
  caption: ReactNode;
  timescale: ReactNode;
  details: ReactNode;
}

const RZ = "10.1085/jgp.201110645";

export const STAGE_TEXT: Record<StageId, StageText> = {
  sniff: {
    caption: (
      <>
        Inhaled air carries odorant molecules to the <strong>olfactory epithelium</strong> at the roof of the nasal cavity, where they
        dissolve in the mucus.
      </>
    ),
    timescale: (
      <>
        Breathing at rest is 2–3 Hz; sniffing reaches up to 10 Hz (rodents; <Cite doi={RZ} />).
      </>
    ),
    details: (
      <ul>
        <li>
          Air-to-mucus partitioning follows <span className="mono">K_am = C_air / C_mucus = 10^(log K_am)</span> from measured
          nasal mucus / hydration datasets (<Cite doi="10.1523/jneurosci.3736-13.2014" />; <Cite doi="10.1007/s10822-014-9747-x" />)
          or an RDKit QSPR fallback labelled predicted.
        </li>
        <li>
          Highly mucus-soluble polar odorants (<span className="mono">log K_am ≤ −3.5</span>, e.g. vanillin or short-chain acids)
          partially sorb onto upstream respiratory turbinates at rest, whereas active sniffing (480 mL/s vs 150 mL/s) delivers a
          larger fraction to the dorsal olfactory cleft (<Cite doi="10.1523/jneurosci.3736-13.2014" />).
        </li>
        <li>
          Where available, implied gas-phase concentrations (ppmv) are compared against measured human odor detection thresholds (
          <Cite doi="10.1093/chemse/bjr094" />) and vapor-pressure saturation (<Cite doi="10.1073/pnas.2116576119" />).
        </li>
      </ul>
    ),
  },
  binding: {
    caption: (
      <>
        The odorant binds <strong>odorant receptors</strong> (class A GPCRs) on the cilia of olfactory sensory neurons. Each receptor
        that responds is shown in colour; its strength is the activation <em>a</em> calculated from measured data.
      </>
    ),
    timescale: <>Binding is not resolved in time here (schematic).</>,
    details: (
      <ul>
        <li>
          One odorant activates several receptors, and one receptor responds to several odorants: the smell is encoded by the
          pattern across receptors — the barcode on the right.
        </li>
        <li>
          Humans have about 400 intact odorant receptors (<Cite doi="10.1038/nn.3598" />); HGNC lists 417 protein-coding OR genes (
          <Cite doi="10.1093/nar/gkac888" />).
        </li>
        <li>
          In mice, each sensory neuron expresses one receptor type (<Cite doi="10.1371/journal.pone.0002640" />, summarising rodent
          work), and one allele of it (<Cite doi="10.1016/s0092-8674(94)90562-2" />).
        </li>
        <li>
          Activation: <span className="mono">a = C / (EC50 + C)</span> when an EC50 was measured (Hill coefficient 1). Agonists known
          only from screening get a fixed qualitative level above the lowest concentration that gave a response.
        </li>
        <li>
          Data are from cell-based assays (HEK293T, Hana3A and others, with luciferase, cAMP or Ca²⁺ read-outs). They show which
          receptors <em>can</em> respond, not exactly what happens in a living nose.
        </li>
      </ul>
    ),
  },
  transduction: {
    caption: (
      <>
        The active receptor switches on <strong>Gαolf</strong>, which activates <strong>adenylyl cyclase III</strong>. Rising cAMP
        opens <strong>CNG channels</strong>; Na⁺ and Ca²⁺ flow in. Ca²⁺ opens the <strong>ANO2</strong> chloride channel, and Cl⁻
        leaving the cell amplifies the depolarisation.
      </>
    ),
    timescale: (
      <>
        Response delays can be as short as ~30 ms (isolated mouse neurons; <Cite doi={RZ} />).
      </>
    ),
    details: (
      <ul>
        <li>
          The Cl⁻ current carries up to ~90% of the odorant-induced receptor current (<Cite doi={RZ} />).
        </li>
        <li>
          The olfactory CNG channel is formed by CNGA2 with the auxiliary subunits CNGB1b and CNGA4; the Ca²⁺-activated Cl⁻ channel
          is anoctamin 2 (ANO2, TMEM16B) (<Cite doi={RZ} />).
        </li>
        <li>
          The plots on the right come from a 7-state biophysical ODE model integrated by 4th-order Runge–Kutta (<Cite doi="10.1073/pnas.0504099102" />;{" "}
          <Cite doi="10.1038/srep01251" />; <Cite doi={RZ} />), including Ca²⁺–CaM stimulation of PDE1C, CaMKII feedback on ACIII,
          and conductance-based membrane potential (−65 mV to −5 mV).
        </li>
      </ul>
    ),
  },
  firing: {
    caption: (
      <>
        Depolarisation triggers <strong>action potentials</strong> that run along the axon to the olfactory bulb. When the odorant is
        gone, <strong>PDE1C</strong> breaks down cAMP and <strong>NCKX4</strong> removes Ca²⁺. Ca²⁺–calmodulin lowers the CNG
        channel's sensitivity to cAMP, which also makes the response adapt during a long stimulus.
      </>
    ),
    timescale: (
      <>
        Firing reaches ~200 Hz at saturating concentrations (isolated mouse neurons; <Cite doi={RZ} />).
      </>
    ),
    details: (
      <ul>
        <li>Higher concentrations give shorter delays and higher firing rates; neurons saturate within about 2 log units above threshold.</li>
        <li>Without NCKX4, response termination is prolonged by up to several seconds (mouse).</li>
        <li>
          The raster shows one model neuron per responding receptor type, each with its own receptor-intrinsic onset latency,
          phasic/tonic adaptation profile, constitutive GPCR basal activity, and stochastic refractory-renewal spike timing (schematic;{" "}
          <Cite doi="10.1152/jn.00910.2012" />; <Cite doi="10.1085/jgp.201010528" />; <Cite doi="10.1523/jneurosci.3100-05.2006" />;{" "}
          <Cite doi="10.1113/jphysiol.2010.203687" />).
        </li>
      </ul>
    ),
  },
  bulb: {
    caption: (
      <>
        Axons of neurons with the same receptor converge on <strong>glomeruli</strong> in the olfactory bulb. Mitral and tufted cells
        carry the signal on, and inhibitory interneurons sharpen the pattern (<strong>lateral inhibition</strong>).
      </>
    ),
    timescale: (
      <>
        In humans, olfactory-bulb activity reflects odor valence from about 250 ms after odor onset (<Cite doi="10.1073/pnas.2101209118" />).
      </>
    ),
    details: (
      <ul>
        <li>
          Humans have more than 5,500 glomeruli per bulb, roughly 16 per receptor type (<Cite doi="10.1371/journal.pone.0002640" />). One
          glomerulus per receptor type is drawn.
        </li>
        <li>Which glomerulus belongs to which human receptor is not known, so the layout is schematic.</li>
        <li>
          Interglomerular processing combines short-axon/periglomerular global divisive normalisation (<Cite doi="10.1016/j.neuron.2010.04.009" />;{" "}
          <Cite doi="10.1016/j.neuron.2015.06.019" />) with mitral–granule contrast enhancement, raising Treves–Rolls population
          sparseness without erasing broadly tuned odorants.
        </li>
      </ul>
    ),
  },
  cortex: {
    caption: (
      <>
        The bulb projects <strong>directly</strong> to primary olfactory cortex — the anterior olfactory nucleus, olfactory tubercle,
        frontal and temporal piriform cortex, and parts of the amygdala and entorhinal cortex — with no thalamic relay first.
      </>
    ),
    timescale: <>Region timing is schematic.</>,
    details: (
      <ul>
        <li>
          Definition of human primary olfactory cortex and its direct input from the bulb: <Cite doi="10.7554/elife.47177" />. Unlike other
          senses, olfaction has no pre-cortical thalamic relay.
        </li>
        <li>
          Piriform cortex recurrent feedback inhibition truncates late spike recruitment to yield a more concentration-invariant
          identity signal (<Cite doi="10.1126/science.aat6904" />), whereas anterior olfactory nucleus and olfactory tubercle track
          bulbar intensity more monotonically (schematic).
        </li>
        <li>
          Older age lowers the brightness of the primary olfactory cortex, insula and hippocampus; the direction comes from
          fMRI (<Cite doi="10.18632/oncotarget.16977" />), the size is illustrative.
        </li>
      </ul>
    ),
  },
  perception: {
    caption: (
      <>
        Primary olfactory cortex connects with networks that include the <strong>orbitofrontal cortex</strong>, <strong>insula</strong>,{" "}
        <strong>hippocampus</strong> and <strong>amygdala</strong>. The words on the right are what people reported in perception studies;
        they are not computed from the simulation.
      </>
    ),
    timescale: (
      <>
        For unpleasant odors, a motor-cortex response appears 300–400 ms after odor onset, linked to early bulb activity, before a fast
        avoidance movement (<Cite doi="10.1073/pnas.2101209118" />).
      </>
    ),
    details: (
      <ul>
        <li>
          Functional connectivity of primary olfactory subregions with orbitofrontal cortex, insula, hippocampus and amygdala:{" "}
          <Cite doi="10.7554/elife.47177" />.
        </li>
        <li>Region brightness is schematic. Detection and appraisal bars are schematic model outputs; their person-related shifts are illustrative.</li>
      </ul>
    ),
  },
};
