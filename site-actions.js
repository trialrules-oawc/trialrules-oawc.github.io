import { App } from "./script.js";

class SiteActions {
  static registerActions(actions) {
    actions.register({
      name: "get_site_state",
      description: "Read TrialNode's default search: recruiting CYP2C19 studies worldwide, live from ClinicalTrials.gov.",
      effect: "read",
      inputSchema: { type: "object", properties: {}, additionalProperties: false },
      execute: () => App.page.getState(),
    });

    actions.register({
      name: "search_trials",
      description: "Query live recruiting studies on ClinicalTrials.gov by gene marker (e.g., CYP2C19, BRCA1, APOE) and country/city.",
      effect: "read",
      inputSchema: {
        type: "object",
        additionalProperties: false,
        required: ["gene"],
        properties: {
          gene: { type: "string", description: "Gene or biomarker symbol (e.g., CYP2C19, BRCA1, APOE)." },
          location: { type: "string", maxLength: 40, description: "Country or city filter (e.g., Netherlands, Italy). Leave out for worldwide." },
        },
      },
      execute: (args) => App.page.searchLiveTrials(args.gene, args.location || ""),
    });

    actions.register({
      name: "get_prescreen_rules",
      description: "Read one study's own rules about gene results (such as which CYP2C19 metabolizer types it includes or excludes), its age range and sex, live from ClinicalTrials.gov. Give only the study's NCT ID. Returns prescreenCode, a short line a visitor's own site can check against their result.",
      effect: "read",
      inputSchema: {
        type: "object",
        additionalProperties: false,
        required: ["nctId"],
        properties: {
          nctId: { type: "string", minLength: 11, maxLength: 11, description: "The study's ID, such as NCT05926271." },
        },
      },
      execute: (args) => App.page.getPrescreenRules(args.nctId),
    });
  }
}

export const registerActions = SiteActions.registerActions;
