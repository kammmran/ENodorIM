# From molecule to smell

Project site - [Link](https://kammmran.github.io/ENodorIM/#/) </br>

An interactive simulator of human olfaction: an odorant reaches the nose, binds odorant receptors, the sensory neurons fire, the olfactory bulb integrates the signal, and the cortex decodes it into a conscious smell.

The centre of the project is the **receptor step**. Which of the ~400 human odorant receptors respond is taken from measured cell-assay data (M2OR); every later stage shows what that activation pattern leads to, and every value on screen is labelled `measured`, `predicted` or `schematic`.

Part of a research project on predicting the fragrance of chemical mixtures. The original brief is in [PROMPT.md](PROMPT.md); the data check and decisions behind the build are in [PLAN.md](PLAN.md).

## Quick start

```bash
npm install          # app dependencies
npm run dev          # http://localhost:5173
```

`npm run dev` copies `data/processed/*.json` and the Mol*/RDKit bundles into `public/` first, so the committed data is enough to run the site. Rebuilding the data needs Python (below).

```bash
npm run build        # type-check + production build into dist/
npm test             # model unit tests (Vitest)
npm run typecheck
```

The build is a static site with a relative base, so `dist/` can be served from any folder or sub-path.

## Getting results out

Every view that computes a receptor pattern offers it as **CSV** or **JSON** (`src/model/export.ts`). Both carry all 432
receptors, the concentration, the InChIKey or mixture composition, the genotype, and the provenance of each value.

Receptors nobody has tested export as an empty cell (CSV) or `null` (JSON) rather than `0`, so "no data" cannot silently
become "no response" in a downstream analysis — the same distinction the interface makes.

**Shareable links** (`src/state/shareLink.ts`) encode the odorant, concentration, genotype or mixture in the URL hash, so an
exact view can be sent to a colleague or cited in a paper:

```
#/simulate?o=androstenone&c=-5.00&g=OR7D4-androstenone:WM/WM
#/mixtures?c=-4.00&m=r-carvone:1&m=guaiacol:1
```

Unknown odorants, out-of-range concentrations and malformed values are ignored rather than throwing, because these links get
retyped and truncated.

## Publishing

The build is a self-contained static site with a relative base, so it can be served from any folder or sub-path — no server,
no database, no API keys.

```bash
npm run build      # → dist/ (about 21 MB; the 3D viewer, chemistry toolkit and
                   #   sketcher are the bulk of it and load only on demand)
```

**GitHub Pages** (free, and the natural home for an academic project). `.github/workflows/deploy.yml` builds and publishes on
every push to `main`; CI needs only Node, because `data/processed/` is committed. After pushing the repo, open
*Settings → Pages* and set the source to **GitHub Actions**. The site then lives at
`https://<user>.github.io/<repo>/`.

Any other static host works too — drop the `dist/` folder on Netlify, Cloudflare Pages or Surge, or run `npx serve dist`
locally. Cloudflare Pages is worth knowing about if traffic ever grows, since its bandwidth is unmetered.

> **Licence note.** The Leffingwell descriptor set is CC BY-NC, so a published copy of this site must stay non-commercial.
> Academic and research use is fine, with the attribution the site already shows. See [data/SOURCES.md](data/SOURCES.md).

## Rebuilding the data

```bash
python3 -m venv .venv
.venv/bin/pip install -r scripts/requirements.txt
.venv/bin/python -m scripts.pipeline.build            # uses cached downloads
.venv/bin/python -m scripts.pipeline.build --refresh  # re-download sources
```

The pipeline downloads into `data/raw/` (git-ignored, cached), writes `data/processed/*.json`, and prints a summary — also saved to `data/processed/summary.txt` — covering pair counts, receptor coverage, every seed odorant with the receptors found, the genotype cases, and the reference list.

Licences and citation terms for every source are in [data/SOURCES.md](data/SOURCES.md).

**One manual step.** The M2OR website (m2or.chemsensim.fr) is behind a browser check that scripts cannot pass, so the pipeline uses the authors' GitHub snapshot (`M2OR_20230428.csv`, Apache-2.0). To use the current database instead, export the Experiments table as CSV from the website in a browser and drop it in `data/raw/m2or/`; the pipeline prefers it automatically and reports any differences in the summary.

## How the data is built

| Step | What happens |
|---|---|
| `sources.py` | Cached downloads: M2OR, HGNC, UniProt, GPCRdb, AlphaFold DB, RCSB PDB, PubChem, Pyrfume (`leffingwell`, `dravnieks_1985`, `keller_2016`, `mainland_2015`, `scott_2014`, `freesolve`, `mayhew_2022`, `abraham_2012`), Crossref |
| `m2or.py` | Human single-compound experiments → one consensus result per receptor–odorant pair, using M2OR's published Pair-table rules. Contradictory pairs are kept as `inconclusive` with the reason instead of being dropped. Flags EC50 values fitted below the range these assays test |
| `pharmacology.py` | Fits continuous Hill cooperativity (`hill_n`), relative efficacy (`efficacy`), and empirical dose–response points from `mainland_2015/DR.tsv` (22,363 raw wells), plus literature-curated human OR pharmacology (`OR1D2 × undecanal` competitive antagonism; `OR6A2` covalent aldehydes) |
| `physicochem.py` | Air–mucus partition coefficients ($\log_{10} K_{\text{am}}$ from `scott_2014` & `freesolve`, with cross-validated RDKit QSPR fallback), vapor pressure & boiling points (`mayhew_2022`), and human gas-phase odor detection thresholds (`abraham_2012`) |
| `receptors.py` | Maps M2OR's several spellings per gene (`hOR10AC`, `OR 10G9`, old symbols) to HGNC symbols via symbol → alias → UniProt → sequence; adds class/family and 13 experimental cryo-EM structures (incl. 2026 `9LE0`–`9LE2`, `9LDW`, `9WPM`) |
| `odorants.py` | 24 test odorants by InChIKey (PubChem), plus odor descriptors from Leffingwell, Dravnieks and Keller & Vosshall — matched on exact stereochemistry |
| `genotypes.py` | Receptor genotype cases, comparing alleles measured in one paper so the genotype effect is not mixed with between-lab differences |
| `structures.py` | Ligand contacts (including covalent Schiff-base linkages) measured from deposited PDB coordinates (`8F76`, `9LE0`), mapped via Needleman–Wunsch alignment to GPCRdb generic residue numbers |
| `references.py` | Citation metadata for every DOI (Crossref, DataCite fallback) |

Output in `data/processed/`: `receptors.json`, `odorants.json`, `pairs.json`, `genotypes.json`, `references.json`, `summary.txt`.

## Project layout

```
scripts/pipeline/   Python data pipeline (pandas, RDKit, gemmi) + the model benchmark
scripts/report/     LaTeX report generated from the benchmark JSON
reports/            the generated one-page report (.tex and .pdf)
data/raw/           downloads (git-ignored)
data/processed/     JSON the site loads (committed)
src/model/          pure TypeScript simulation, no React — unit-tested
src/scenes/         SVG scenes, one per stage
src/ui/             reusable components (barcode, plots, molecules, 3D, controls)
src/screens/        Start, Simulation, Receptor explorer, Odorant explorer, Draw a molecule, Mixtures, How this works
attic/              superseded files kept out of the build (see attic/README.md)
```

`src/model/` never imports from the interface, so the simulation can be tested and reused on its own:

- `sorption.ts` — Stage 0 nasal airflow and air–mucus partitioning ($\log_{10} K_{\text{am}}$, upstream turbinate sorption, human ODT comparison)
- `activation.ts` — generalized Hill–Langmuir activation (`hill_n`, relative `efficacy`, qualitative screening levels, antagonists)
- `transduction.ts` — RK4 biophysical ODE model of one sensory neuron (Gαolf/ACIII, CaMKII & PDE1C cAMP feedback, Ca²⁺–CaM CNG desensitisation, ANO2 Cl⁻ amplification, conductance-based Vm, spikes, step & 2.5 Hz sniff waveforms)
- `bulb.ts` — glomerular layout, short-axon/periglomerular global divisive normalisation, mitral–granule contrast enhancement, and Treves–Rolls sparseness
- `mixture.ts` — Singh–Mainland–Reddy competitive binding with partial-agonist overshadowing and competitive receptor antagonism
- `simulation.ts` — one complete run (including concentration-invariant piriform recurrent coding vs intensity-tracking AON/tubercle)
- `modifiers.ts` — every person-selector multiplier, each with its source and a comment
- `stimulus.ts` — the seam Phase 2 and 3 plug into

## The simulation model

Documented in full on the site's **How this works** page, with sources.

- **Nasal airflow & sorption** (`measured` / `schematic`): partitions inhaled gas-phase ppmv into mucus via $K_{\text{am}} = C_{\text{air}}/C_{\text{mucus}}$ (`scott_2014`, `freesolve`) and models active-sniff rescue of strongly sorbed polar odorants.
- **Receptor activation** (`measured`): `a = e · Cⁿ / (EC50ⁿ + Cⁿ)` where an EC50 was measured (`n` and `e` fitted from `mainland_2015/DR.tsv` when available, otherwise `1`); agonists known only from screening get a fixed qualitative level above the lowest concentration that gave a response. Mark size in the barcode encodes the evidence (dose–response · confirmed screen · single screening hit).
- **Sensory neuron, bulb, cortex** (`schematic`): RK4 biophysical OSN cascade (Dougherty et al. 2005; De Palo et al. 2013; Reisert & Zhao 2011), global divisive glomerular normalisation (Olsen & Wilson 2010; Banerjee et al. 2015), and recurrent piriform concentration-tolerant coding (Bolding & Franks 2018; Zhou et al. 2019).
- **Person selector**: only receptor genotype changes receptor activation, from allele data measured in one paper. Age applies a small documented shift *after* the receptor stage, shown with its source.

## Phases

- **Phase 1**: pick a test odorant, watch the full simulation, inspect each receptor.
- **Phase 2 (built)**: draw or paste any molecule and get a predicted receptor pattern and predicted odor words, with the
  measured molecules behind each prediction shown as evidence. It feeds the same `Stimulus` the measured odorants use, so the
  whole simulation runs on a drawn molecule unchanged, labelled `predicted` throughout.
- **Phase 3 (built)**: mixtures of two or more odorants (including a drawn one), combined into the same `Stimulus`.

### The prediction baseline

Morgan fingerprints (radius 2, 2048 bits, **chirality included** — the measured data show enantiomers activating receptors
differently, so the predictor must not treat them as one molecule) compared by Tanimoto similarity against 654 measured
molecules from M2OR and 3,522 molecules with expert odor labels. A receptor's score is the similarity-weighted share of
similar molecules that respond, among those actually tested on it; untested receptors stay unknown rather than predicted
negative.

Hold-one-out over the reference set (`predict_index.json` carries the numbers, and the pipeline prints them):

| | |
|---|---|
| Top-ranked receptor is a true agonist | ~61% of molecules (n = 138) |
| Precision / recall at score ≥ 0.5 | 0.48 / 0.13 |

Read the ranking, not the absolute set. Recall is low because each reference molecule was tested on only a handful of
receptors while the screens defining "truth" tested hundreds. Python and the browser produce bit-identical fingerprints, so
the index is precomputed and only the query molecule is fingerprinted at run time.

### The learned model

`scripts/pipeline/train_model.py` fits a per-receptor L2 logistic regression on fingerprint bits for the 31 receptors with at
least 8 measured molecules on each side, and cross-validates it against the similarity baseline **on identical folds**:

| | learned | neighbours |
|---|---|---|
| mean ROC-AUC | **0.691** | 0.677 |
| mean average precision | **0.422** | 0.380 |
| better on | 22 of 31 receptors | 9 |

Per-receptor AUC varies enormously (OR5AN1 0.98, several at chance), so every prediction carries its receptor's own AUC and
the simulation uses the learned score only above AUC 0.70. The model exports to a 43 KB matrix and runs in the browser as a
dot product.

### Benchmark: cross-validation and nested cross-validation

The table above answers *how good is this model*. It does not answer *how good is the procedure that chose it* — and once
you tune anything, that is the number that matters, because the same folds that pick a winner cannot also grade it fairly.
`scripts/pipeline/benchmark_models.py` runs nine model families through both schemes on identical folds (5-fold stratified
outer × 3 shuffles, pooled out-of-fold scoring, 3-fold inner search, bit filtering refitted per fold):

| model family | grid | flat CV | nested CV | optimism | Δ vs shipped | p (Holm) |
|---|---|---|---|---|---|---|
| logistic C=0.1 (**shipped**, untuned) | 1 | 0.686 | **0.686** | — | — | — |
| random forest | 4 | 0.707 | 0.686 | +0.022 | 0.000 | 0.78 |
| extra trees | 4 | 0.710 | 0.683 | +0.027 | −0.003 | 0.78 |
| logistic regression (L2) | 6 | 0.707 | 0.677 | +0.030 | −0.009 | 0.26 |
| Bernoulli naive Bayes | 3 | 0.701 | 0.676 | +0.025 | −0.010 | 0.52 |
| Tanimoto neighbours | 3 | 0.703 | 0.674 | +0.029 | −0.012 | 0.52 |
| linear SVM | 4 | 0.712 | 0.671 | +0.040 | −0.015 | 0.08 |
| RBF SVM | 9 | 0.726 | 0.668 | +0.058 | −0.018 | 0.08 |
| logistic regression (L1) | 5 | 0.709 | 0.657 | +0.051 | −0.029 | 0.20 |

Three results, and they all point the same way:

- **Nothing beats the untuned shipped configuration.** It is the highest nested-CV score of the nine, tied by the random
  forest. After Holm correction over the eight comparisons no family differs from it significantly; the three that reach an
  uncorrected *p* < 0.05 are all *worse*.
- **Tuning is worth +0.035 AUC of nothing.** That is the mean flat-minus-nested gap — score that evaporates once the
  hyperparameter search is paid for honestly. It is larger than the entire spread between the nine families, so a tuned
  model reported by flat CV would look like an improvement while being none. The gap scales with grid size: +0.058 for the
  nine-point RBF SVM grid, +0.000 for the model that searches nothing.
- **Fold noise is the same size as the differences.** Re-running the identical evaluation with a different shuffle moves a
  single receptor's AUC by ±0.021.

So the data is the limit, not the algorithm, and the comparison is published rather than hidden. The next gain has to come
from more measured pairs, or from sharing one representation across receptors — not from a wider search.

```bash
npm run benchmark   # ≈24 min → data/processed/model_benchmark.json (site page #/benchmark)
npm run report      # → reports/benchmark_report.pdf (one-page summary)
```

The benchmark page on the site renders this table, the flat-versus-nested figure and every receptor's own numbers;
`scripts/report/benchmark_report.py` generates the LaTeX one-pager from the same JSON, so neither can drift from the run.

### Mixtures

Agonists and competitive antagonists compete for the orthosteric binding site per receptor (Singh et al. 2019; Reddy et al. 2018):

```
a = Σ(eᵢ·Cᵢ/Kᵢ) / (1 + Σ(Cⱼ/Kⱼ))     with Cᵢ = fᵢ·C
  = e_mix · C / (EC50_mix + C),  EC50_mix = 1 / Σ(fⱼ/Kⱼ),  e_mix = Σ(eᵢ·fᵢ/Kᵢ) / Σ(fⱼ/Kⱼ)
```

So a mixture collapses to an effective potency `EC50_mix` and effective maximal efficacy `e_mix` per receptor, becoming a single `Stimulus` the whole simulation runs unchanged. Competitive antagonists (`eᵢ = 0`, such as undecanal blocking bourgeonal at `OR1D2`) and partial agonists (`0 < eᵢ < 1`) lower `e_mix` and genuinely suppress receptor activation; unmeasured antagonism and central configural synthesis remain stated limits.

## Limits the site states openly

Receptor data come from cell-based assays and show which receptors *can* respond, not what happens in a living nose. Most human receptors have no known ligand — "not tested" and "does not respond" are shown as different states. Assay concentrations are not nasal concentrations. Transduction timings are mostly rodent. The glomerular map and brain activity levels are schematic.

## Data on Hugging Face

The raw data folder (`data/raw`) is not stored in git. It was pushed to the private Hugging Face dataset [narmak28/enodorim-data](https://huggingface.co/datasets/narmak28/enodorim-data) on 2026-11-08. To restore it, run this from the project root:

```
hf download narmak28/enodorim-data --repo-type dataset --local-dir .
```
