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

## Two approvals, or the slip is turned down

A gene result is inherited. A slip saying that its holder meets a study's gene rule also
says something about the people they inherited it from and the people who inherited it
from them, and none of those people pressed anything.

So this site takes a slip naming an inherited gene only when two approvals are attached,
each made with a different key, over the same bytes. A slip with one approval is turned
down. So is one where a single key approved twice. So is one whose words changed after a
signature was made.

The rule is published in `agent-manifest.json` under `intake_policy`, so an agent can read
it before it sends anything, and it is checked in the visitor's own browser by `cosign.js`,
which is byte for byte the file QuietGene signs with. `slip-desk.js` holds the judging and
touches no DOM, so the rule is tested without a browser (`tests/slip-desk.test.mjs`).

What accepting one means, in full: that two different keys approved those exact words. It
does not admit anyone to a study, it does not speak for a study team, and it does not say
who either signer is. A second browser profile, a second device, or clearing a site's
storage between the two signatures all give a second key, and a browser cannot tell who is
holding it. No study asks for a slip like this; it is a step the two sites propose, not a
requirement either of them meets.

## Open to any site
`bridge/bridge-actions.js` shares three read-only actions with any origin (`callerOrigins: ["*"]`): `get_site_state`, `search_trials` and `get_prescreen_rules` (a study's own rules about gene results, read live from ClinicalTrials.gov by NCT ID, with a `prescreenCode` the caller's site can check against its visitor's result in its own browser). Any agentic site can call them after its own visitor consents.

## Files
- `agent-manifest.json`: the agent manifest (spec §3.3), including `intake_policy`, the rule a referral slip has to meet here.
- `cosign.js`: two-key signing and checking, byte for byte QuietGene's copy. `slip-desk.js` applies this site's rule with it; `slip-page.js` draws it.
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
