# ENodorIM 2.0: Uncertainty-Calibrated Inference, Receptor-to-Perception Explainability, and External Psychophysical Validation Across Human Chemosensation

**Kamran Heydarov**  
Repository: `https://github.com/kammmran/ENodorIM` · Live platform: `https://kammmran.github.io/ENodorIM/` · Version `2.0.0`

---

## Abstract

Predicting how a volatile molecule smells to a human observer requires connecting four distinct evidentiary regimes: physicochemical transport to the nasal mucosa, combinatorial activation and antagonism across ~400 human odorant receptors (ORs; cranial nerve I) alongside somatosensory ion channels (cranial nerve V), human sensory descriptors, and inter-individual genetic and perceptual variability. Existing resources typically isolate receptor deorphanization databases from quantitative structure–odor models and rarely quantify predictive uncertainty under novel chemical scaffolds. Here we present **ENodorIM 2.0**, an open computational chemosensation platform uniting **47,316** human OR assay records (**37,849** consensus pairs; **27,503** reference-allele pairs across **422** tested human ORs in M2OR), **7,135** unique odor-profiled molecules across six sensory atlases, **five** independent human psychophysical cohorts, experimental cryo-EM and AlphaFold2 3D receptor structures, and a seven-stage perireceptor-to-cortical biophysical model. To make odor predictions scientifically defensible, ENodorIM 2.0 introduces isotonic probability calibration (cutting Expected Calibration Error by **50.4%**, from `0.0137` to `0.0068`), exact finite-sample split-conformal prediction sets (**91.2%** empirical coverage on held-out Bemis–Murcko scaffolds at a 90% nominal target; median set size **7.0**, IQR `[5.0, 8.5]` of 30 classes), Tanimoto and volatility applicability-domain (AD) stratification, Benjamini–Hochberg FDR-controlled receptor–descriptor enrichment strictly separating human genetic causation (**7** loci) from observational co-tuning (**174** pairs), and a multi-modal Quantitative Human Perception Engine predicting continuous pleasantness, intensity, and inter-individual standard deviation with 90% split-conformal intervals. Evaluated under strict zero-leakage skeleton-disjoint protocols across untouched external cohorts, the platform achieves AUROC `0.694` (**84.4%** top-3 hit rate, Spearman $\rho = 0.407$, $P = 5.51 \times 10^{-67}$) on the Dravnieks (1985) ASTM human panel ($n = 138$), $\rho = 0.353$ ($P = 1.97 \times 10^{-10}$) on Wakayama et al. (2019) suprathreshold odor intensity ($n = 307$; $\rho = 0.315$, $P = 7.26 \times 10^{-6}$ on $n = 195$ strictly non-overlapping chemical skeletons), pleasantness $\text{MAE} = 9.98 / 100$ on the Keller et al. (2012) 391-subject metropolitan cohort ($n = 55$), and $\rho = 0.770$ ($P = 9.22 \times 10^{-3}$) across nine global populations in Arshamian et al. (2022).

---

## 1. Introduction

Computational olfaction faces three persistent methodological bottlenecks:

1. **Uncalibrated point predictions and optimistic random splits.** Most quantitative structure–odor relationship (QSOR) benchmarks report uncalibrated classifier scores under random cross-validation, where congeneric series (homologous aliphatic esters, substituted phenols, or enantiomeric terpenoids) straddle training and test folds. Under deployment on novel chemical scaffolds, uncalibrated similarity or neural scores fail silently without indicating whether a query lies inside the training domain or exceeds the ~330 Da volatility ceiling of human olfaction (Mayhew et al., 2022).
2. **Disconnected receptor pharmacology and perceptual semantics.** While heterologous cAMP assays have deorphanized **235** human ORs in M2OR (Lalis et al., 2024) and cryo-EM has resolved ligand-bound class I and class II OR structures (Billesbølle et al., 2023; Choi et al., 2023; Reck et al., 2025), structure-to-odor models rarely expose which activated human ORs support a predicted perceptual note—or distinguish Mendelian loss-of-function causal evidence (e.g., `OR7D4` × androstenone, Keller et al., 2007) from correlational scaffold co-tuning.
3. **Conflation of olfactory GPCR signaling with trigeminal chemesthesis and static mixture additivity.** Sensations such as peppermint cooling (`TRPM8`), allyl/aldehyde pungency (`TRPA1`), vanilloid warmth (`TRPV1`), and carboxylic-acid stinging (`ASIC`/`TRPV1`) arise via cranial nerve V rather than olfactory GPCRs (Laska et al., 1997; Peier et al., 2002; Bautista et al., 2006), adapt much more slowly than olfactory sensory neurons (OSNs), and interact with vapor-pressure evaporation and competitive OR antagonism during real-world mixture exposure (Spehr et al., 2003; Singh et al., 2019; Reddy et al., 2018).

