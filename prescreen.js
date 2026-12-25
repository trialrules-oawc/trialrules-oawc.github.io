// Reads a study's own eligibility text from ClinicalTrials.gov and lists the rules about
// gene results, so a visitor's own browser can compare them with their result. TrialRules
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

// Phenotype words, as trials write them, mapped to CPIC's current terms. A word counts
// only inside a phrase that ends in what it describes ("poor or intermediate
// metabolizer", "decreased function"), because the same words describe other things in
// trial text: "a rapid point-of-care test", "normal liver function".
// "Extensive" is the pre-2017 word for normal; in that older naming, "ultra-rapid"
// also covered *17 carriers that CPIC now calls rapid.
const PHENO_WORD = "(?:ultra[- ]?rapid|rapid|extensive|normal|intermediate|poor|decreased|reduced|increased)";
const PHENO_JOIN = "(?:\\s*(?:,|/|\\band/or\\b|\\bor\\b|\\band\\b)\\s*)+";
// "Poor CYP2C9 metabolizer" puts the gene inside the phrase, so one gene-like word (it
// carries a digit) may stand before the word the phrase ends in.
const PHENO_PHRASE = new RegExp(
  `\\b${PHENO_WORD}(?:${PHENO_JOIN}${PHENO_WORD})*\\s*(?:\\([a-z -]+\\)\\s*)?(?:[a-z]+\\d[a-z0-9-]*\\s+)?[- ]?` +
  "(metaboli[sz](?:ers?|ing|ation)|function|activity|phenotypes?)\\b", "gi");

function phenotypePhrases(line) {
  const out = [];
  for (const m of line.matchAll(PHENO_PHRASE)) {
    const text = m[0].toLowerCase();
    const isFunction = /function|activity/.test(m[1].toLowerCase());
    const terms = new Set();
    const oldNaming = /extensive/.test(text);
    if (/ultra[- ]?rapid/.test(text)) {
      terms.add("ultrarapid");
      if (oldNaming) terms.add("rapid");
    }
    if (/\brapid\b/.test(text.replace(/ultra[- ]?rapid/g, " "))) terms.add("rapid");
    if (/\bextensive\b|\bnormal\b/.test(text)) terms.add("normal");
    if (/\bintermediate\b/.test(text)) terms.add("intermediate");
    if (/\bpoor\b/.test(text)) terms.add("poor");
    if (isFunction && /\bdecreased\b|\breduced\b/.test(text)) terms.add("decreased function");
    if (isFunction && /\bincreased\b/.test(text)) terms.add("increased function");
    if (terms.size) out.push({ terms: [...terms], at: m.index, end: m.index + m[0].length });
  }
  // A loss-of-function carrier is an intermediate or poor metabolizer in CPIC terms.
  const lof = /\bloss[- ]of[- ]function\b/i.exec(line);
  if (lof && /carrier|allele/i.test(line)) out.push({ terms: ["intermediate", "poor"], at: lof.index, end: lof.index + lof[0].length });
  return out;
}

