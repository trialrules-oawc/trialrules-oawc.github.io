// Measures TrialRules' gene-rule reader against real recruiting studies, in two sets.
//   bench/cases.json       every recruiting study whose criteria mention a metabolizer,
//                          as ClinicalTrials.gov listed them on 20 Dec 2026.
//   bench/rare-cases.json  ten recruiting rare-disease and gene-therapy studies, read on
//                          21 Dec 2026, which pick people by what a genetic report found.
//   node bench/run.mjs           reads the saved criteria
//   node bench/run.mjs --live    reads the full criteria from ClinicalTrials.gov now
// It prints what the reader found for each study and the totals, and exits 1 when a saved
// case no longer reads the same, so a change that breaks the reader is caught. Expected
// values were checked by hand against each study's own page.
import { readFile } from "node:fs/promises";
import { geneticRules, prescreenCode } from "../prescreen.js";

const live = process.argv.includes("--live");

async function criteriaFor(c) {
  if (!live) return c.criteria;
  const url = `https://clinicaltrials.gov/api/v2/studies/${c.nctId}?format=json&fields=EligibilityModule`;
  const res = await fetch(url);
  if (!res.ok) throw new Error(`${c.nctId}: HTTP ${res.status}`);
  const study = await res.json();
  return study.protocolSection?.eligibilityModule?.eligibilityCriteria || "";
}

async function runSet(file, heading) {
  const set = JSON.parse(await readFile(new URL(file, import.meta.url), "utf8"));
  let found = 0;
  let same = 0;
  console.log(`\n${heading}`);
  for (const c of set.studies) {
    const criteria = await criteriaFor(c);
    const { rules, otherMentions, therapyNotes } = geneticRules(criteria);
    const code = prescreenCode(c.nctId, rules, therapyNotes).replace(c.nctId, "").trim();
    if (code) found += 1;
    const matches = code === c.expect;
    if (matches) same += 1;
    const extras = [
      otherMentions.length ? `${otherMentions.length} line(s) name a gene without a result` : "",
      rules.some((r) => r.kind === "variant") ? "variant rule" : "",
      therapyNotes.length ? `${therapyNotes.length} bar(s) on entry` : "",
    ].filter(Boolean);
    console.log(`${matches ? "same " : "DIFF "} ${c.nctId}  ${code || "(no rule about a gene result)"}` +
      `${matches ? "" : `   expected: ${c.expect || "(none)"}`}${extras.length ? `   [${extras.join("; ")}]` : ""}`);
  }
  console.log(`${set.studies.length} recruiting studies (${live ? "read live just now" : `criteria saved ${set.readOn}`}). ` +
    `Something was read in ${found}. ${same} of ${set.studies.length} match the hand-checked expectation.`);
  return same === set.studies.length;
}

const a = await runSet("./cases.json", "Studies that pick people by how fast they process a medicine");
const b = await runSet("./rare-cases.json", "Rare-disease and gene-therapy studies, which pick people by what a report found");

console.log(`
What it does and does not do:
  It reads two kinds of rule: a phenotype ("CYP2C19 poor metabolizers are excluded") and
  a variant ("two (biallelic) pathogenic variants in the GJB2 gene"), and the bars that
  decide entry to a gene-therapy trial first: a gene therapy already received, antibodies
  to the carrier virus, and other treatment already given for the same gene.
  It reports a study's own spelling, never a corrected one: NCT06680934 writes CAPB2 in
  one line and CABP2 in the other, and both are shown as they stand.
  It does not guess. A line that names a gene with no result ("inhibitors of CYP2D6") is
  counted as a gene named without a result. A gene written in words is only turned into a
  symbol where the name is in the HGNC register; otherwise it is left alone.
  Where one line puts a variant rule and a list of genes together, every gene in that list
  carries the rule, which can be wider than the study means. The study's own words are
  shown beside every rule so that the reader can see this.`);

if (!live && !(a && b)) process.exitCode = 1;