ENodorIM 2.0 addresses these gaps within a reproducible Python offline build pipeline (`scripts/pipeline/`) paired with a pure-TypeScript scientific core (`src/model/`) and browser-native WebAssembly cheminformatics (`RDKit.js`). Every datum rendered in the interface or returned by the programmatic research API (`window.ENodorIM`) carries an explicit epistemic provenance tag: **Measured**, **Predicted**, or **Schematic / Computational Hypothesis**.

---

## 2. Data Provenance and Five-Layer Evidence Architecture

ENodorIM 2.0 organizes primary experimental and computational records into a five-layer formal evidence graph (`src/model/evidenceGraph.ts`) while preserving inter-study contradictions rather than collapsing them into silent averages:

| Evidence Layer | Primary Sources & Scale | Key Provenance Invariants |
| :--- | :--- | :--- |
| **1. Receptor Pharmacology** | M2OR v2023-04-28 (**47,316** human single-compound experiments → **37,849** consensus pairs; **27,503** reference-allele pairs: **1,306** agonists, **25,827** tested non-agonists, **370** inconclusive across **422** tested ORs) + Mainland et al. (2015) raw dose–response Hill/efficacy curves (**75** pairs) | Strictly separates *tested non-agonist* from *untested*; preserves `inconclusive` conflicting screens; flags 9 sub-nanomolar extrapolated $\text{EC}_{50}$ fits (`OR51E2`). |
| **2. Structural Biology** | Experimental cryo-EM structures (`PDB 8F76` `OR51E2`–propionate, `8HTI` `OR52cs`, `8UXV`/`8UXY`/`8UY0`/`8UYQ` consensus ORs, `9LE0`–`9LE2` covalent Schiff-base `OR6A2`–octanal, `9WPM` `ConsOR5`) + AlphaFold DB v4 models with Ballesteros–Weinstein pocket contact mapping ($\le 4.0\text{ \AA}$) | Distinguishes experimental cryo-EM coordinates from AlphaFold homology/monomer predictions and highlights pLDDT confidence. |
| **3. Expert Sensory Atlases** | Merged 6-atlas volatile library (**7,135** unique InChIKey-deduplicated molecules across Leffingwell PMP, GoodScents, Arctander 1960, Flavornet GC-O, AromaDB, and Sigma F&F; **654** M2OR receptor-indexed molecules) | Preserves stereochemistry (`includeChirality=True`, 2048-bit radius-2 Morgan fingerprints) so enantiomers such as $(R)$- and $(S)$-carvone never alias. |
| **4. Human Psychophysics & Genetics** | Keller & Vosshall 2016 ($n = 478$ molecules × $55$ panelists), Dravnieks 1985 ($n = 138$ × ~140 panelists), Keller et al. 2012 ($n = 55$ IP stimuli × $391$ panelists), Wakayama et al. 2019 ($n = 307$ $I_{\max}$ curves), Abraham et al. 2012 ($353$ gas-phase thresholds), Arshamian et al. 2022 ($9$ global cultures), plus **7** human OR genetic loci | Never pooled into the 6-atlas `predict_index.json`, enabling strict external human-panel validation. |
| **5. Perireceptor Physics** | Scott et al. 2014 nasal air–mucus $\log K_{\text{air/mucus}}$, FreeSolv $\Delta G_{\text{hyd}}$ two-phase OBP2A/mucus solubilization ($R^2 = 0.935$, $\text{RMSE} = 0.291$ log units; 5-fold QSPR CV $R^2 = 0.761$ on $n = 673$), Mayhew et al. 2022 vapor pressures ($P_{\text{vap}}$) and volatility transport borders | Enforces 25 °C saturated headspace vapor-pressure ceilings and OBP2A lipophilic buffering in nasal sorption calculations. |

