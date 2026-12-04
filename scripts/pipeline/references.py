"""Citation metadata for every DOI the site shows (Crossref, DataCite fallback)."""
from __future__ import annotations

import re
import urllib.parse

from .sources import cached_json

# Literature the site cites outside the M2OR pairs (brief section 12 and
# data sources). DOIs were resolved with Crossref and their titles checked.
LITERATURE = {
    "10.1093/nar/gkad886": "M2OR database",
    "10.1038/s41586-023-05798-y": "OR51E2–propionate structure (PDB 8F76)",
    "10.1038/s41467-023-43983-9": "OR52 consensus structure (PDB 8HTI)",
    "10.1038/s41586-024-08126-0": "Engineered consensus ORs (PDB 8UXV, 8UXY, 8UY0, 8UYQ)",
    "10.1038/nature06162": "OR7D4 genotype and androstenone perception",
    "10.1038/nn.3598": "OR10G4 variation and guaiacol perception",
    "10.1073/pnas.1804106115": "Genetic variation across the OR repertoire alters perception",
    "10.1371/journal.pbio.0050284": "OR11H7P and isovaleric acid sensitivity (genetic association)",
    "10.1093/chemse/bjs049": "OR2J3 haplotypes and cis-3-hexen-1-ol detection",
    "10.1016/s0092-8674(94)90562-2": "Monoallelic expression of odorant receptor genes",
    "10.1038/sdata.2015.2": "Human OR responses to odorants (screen + dose-response)",
    "10.1085/jgp.201110645": "Response kinetics of olfactory receptor neurons",
    "10.1371/journal.pone.0002640": "Glomerular organisation of the human olfactory bulb",
    "10.7554/elife.47177": "Functional pathways of the human olfactory system",
    "10.1073/pnas.2101209118": "Olfactory bulb, odor valence and motor avoidance",
    "10.18632/oncotarget.16977": "Age-related central olfactory decline",
    "10.1126/science.aal2014": "Predicting human olfactory perception from chemical features",
    "10.1126/science.ade4401": "Principal odor map",
    "10.1186/s12868-016-0287-2": "Olfactory perception of chemically diverse molecules",
    "10.1093/nar/gkae1065": "GPCRdb 2025 (odorant receptors added)",
    "10.1093/nar/gkad1011": "AlphaFold DB 2024",
    "10.1093/nar/gkac888": "HGNC (genenames.org) 2023",
    "10.1093/nar/gkae1010": "UniProt 2025",
    "10.1016/j.cell.2025.12.017": "OR6A2/consOR6 covalent aldehyde cryo-EM structures (PDB 9LE0–9LE2, 9LDV, 9LDW)",
    "10.1016/j.cell.2025.12.018": "Class II fatty-acid OR and ConsOR5 cryo-EM structures (PDB 9WPM)",
    "10.1126/science.abg3067": "Human OR6A2 activation by octanal",
    "10.1186/2044-7248-1-22": "OR6A2 genetic variation and cilantro aldehyde perception",
    "10.1126/science.1080376": "OR1D2 (hOR17-4) activation by bourgeonal and competitive antagonism by undecanal",
    "10.1073/pnas.1813230116": "Competitive-binding biophysical model of olfactory receptor responses to mixtures",
    "10.7554/elife.34958": "Antagonism and ensemble normalization in olfactory receptor mixture coding",
    "10.1016/j.cub.2020.04.086": "Widespread odorant receptor inhibition in mixture encoding",
    "10.1073/pnas.0504099102": "Biophysical ODE model of olfactory receptor neuron transduction and Ca²⁺ feedback",
    "10.1038/srep01251": "Dynamical feedback model of olfactory sensory neuron adaptation",
    "10.1152/jn.00910.2012": "Receptor-dependent spontaneous and odor-evoked firing kinetics across defined ORs",
    "10.1085/jgp.201010528": "OR constitutive activity as the origin of basal firing in mammalian OSNs",
    "10.1523/jneurosci.3100-05.2006": "Receptor-specific temporal dynamics and glomerular latency patterns",
    "10.1113/jphysiol.2010.203687": "Phasic and tonic adaptation kinetics in mammalian olfactory receptor neurons",
    "10.1016/j.neuron.2010.04.009": "Divisive normalization in olfactory glomeruli",
    "10.1016/j.neuron.2015.06.019": "Short-axon interneuron circuit for global glomerular normalization",
    "10.1126/science.aat6904": "Recurrent cortical circuits implement concentration-invariant odor coding in piriform cortex",
    "10.1523/jneurosci.3736-13.2014": "Nasal air–mucus partition coefficients and epithelial sorption patterns",
    "10.1021/bi015916c": "Human olfactory mucus odorant-binding protein OBP2A characterization and lipophilic ligand binding",
    "10.1038/s41598-018-35102-2": "Human olfactory cleft mucus proteome (OBP2A, mucins, OMEs) and age-related decline",
    "10.1038/s41598-023-27937-1": "Human olfactory mucus perireceptor functions and psychophysical age changes",
    "10.1371/journal.pone.0249029": "Olfactory mucus odorant-metabolizing enzyme UGT2A1 biotransformation and response modulation",
    "10.1038/s41598-017-10862-5": "Nasal mucus cytochrome P450 enzymatic biotransformation of odorants",
    "10.1016/j.neuron.2006.10.019": "In vivo glomerular OSN sensitivity vs heterologous in vitro OR assay EC50",
    "10.7554/elife.80470": "High-sensitivity sparse in vivo odorant receptor mapping in the mammalian olfactory bulb",
    "10.1007/s10822-014-9747-x": "FreeSolv experimental hydration free energies",
    "10.1073/pnas.2116576119": "Volatility and physicochemical transport borders of olfactory space",
    "10.1093/chemse/bjr094": "Human gas-phase odor detection thresholds for 353 volatile compounds",
    "10.1186/1471-2202-13-122": "Olfactory demography of 391 human subjects across 134 odorants (Keller et al. 2012)",
    "10.3389/fpls.2018.01081": "AromaDb database of plant essential-oil aroma molecules and bioactivity",
    "10.1021/acs.iecr.9b01225": "Suprathreshold human odor intensity dose-response database for perfumery materials",
    "10.1016/j.cub.2022.02.062": "Shared cross-cultural perception of odor pleasantness across nine global populations",
    "10.1016/j.cub.2013.07.030": "Causal Mendelian OR5A1 genetic variation governing β-ionone floral odor sensitivity",
    "10.1016/j.neuron.2013.10.021": "Causal OR5AN1 receptor pathway governing human and mammalian musk perception",
    "10.1093/chemse/22.4.447": "Human trigeminal chemosensory perception in congenital anosmics",
    "10.1016/s0092-8674(02)00652-9": "TRPM8 cold and menthol-activated trigeminal ion channel",
    "10.1016/j.cell.2006.02.023": "TRPA1 electrophile and pungent irritant trigeminal ion channel",
}

