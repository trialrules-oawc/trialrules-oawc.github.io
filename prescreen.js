// Reads a study's own eligibility text from ClinicalTrials.gov and lists the rules about
// gene results, so a visitor's own browser can compare them with their result. TrialNode
// never receives anything about the visitor: the only input is a public NCT ID.
//
// Two kinds of rule are read, because trials write them in two different ways.
//   Phenotype rules  pick people by how fast they process a medicine
//                    ("CYP2C19 poor metabolizers are excluded").
//   Variant rules    pick people by what their genetic report found
//                    ("two (biallelic) pathogenic variants in the GJB2 gene").
// Rare-disease and gene-therapy trials nearly all use the second kind, and some add
// bars that decide entry before anything else: a gene therapy already received, or
// antibodies to the carrier virus. Those are read as well.

// Genes this reader always recognises, whatever the sentence around them says.
export const GENES = [
  "CYP2C19", "CYP2D6", "CYP2C9", "CYP3A5", "CYP3A4", "CYP2B6", "SLCO1B1", "VKORC1",
  "DPYD", "TPMT", "NUDT15", "UGT1A1", "HLA-B", "HLA-A", "G6PD", "NAT2", "ABCG2",
  "BRCA1", "BRCA2", "APOE",
];

const GENE_RE = new RegExp(`\\b(${GENES.map((g) => g.replace("-", "[- ]?")).join("|")})\\b`, "gi");

// Beyond that list, a gene symbol is only accepted where the sentence itself says it is a
// gene ("the LAMP2 gene", "variants in CAPB2", "GJB2 mutations"). Trial text is full of
// capitals that are not genes, so nothing is accepted on its shape alone.
const SYMBOL = "[A-Z][A-Z0-9]{1,8}";
// Gene names trials write out in words. Only names checked against the HGNC register
// (genenames.org, the body that approves human gene symbols) are turned into a symbol;
// read 21 Dec 2026. Any other name in words is reported as it stands and never matched.
const GENE_NAMES_IN_WORDS = { dystrophin: "DMD" };  // HGNC:2928, approved symbol DMD
const NAME_IN_WORDS_RE = /\b([a-z][a-z0-9-]{3,24})\s+gene\b/g;

const NAMED_GENE_PATTERNS = [
  new RegExp(`\\b(${SYMBOL})\\s+(?:gene|genes|variants?|mutations?|genotypes?)\\b`, "g"),
  new RegExp(`\\b(${SYMBOL})[- ]mediated\\b`, "g"),
  new RegExp(`\\b(?:variants?|mutations?|alterations?|deletions?)\\s+(?:of|in)\\s+(?:the\\s+)?(${SYMBOL})\\b`, "g"),
  new RegExp(`\\bnon-(${SYMBOL})\\b`, "g"),
];
// Inside a list that follows the word "gene" or "genes", each item is read on its own:
// "germline variant(s) in genes known to cause HLH (e.g., PRF1, UNC13D, Syntaxin 11
// (STX11), ... SLC7A7, ... Hermansky-Pudlak syndrome (HPS))". An item gives a gene when
// it is a bare symbol or ends in "(SYMBOL)", and the item does not name a condition,
// because trials list syndromes in the same breath as the genes that cause them.
const GENE_LIST_RE = new RegExp(`\\bgenes?\\b[^.]{0,80}?\\((?:e\\.g\\.,?\\s*)?([^.]{4,600})`, "gi");
const CONDITION_WORDS = /syndrome|disease|infection|deficiency|disorder|neoplasia|defect/i;
function genesInList(list) {
  const out = [];
  for (const item of list.split(",")) {
    let t = item.trim().replace(/^(?:and|or)\s+/i, "");
    // The list's own closing bracket rides on the last item: "MSH6, PMS2)".
    while (t.endsWith(")") && (t.match(/\(/g) || []).length < (t.match(/\)/g) || []).length) t = t.slice(0, -1).trim();
    if (!t) continue;
    const bare = new RegExp(`^${SYMBOL}$`).exec(t);
    if (bare) { out.push(bare[0]); continue; }
    const paren = new RegExp(`\\((${SYMBOL})\\)$`).exec(t);
    if (paren && !CONDITION_WORDS.test(t)) out.push(paren[1]);
  }
  return out;
}