---

## 3. Mathematical and Chemosensory Inference Models

### 3.1 Isotonic Probability Calibration and Finite-Sample Split-Conformal Prediction

Let $x \in \{0,1\}^{2048}$ denote the chiral radius-2 Morgan fingerprint of a query molecule and $\mathcal{R}$ the reference pool of molecules labeled across the $L = 30$ most prevalent odor descriptors. Using Tanimoto similarity $s(x, x_j) = \frac{\|x \wedge x_j\|_1}{\|x \vee x_j\|_1}$ over the top $k = 25$ neighbors exceeding $s_{\min} = 0.20$, raw similarity-weighted scores $u_\ell(x) = \sum_{j \in \mathcal{N}_k(x)} w_j Y_{j,\ell}$ are mapped to calibrated probabilities $\hat{p}_\ell(x) = g(u_\ell(x))$ via monotone piecewise-constant isotonic regression fitted strictly on a Bemis–Murcko scaffold-disjoint calibration-fit split.

To provide distribution-free finite-sample validity without distributional assumptions, we partition the 5-fold Bemis–Murcko scaffold split into proper reference folds, an isotonic calibration-fit fold, an exchangeable scaffold-disjoint conformal calibration fold $\mathcal{D}_{\text{cal}}$ ($n_{\text{cal}} = 1{,}301$ labeled molecules), and an untouched test fold. Defining the multi-label nonconformity score for each molecule $i \in \mathcal{D}_{\text{cal}}$ with true descriptor set $Y_i \neq \emptyset$ as:

$$s_i = 1 - \max_{\ell \in Y_i} \hat{p}_\ell(x_i)$$

and taking the exact finite-sample quantile at order statistic $k_{\alpha} = \lceil (n_{\text{cal}} + 1)(1 - \alpha) \rceil$ for $\alpha = 0.10$ ($\hat{q}_{0.90} = 0.9163$, corresponding to inclusion threshold $\hat{p}_\ell(x) \ge 1 - \hat{q}_{0.90} = 0.0837$), the conformal prediction set

$$C_{1-\alpha}(x) = \{ \ell \in \{1,\dots,L\} : \hat{p}_\ell(x) \ge 1 - \hat{q}_{1-\alpha} \}$$

guarantees $\mathbb{P}(Y_{\text{new}} \cap C_{1-\alpha}(X_{\text{new}}) \neq \emptyset) \ge 1 - \alpha$ under scaffold exchangeability (Angelopoulos & Bates, 2023).

### 3.2 Applicability Domain (AD), Volatility Screening, and Confidence Decomposition

Each prediction is paired with a structural and physical applicability-domain audit (`src/model/uncertainty.ts`):
- **Structural AD tiers** are defined from the empirical scaffold-disjoint nearest-neighbor Tanimoto distribution ($s_1$): *In-Domain* ($s_1 \ge 0.56$), *Borderline* ($0.38 \le s_1 < 0.56$), and *Out-of-Domain (OOD)* ($s_1 < 0.38$).
- **Physical volatility screening** flags compounds with molecular weight $> 330\text{ Da}$, topological polar surface area $> 130\text{ \AA}^2$, or Mayhew transport probability $< 0.15$ as likely low-volatility or odorless at 25 °C regardless of local substructure similarity.
- **Confidence decomposition** partitions support across direct sensory/atlas observations, activated associated human ORs, and k-NN chemical similarity.

### 3.3 Receptor-to-Perception Association Statistics and Causal Separation

Across M2OR molecules possessing both functional human OR measurements and curated odor labels, ENodorIM tests $2 \times 2$ contingencies $(a, b; c, d)$ strictly over ligands **experimentally tested** on receptor $r$ (`agonist` vs. `tested non-agonist`, never treating untested pairs as negative). Each pair reports the Haldane–Anscombe corrected odds ratio:

$$\text{OR}_{r,\ell} = \frac{(a + 0.5)(d + 0.5)}{(b + 0.5)(c + 0.5)}, \quad \text{SE}(\ln \text{OR}) = \sqrt{\frac{1}{a+0.5} + \frac{1}{b+0.5} + \frac{1}{c+0.5} + \frac{1}{d+0.5}}$$

