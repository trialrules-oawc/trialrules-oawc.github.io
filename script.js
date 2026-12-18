// Site B: TrialNode — Live ClinicalTrials.gov v2 API + Pharmacogenomic Matcher
export class App {
  static FALLBACK_TRIALS = [
    {
      id: "NCT04892121",
      title: "CYP2C19 Genotype-Guided Antiplatelet Therapy Registry",
      city: "Bologna / Multi-Center EU",
      gene: "CYP2C19",
      status: "RECRUITING",
      url: "https://clinicaltrials.gov",
    },
  ];

  static page = {
    version: 1,

    async searchLiveTrials(geneQuery = "CYP2C19", locationQuery = "Italy") {
      const q = encodeURIComponent(`${geneQuery} ${locationQuery}`.trim());
      const apiUrl = "https://clinicaltrials.gov" + "/api/v2/studies?query.term=" + q + "&filter.overallStatus=RECRUITING&pageSize=5&format=json";
      try {
        const res = await fetch(apiUrl);
        if (!res.ok) throw new Error(`API HTTP ${res.status}`);
        const data = await res.json();
        const studies = (data.studies || []).map((s) => {
          const p = s.protocolSection || {};
          const id = p.identificationModule?.nctId || "NCT-UNKNOWN";
          const title = p.identificationModule?.briefTitle || "Untitled Study";
          const locs = p.contactsLocationsModule?.locations || [];
          const firstLoc = locs[0] ? `${locs[0].city || ""}, ${locs[0].country || ""}`.replace(/^,\s*/, "") : locationQuery;
          return {
            id,
            title,
            city: firstLoc || "International",
            gene: geneQuery,
            status: p.statusModule?.overallStatus || "RECRUITING",
            url: "https://clinicaltrials.gov" + "/study/" + id,
          };
        });
        return {
          source: "ClinicalTrials.gov Live v2 API",
          query: `${geneQuery} (${locationQuery})`,
          count: studies.length,
          trials: studies.length ? studies : App.FALLBACK_TRIALS,
          contact: "trials@trialnode.example",
        };
      } catch (err) {
        return {
          source: "TrialNode Offline Fallback",
          error: err.message,
          trials: App.FALLBACK_TRIALS,
          contact: "trials@trialnode.example",
        };
      }
    },

    async getState() {
      const live = await App.page.searchLiveTrials("CYP2C19", "Italy");
      return {
        version: App.page.version,
        siteName: "TrialNode Live Clinical Matcher",
        siteUrl: "http://localhost:8081/",
        ...live,
      };
    },
  };
}

if (typeof document !== "undefined") {
  App.page.getState().then((state) => {
    const list = document.querySelector("#trial-list");
    if (list) {
      list.innerHTML = state.trials
        .map(
          (t) =>
            `<li id="${t.id}"><a href="${t.url}" target="_blank"><strong>${t.id}</strong></a>: ${t.title} — <em>${t.city}</em> (${t.status})</li>`
        )
        .join("");
    }
  });
}