// Capitals that appear in trial text and are not genes here.
const NOT_GENES = new Set([
  "DNA", "RNA", "MRNA", "PCR", "FDA", "EMA", "IRB", "IEC", "CLIA", "ULN", "LLN", "GFR",
  "ALT", "AST", "GGT", "INR", "PTT", "WBC", "ANC", "HIV", "HBV", "HCV", "MRI", "CT",
  "PET", "ECG", "ECOG", "NYHA", "BMI", "CNS", "GI", "IV", "PO", "AE", "SAE", "ICF",
  "US", "EU", "UK", "WHO", "PI", "ITT", "PK", "PD", "QD", "BID", "NCT", "AAV", "CAR",
  "TMB", "HRD", "MSI", "MMR", "PUL", "NSAA", "ABR", "HL", "IMP", "ICM", "TTR", "MWR",
  "AND", "OR", "NOT", "THE", "ALL", "ANY", "AS", "A", "I", "II", "III", "IV", "V",
]);

// Words that make a line a rule about a gene RESULT, not about drugs that act on a gene.
const RESULT_WORDS = /metaboli[sz]er|function|genotype|carrier|allele|variant|mutation|deletion|duplication|pathogenic|deleterious|\*\d+/i;

// Phenotype words, as trials write them, mapped to CPIC's current terms.
// "Extensive" is the pre-2017 word for normal; in that older naming, "ultra-rapid"
// also covered *17 carriers that CPIC now calls rapid.
function phenotypesIn(line) {
  const text = line.toLowerCase();
  const out = new Set();
  const oldNaming = /extensive/.test(text);
  if (/ultra[- ]?rapid/.test(text)) {
    out.add("ultrarapid");
    if (oldNaming) out.add("rapid");
  }
  const withoutUltra = text.replace(/ultra[- ]?rapid/g, " ");
  if (/\brapid\b/.test(withoutUltra)) out.add("rapid");
  if (/\bextensive\b|\bnormal\b/.test(text)) out.add("normal");
  if (/\bintermediate\b/.test(text)) out.add("intermediate");
  if (/\bpoor\b/.test(text)) out.add("poor");
  if (/\bdecreased function\b|\breduced function\b/.test(text)) out.add("decreased function");
  if (/\bincreased function\b/.test(text)) out.add("increased function");
  if (/\bloss[- ]of[- ]function\b/.test(text) && /carrier|allele/.test(text)) {
    // A loss-of-function carrier is an intermediate or poor metabolizer in CPIC terms.
    out.add("intermediate");
    out.add("poor");
  }
  return [...out];
}

// What a genetic report has to say, in the words trials use for it. Only what the line
// states is returned: "pathogenic" is never read into a line that only says "mutation".
function variantStatusIn(line) {
  const text = line.toLowerCase();
  const out = new Set();
  if (/\bpathogenic\b|\bdeleterious\b/.test(text)) out.add("pathogenic");
  if (/\bbenign\b/.test(text)) out.add("benign");
  if (/\bbiallelic\b|\bhomozygous\b|\bcompound heterozygous\b|\btwo \(biallelic\)|\bat least two\b[^.]{0,30}\bvariants?\b/.test(text)) out.add("biallelic");
  if (/\bheterozygous\b/.test(text.replace(/compound heterozygous/g, " ")) || /\bmonoallelic\b/.test(text)) out.add("heterozygous");
  if (/\bgermline\b|\binherited\b/.test(text)) out.add("germline");
  if (/\bsomatic\b/.test(text)) out.add("somatic");
  if (/\bdeletion\b|\bduplication\b|\bdeleted\b/.test(text)) out.add("deletion");
  // "Known BRCA1/2 or PALB2 mutations" names no kind of variant, but it is still a rule
  // about what a report shows. It is read only where the line says the person has one,
  // so that a line about testing or about drugs is not read as a result.
  // Both halves have to stand in the same sentence, because one line of criteria often
  // holds two: "Known DPD deficiency. Pre-treatment testing for DPYD variants is ..."
  // asks for a test, and says nothing about what a report shows.
  const hasOne = (t) => /\bvariants?\b|\bmutations?\b|\balterations?\b/.test(t) &&
    /\bknown\b|\bdocumented\b|\bcarrier\b|\bpresence of\b|\bpositive for\b|\bpatients? with\b|\bsubjects? with\b|\bparticipants? with\b|\bconfirmation of\b|\bconfirm(?:ed|ing|s)\b/.test(t);
  if (!out.size && text.split(/(?<=\.)\s+/).some(hasOne)) out.add("a variant of any kind");
  return [...out];
}

