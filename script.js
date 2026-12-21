// Site B: TrialNode — Live ClinicalTrials.gov v2 API + Strict Location Filter
import { readStudy } from "./prescreen.js";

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

  static SITE_URL = "https://trialnode-agent.github.io/trialnode-oawc/";

  // The eligibility text of the saved study above, as ClinicalTrials.gov gave it on
  // 19 Dec 2026, used only when the live read of that same study fails.
  static FALLBACK_ELIGIBILITY = {
    NCT05926271: {
      protocolSection: {
        identificationModule: { nctId: "NCT05926271", briefTitle: "POPular GUILTY PILOT: Genotype-guided Clopidogrel Monotherapy" },
        statusModule: { overallStatus: "RECRUITING" },
        eligibilityModule: {
          minimumAge: "18 Years",
          sex: "ALL",
          eligibilityCriteria: "Inclusion Criteria:\n\n* CYP2C19 extensive or ultra-rapid metabolizer\n\nExclusion Criteria:\n\n* CYP2C19 poor or intermediate metabolizer",
        },
      },
    },
  };

  static page = {
    version: 1,

    async searchLiveTrials(geneQuery = "CYP2C19", locationQuery = "", conditionQuery = "") {
      // Callers are untrusted: keep only a short gene symbol, place name and condition.
      const cleanCond = String(conditionQuery || "").replace(/[^\p{L}\p{N} .,'-]/gu, "").trim().slice(0, 60);
      // A condition on its own is a whole search, so the gene is not filled in for it.
      // Someone looking for a trial for Duchenne muscular dystrophy may not know a symbol.
      const fallbackGene = cleanCond ? "" : "CYP2C19";
      const cleanGene = String(geneQuery ?? fallbackGene).replace(/[^A-Za-z0-9*:\/ -]/g, "").trim().slice(0, 20) || fallbackGene;
      const cleanLoc = String(locationQuery || "").replace(/[^\p{L} .,'-]/gu, "").trim().slice(0, 40);
      const params = new URLSearchParams({
        "filter.overallStatus": "RECRUITING",
        pageSize: "10",
        format: "json",
      });
      if (cleanGene) params.set("query.term", cleanGene);
      if (cleanCond) params.set("query.cond", cleanCond);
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
            // ClinicalTrials.gov's own word for a gene or cell therapy is the intervention
            // type GENETIC. It is read from the study record, never guessed from the title.
            const interventions = p.armsInterventionsModule?.interventions || [];
            return {
              id,
              title,
              city: locText,
              gene: cleanGene,
              geneOrCellTherapy: interventions.some((i) => i.type === "GENETIC"),
              treatments: interventions.map((i) => i.name).filter(Boolean).slice(0, 3).join(", "),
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
          query: `${[cleanGene, cleanCond].filter(Boolean).join(" + ") || "anything"} (${cleanLoc || "Worldwide"})`,
          count: studies.length,
          trials: studies,
          note:
            studies.length === 0
              ? `0 recruiting studies found ${cleanLoc ? `in ${cleanLoc}` : "worldwide"} for ${[cleanGene, cleanCond].filter(Boolean).join(" + ")}.${cleanLoc ? " Try leaving the country blank to search worldwide." : ""}`
              : `Found ${studies.length} recruiting ${studies.length === 1 ? "study" : "studies"} with active sites in ${cleanLoc || "any country"}` +
                `${studies.filter((t) => t.geneOrCellTherapy).length ? `, of which ${studies.filter((t) => t.geneOrCellTherapy).length} test a gene or cell therapy` : ""}.`,
          howToJoin: "Contact the study team listed on each study's ClinicalTrials.gov page. TrialNode does not enroll anyone.",
        };
      } catch (err) {
        // The saved study is only shown for the search it actually matches, never for
        // another gene or country.
        const saved = App.FALLBACK_TRIALS.filter((t) =>
          t.gene.toUpperCase() === cleanGene.toUpperCase()
          && (!cleanLoc || t.city.toLowerCase().includes(cleanLoc.toLowerCase())));
        return {
          source: "TrialNode saved copy (the live ClinicalTrials.gov search failed)",
          error: err.message,
          trials: saved,
          note: saved.length
            ? "Live search failed, so this is one saved study, checked 19 Dec 2026. It may have changed since."
            : "Live search failed and no saved study matches this search. Try again in a moment.",
          howToJoin: "Contact the study team listed on the study's ClinicalTrials.gov page. TrialNode does not enroll anyone.",
        };
      }
    },

    // A study's own rules about gene results, read live from ClinicalTrials.gov. The
    // only input is a public NCT ID; nothing about the visitor reaches TrialNode.
    async getPrescreenRules(nctId) {
      const id = String(nctId || "").toUpperCase().match(/NCT\d{8}/)?.[0];
      if (!id) return { ok: false, reason: "Give a study ID in the form NCT followed by 8 digits, such as NCT05926271." };
      const fields = "NCTId,BriefTitle,OverallStatus,EligibilityModule,ArmsInterventionsModule";
      const apiUrl = "https://clinicaltrials.gov" + "/api/v2/studies/" + id + "?format=json&fields=" + fields;
      let study;
      let source = "ClinicalTrials.gov Live v2 API";
      try {
        const res = await fetch(apiUrl);
        if (res.status === 404) return { ok: false, reason: `ClinicalTrials.gov has no study ${id}.` };
        if (!res.ok) throw new Error(`API HTTP ${res.status}`);
        study = await res.json();
      } catch (err) {
        study = App.FALLBACK_ELIGIBILITY[id];
        if (!study) return { ok: false, reason: `The live read of ${id} failed (${err.message}) and TrialNode has no saved copy of it. Try again in a moment.` };
        source = "TrialNode saved copy of the study's gene rules (the live read failed; checked 19 Dec 2026)";
      }
      const r = readStudy(study);
      return {
        ok: true,
        source,
        ...r,
        note: [
          r.hasGeneticRule
            ? "These are the study's own rules about gene results. Your own site can compare them with your result; TrialNode never sees it. This is a pre-screen: the study team decides who can join."
            : "This study lists no rule about a gene result, so a gene result neither includes nor excludes you. Its other criteria are on the study page; the study team decides who can join.",
          r.hasVariantRule ? "It picks people by what a genetic report found, so the words on your report matter: which gene, whether a variant was called pathogenic, and whether one or both copies carry one." : "",
          r.therapyNotes.length ? "It also sets bars that decide entry before a gene result does. They are listed under therapyNotes, and only the study team can check them." : "",
          r.isGeneTherapy ? "ClinicalTrials.gov lists this study's treatment as a gene or cell therapy." : "",
        ].filter(Boolean).join(" "),
      };
    },

    async getState() {
      const live = await App.page.searchLiveTrials("CYP2C19", "");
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

async function renderTrials(gene = "CYP2C19", location = "", condition = "") {
  const list = document.querySelector("#trial-list");
  const sourceEl = document.querySelector("#source-label");
  if (!list) return;
  list.innerHTML = "<li>Querying ClinicalTrials.gov v2 API…</li>";
  const state = await App.page.searchLiveTrials(gene, location, condition);
  if (sourceEl) sourceEl.textContent = state.source;
  if (!state.trials.length) {
    list.innerHTML = `<li><em>${escapeHtml(state.note || "No studies found.")}</em></li>`;
    return;
  }
  list.innerHTML = state.trials
    .map(
      (t) =>
        `<li><a href="https://clinicaltrials.gov/study/${encodeURIComponent(t.id)}" target="_blank" rel="noopener"><strong>${escapeHtml(t.id)}</strong></a>: ${escapeHtml(t.title)} — <em>${escapeHtml(t.city)}</em> (${escapeHtml(t.status)})` +
        (t.geneOrCellTherapy ? ` <span class="therapy-tag">gene or cell therapy</span>` : "") +
        `<br><small>${t.phase ? `${escapeHtml(t.phase)} · ${escapeHtml(t.whoCanJoin || "")}${t.conditions ? ` · ${escapeHtml(t.conditions)}` : ""} · ` : ""}<a href="https://clinicaltrials.gov/study/${encodeURIComponent(t.id)}#participation-criteria" target="_blank" rel="noopener">Who can join</a>` +
        ` · <button type="button" class="rules-btn" data-nct="${escapeHtml(t.id)}" aria-controls="rules-${escapeHtml(t.id)}">Gene rules</button></small>` +
        `<div class="rules-out" id="rules-${escapeHtml(t.id)}" role="status" aria-live="polite"></div>` +
        `</li>`
    )
    .join("");
}

// Shows a study's own rules about gene results under it. Only the public NCT ID is read.
async function showRules(button) {
  const id = button.dataset.nct;
  const out = document.getElementById(`rules-${id}`);
  if (!out) return;
  out.textContent = "Reading this study's rules on ClinicalTrials.gov…";
  const r = await App.page.getPrescreenRules(id);
  if (!r.ok) {
    out.textContent = r.reason;
    return;
  }
  // What the study asks for, in its own words, with the part a report can answer named.
  const asks = (g) => [
    g.phenotypes.length ? `how fast you process a medicine: ${g.phenotypes.join(", ")}` : "",
    g.alleles.length ? `allele ${g.alleles.join(", ")}` : "",
    g.variants.length ? `on a genetic report: ${g.variants.join(", ")}` : "",
    g.exons.length ? `exon ${g.exons.join(", ")}` : "",
  ].filter(Boolean).join("; ");
  const lines = r.geneticRules.map((g) =>
    `<li><strong>${g.section === "inclusion" ? "Includes" : "Excludes"}</strong>` +
    `${g.gene === "?" ? "" : ` · ${escapeHtml(g.gene)}`}${asks(g) ? ` · ${escapeHtml(asks(g))}` : ""}` +
    `<br><small>${escapeHtml(g.text)}</small></li>`).join("");
  const bars = r.therapyNotes.map((n) =>
    `<li><strong>${escapeHtml(n.kind)}</strong> · ${escapeHtml(n.means)}<br><small>${escapeHtml(n.text)}</small></li>`).join("");
  const named = r.otherGeneMentions.map((m) =>
    `<li><small>${escapeHtml(m.genes.join(", "))}: ${escapeHtml(m.text)}</small></li>`).join("");
  out.innerHTML = `<p><small>Age ${escapeHtml(r.age)} · sex: ${escapeHtml(r.sex)}</small></p>` +
    (lines ? `<p><small>Rules about a gene result</small></p><ul>${lines}</ul>` : "") +
    (bars ? `<p><small>Decided before a gene result</small></p><ul>${bars}</ul>` : "") +
    (named ? `<p><small>Named without a result, shown so you can read them yourself</small></p><ul>${named}</ul>` : "") +
    `<p><small>${escapeHtml(r.note)} Source: ${escapeHtml(r.source)}.</small></p>`;
}

if (typeof document !== "undefined") {
  renderTrials();
  const listEl = document.querySelector("#trial-list");
  if (listEl) {
    listEl.addEventListener("click", (e) => {
      const btn = e.target.closest?.(".rules-btn");
      if (btn) showRules(btn);
    });
  }
  const form = document.querySelector("#manual-search-form");
  if (form) {
    form.addEventListener("submit", (e) => {
      e.preventDefault();
      const c = document.querySelector("#cond-query")?.value.trim() || "";
      const g = document.querySelector("#gene-query").value.trim() || (c ? "" : "CYP2C19");
      const l = document.querySelector("#loc-query").value.trim();
      renderTrials(g, l, c);
    });
  }
}
