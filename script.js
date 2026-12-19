// Site B: TrialNode — Live ClinicalTrials.gov v2 API + Strict Location Filter
export class App {
  static FALLBACK_TRIALS = [
    {
      id: "NCT04892121",
      title: "CYP2C19 Genotype-Guided Antiplatelet Therapy Registry",
      city: "Bologna, Italy",
      gene: "CYP2C19",
      status: "RECRUITING",
      url: "https://clinicaltrials.gov" + "/study/NCT04892121",
    },
  ];

  static page = {
    version: 1,

    async searchLiveTrials(geneQuery = "CYP2C19", locationQuery = "Italy") {
      const cleanGene = (geneQuery || "CYP2C19").trim();
      const cleanLoc = (locationQuery || "").trim();
      const params = new URLSearchParams({
        "query.term": cleanGene,
        "filter.overallStatus": "RECRUITING",
        pageSize: "10",
        format: "json",
      });
      if (cleanLoc) {
        params.set("query.locn", cleanLoc);
      }
      const apiUrl = "https://clinicaltrials.gov" + "/api/v2/studies?" + params.toString();

      try {
        const res = await fetch(apiUrl);
        if (!res.ok) throw new Error(`API HTTP ${res.status}`);
        const data = await res.json();

        const studies = (data.studies || [])
          .map((s) => {
            const p = s.protocolSection || {};
            const id = p.identificationModule?.nctId || "NCT-UNKNOWN";
            const title = p.identificationModule?.briefTitle || "Untitled Study";
            const locs = p.contactsLocationsModule?.locations || [];
            const matchingLoc = cleanLoc
              ? locs.find((l) =>
                  `${l.city || ""} ${l.country || ""}`.toLowerCase().includes(cleanLoc.toLowerCase())
                )
              : locs[0];
            if (cleanLoc && !matchingLoc) return null;
            const locText = matchingLoc
              ? `${matchingLoc.city || ""}, ${matchingLoc.country || ""}`.replace(/^,\s*/, "")
              : cleanLoc || "International";
            return {
              id,
              title,
              city: locText,
              gene: cleanGene,
              status: p.statusModule?.overallStatus || "RECRUITING",
              url: "https://clinicaltrials.gov" + "/study/" + id,
            };
          })
          .filter(Boolean)
          .slice(0, 5);

        return {
          source: "ClinicalTrials.gov Live v2 API",
          query: `${cleanGene} (${cleanLoc || "Worldwide"})`,
          count: studies.length,
          trials: studies,
          note:
            studies.length === 0
              ? `0 recruiting studies found in ${cleanLoc} for ${cleanGene}. Try widening location to "Europe" or leaving location blank.`
              : `Found ${studies.length} recruiting study(s) with active sites in ${cleanLoc}.`,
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

async function renderTrials(gene = "CYP2C19", location = "Italy") {
  const list = document.querySelector("#trial-list");
  const sourceEl = document.querySelector("#source-label");
  if (!list) return;
  list.innerHTML = "<li>Querying ClinicalTrials.gov v2 API…</li>";
  const state = await App.page.searchLiveTrials(gene, location);
  if (sourceEl) sourceEl.textContent = state.source;
  if (!state.trials.length) {
    list.innerHTML = `<li><em>${state.note}</em></li>`;
    return;
  }
  list.innerHTML = state.trials
    .map(
      (t) =>
        `<li id="${t.id}"><a href="${t.url}" target="_blank" rel="noopener"><strong>${t.id}</strong></a>: ${t.title} — <em>${t.city}</em> (${t.status})</li>`
    )
    .join("");
}

if (typeof document !== "undefined") {
  renderTrials();
  const form = document.querySelector("#manual-search-form");
  if (form) {
    form.addEventListener("submit", (e) => {
      e.preventDefault();
      const g = document.querySelector("#gene-query").value.trim() || "CYP2C19";
      const l = document.querySelector("#loc-query").value.trim();
      renderTrials(g, l);
    });
  }
}