// Whether the study says the result has to come from a lab report. This is a requirement
// on the paperwork, not a result the visitor can compare, so it is kept apart.
function needsReport(line) {
  return /\bmolecular genetic diagnosis\b|\bgenetic confirmation\b|\bgenetic test(?:ing)?\b|\bgenetic report\b|\bdocumented\b|\bdocumentation of\b|\bCLIA-certified\b|\bconfirm(?:ed|ing|s)\b/i.test(line);
}

// Exons a line names, as ranges: "exons 1 to 11, exons 42 to 45" and "exons 8 and/or 9".
function exonsIn(line) {
  const out = [];
  const re = /\bexons?\s+(\d+)\s*(?:(?:to|through|-|–|and\/or|and|or)\s*(\d+))?/gi;
  for (const m of line.matchAll(re)) {
    const from = Number(m[1]);
    const to = m[2] ? Number(m[2]) : from;
    out.push(to >= from ? `${from}-${to}` : `${to}-${from}`);
  }
  return [...new Set(out)];
}

// Bars that decide entry to a newer-therapy trial before any gene result does.
const THERAPY_BARS = [
  {
    kind: "a gene therapy already received",
    test: (t) => /\bgene (?:therapy|therapies|transfer|transfer drug)\b/.test(t) &&
      /\bprior\b|\bprevious\b|\bpreviously\b|\bhistory of\b|\balready\b|\bcurrent or prior\b/.test(t),
    means: "People who have had a gene therapy before cannot usually join. Ask the study team if you have had one.",
  },
  {
    kind: "antibodies to the carrier virus",
    test: (t) => /\banti-?aav\b|\baav\d*\s*(?:neutralizing\s*)?antibod/.test(t) ||
      /\bantibodies\s+(?:against|to)\s+aav/.test(t) || /\bnegative for aav\b/.test(t),
    means: "A blood test for antibodies to the virus that carries the gene decides entry. It is not on a genetic report, so only the study team can tell you.",
  },
  {
    kind: "other treatment already received for the same gene",
    test: (t) => /\bantisense oligonucleotide\b|\bexon[- ]skipping\b|\bstop codon read[- ]?through\b|\bdystrophin modifying\b/.test(t),
    means: "Treatments of this kind that you have already had can rule the study out, sometimes only for a set number of months.",
  },
];

function splitSections(criteria) {
  const text = String(criteria || "");
  const m = /exclusion criteria/i.exec(text);
  if (!m) return { inclusion: text, exclusion: "" };
  return { inclusion: text.slice(0, m.index), exclusion: text.slice(m.index) };
}

function cleanLine(line) {
  return line
    .replace(/^\s*(?:[*•-]|\(?\d+[.)])\s*/, "")
    .replace(/\\([<>*[\]])/g, "$1")
    // Trials write the same gene several ways: "cytochrome P450 (CYP) 2D6" is CYP2D6.
    .replace(/cytochrome\s+p-?450\s*\(?\s*cyp\s*\)?[\s-]*/gi, "CYP")
    .replace(/\bCYP\s*-?\s*(\d[A-Z]\d+)/gi, "CYP$1")
    .replace(/\s+/g, " ")
    .trim();
}

