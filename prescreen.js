// Reads a study's own eligibility text from ClinicalTrials.gov and lists the rules about
// gene results, so a visitor's own browser can compare them with their result. TrialNode
// never receives anything about the visitor: the only input is a public NCT ID.

// Pharmacogenes and other genes that trials select people by.
export const GENES = [
  "CYP2C19", "CYP2D6", "CYP2C9", "CYP3A5", "CYP3A4", "CYP2B6", "SLCO1B1", "VKORC1",
  "DPYD", "TPMT", "NUDT15", "UGT1A1", "HLA-B", "HLA-A", "G6PD", "NAT2", "ABCG2",
  "BRCA1", "BRCA2", "APOE",
];

const GENE_RE = new RegExp(`\\b(${GENES.map((g) => g.replace("-", "[- ]?")).join("|")})\\b`, "gi");

// Words that make a line a rule about a gene RESULT, not about drugs that act on a gene.
const RESULT_WORDS = /metaboli[sz]er|function|genotype|carrier|allele|variant|mutation|\*\d+/i;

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

// Where each phenotype's own words sit in the line, for the nearest-gene rule above.
const PHENOTYPE_WORD = {
  ultrarapid: "ultra", rapid: "rapid", normal: "normal", intermediate: "intermediate",
  poor: "poor", "decreased function": "decreased", "increased function": "increased",
};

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

// The rules about gene results, per section, with the study's own words.
export function geneticRules(criteria) {
  const sections = splitSections(criteria);
  const rules = [];
  const otherMentions = [];
  for (const [section, body] of Object.entries(sections)) {
    for (const raw of body.split(/\n+/)) {
      const line = cleanLine(raw);
      if (!line) continue;
      const hits = [...line.matchAll(GENE_RE)].map((g) => ({ gene: g[1].toUpperCase().replace(/^HLA ?/, "HLA-"), at: g.index }));
      if (!hits.length) continue;
      const genes = [...new Set(hits.map((h) => h.gene))];
      const phenotypes = phenotypesIn(line);
      const alleles = [...new Set(line.match(/\*\d+[A-Z]?/g) || [])];
      if (!RESULT_WORDS.test(line) || (!phenotypes.length && !alleles.length)) {
        otherMentions.push({ genes, section, text: line.slice(0, 200) });
        continue;
      }
      // One line can name several genes ("DPYD variants ... UGT1A1 genotyping"). A result
      // belongs to the gene nearest to the words that state it, not to every gene named.
      const owner = (needle) => {
        const at = line.toLowerCase().indexOf(needle);
        if (at < 0 || hits.length === 1) return hits[0].gene;
        return hits.reduce((best, h) => (Math.abs(h.at - at) < Math.abs(best.at - at) ? h : best), hits[0]).gene;
      };
      const perGene = new Map();
      const add = (gene, key, value) => {
        const e = perGene.get(gene) || { phenotypes: new Set(), alleles: new Set() };
        e[key].add(value);
        perGene.set(gene, e);
      };
      for (const p of phenotypes) add(owner(PHENOTYPE_WORD[p] || p), "phenotypes", p);
      for (const a of alleles) add(owner(a.toLowerCase()), "alleles", a);
      for (const [gene, e] of perGene) rules.push({ gene, section, phenotypes: [...e.phenotypes], alleles: [...e.alleles], text: line.slice(0, 200) });
      for (const gene of genes) if (!perGene.has(gene)) otherMentions.push({ genes: [gene], section, text: line.slice(0, 200) });
    }
  }
  return { rules, otherMentions };
}

// One short line the visitor's own site can check, such as
// "NCT05926271 CYP2C19 in:normal,rapid,ultrarapid ex:poor,intermediate".
export function prescreenCode(nctId, rules) {
  const byGene = new Map();
  for (const r of rules) {
    if (!r.phenotypes.length) continue;
    const g = byGene.get(r.gene) || { in: new Set(), ex: new Set() };
    for (const p of r.phenotypes) g[r.section === "inclusion" ? "in" : "ex"].add(p.replace(/ /g, "_"));
    byGene.set(r.gene, g);
  }
  const parts = [...byGene].map(([gene, g]) =>
    [gene, g.in.size ? `in:${[...g.in].join(",")}` : "", g.ex.size ? `ex:${[...g.ex].join(",")}` : ""].filter(Boolean).join(" "));
  return [nctId, ...parts].join(" ; ").replace(" ; ", " ");
}

export function readStudy(study) {
  const p = study?.protocolSection || {};
  const id = p.identificationModule?.nctId || "";
  const elig = p.eligibilityModule || {};
  const { rules, otherMentions } = geneticRules(elig.eligibilityCriteria);
  const ages = [elig.minimumAge, elig.maximumAge].filter(Boolean);
  return {
    nctId: id,
    title: p.identificationModule?.briefTitle || "",
    status: p.statusModule?.overallStatus || "",
    age: ages.length === 2 ? `${ages[0]} to ${ages[1]}` : elig.minimumAge ? `${elig.minimumAge} or older` : elig.maximumAge ? `up to ${elig.maximumAge}` : "not listed",
    sex: elig.sex === "FEMALE" ? "women only" : elig.sex === "MALE" ? "men only" : "all",
    geneticRules: rules,
    otherGeneMentions: otherMentions,
    prescreenCode: prescreenCode(id, rules),
    hasGeneticRule: rules.some((r) => r.phenotypes.length),
    eligibilityUrl: `https://clinicaltrials.gov/study/${id}#participation-criteria`,
  };
}