exact two-sided Fisher $P$-value, 95% confidence interval, and Benjamini–Hochberg false discovery rate $q$-value across all tested hypotheses. Associations are strictly partitioned into:
1. **`causal_human_genetics` (7 loci)**: Demonstrated in human loss/gain-of-function genetic studies (`OR7D4` × urinous/androstenone, `OR2J3` × green/cis-3-hexenol, `OR10G4` × smoky/guaiacol, `OR5A1` × floral/$\beta$-ionone, `OR6A2` × aldehydic-soapy/octanal, `OR5AN1` × musk/muscone, `OR11H7` × cheesy-sweaty/isovaleric acid).
2. **`correlational_enrichment` (167 additional pairs)**: Observational co-enrichment across tested ligands, which may reflect shared functional-group tuning across co-activated ORs rather than single-receptor perceptual causation.

### 3.4 Multi-Modal Quantitative Human Perception Engine

To predict continuous human hedonic valence (**Pleasantness**, `0–100`), perceived strength (**Intensity**, `0–100`), and **inter-individual perceptual variability** (sample standard deviation $\text{SD}$ across human panelists), we train regularized multi-modal ridge regression models (`RidgeCV`) on the Keller & Vosshall (2016) cohort ($n = 478$ molecules × $55$ panelists at high concentration; intensity scored across all $55$ subjects with non-detected trials assigned `0`, pleasantness scored over detecting subjects with $n_{\text{smelled}} \ge 5$). Each molecule is represented by four complementary, browser-computable modalities:
1. **12 canonical-SMILES physicochemical & volatility basis functions** (heavy-atom count $H$, $H^2$, Gaussian volatility bells centered at $H = 8.5$ and $H = 14.0$, oxygen, carbonyl, hydroxyl/ether, nitrogen, sulfur, aromatic-atom, and double-bond counts, plus Morgan bit density),
2. **31 human OR agonist probability heads** trained independently on M2OR in vitro assays,
3. **30 skeleton-disjoint odor descriptor basis weights**, and
4. **256 informative chiral Morgan-2048 substructure bits**.

Exact finite-sample 90% split-conformal regression intervals $[\max(0, \hat{y} - \hat{q}_{0.90}), \min(100, \hat{y} + \hat{q}_{0.90})]$ are calibrated via absolute residuals $|\hat{y}_i - y_i|$ at rank $\lceil (n_{\text{cal}} + 1) \cdot 0.90 \rceil$ on a Bemis–Murcko scaffold-disjoint calibration fold.

### 3.5 Competitive Receptor Mixtures, CN V Chemesthesis, and Dynamic Temporal Evolution

For an $M$-component mixture at total concentration $C$ with mole fractions $f_i$, dissociation/potency constants $K_i$ ($\text{EC}_{50,i}$ for agonists, $\text{IC}_{50,i}$ for competitive antagonists), and intrinsic efficacies $e_i \in [0, 1]$ ($e_i = 0$ for antagonists), orthosteric competitive occupancy yields (Singh et al., 2019; Reddy et al., 2018):

$$a_r(C) = \frac{\sum_{i=1}^M e_i (f_i C / K_{r,i})}{1 + \sum_{j=1}^M (f_j C / K_{r,j})} = \frac{e_{r,\text{mix}} \, C}{\text{EC}_{50,r,\text{mix}} + C}$$

capturing both sub-additive partial-agonist overshadowing and competitive receptor antagonism (`e_mix < 1`). In ENodorIM 2.0 (`src/model/mixture.ts`), static competitive binding is extended across four canonical temporal epochs (`0 s` initial sniff, `30 s` adapted exposure, `5 min` heart phase, and `30 min` dry-down) by coupling 25 °C vapor-pressure evaporative depletion $E_i(t) = 2^{-t / t_{1/2,\text{evap}}(P_{\text{vap},i})}$, competitive receptor re-equilibration under shifting headspace fractions $f_i(t)$, and differential neural habituation between rapidly adapting CN I OSNs and slowly adapting CN V (`TRPM8`/`TRPA1`/`TRPV1`/`ASIC`) somatosensory channels.