// Every gene a line names, with where in the line it was named.
function genesIn(line) {
  const hits = [];
  const seen = new Set();
  const push = (raw, at) => {
    const gene = String(raw).toUpperCase().replace(/^HLA ?/, "HLA-");
    if (NOT_GENES.has(gene) || !/[A-Z]/.test(gene)) return;
    const key = `${gene}@${at}`;
    if (seen.has(key)) return;
    seen.add(key);
    hits.push({ gene, at });
  };
  for (const m of line.matchAll(GENE_RE)) push(m[1], m.index);
  for (const m of line.toLowerCase().matchAll(NAME_IN_WORDS_RE)) {
    const symbol = GENE_NAMES_IN_WORDS[m[1]];
    if (symbol) push(symbol, m.index);
  }
  for (const re of NAMED_GENE_PATTERNS) for (const m of line.matchAll(re)) push(m[1], m.index);
  for (const m of line.matchAll(GENE_LIST_RE)) {
    const listAt = m.index + m[0].indexOf(m[1]);
    for (const g of genesInList(m[1])) push(g, listAt);
  }
  // "BRCA1/2" and "MSH2/6" are two genes written once.
  for (const m of line.matchAll(/\b([A-Z]{2,6}\d)\/(\d)\b/g)) {
    push(m[1], m.index);
    push(m[1].replace(/\d$/, m[2]), m.index);
  }
  return hits.sort((a, b) => a.at - b.at);
}

// Where each phenotype's own words sit in the line, for the nearest-gene rule below.
const PHENOTYPE_WORD = {
  ultrarapid: "ultra", rapid: "rapid", normal: "normal", intermediate: "intermediate",
  poor: "poor", "decreased function": "decreased", "increased function": "increased",
};

// The rules about gene results, per section, with the study's own words.
export function geneticRules(criteria) {
  const sections = splitSections(criteria);
  const rules = [];
  const otherMentions = [];
  const therapyNotes = [];
  for (const [section, body] of Object.entries(sections)) {
    for (const raw of body.split(/\n+/)) {
      const line = cleanLine(raw);
      if (!line) continue;
      const lower = line.toLowerCase();
      for (const bar of THERAPY_BARS) {
        if (bar.test(lower)) therapyNotes.push({ kind: bar.kind, section, means: bar.means, text: line.slice(0, 200) });
      }
      let hits = genesIn(line);
      if (!hits.length) {
        // "DMD patients with any mutations affecting: exons 1 through 17" names exons but
        // no gene. The exons are kept, under "?", rather than guessed at or dropped.
        const loose = exonsIn(line);
        if (!loose.length) continue;
        rules.push({ gene: "?", section, phenotypes: [], alleles: [], variants: [], exons: loose, kind: "exon", text: line.slice(0, 200) });
        continue;
      }
      const genes = [...new Set(hits.map((h) => h.gene))];
      const phenotypes = phenotypesIn(line);
      const alleles = [...new Set(line.match(/\*\d+[A-Z]?/g) || [])];
      const variants = variantStatusIn(line);
      const exons = exonsIn(line);
      const report = needsReport(line);
      if (!RESULT_WORDS.test(line) || (!phenotypes.length && !alleles.length && !variants.length && !exons.length && !report)) {
        otherMentions.push({ genes, section, text: line.slice(0, 200) });
        continue;
      }
      // One line can name several genes ("DPYD variants ... UGT1A1 genotyping"). A result
      // belongs to the gene nearest to the words that state it, not to every gene named.
      const owner = (needle) => {
        const at = lower.indexOf(needle);
        if (at < 0 || hits.length === 1) return hits[0].gene;
        return hits.reduce((best, h) => (Math.abs(h.at - at) < Math.abs(best.at - at) ? h : best), hits[0]).gene;
      };
      const perGene = new Map();
      const entry = (gene) => {
        const e = perGene.get(gene) || { phenotypes: new Set(), alleles: new Set(), variants: new Set(), exons: new Set() };
        perGene.set(gene, e);
        return e;
      };
      for (const p of phenotypes) entry(owner(PHENOTYPE_WORD[p] || p)).phenotypes.add(p);
      for (const a of alleles) entry(owner(a.toLowerCase())).alleles.add(a);
      // A variant rule describes the report as a whole, so every gene the line names as a
      // gene carries it. A list of genes that can cause one disease is read that way too.
      for (const v of variants) for (const g of genes) entry(g).variants.add(v);
      for (const x of exons) for (const g of genes) entry(g).exons.add(x);
      if (report) for (const g of genes) entry(g);
      for (const [gene, e] of perGene) {
        rules.push({
          gene,
          section,
          phenotypes: [...e.phenotypes],
          alleles: [...e.alleles],
          variants: [...e.variants],
          exons: [...e.exons],
          needsReport: report,
          kind: e.phenotypes.size || e.alleles.size ? "phenotype" : "variant",
          text: line.slice(0, 200),
        });
      }
      for (const gene of genes) if (!perGene.has(gene)) otherMentions.push({ genes: [gene], section, text: line.slice(0, 200) });
    }
  }
  const seen = new Set();
  const notes = therapyNotes.filter((n) => !seen.has(n.kind + n.text) && seen.add(n.kind + n.text));
  return { rules, otherMentions, therapyNotes: notes };
}

