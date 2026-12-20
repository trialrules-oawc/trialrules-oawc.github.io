// Measures TrialNode's gene-rule reader against every recruiting study whose eligibility
// criteria mention a metabolizer, as ClinicalTrials.gov listed them on 20 Dec 2026.
//   node bench/run.mjs           reads the saved criteria in bench/cases.json
//   node bench/run.mjs --live    reads the full criteria from ClinicalTrials.gov now
// It prints what each study's criteria say, what the reader found, and the totals.
// It exits 1 when a saved case no longer reads the same, so a change that breaks the
// reader is caught. Expected values were checked by hand against each study's own page.
import { readFile } from "node:fs/promises";
import { geneticRules, prescreenCode } from "../prescreen.js";

const live = process.argv.includes("--live");
const cases = JSON.parse(await readFile(new URL("./cases.json", import.meta.url), "utf8"));

async function criteriaFor(c) {
  if (!live) return c.criteria;
  const url = `https://clinicaltrials.gov/api/v2/studies/${c.nctId}?format=json&fields=EligibilityModule`;
  const res = await fetch(url);
  if (!res.ok) throw new Error(`${c.nctId}: HTTP ${res.status}`);
  const study = await res.json();
  return study.protocolSection?.eligibilityModule?.eligibilityCriteria || "";
}

let found = 0;
let same = 0;
const rows = [];
for (const c of cases.studies) {
  const criteria = await criteriaFor(c);
  const { rules, otherMentions } = geneticRules(criteria);
  const code = prescreenCode(c.nctId, rules).replace(`${c.nctId} `, "").replace(c.nctId, "");
  if (code) found += 1;
  const matches = code === c.expect;
  if (matches) same += 1;
  rows.push({ nctId: c.nctId, read: code || "(no rule about a gene result)", expected: c.expect || "(none)", matches, namedOnly: otherMentions.length });
}

for (const r of rows) {
  console.log(`${r.matches ? "same " : "DIFF "} ${r.nctId}  ${r.read}${r.matches ? "" : `   expected: ${r.expected}`}${r.namedOnly ? `   [${r.namedOnly} line(s) name a gene without a result]` : ""}`);
}
console.log(`\n${cases.studies.length} recruiting studies (${live ? "read live just now" : `criteria saved ${cases.readOn}`}).`);
console.log(`A gene rule was read in ${found}. ${same} of ${cases.studies.length} match the hand-checked expectation.`);
console.log("What it does not do: a study that selects by a mutation rather than a metabolizer type, such as NCT07043270's BRCA1/2 line, is reported as a gene named without a result, never guessed at. Lines about medicines that act on a gene (\"inhibitors of CYP2D6\") are counted the same way, not as rules.");
if (!live && same !== cases.studies.length) process.exitCode = 1;