# References without a DOI.
NON_DOI = [
    dict(id="hladis-2023", authors="Hladiš et al.", year=2023, journal="ICLR 2023",
         title="Matching receptor to odorant with protein language and graph neural networks",
         url="https://openreview.net/forum?id=q9VherQJd8_", cited_for="Phase 2: learned OR–molecule model"),
    dict(id="openpom", authors="BioMachineLearning", year=2023, journal="GitHub",
         title="OpenPOM: open-source Principal Odor Map", url="https://github.com/BioMachineLearning/openpom",
         cited_for="Phase 2: smell prediction"),
    dict(id="arctander-1960", authors="S. Arctander", year=1960, journal="Perfume and Flavor Materials of Natural Origin / Chemicals (CC BY-NC 4.0 via Pyrfume)",
         title="Perfume and Flavor Chemicals (Aroma Chemicals)", url="https://github.com/pyrfume/pyrfume-data/tree/main/arctander_1960",
         cited_for="Multi-atlas odor descriptors"),
    dict(id="flavornet-2004", authors="T. Acree & H. Arn", year=2004, journal="Cornell University / Datu Inc.",
         title="Flavornet and human odor space (GC-Olfactometry)", url="https://www.flavornet.org/",
         cited_for="Key food & aroma volatile odor descriptors"),
    dict(id="goodscents-2022", authors="W. Luebke / Pyrfume", year=2022, journal="The Good Scents Company Information System (via Pyrfume)",
         title="Organoleptic odor descriptors for aromachemicals", url="https://github.com/pyrfume/pyrfume-data/tree/main/goodscents",
         cited_for="Multi-atlas odor descriptors"),
]


# Titles of abstract collections, which are not peer-reviewed papers. Several
# OR-odorant EC50 values in M2OR cite these, so the site says what they are.
_ABSTRACTS = re.compile(r"abstracts? from|annual meeting|ECRO \d{4}", re.I)


def _source_type(title: str | None, kind: str | None) -> str:
    if title and _ABSTRACTS.search(title):
        return "conference abstract"
    return "dataset" if kind == "dataset" else "article"


def _authors(names: list[str]) -> str:
    if not names:
        return ""
    return names[0] + (" et al." if len(names) > 2 else (" & " + names[1] if len(names) == 2 else ""))


def lookup(doi: str) -> dict:
    doi = doi.lower()
    cr = cached_json("https://api.crossref.org/works/" + urllib.parse.quote(doi, safe="/"))
    if cr and cr.get("message"):
        m = cr["message"]
        fam = [a.get("family") or a.get("name", "") for a in m.get("author", [])]
        # Crossref's "issued" is the online-first date, which can be a year before
        # the volume year a paper is normally cited by (M2OR 2024, Mainland 2014).
        year = ((m.get("published-print") or m.get("issued") or {}).get("date-parts") or [[None]])[0][0]
        title = (m.get("title") or [""])[0]
        return dict(doi=doi, title=title, authors=_authors(fam), year=year,
                    journal=(m.get("container-title") or [""])[0] or m.get("publisher", ""),
                    volume=m.get("volume"), page=m.get("page"), type=m.get("type"),
                    source_type=_source_type(title, m.get("type")), resolved="crossref")
    dc = cached_json("https://api.datacite.org/dois/" + urllib.parse.quote(doi, safe="/"))
    if dc and dc.get("data"):
        a = dc["data"]["attributes"]
        fam = [c.get("familyName") or c.get("name", "") for c in a.get("creators", [])]
        t = (a.get("titles") or [{}])[0].get("title", "")
        return dict(doi=doi, title=t, authors=_authors(fam), year=a.get("publicationYear"),
                    journal=a.get("publisher"), type="dataset", source_type="dataset", resolved="datacite")
    return dict(doi=doi, title=None, authors=None, year=None, journal=None, source_type=None, resolved=None)