// One short line the visitor's own site can check, such as
//   NCT05926271 CYP2C19 in:normal,rapid,ultrarapid ex:poor,intermediate
//   NCT07627971 GJB2 var-in:biallelic,pathogenic bars:a_gene_therapy_already_received
const slug = (s) => s.replace(/ /g, "_");

export function prescreenCode(nctId, rules, therapyNotes = []) {
  const byGene = new Map();
  for (const r of rules) {
    const g = byGene.get(r.gene) || { in: new Set(), ex: new Set(), varIn: new Set(), varEx: new Set(), exonIn: new Set(), exonEx: new Set() };
    const inc = r.section === "inclusion";
    for (const p of r.phenotypes) g[inc ? "in" : "ex"].add(slug(p));
    for (const v of r.variants) g[inc ? "varIn" : "varEx"].add(slug(v));
    for (const x of r.exons) g[inc ? "exonIn" : "exonEx"].add(x);
    // A gene the study asks for a lab report on, with no result named to compare.
    if (r.needsReport && !r.phenotypes.length && !r.variants.length && !r.exons.length) {
      g[inc ? "varIn" : "varEx"].add("report_required");
    }
    byGene.set(r.gene, g);
  }
  const parts = [...byGene]
    .map(([gene, g]) => [
      gene,
      g.in.size ? `in:${[...g.in].join(",")}` : "",
      g.ex.size ? `ex:${[...g.ex].join(",")}` : "",
      g.varIn.size ? `var-in:${[...g.varIn].join(",")}` : "",
      g.varEx.size ? `var-ex:${[...g.varEx].join(",")}` : "",
      g.exonIn.size ? `exon-in:${[...g.exonIn].join(",")}` : "",
      g.exonEx.size ? `exon-ex:${[...g.exonEx].join(",")}` : "",
    ].filter(Boolean).join(" "))
    .filter((p) => p.includes(":"));
  const bars = [...new Set(therapyNotes.map((n) => slug(n.kind)))];
  if (bars.length) parts.push(`bars:${bars.join(",")}`);
  return [nctId, ...parts].join(" ");
}

