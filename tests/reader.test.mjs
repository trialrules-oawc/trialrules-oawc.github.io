// How the gene-rule reader reads the ways trials word a rule, and the shape of every
// code it makes. No network: each input is criteria text.
// Run: node --test --test-force-exit tests/reader.test.mjs
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { GENES, geneticRules, prescreenCode } from "../prescreen.js";

const code = (text, id = "NCT00000001") => {
  const r = geneticRules(text);
  return prescreenCode(id, r.rules, r.therapyNotes).replace(id, "").trim();
};

// The grammar of a prescreenCode as the visitor's site parses it: a gene token, then
// fields. Every code the reader makes must fit it, or the visitor's site refuses the code.
const GENE_TOKEN = /^(?:\?|[A-Z][A-Z0-9]{1,8}(?:-[A-Z0-9]{1,3})?)$/;
const PHENO = new Set(["poor", "intermediate", "normal", "rapid", "ultrarapid", "decreased_function", "increased_function"]);
const VARIANT = new Set(["pathogenic", "benign", "biallelic", "heterozygous", "germline", "somatic", "deletion", "a_variant_of_any_kind", "report_required"]);
const BARS = new Set(["a_gene_therapy_already_received", "antibodies_to_the_carrier_virus", "other_treatment_already_received_for_the_same_gene"]);
function fitsGrammar(full) {
  const m = /^(NCT\d{8})(?:\s+(.*))?$/.exec(full);
  if (!m || full.length > 600) return `not a code: ${full}`;
  let gene = null;
  for (const token of (m[2] || "").split(/\s+/).filter(Boolean)) {
    const bars = /^bars:([a-z_,]+)$/.exec(token);
    if (bars) { if (bars[1].split(",").some((b) => !BARS.has(b))) return `unknown bar in ${token}`; gene = null; continue; }
    const f = /^(in|ex|allele-in|allele-ex|var-in|var-ex|exon-in|exon-ex|unclear):([a-z0-9_,-]+)$/.exec(token);
    if (!f) { if (!GENE_TOKEN.test(token)) return `bad gene token ${token}`; gene = token; continue; }
    if (!gene) return `field before a gene: ${token}`;
    const terms = f[2].split(",");
    const ok = {
      in: (t) => PHENO.has(t), ex: (t) => PHENO.has(t),
      "allele-in": (t) => /^\d{1,3}(?:-\d{1,3}){0,3}[a-z]?$/.test(t), "allele-ex": (t) => /^\d{1,3}(?:-\d{1,3}){0,3}[a-z]?$/.test(t),
      "var-in": (t) => VARIANT.has(t), "var-ex": (t) => VARIANT.has(t),
      "exon-in": (t) => /^\d{1,3}-\d{1,3}$/.test(t), "exon-ex": (t) => /^\d{1,3}-\d{1,3}$/.test(t),
      unclear: (t) => ["phenotype", "variant", "exon"].includes(t),
    }[f[1]];
    if (terms.some((t) => !ok(t))) return `bad term in ${token}`;
  }
  return "";
}

test("a line that says its people are excluded is read as an exclusion, with or without a heading", () => {
  assert.equal(code("CYP2C19 poor metabolizers are excluded"), "CYP2C19 ex:poor");
  assert.equal(code("Inclusion Criteria:\n* Patients who are CYP2C19 poor metabolizers will be excluded"), "CYP2C19 ex:poor");
});

test("a negation just before a stated result is never turned into a rule either way", () => {
  assert.equal(code("Inclusion Criteria:\n* Participants who are not CYP2C19 poor metabolizers"), "CYP2C19 unclear:phenotype");
  assert.equal(code("Inclusion Criteria:\n* No pathogenic variant in the GJB2 gene"), "GJB2 unclear:variant");
  assert.equal(code("Inclusion Criteria:\n* Negative for a pathogenic BRCA1 variant"), "BRCA1 unclear:variant");
  assert.equal(code("Exclusion Criteria:\n* Patients without a CYP2D6 poor metabolizer genotype"), "CYP2D6 unclear:phenotype");
});