### 3.6 Active Learning for Experimental Assay Prioritization

When a molecule exhibits uncertain odor predictions or sparse M2OR receptor coverage, `recommendExperiments` (`src/model/activeLearning.ts`) ranks candidate `(molecule, human OR)` functional assays by expected uncertainty reduction: combining binary Shannon entropy $H(p) = -p \log_2 p - (1-p)\log_2(1-p)$ near the agonist decision boundary ($p \approx 0.5$) with causal/FDR perceptual linkage weights and applicability-domain novelty bonuses.

---

## 4. Empirical Validation and Benchmark Results

All transformations (feature selection, `TruncatedSVD` shared latent bottlenecks, `RidgeCV` regularization, and `IsotonicRegression` calibrators) were refitted strictly inside outer training folds with zero pre-split data leakage. Every numerical figure below matches `data/processed/scientific_benchmark.json` and `data/processed/inference_artifacts.json` 1:1.

### 4.1 Random vs. Bemis–Murcko Scaffold Generalization and Conformal Set Usefulness

| Evaluation Protocol ($n = 7{,}135$ molecules, 30 odor classes) | Mean AUROC | Mean AUPRC | Macro-F1 | Top-3 Hit Rate |
| :--- | :---: | :---: | :---: | :---: |
| 5-Fold Random Split | `0.806` | `0.349` | `0.382` | `84.5%` |
| **5-Fold Bemis–Murcko Scaffold Split (Leakage-Free)** | **`0.769`** | **`0.294`** | **`0.326`** | **`80.5%`** |
| Scaffold Generalization Penalty ($\Delta$) | `-0.037` | `-0.055` | `-0.056` | `-4.0 pp` |

- **Probability calibration**: Isotonic calibration reduces 10-bin Expected Calibration Error (ECE) by **50.4%** (`0.0137` $\to$ `0.0068`; Brier score `0.0684` $\to$ `0.0682`).
- **Conformal set compactness and coverage**: On the untouched scaffold test fold, 90% split-conformal prediction sets achieve **91.2%** empirical coverage (`0.912` vs. `0.90` target) with **mean set size `6.94`**, **median `7.0`**, **IQR `[5.0, 8.5]`**, **90th percentile `10.0`** (out of 30 candidate descriptors), and **26.5%** of molecules requiring $\le 5$ descriptors.

#### Performance Stratified by Chemical Scaffold Family (Bemis–Murcko OOF)

| Chemical Scaffold Family | Molecules | Unique Scaffolds | Scaffold AUROC | Top-3 Hit Rate | 90% Conformal Coverage | Mean Set Size |
| :--- | :---: | :---: | :---: | :---: | :---: | :---: |
| **Acyclic Aliphatic Chains** | `2,994` | `365` | `0.728` | `86.3%` | `94.2%` | `7.74` |
| **Benzenoid Aromatics** | `1,479` | `85` | `0.680` | `80.5%` | `94.0%` | `5.99` |
| **Alicyclic & Terpenoid Rings** | `1,274` | `254` | `0.681` | `77.4%` | `89.9%` | `5.75` |
| **Heterocycles & Lactones** | `1,388` | `392` | `0.735` | `70.6%` | `85.7%` | `5.91` |

Stratification across structural regimes confirms why subgroup reporting is essential: heterocycles and lactones span the highest scaffold diversity (**392** unique Murcko frameworks across `1,388` molecules) and consequently exhibit mild under-coverage (`85.7%`) relative to acyclic chains (`94.2%`) and benzenoids (`94.0%`). Similarly, stratifying by structural applicability domain shows monotonic degradation from *In-Domain* ($n = 3{,}033$, mean max Tanimoto `0.775`, top-3 hit rate `88.3%`, conformal coverage `96.1%`) to *Borderline* ($n = 2{,}540$, Tanimoto `0.478`, hit rate `76.4%`, coverage `88.4%`) and *Out-of-Domain* ($n = 885$, Tanimoto `0.330`, hit rate `65.3%`, coverage `79.6%`), validating the OOD warning badge shown in the UI.

### 4.2 Receptor Agonist Prediction, Genotypes, and Mixture Antagonism