// Whether a study tests a gene or cell therapy, read from its own intervention records,
// never guessed from the title.
// ClinicalTrials.gov's type GENETIC is not enough on its own: of the recruiting studies
// filed under it on 24 Dec 2026, most were genetic tests, sequencing, blood or saliva
// samples, risk scores or genotypes such as "CYP2C19*2/*3", and the rest were gene and
// cell therapies. So a GENETIC intervention counts only where its name says it is a
// therapy (a vector, gene transfer, CAR-T or other modified cells, an injection or dose
// of a product) or is a product code such as "VNX-101", and never where its name says it
// is a test, a sample, an analysis, a genotype or an allele.
// Some gene therapies are filed as DRUG or BIOLOGICAL instead, such as ELEVIDYS
// (delandistrogene moxeparvovec). Those count only by a name that can mean nothing else:
// the USAN stems (a gene therapy's name ends in -gene with a vector in -vec, a cell
// therapy's in -cel) or the words gene or cell therapy.
const NOT_A_THERAPY = new RegExp([
  "genotyp", "genetic test", "\\btest(?:s|ing)?\\b", "guided", "pharmacogen", "screening",
  "sequenc", "\\bseq\\b", "\\w+seq\\b", "\\bpanel\\b", "analy[sz]", "\\bsampl", "biops", "\\bswab", "\\bblood\\b",
  "saliva", "profil", "polymorph", "\\bvariants?\\b", "variation", "\\balleles?\\b", "haplotype",
  "\\brisk\\b", "predisposition", "\\bgwas\\b", "\\bprs\\b", "polygenic", "exome", "\\bgenomic",
  "whole genome", "methylation", "biobank", "collection", "assessment", "diagnos", "detection",
  "\\bassay", "\\barray\\b", "\\bpcr\\b", "cfdna", "ctdna", "\\bstud(?:y|ies)\\b", "observation",
  "no intervention", "molecular", "cytogenetic", "\\bfish\\b", "transcriptom", "counsel",
  "autopsy", "specimen", "\\bfactors\\b", "family history", "\\bdata\\b", "previously treated",
  "including gene transfer", "\\*\\d",
].join("|"), "i");
const THERAPY_WORDS = /gene (?:therapy|transfer|edit)|gene-edit|epigenetic therapy|aav|adeno|lentivir|retrovir|\bvector\b|plasmid|\bcar\b|car[- ]?t(?:\b|\d)|-vec\b|\bt[- ]cells?\b|t-lymphocytes|\bnk cells\b|stem cells?\b|cell therapy|\baso\b|antisense|\bsirna\b|transgene|injection|infusion|administration|drug product|\bdose\b|[a-z]{5,}vec\b|[a-z]{6,}cel\b|-cel\b|\b[a-z]{5,}gene\s+[a-z]+/i;
const PRODUCT_CODE = /(?:^|[\s(,:])[A-Za-z]{1,6}[- ]?[A-Za-z]{0,6}\d{2,}[A-Za-z0-9.]*(?=$|[\s),:-])/;
// An adenoviral vector written as "Ad-hCMV-..." (letter case matters here).
const AD_VECTOR = /\bAd\d*-[A-Za-z]/;
const THERAPY_NAME = /\b[a-z]{5,}vec\b|\b[a-z]{5,}gene\s+[a-z]+\b|\b[a-z]{6,}cel\b|\bgene (?:therapy|transfer)\b|\bcell therapy\b|\bCAR[- ]?T\b/i;
export function isGeneOrCellTherapy(interventions = []) {
  return interventions.some((i) => {
    const names = [i?.name, ...(i?.otherNames || [])].filter(Boolean).join(" ; ");
    if (!names || NOT_A_THERAPY.test(names)) return false;
    if (i?.type === "GENETIC") return THERAPY_WORDS.test(names) || PRODUCT_CODE.test(names) || AD_VECTOR.test(names);
    return THERAPY_NAME.test(names);
  });
}

export function readStudy(study) {
  const p = study?.protocolSection || {};
  const id = p.identificationModule?.nctId || "";
  const elig = p.eligibilityModule || {};
  const { rules, otherMentions, therapyNotes } = geneticRules(elig.eligibilityCriteria);
  const ages = [elig.minimumAge, elig.maximumAge].filter(Boolean);
  const interventions = p.armsInterventionsModule?.interventions || [];
  return {
    nctId: id,
    title: p.identificationModule?.briefTitle || "",
    status: p.statusModule?.overallStatus || "",
    age: ages.length === 2 ? `${ages[0]} to ${ages[1]}` : elig.minimumAge ? `${elig.minimumAge} or older` : elig.maximumAge ? `up to ${elig.maximumAge}` : "not listed",
    sex: elig.sex === "FEMALE" ? "women only" : elig.sex === "MALE" ? "men only" : "all",
    geneticRules: rules,
    otherGeneMentions: otherMentions,
    therapyNotes,
    isGeneTherapy: isGeneOrCellTherapy(interventions),
    prescreenCode: prescreenCode(id, rules, therapyNotes),
    hasGeneticRule: rules.length > 0,
    hasPhenotypeRule: rules.some((r) => r.kind === "phenotype"),
    hasVariantRule: rules.some((r) => r.kind === "variant"),
    eligibilityUrl: `https://clinicaltrials.gov/study/${id}#participation-criteria`,
  };
}