// What a genetic report has to say, in the words trials use for it. Only what the line
// states is returned: "pathogenic" is never read into a line that only says "mutation".
// "Two pathogenic variants" and "both copies" mean biallelic only where the line names
// one gene, because "two variants in BRCA1 or BRCA2" is not.
function variantStatusIn(line, geneCount = 1) {
  const text = line.toLowerCase();
  const out = new Set();
  if (/\bpathogenic\b|\bdeleterious\b/.test(text)) out.add("pathogenic");
  if (/\bbenign\b/.test(text)) out.add("benign");
  if (/\bbiallelic\b|\bhomozygous\b|\bcompound heterozygous\b|\btwo \(biallelic\)|\bat least two\b[^.]{0,30}\bvariants?\b/.test(text)) out.add("biallelic");
  if (geneCount === 1 && (/\b(?:two|2)\s+(?:[a-z-]+\s+){0,3}(?:variants|mutations|alleles)\b/.test(text) || /\bboth (?:copies|alleles|chromosomes)\b/.test(text))) out.add("biallelic");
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

// Exons a line names, as ranges. Only "to", "through" and a dash make a range; a list
// joined by commas, "and" or "or" is a list: "exons 45 or 53" is two exons, not 45 to 53,
// and "exons 45, 51 and 53" is three. Neighbouring exons are written as one range, so
// "exons 8 and/or 9" stays 8-9.
function exonsIn(line) {
  const numbers = new Set();
  const ranges = [];
  const NUM = "(\\d{1,3})(?:\\s*(?:to|through|thru|-|–)\\s*(\\d{1,3}))?";
  const list = new RegExp(`\\bexons?\\s+${NUM}((?:\\s*(?:,|\\band/or\\b|\\bor\\b|\\band\\b)\\s*(?:exons?\\s+)?\\d{1,3}(?:\\s*(?:to|through|thru|-|–)\\s*\\d{1,3})?)*)`, "gi");
  for (const m of line.matchAll(list)) {
    const items = [`${m[1]}${m[2] ? `-${m[2]}` : ""}`];
    for (const more of (m[3] || "").matchAll(new RegExp(NUM, "g"))) items.push(`${more[1]}${more[2] ? `-${more[2]}` : ""}`);
    for (const item of items) {
      const [a, b] = item.split("-").map(Number);
      if (b === undefined || Number.isNaN(b)) numbers.add(a);
      else ranges.push(a <= b ? [a, b] : [b, a]);
    }
  }
  // Single exons next to each other join into one range.
  const singles = [...numbers].sort((x, y) => x - y);
  for (let i = 0; i < singles.length; i += 1) {
    let j = i;
    while (j + 1 < singles.length && singles[j + 1] === singles[j] + 1) j += 1;
    ranges.push([singles[i], singles[j]]);
    i = j;
  }
  return [...new Set(ranges.map(([a, b]) => `${a}-${b}`))];
}

// Bars that decide entry to a newer-therapy trial before any gene result does.
const THERAPY_BARS = [
  {
    kind: "a gene therapy already received",
    // "Prior to gene therapy dosing" is about timing, not history, so it is dropped
    // first. In an inclusion line the bar needs words that say the person must NOT have
    // had one ("naive to gene therapy", "no prior gene therapy"), because an inclusion
    // line that says "received gene therapy previously" asks for the opposite.
    test: (t, ctx = {}) => {
      const s = t.replace(/\b(?:prior to|before|ahead of|in preparation for)\s+(?:the\s+|any\s+|study\s+)?(?:[a-z-]+\s+){0,2}?gene (?:therapy|therapies|transfer)\b(?:\s+(?:administration|dosing|dose|infusion|treatment))?/g, " ");
      if (!/\bgene (?:therapy|therapies|transfer|transfer drug)\b/.test(s)) return false;
      const naive = /\bna[iï]ve\b/.test(s);
      const history = /\bprior\b|\bprevious\b|\bpreviously\b|\bhistory of\b|\balready\b|\bcurrent or prior\b|\breceived\b/.test(s);
      if (ctx.section === "exclusion") return history;
      return naive || (history && /\b(?:no|not|never|without)\b/.test(s));
    },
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

// A section heading at the start of a line: "Exclusion Criteria:", "Key Inclusion
// Criteria", "Exclusion:", "\<Exclusion Criteria\>". Text that only mentions the words
// ("meets none of the exclusion criteria below") is not a heading.
const HEADING = /^\s*(?:\\?<|#+\s*|\*\*)?\s*(?:(?:key|main|major|general|additional|other|specific)\s+)?(inclusion|exclusion)(?:\s+criteria)?(?:\s*\([^)]{0,40}\))?\s*(?:\\?>|\*\*)?\s*(?::\s*(?:\*\*)?\s*(.*))?$/i;

// Each line with the section it sits under: inclusion, exclusion, or unknown when the
// text has no heading at all, so nothing is guessed about which way the line points.
// Lines above an exclusion heading, where the text has no inclusion heading, are its
// inclusion criteria under another name ("Prospective Cohort:"), as registries write them.
function sectionedLines(criteria) {
  const all = String(criteria || "").split(/\n+/);
  const headings = all.map((raw) => { const h = HEADING.exec(raw); return h && raw.trim().length <= 120 ? h[1].toLowerCase() : null; });
  let section = !headings.includes("inclusion") && headings.includes("exclusion") ? "inclusion" : "unknown";
  const out = [];
  for (const raw of all) {
    const h = HEADING.exec(raw);
    if (h && raw.trim().length <= 120) {
      section = h[1].toLowerCase();
      if (h[2] && h[2].trim()) out.push({ section, raw: h[2] });
      continue;
    }
    out.push({ section, raw });
  }
  return out;
}

// Words a line uses to say it is an exclusion itself: "CYP2C19 poor metabolizers are
// excluded". They decide the line's way even under an inclusion heading.
const SAYS_EXCLUDED = /\b(?:(?:are|is|will be|shall be|must be|to be|be)\s+)?(?:excluded|ineligible|not eligible|not allowed|not permitted)\b|\b(?:cannot|can not|may not|will not|must not) (?:participate|enrol|enroll|join|be enrolled|be included)\b/gi;
// A negation, and what it can turn round when it stands just before it.
const NEGATION = /\b(?:not|no|non|without|never|neither|nor|none|lacking|lack of|absence of|absent|negative for|free of|other than|except)\b|n['’]t\b/gi;
const RESULT_TARGET = /\b(?:pathogenic|deleterious|benign|variants?|mutations?|alleles?|carriers?|carrying|genotypes?|loss[- ]of[- ]function|biallelic|heterozygous|homozygous)\b|\*\d/gi;

// Whether a negation stands within a few words before a stated result. Such a line is
// not read as a rule either way, because "not CYP2C19 poor metabolizers" and "not
// previously treated CYP2C19 poor metabolizers" look alike to a reader of words.
function negatedResult(line, phrases) {
  const targets = [...phrases.map((p) => p.at), ...[...line.matchAll(RESULT_TARGET)].map((m) => m.index)];
  for (const n of line.matchAll(NEGATION)) {
    const end = n.index + n[0].length;
    if (targets.some((t) => t >= n.index && t - end <= 40)) return true;
  }
  return false;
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

// Every gene a line names, with where in the line its symbol stands.
function genesIn(line) {
  const hits = [];
  const seen = new Set();
  const push = (raw, at) => {
    const gene = String(raw).toUpperCase().replace(/^HLA[- ]?/, "HLA-");
    // "variants in the HLA-B gene" can catch "HLA" alone; HLA-B itself is found anyway.
    if (NOT_GENES.has(gene) || !/[A-Z]/.test(gene) || gene === "HLA-") return;
    const key = `${gene}@${at}`;
    if (seen.has(key)) return;
    seen.add(key);
    hits.push({ gene, at, end: at + String(raw).length });
  };
  const groupAt = (m) => m.index + m[0].indexOf(m[1]);
  for (const m of line.matchAll(GENE_RE)) push(m[1], m.index);
  for (const m of line.toLowerCase().matchAll(NAME_IN_WORDS_RE)) {
    const symbol = GENE_NAMES_IN_WORDS[m[1]];
    if (symbol) push(symbol, m.index);
  }
  for (const re of NAMED_GENE_PATTERNS) for (const m of line.matchAll(re)) push(m[1], groupAt(m));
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

// The genes a phenotype phrase belongs to. It is the gene just before it ("CYP2C19 poor
// metabolizers"), or the one it names after it ("poor metabolizers of CYP2C19"), with
// every gene joined to that one in a list ("CYP2C19 or CYP2D6 poor metabolizers").
function phraseOwners(line, phrase, hits) {
  const inside = hits.filter((h) => h.at >= phrase.at && h.end <= phrase.end);
  if (inside.length) return [...new Set(inside.map((h) => h.gene))];
  const after = new RegExp(`^\\s*(?:of|for|in)\\s+(?:the\\s+)?`, "i").exec(line.slice(phrase.end));
  if (after) {
    const next = hits.find((h) => h.at >= phrase.end && h.at <= phrase.end + after[0].length + 1);
    if (next) return [next.gene];
  }
  const before = hits.filter((h) => h.end <= phrase.at);
  let owner;
  if (before.length && phrase.at - before[before.length - 1].end <= 60) owner = before[before.length - 1];
  else owner = hits.reduce((best, h) => (Math.abs(h.at - phrase.at) < Math.abs(best.at - phrase.at) ? h : best), hits[0]);
  const owners = [owner];
  let i = hits.indexOf(owner);
  while (i > 0 && /^\s*(?:,|\/|or|and|and\/or)\s*$/i.test(line.slice(hits[i - 1].end, hits[i].at))) {
    owners.unshift(hits[i - 1]);
    i -= 1;
  }
  return [...new Set(owners.map((h) => h.gene))];
}

// The rules about gene results, per section, with the study's own words.
export function geneticRules(criteria) {
  const rules = [];
  const otherMentions = [];
  const therapyNotes = [];
  for (const { section: heading, raw } of sectionedLines(criteria)) {
    const line = cleanLine(raw);
    if (!line) continue;
    const lower = line.toLowerCase();
    // Which way the line points: its heading, unless it says "excluded" itself.
    const exclusionWords = [...line.matchAll(SAYS_EXCLUDED)];
    const rest = line.replace(SAYS_EXCLUDED, " ");
    let section = exclusionWords.length ? "exclusion" : heading;
    const barSection = section === "unknown" ? "inclusion" : section;
    for (const bar of THERAPY_BARS) {
      if (bar.test(lower, { section: barSection })) therapyNotes.push({ kind: bar.kind, section: barSection, means: bar.means, text: line.slice(0, 200) });
    }
    const hits = genesIn(line);
    if (!hits.length) {
      // "DMD patients with any mutations affecting: exons 1 through 17" names exons but
      // no gene. The exons are kept, under "?", rather than guessed at or dropped.
      const loose = exonsIn(line);
      if (!loose.length) continue;
      rules.push({ gene: "?", section: section === "unknown" ? "unclear" : section, phenotypes: [], alleles: [], variants: [], exons: loose, kind: "exon", text: line.slice(0, 200) });
      continue;
    }
    const genes = [...new Set(hits.map((h) => h.gene))];
    const phrases = phenotypePhrases(line);
    const phenotypes = [...new Set(phrases.flatMap((p) => p.terms))];
    const alleles = [...new Set(line.match(/\*\d+(?::\d+)*[A-Z]?/g) || [])];
    const variants = variantStatusIn(line, genes.length);
    const exons = exonsIn(line);
    const report = needsReport(line);
    if (!RESULT_WORDS.test(line) || (!phenotypes.length && !alleles.length && !variants.length && !exons.length && !report)) {
      otherMentions.push({ genes, section: heading, text: line.slice(0, 200) });
      continue;
    }
    // A line with no heading above it, or with a negation just before its result, is
    // kept as a rule the reader could not read for certain, never turned into a guess.
    if (section === "unknown" || negatedResult(rest, phenotypePhrases(rest))) section = "unclear";
    const perGene = new Map();
    const entry = (gene) => {
      const e = perGene.get(gene) || { phenotypes: new Set(), alleles: new Set(), variants: new Set(), exons: new Set() };
      perGene.set(gene, e);
      return e;
    };
    for (const p of phrases) for (const g of phraseOwners(line, p, hits)) for (const t of p.terms) entry(g).phenotypes.add(t);
    // An allele belongs to the gene written nearest to it ("CYP2C19*2").
    for (const a of alleles) {
      const at = line.indexOf(a);
      const owner = hits.reduce((best, h) => (Math.abs(h.end - at) < Math.abs(best.end - at) ? h : best), hits[0]);
      entry(owner.gene).alleles.add(a);
    }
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
    for (const gene of genes) if (!perGene.has(gene)) otherMentions.push({ genes: [gene], section: heading, text: line.slice(0, 200) });
  }
  const seen = new Set();
  const notes = therapyNotes.filter((n) => !seen.has(n.kind + n.text) && seen.add(n.kind + n.text));
  return { rules, otherMentions, therapyNotes: notes };
}

// One short line the visitor's own site can check, such as
//   NCT05926271 CYP2C19 in:normal,rapid,ultrarapid ex:poor,intermediate
//   NCT07627971 GJB2 var-in:biallelic,pathogenic bars:a_gene_therapy_already_received
//   NCT00000001 CYP2C19 allele-in:2,3
//   NCT00000002 CYP2C19 unclear:phenotype
// allele-in and allele-ex carry star alleles by number, with HLA's colons as dashes
// (HLA-B*57:01 is 57-01). unclear says the study has a rule
// about that gene that the reader could not read for certain, of the kinds named, so the
// visitor's site answers cannot_tell for it rather than a guess.
const slug = (s) => s.replace(/ /g, "_");

export function prescreenCode(nctId, rules, therapyNotes = []) {
  const byGene = new Map();
  for (const r of rules) {
    const g = byGene.get(r.gene) || { in: new Set(), ex: new Set(), alleleIn: new Set(), alleleEx: new Set(), varIn: new Set(), varEx: new Set(), exonIn: new Set(), exonEx: new Set(), unclear: new Set() };
    byGene.set(r.gene, g);
    if (r.section === "unclear") {
      if (r.phenotypes.length || (r.alleles || []).length) g.unclear.add("phenotype");
      if (r.variants.length || (r.needsReport && !r.phenotypes.length && !r.exons.length)) g.unclear.add("variant");
      if (r.exons.length) g.unclear.add("exon");
      continue;
    }
    const inc = r.section === "inclusion";
    for (const p of r.phenotypes) g[inc ? "in" : "ex"].add(slug(p));
    // Alleles beside a phenotype are its examples ("poor metabolizer (e.g., *2/*2)"), so
    // they go into the code only where the rule names no phenotype.
    if (!r.phenotypes.length) for (const a of r.alleles || []) g[inc ? "alleleIn" : "alleleEx"].add(a.replace("*", "").replace(/:/g, "-").toLowerCase());
    for (const v of r.variants) g[inc ? "varIn" : "varEx"].add(slug(v));
    for (const x of r.exons) g[inc ? "exonIn" : "exonEx"].add(x);
    // A gene the study asks for a lab report on, with no result named to compare.
    if (r.needsReport && !r.phenotypes.length && !r.variants.length && !r.exons.length && !(r.alleles || []).length) {
      g[inc ? "varIn" : "varEx"].add("report_required");
    }
  }
  const field = (name, set) => (set.size ? `${name}:${[...set].join(",")}` : "");
  const parts = [...byGene]
    .map(([gene, g]) => [
      gene,
      field("in", g.in), field("ex", g.ex),
      field("allele-in", g.alleleIn), field("allele-ex", g.alleleEx),
      field("var-in", g.varIn), field("var-ex", g.varEx),
      field("exon-in", g.exonIn), field("exon-ex", g.exonEx),
      field("unclear", g.unclear),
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