Across **654** M2OR ligands and **31** human ORs with $\ge 8$ positives and $\ge 8$ negatives under 5-fold Bemis–Murcko scaffold splitting:
- **Single-task L2 logistic regression** achieves mean scaffold AUROC `0.634 ± 0.147` (random-split AUROC `0.664 ± 0.155`, nested-CV 9-family benchmark AUROC `0.688`), significantly outperforming Tanimoto Morgan $k$-NN (`0.578 ± 0.155`, paired two-sided Wilcoxon $W = 74.0$, $P = 3.45 \times 10^{-4}$) and matching or exceeding shared-bottleneck SVD-48 multi-task heads (`0.599 ± 0.161`, $W = 138.0$, $P = 0.0311$).
- **Human OR genetic variation**: Across **8** functionally characterized human haplotypes at **3** polymorphic OR loci (`OR7D4`, `OR2J3`, `OR10G4`), simulated receptor sensitivity correlates with observed potency/perceptual rank at Spearman $\rho = 0.795$ (two-sided $P = 0.0183$, `8 / 8` directional concordance).
- **Competitive mixture antagonism**: On the Spehr et al. (2003) `OR1D2` bourgeonal + undecanal inhibition curve, competitive orthosteric binding achieves $\text{RMSE} = 0.012$ vs. `0.598` for an additive null model (**98.0%** error reduction).

### 4.3 Quantitative Human Perception Engine (5-Fold Bemis–Murcko Scaffold CV)

Evaluated on Keller & Vosshall (2016) ($n = 478$ molecules × $55$ subjects) under strict Bemis–Murcko scaffold `GroupKFold`:

| Psychophysical Target (`0–100` scale) | Pearson $r$ | Spearman $\rho$ | Two-Sided $P$ | MAE | RMSE | 90% Interval $\pm\hat{q}$ | Held-Out 90% Coverage |
| :--- | :---: | :---: | :---: | :---: | :---: | :---: | :---: |
| **Pleasantness (Mean Valence)** | `0.527` | `0.501` | `8.99e-32` | `9.81` | `12.08` | `±20.45` | **`90.3%`** |
| **Pleasantness Inter-Individual SD** | `0.146` | `0.168` | `2.31e-04` | `2.49` | `3.21` | `±5.61` | **`90.3%`** |
| **Intensity (Perceived Strength)** | `0.423` | `0.420` | `7.88e-22` | `15.80` | `19.55` | `±37.03` | **`95.7%`** |
| **Intensity Inter-Individual SD** | `0.138` | `0.141` | `1.98e-03` | `4.81` | `5.86` | `±10.12` | **`95.7%`** |

### 4.4 Independent External Validation Across Five Human Psychophysical Cohorts

To test out-of-cohort generalization without molecular memorization, every lookup and regression model strictly masked any training or reference molecule sharing a **14-character InChIKey connectivity skeleton** with the external test molecule (eliminating both exact matches and stereoisomers):

#### A. External Human-Panel Odor Descriptor Validation

| Untouched Human Panel | Molecules | Shared Dimensions | Skeleton-Disjoint AUROC | Top-3 Hit Rate | Continuous Spearman $\rho$ | Two-Sided $P$ |
| :--- | :---: | :---: | :---: | :---: | :---: | :---: |
| **Dravnieks (1985) ASTM Panel (~140 panelists)** | `138` | `12` | `0.694` | `84.4%` | `0.407` | `5.51e-67` |
| **Keller & Vosshall (2016) Rockefeller Panel (55 subjects)** | `478` | `6` | `0.639` | `87.8%` | `0.260` | `1.06e-45` |

#### B. Cross-Cohort & Cross-Cultural Quantitative Psychophysical Validation

