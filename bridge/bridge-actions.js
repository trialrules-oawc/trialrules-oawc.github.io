import { Guard } from "../guard.js";
import { App } from "../script.js";

class BridgeActions {
  static registerActions(actions) {
    actions.register({
      name: "get_site_state",
      description: "Read TrialRules' default search: recruiting CYP2C19 studies worldwide, live from ClinicalTrials.gov.",
      effect: "read",
      availability: "bridge",
      callerOrigins: ["*"],
      inputSchema: { type: "object", properties: {}, additionalProperties: false },
      execute: async () => Guard.screenResult(await App.page.getState()),
    });

    actions.register({
      name: "search_trials",
      description: "Query live recruiting studies on ClinicalTrials.gov by gene marker (e.g., CYP2C19, BRCA1, DMD), by condition (e.g., Duchenne muscular dystrophy), and by country/city. Give a gene, a condition, or both. Each study says whether ClinicalTrials.gov lists its treatment as a gene or cell therapy.",
      effect: "read",
      availability: "bridge",
      callerOrigins: ["*"],
      inputSchema: {
        type: "object",
        additionalProperties: false,
        properties: {
          gene: { type: "string", maxLength: 20, description: "Gene or biomarker symbol (e.g., CYP2C19, BRCA1, SLCO1B1)." },
          location: { type: "string", maxLength: 40, description: "Country or city filter (e.g., Netherlands, Italy). Leave out for worldwide." },
          condition: { type: "string", maxLength: 60, description: "Condition or disease (e.g., Duchenne muscular dystrophy, Danon disease). Leave out to search by gene alone." },
        },
      },
      execute: async (args) => Guard.screenResult(await App.page.searchLiveTrials(args.gene ?? "", args.location || "", args.condition || "")),
    });
    actions.register({
      name: "get_prescreen_rules",
      description: "Read one study's own rules about gene results, its age range and sex, live from ClinicalTrials.gov. It reads both kinds of rule trials write: how fast someone processes a medicine (CYP2C19 poor metabolizer), and what a genetic report found (two pathogenic variants in GJB2, an exon range in DMD). For a gene or cell therapy it also returns therapyNotes: the bars that decide entry first, such as a gene therapy already received or antibodies to the carrier virus. Give only the study's NCT ID. Returns prescreenCode, a short line the caller's own site can check against a visitor's result without sending it.",
      effect: "read",
      availability: "bridge",
      callerOrigins: ["*"],
      inputSchema: {
        type: "object",
        additionalProperties: false,
        required: ["nctId"],
        properties: {
          nctId: { type: "string", minLength: 11, maxLength: 11, description: "The study's ID, such as NCT05926271." },
        },
      },
      execute: async (args) => Guard.screenResult(await App.page.getPrescreenRules(args.nctId)),
    });
  }
}

export const registerActions = BridgeActions.registerActions;
