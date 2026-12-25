# TrialRules

TrialRules (formerly TrialNode) is an agentic website that searches **live recruiting clinical trials on ClinicalTrials.gov** by gene and country. It is the partner site of [QuietGene](https://github.com/trijalgoel216-ai/quietgene-oawc), built for the Open Agentic Web Challenge.

- **Live site:** https://trialrules-oawc.github.io/
- **Network URL for callers:** https://trialrules-oawc.github.io/trialnode
- **Code:** https://github.com/trialrules-oawc/trialrules-oawc.github.io (until 25 December 2026 it was trialnode-agent/trialnode-oawc, which now holds only a forwarding page)

## What it does
- Searches the ClinicalTrials.gov v2 API from the visitor's browser, recruiting studies only.
- Its three shared actions ask only for a gene, a condition, a country or a study's public ID, and refuse any call that adds a field. Caller input is trimmed and filtered, and every study title is escaped before it is shown.
- If the live search fails, it shows one saved study (NCT05926271, checked 19 Dec 2026) labelled as a saved copy.
- Study records are written by each study's sponsor, so before the assistant reads one, any text in it that tries to give orders is withheld (`guard.js`). Before the visitor reads the assistant's answer, fixed code holds it back if it repeats a code word from a planted order, says it changed role, links to a site other than ClinicalTrials.gov, TrialRules or QuietGene, or says something about a study that the study's own record contradicts (recruiting, which sex it takes, whether it has a gene rule). Its bad-answer tests are recorded examples, not answers from a live model.

## Open to any site
`bridge/bridge-actions.js` shares three read-only actions with any origin (`callerOrigins: ["*"]`): `get_site_state`, `search_trials` and `get_prescreen_rules` (a study's own rules about gene results, read live from ClinicalTrials.gov by NCT ID, with a `prescreenCode` the caller's site can check against its visitor's result in its own browser). Any agentic site can call them after its own visitor consents.

## Files
- `agent-manifest.json`: the agent manifest (spec §3.3).
- `trialnode.hocon` → `trialnode.network.json`: the agent network (built with the agentify-website skill).
- `runtime/`: the reference browser runtime (Apache 2.0, see `runtime/LICENSE.txt`). One TrialRules edit: `runtime/ui.js` passes each answer to `engine.onAnswerText` before drawing it.

## Check it
```shell
node conformance/check_site.mjs https://trialrules-oawc.github.io/trialnode
```
(from a clone of cognizant-ai-labs/agentic-web)

## Benchmark: does the gene-rule reader read real studies correctly?
```shell
node bench/run.mjs          # the criteria saved on 20 Dec 2026
node bench/run.mjs --live   # the same 12 studies, read from ClinicalTrials.gov now
```
It runs over every recruiting study whose eligibility criteria mention a metabolizer, as ClinicalTrials.gov listed them on 20 Dec 2026: 12 of 12, nothing left out. A gene rule is read in 12 of 12, and all 12 match an expectation checked by hand against each study's own page. The saved run exits non-zero if a change to the reader makes any case read differently. A study that selects by a mutation rather than a metabolizer type, and a line about medicines that act on a gene, are reported as a gene named without a result, never guessed at.