| External Cohort | Perceptual Outcome | Molecules (Novel Skeletons) | Spearman $\rho$ | Two-Sided $P$ | MAE (`0–100`) |
| :--- | :--- | :---: | :---: | :---: | :---: |
| **Wakayama et al. (2019)** (`doi:10.1021/acs.iecr.9b01225`) | Suprathreshold Intensity $I_{\max}$ (all) | `307 (195)` | **`0.353`** | `1.97e-10` | $I_{\max}$ scale |
| **Wakayama et al. (2019)** (strictly non-overlapping) | Suprathreshold Intensity $I_{\max}$ (novel only) | `195 (195)` | **`0.315`** | `7.26e-06` | $I_{\max}$ scale |
| **Arshamian et al. (2022)** (`doi:10.1016/j.cub.2022.02.062`) | Cross-Cultural Pleasantness (9 populations) | `10 (0)` | **`0.770`** | `9.22e-03` | Rank scale |
| **Keller et al. (2012)** (`doi:10.1186/1471-2202-13-122`, $N = 391$) | Mean Pleasantness (`0–100`) | `55 (16)` | `0.199` | `1.45e-01` | **`9.98`** |
| **Keller et al. (2012)** (Intensity-Clamped Negative Control) | Intensity (`1/10` to `1/10M` pre-equalized dilutions) | `55 (16)` | `-0.057` | `6.81e-01` | `12.76` |

Notably, comparing **Wakayama et al. (2019)** against **Keller et al. (2012)** provides an instructive experimental-design contrast: in Wakayama et al. (2019), intrinsic suprathreshold intensity $I_{\max}$ was measured across standardized neat/dose–response series, and our Keller 2016-trained model transfers highly significantly ($\rho = 0.353$, $P = 1.97 \times 10^{-10}$; $\rho = 0.315$, $P = 7.26 \times 10^{-6}$ across **195** completely novel molecular skeletons). Conversely, in Keller et al. (2012), liquid dilutions were experimentally pre-titrated across six orders of magnitude (`1/10` for pyrazine down to `1/10,000,000` for methanethiol) specifically to equalize perceived intensity near `~4.7 / 7`. Confirming $\rho = -0.057$ ($P = 0.681$) on intensity-clamped stimuli demonstrates that our model captures intrinsic molecular volatility/potency rather than spurious artifacts, while highlighting that liquid dilution and headspace delivery must be specified alongside chemical structure for arbitrary experimental protocols.

---

## 5. Epistemic Boundaries, Computational Hypotheses, and Limitations

1. **Computational-hypothesis status of unmeasured trigeminal and temporal models.** While curated CN V agonists (`l-menthol`, `eucalyptol`, `trans-2-decenal`, `citral`, `diallyl-sulfide`, `methyl-salicylate`, `isoeugenol`, `guaiacol`, `propionic-acid`, `butyric-acid`, `isovaleric-acid`) rest on published TRP/ASIC pharmacology, SMILES-motif CN V predictions for custom molecules, continuous OSN/cortical habituation half-lives ($t_{1/2}$), and 4-epoch temporal mixture trajectories (`0 s → 30 min`) are explicitly badged **`Computational Hypothesis`** in the UI and require validation via anosmic intranasal lateralization (Laska et al., 1997) and headspace GC–MS coupled with human time–intensity panels.
2. **Sparse antagonism screening across the human OR repertoire.** Although M2OR provides **27,503** reference-allele pairs, systematic antagonist $\text{IC}_{50}$ measurements remain sparse outside well-studied receptors such as `OR1D2` (Spehr et al., 2003); unmeasured allosteric modulation and central piriform configural mixture synthesis are not captured by orthosteric competitive occupancy alone.
3. **Static structural contacts vs. allosteric activation dynamics.** Pocket residue contacts ($\le 4.0\text{ \AA}$) in experimental cryo-EM (`8F76`, `9LE0`, `9WPM`) and AlphaFold structures reflect static coordinates rather than molecular dynamics free-energy landscapes or water-mediated transmembrane toggling.
4. **Modest explainable variance in inter-individual SD.** While mean pleasantness ($\rho = 0.501$) and intensity ($\rho = 0.420$) are strongly predictable from molecular and receptor features, molecule-level inter-individual variability ($\rho = 0.168$ for pleasantness SD; $\rho = 0.141$ for intensity SD) is dominated by subject-specific polygenic OR haplotypes, age, olfactory training, and cultural familiarity beyond chemical structure alone.

---

## 6. Reproducibility, Programmatic API, and Data Availability

