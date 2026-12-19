# TrialNode

TrialNode is an agentic website that searches **live recruiting clinical trials on ClinicalTrials.gov** by gene and country. It is the partner site of [BioPassport](https://github.com/trijalgoel216-ai/biopassport-oawc), built for the Open Agentic Web Challenge.

- **Live site:** https://trialnode-agent.github.io/trialnode-oawc/
- **Network URL for callers:** https://trialnode-agent.github.io/trialnode-oawc/trialnode

## What it does
- Searches the ClinicalTrials.gov v2 API from the visitor's browser, recruiting studies only.
- Receives only a gene symbol and a country. Caller input is trimmed and filtered, and every study title is escaped before it is shown.
- If the live search fails, it shows one saved study (NCT05926271, checked 19 Dec 2026) labelled as a saved copy.

## Open to any site
`bridge/bridge-actions.js` shares three read-only actions with any origin (`callerOrigins: ["*"]`): `get_site_state`, `search_trials` and `get_prescreen_rules` (a study's own rules about gene results, read live from ClinicalTrials.gov by NCT ID, with a `prescreenCode` the caller's site can check against its visitor's result in its own browser). Any agentic site can call them after its own visitor consents.

## Files
- `agent-manifest.json`: the agent manifest (spec §3.3).
- `trialnode.hocon` → `trialnode.network.json`: the agent network (built with the agentify-website skill).
- `runtime/`: the reference browser runtime (Apache 2.0, see `runtime/LICENSE.txt`).

## Check it
```shell
node conformance/check_site.mjs https://trialnode-agent.github.io/trialnode-oawc/trialnode
```
(from a clone of cognizant-ai-labs/agentic-web)