test("a negation that is about something else leaves the rule as it was", () => {
  assert.equal(code("Exclusion Criteria:\n* Deletion mutation predicted to not express exons 42 to 45 in the DMD gene as documented by a genetic report"), "DMD var-ex:deletion exon-ex:42-45");
  assert.equal(code("Inclusion Criteria:\n* CYP2C19 extensive or ultra-rapid metabolizer\n* Not taking any medication known to change clopidogrel levels"), "CYP2C19 in:ultrarapid,rapid,normal");
});

test("two variants, two copies or both copies in one gene mean biallelic; across two genes they do not", () => {
  for (const t of ["Two pathogenic variants in the GJB2 gene", "2 pathogenic variants in the GJB2 gene", "pathogenic variants on both copies of the GJB2 gene"]) {
    assert.equal(code(`Inclusion Criteria:\n* ${t}`), "GJB2 var-in:pathogenic,biallelic", t);
  }
  assert.equal(code("Inclusion Criteria:\n* Two pathogenic variants in BRCA1 or BRCA2"), "BRCA1 var-in:pathogenic BRCA2 var-in:pathogenic");
});

test("HLA genes keep one hyphen, and the rest of the study's code survives them", () => {
  assert.equal(code("Exclusion Criteria:\n* CYP2C19 poor metabolizers\n* Documented carrier of HLA-B*57:01"), "CYP2C19 ex:poor HLA-B allele-ex:57-01");
  assert.equal(code("Exclusion Criteria:\n* HLA B*58:01 carrier"), "HLA-B allele-ex:58-01");
});

test("genes joined in a list share the phenotype after them, and each repeat is read", () => {
  assert.equal(code("Exclusion Criteria:\n* CYP2C19 or CYP2D6 poor metabolizers"), "CYP2C19 ex:poor CYP2D6 ex:poor");
  assert.equal(code("Exclusion Criteria:\n* CYP2C19, CYP2D6 and CYP2C9 poor metabolizers"), "CYP2C19 ex:poor CYP2D6 ex:poor CYP2C9 ex:poor");
  assert.equal(code("Exclusion Criteria:\n* CYP2C19 poor metabolizers and CYP2D6 poor metabolizers"), "CYP2C19 ex:poor CYP2D6 ex:poor");
  assert.equal(code("Exclusion Criteria:\n* CYP2C19 poor metabolizers and CYP2D6 intermediate metabolizers"), "CYP2C19 ex:poor CYP2D6 ex:intermediate");
  assert.equal(code("Exclusion Criteria:\n* Poor CYP2C9 metabolizer"), "CYP2C9 ex:poor");
  assert.equal(code("Inclusion Criteria:\n* Must be normal or ultrarapid metabolizer for cytochrome P450 (CYP) 2D6"), "CYP2D6 in:ultrarapid,normal");
});

test("only a heading at the start of a line changes the section", () => {
  assert.equal(code("Inclusion:\n* CYP2C19 normal metabolizers\nExclusion:\n* CYP2C19 poor metabolizers"), "CYP2C19 in:normal ex:poor");
  assert.equal(code("Inclusion Criteria:\n* Meets none of the exclusion criteria below\n* CYP2C19 poor metabolizers\nExclusion Criteria:\n* Pregnancy"), "CYP2C19 in:poor");
  assert.equal(code("Key Inclusion Criteria:\n* CYP2C19 poor metabolizer\nKey Exclusion Criteria:\n* CYP2C19 normal metabolizer"), "CYP2C19 in:poor ex:normal");
  assert.equal(code("\\<Inclusion Criteria\\>\n1. CYP2C19 extensive metabolizer\n\\<Exclusion Criteria\\>\n1. CYP2C19 poor metabolizer"), "CYP2C19 in:normal ex:poor");
  assert.equal(code("Inclusion criteria: CYP2C19 poor metabolizer\nExclusion criteria: CYP2C19 normal metabolizer"), "CYP2C19 in:poor ex:normal");
});

test("text with no heading at all gives no rule a direction", () => {
  assert.equal(code("* CYP2C19 poor metabolizer"), "CYP2C19 unclear:phenotype");
  // Lines above an exclusion heading, with no inclusion heading, are the inclusion list.
  assert.equal(code("Prospective Cohort:\n1. Documentation of a pathogenic variant of the LAMP2 gene\nKey Exclusion Criteria:\n1. Pregnancy"), "LAMP2 var-in:pathogenic");
});