- **Deterministic rebuild**: Running `.venv/bin/python -m scripts.pipeline.build && npm run assets` regenerates all processed artifacts (`data/processed/*.json`, `predict_fp.bin`, `inference_artifacts.json`, `scientific_benchmark.json`) from cached primary tables under `data/raw/`.
- **Automated verification**: `.venv/bin/python -m pytest -v` executes pipeline integrity checks; `npm run typecheck && npm test` runs **100+** Vitest scientific invariants covering Hill occupancy, competitive antagonism, RK4 OSN transduction, nasal mucus OBP2A sorption, isotonic calibration, finite-sample conformal coverage, Python-to-TypeScript bit-exact perception inference, CN V trigeminal routing, and temporal mixture evolution.
- **Browser Research API**: Opening the browser console on the live application exposes `window.ENodorIM` (`version: "2.0.0"`), providing `listCatalogOdorants()`, `lookupOdorant(query)`, `predictSmellFromSmiles(smiles)`, `getReceptorProfile(gene)`, `getEvidenceGraph(id)`, `computeMixture(parts, conc)`, and `computeTemporalMixture(parts, conc)`.

---

## References

1. Lalis, M. et al. M2OR: a database of olfactory receptor–odorant pairs for understanding the molecular mechanisms of olfaction. *Nucleic Acids Res.* **52**, D1370–D1379 (2024). `doi:10.1093/nar/gkad886`
2. Billesbølle, C. B. et al. Structural basis of odorant recognition by a human odorant receptor. *Nature* **615**, 742–749 (2023). `doi:10.1038/s41586-023-05798-y`
3. Reck, F. et al. Structural basis of covalent aldehyde recognition by olfactory receptor OR6A2. *Cell* (2025). `doi:10.1016/j.cell.2025.12.017`
4. Keller, A., Zhuang, H., Chi, Q., Vosshall, L. B. & Matsunami, H. Genetic variation in a human odorant receptor alters odour perception. *Nature* **449**, 468–472 (2007). `doi:10.1038/nature06162`
5. Keller, A. & Vosshall, L. B. Olfactory perception of chemically diverse molecules. *BMC Neurosci.* **17**, 55 (2016). `doi:10.1186/s12868-016-0287-2`
6. Keller, A. et al. Predicting human olfactory perception from chemical features of odor molecules. *Science* **355**, 820–826 (2017). `doi:10.1126/science.aal2014`
7. Keller, A., Hempstead, M., Gomez, I. A., Gilbert, A. N. & Vosshall, L. B. An olfactory demography of a diverse metropolitan population. *BMC Neurosci.* **13**, 122 (2012). `doi:10.1186/1471-2202-13-122`
8. Lee, B. K. et al. A principal odor map unifies diverse tasks in olfactory perception. *Science* **381**, 999–1006 (2023). `doi:10.1126/science.ade4401`
9. Wakayama, H., Sakasai, M., Yoshikawa, K. & Inoue, M. Method for predicting odor intensity of perfumery raw materials using dose–response curve database. *Ind. Eng. Chem. Res.* **58**, 15036–15044 (2019). `doi:10.1021/acs.iecr.9b01225`
10. Arshamian, A. et al. The perception of odor pleasantness is shared across cultures. *Curr. Biol.* **32**, 2061–2066 (2022). `doi:10.1016/j.cub.2022.02.062`
11. Mayhew, E. J. et al. Transport features predict if a molecule is odorous. *Proc. Natl. Acad. Sci. USA* **119**, e2116576119 (2022). `doi:10.1073/pnas.2116576119`
12. Singh, V., Murphy, N. R., Balasubramanian, V. & Mainland, J. D. Competitive binding predicts nonlinear responses of olfactory receptors to complex mixtures. *Proc. Natl. Acad. Sci. USA* **116**, 9598–9603 (2019). `doi:10.1073/pnas.1813230116`
13. Reddy, G., Zak, J. D., Vergassola, M. & Murthy, V. N. Antagonism in olfactory receptor neurons and its implications for the perception of odor mixtures. *eLife* **7**, e34958 (2018). `doi:10.7554/elife.34958`
14. Spehr, M. et al. Identification of a testicular odorant receptor mediating human sperm chemotaxis. *Science* **299**, 2054–2058 (2003). `doi:10.1126/science.1080376`
15. Laska, M., Distel, H. & Hudson, R. Trigeminal perception of odorant quality in congenitally anosmic subjects. *Chem. Senses* **22**, 447–456 (1997). `doi:10.1093/chemse/22.4.447`
