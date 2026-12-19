// Site B: TrialNode — Live ClinicalTrials.gov v2 API + Strict Location Filter
export class App {
  // A saved copy of one real recruiting study, shown only when the live search fails.
  // Checked on ClinicalTrials.gov on 19 Dec 2026 (status RECRUITING, site in the Netherlands).
  static FALLBACK_TRIALS = [
    {
      id: "NCT05926271",
      title: "POPular GUILTY PILOT: Genotype-guided Clopidogrel Monotherapy",
      city: "Netherlands",
      gene: "CYP2C19",
      status: "RECRUITING (saved copy, checked 19 Dec 2026)",
      url: "https://clinicaltrials.gov" + "/study/NCT05926271",
    },
  ];

  static SITE_URL = "https://trijalgoel216-ai.github.io/trialnode-oawc/";

  static page = {
    version: 1,

    async searchLiveTrials(geneQuery = "CYP2C19", locationQuery = "") {
      // Callers are untrusted: keep only a short gene symbol and a short place name.
      const cleanGene = String(geneQuery || "CYP2C19").replace(/[^A-Za-z0-9*:\/ -]/g, "").trim().slice(0, 20) || "CYP2C19";
      const cleanLoc = String(locationQuery || "").replace(/[^\p{L} .,'-]/gu, "").trim().slice(0, 40);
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
            const elig = p.eligibilityModule || {};
            const ages = [elig.minimumAge, elig.maximumAge].filter(Boolean).join(" to ");
            return {
              id,
              title,
              city: locText,
              gene: cleanGene,
              status: p.statusModule?.overallStatus || "RECRUITING",
              phase: (p.designModule?.phases || []).join(", ").replace(/EARLY_/g, "Early ").replace(/PHASE/g, "Phase ").replace(/NA/g, "Not applicable") || "Not listed",
              conditions: (p.conditionsModule?.conditions || []).slice(0, 3).join(", "),
              whoCanJoin: [ages ? `Age ${ages}` : "", elig.sex && elig.sex !== "ALL" ? `${elig.sex.toLowerCase()} only` : "", elig.healthyVolunteers ? "healthy volunteers accepted" : ""].filter(Boolean).join("; ") || "See the study page",
              sitesInPlace: cleanLoc ? locs.filter((l) => `${l.city || ""} ${l.country || ""}`.toLowerCase().includes(cleanLoc.toLowerCase())).length : locs.length,
              url: "https://clinicaltrials.gov" + "/study/" + id,
              eligibilityUrl: "https://clinicaltrials.gov" + "/study/" + id + "#participation-criteria",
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
          howToJoin: "Contact the study team listed on each study's ClinicalTrials.gov page. TrialNode does not enroll anyone.",
        };
      } catch (err) {
        return {
          source: "TrialNode saved copy (the live ClinicalTrials.gov search failed)",
          error: err.message,
          trials: App.FALLBACK_TRIALS,
          note: "Live search failed, so this is one saved study, checked 19 Dec 2026. It may have changed since.",
          howToJoin: "Contact the study team listed on the study's ClinicalTrials.gov page. TrialNode does not enroll anyone.",
        };
      }
    },

    async getState() {
      const live = await App.page.searchLiveTrials("CYP2C19", "Italy");
      return {
        version: App.page.version,
        siteName: "TrialNode Live Clinical Matcher",
        siteUrl: App.SITE_URL,
        ...live,
      };
    },
  };
}

function escapeHtml(text) {
  return String(text).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
}

async function renderTrials(gene = "CYP2C19", location = "") {
  const list = document.querySelector("#trial-list");
  const sourceEl = document.querySelector("#source-label");
  if (!list) return;
  list.innerHTML = "<li>Querying ClinicalTrials.gov v2 API…</li>";
  const state = await App.page.searchLiveTrials(gene, location);
  if (sourceEl) sourceEl.textContent = state.source;
  if (!state.trials.length) {
    list.innerHTML = `<li><em>${escapeHtml(state.note || "No studies found.")}</em></li>`;
    return;
  }
  list.innerHTML = state.trials
    .map(
      (t) =>
        `<li><a href="https://clinicaltrials.gov/study/${encodeURIComponent(t.id)}" target="_blank" rel="noopener"><strong>${escapeHtml(t.id)}</strong></a>: ${escapeHtml(t.title)} — <em>${escapeHtml(t.city)}</em> (${escapeHtml(t.status)})` +
        `<br><small>${t.phase ? `${escapeHtml(t.phase)} · ${escapeHtml(t.whoCanJoin || "")}${t.conditions ? ` · ${escapeHtml(t.conditions)}` : ""} · ` : ""}<a href="https://clinicaltrials.gov/study/${encodeURIComponent(t.id)}#participation-criteria" target="_blank" rel="noopener">Who can join</a></small>` +
        `</li>`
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