test("an exon list is a list; only to, through and a dash make a range", () => {
  assert.equal(code("Inclusion Criteria:\n* Confirmed DMD gene mutation in exons 45 or 53"), "DMD var-in:a_variant_of_any_kind exon-in:45-45,53-53");
  assert.equal(code("Inclusion Criteria:\n* Confirmed DMD gene mutation in exons 45, 51 and 53"), "DMD var-in:a_variant_of_any_kind exon-in:45-45,51-51,53-53");
  assert.equal(code("Exclusion Criteria:\n* Deletion of exons 8 and/or 9 in the DMD gene"), "DMD var-ex:deletion exon-ex:8-9");
  assert.equal(code("Exclusion Criteria:\n* Deletion of exons 1 to 11, exons 42 through 45, or exons 57-69 in the DMD gene"), "DMD var-ex:deletion exon-ex:1-11,42-45,57-69");
  assert.equal(code("Inclusion Criteria:\n* Confirmed dystrophin gene mutation amenable to exon 44 skipping"), "DMD var-in:a_variant_of_any_kind exon-in:44-44");
});

test("phenotype words count only for the thing they describe", () => {
  assert.equal(code("Inclusion Criteria:\n* CYP2C19 genotype determined by a rapid point-of-care test"), "");
  assert.equal(code("Inclusion Criteria:\n* CYP2C19 genotype known and normal liver function"), "");
  assert.equal(code("Exclusion Criteria:\n* SLCO1B1 decreased function genotype"), "SLCO1B1 ex:decreased_function");
  assert.equal(code("Exclusion Criteria:\n* DPYD deficiency (poor or intermediate metabolizer) as determined by sequencing"), "DPYD ex:intermediate,poor");
});

test("a star-allele rule reaches the code, and alleles beside a phenotype stay its examples", () => {
  assert.equal(code("Inclusion Criteria:\n* Carriers of the CYP2C19*2 or CYP2C19*3 allele"), "CYP2C19 allele-in:2,3");
  assert.equal(code("Exclusion Criteria:\n* Predicted poor metabolizer of clopidogrel based on CYP2C19 genotyping (e.g., \\*2/\\*2 or \\*3/\\*3),"), "CYP2C19 ex:poor");
});

test("a gene therapy already received is a bar only where the study rules it out", () => {
  assert.equal(code("Inclusion Criteria:\n* Received gene therapy previously in study DEMO-101"), "");
  assert.equal(code("Inclusion Criteria:\n* Stable corticosteroid dose for 12 weeks prior to gene therapy administration"), "");
  assert.equal(code("Exclusion Criteria:\n* Acute infection that is not expected to resolve before gene therapy administration."), "");
  assert.equal(code("Inclusion Criteria:\n* Naive to gene therapy"), "bars:a_gene_therapy_already_received");
  assert.equal(code("Inclusion Criteria:\n* No prior gene therapy"), "bars:a_gene_therapy_already_received");
  assert.equal(code("Exclusion Criteria:\n* Previous treatment cell or gene therapy."), "bars:a_gene_therapy_already_received");
  assert.equal(code("Exclusion Criteria:\n* A history of gene therapy administration."), "bars:a_gene_therapy_already_received");
});

test("the saved real studies still read as hand-checked", () => {
  for (const file of ["cases.json", "rare-cases.json"]) {
    const set = JSON.parse(readFileSync(new URL(`../bench/${file}`, import.meta.url), "utf8"));
    for (const s of set.studies) assert.equal(code(s.criteria, s.nctId), s.expect, s.nctId);
  }
});

test("every code the reader makes fits the grammar the visitor's site reads", () => {
  const texts = [];
  for (const file of ["cases.json", "rare-cases.json"]) texts.push(...JSON.parse(readFileSync(new URL(`../bench/${file}`, import.meta.url), "utf8")).studies.map((s) => s.criteria));
  for (const gene of GENES) {
    texts.push(`Inclusion Criteria:\n* ${gene} normal metabolizer\nExclusion Criteria:\n* ${gene} poor metabolizer\n* Documented ${gene}*2 carrier\n* Two pathogenic variants in the ${gene} gene`);
    texts.push(`* not a ${gene} poor metabolizer`);
  }
  for (const t of texts) {
    const r = geneticRules(t);
    const full = prescreenCode("NCT00000001", r.rules, r.therapyNotes);
    assert.equal(fitsGrammar(full), "", full);
  }
});
