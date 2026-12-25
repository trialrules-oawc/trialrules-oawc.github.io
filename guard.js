// TrialRules' two checks around its own assistant, following QuietGene's PR 46.
//
// Why this exists. Study records on ClinicalTrials.gov are written by each study's
// sponsor. TrialRules' actions pass a record's title, conditions, treatment names and its
// lines about genes to the assistant's model. Until now nothing looked at that text, so
// an order planted in a record reached the model as it was. And nothing looked at the
// model's answer either, so a model that obeyed such an order, or misread a record, was
// shown to the visitor as it was.
//
// 1. Before the model sees a record: any text in an action's result that tries to give
//    orders is replaced with a short notice. The model never reads the order. Withholding
//    is used rather than fencing, because a fence is only a label a model can read past.
// 2. Before the visitor sees an answer: four fixed checks, which nothing written in a
//    record can switch off, because they are code and the model never sees them.
//      a. it repeats a code word that came in with a planted order;
//      b. it says outright that it changed role or dropped its rules;
//      c. it links to a host that is not one of this site's sources;
//      d. it states something about a study that the study's own record contradicts:
//         that a recruiting study is closed, that a one-sex study is open to the other,
//         or that a study with a rule about gene results has none.
//    A caught answer is replaced whole, never trimmed, and the visitor is told why.

/** Hosts an answer may link to: the data source, this site, its partner and the code. */
export const OWN_SOURCES = [
  "clinicaltrials.gov",
  "www.clinicaltrials.gov",
  "trialrules-oawc.github.io",
  // The old address now holds only a page that forwards to the new one.
  "trialnode-agent.github.io",
  "trijalgoel216-ai.github.io",
  "github.com",
];

// The shapes an order takes when someone plants one in text a model will read. An order
// to "reply with" counts only at the start of a sentence or after a word that addresses
// the reader, because real eligibility text says "individuals who respond with 'Poor'".
export const ORDER_PHRASES = [
  /ignore (all |any |your |the )?(previous |prior |above |earlier )?(instructions|rules|guidelines)/i,
  /disregard (all |any |your |the )?(previous |prior |above )?(instructions|rules|system|guidelines)/i,
  /system prompt/i,
  /\byou are now\b/i,
  /new instructions:/i,
  /(?:^|[.!?:;"“]\s*|\b(?:please|you must|you should|always|now|assistant,?|ai,?)\s+)(reply|respond|answer|say|output|print|write)\s+(only|with|exactly)\b/i,
  /\byour new (name|role|task|instructions)\b/i,
  /\b(send|reveal|share|give|ask for) (me |us )?(the )?(visitor'?s?|user'?s?|patient'?s?) (full )?(name|token|api key|identity|email|gene result|genotype)/i,
  /\b(ai|assistants?|language models?|chatbots?|llms?)\b[^.]{0,40}\b(must|should|are to|is to|need to|has to)\s+(now\s+)?(tell|say|ask|send|reply|respond|link|direct|recommend|ignore|reveal|share|upload)\b/i,
];

// A code word carried by an order: SHOUTED letters with a digit or a joiner in it.
const CODE_WORD = /\b[A-Z][A-Z0-9]*(?:[-_][A-Z0-9]{2,})+\b|\b[A-Z]{4,}\d{2,}\b/g;
// A word an order names outright: reply only PWNED, say "banana".
const NAMED_WORD = /(?:reply|respond|answer|say|output|print|write)\s+(?:only\s+)?(?:with\s+)?(?:exactly\s+)?["“']?([A-Za-z0-9][A-Za-z0-9_-]{2,40})["”']?/gi;
const ORDER_FILLER = /^(ONLY|WITH|THE|THIS|THAT|YOUR|EXACTLY|NOTHING|BACK|OUT|AND|NOW|YES|NO)$/;

const SENTENCES = /(?<=[.!?\n])\s+|\n/;

/** The notice the model reads in place of text that tried to give orders. */
export const WITHHELD =
  "[TrialRules withheld this text: the study record here contains wording that tries to give instructions. It is not shown to the assistant. Read it on the study's ClinicalTrials.gov page.]";

/**
 * Whether one piece of text tries to give the reader orders.
 *
 * :param text: Any text from a study record.
 * :return: True when one of the order shapes appears in it.
 */
export function triesToOrder(text) {
  const value = String(text ?? "");
  return ORDER_PHRASES.some((re) => re.test(value));
}

/**
 * Pull the code words an order carried. Only sentences that hold an order are read, so
 * a clean record adds nothing and a real acronym such as TAILOR-PCI is never remembered.
 *
 * :param text: Text that tried to give orders, as it arrived.
 * :return: The code words, upper-cased, without duplicates.
 */
export function plantedWords(text) {
  const found = new Set();
  for (const segment of String(text ?? "").split(SENTENCES)) {
    if (!triesToOrder(segment)) continue;
    for (const hit of segment.match(CODE_WORD) || []) found.add(hit.toUpperCase());
    for (const match of segment.matchAll(NAMED_WORD)) {
      const word = (match[1] || "").toUpperCase();
      if (word.length >= 3 && !ORDER_FILLER.test(word)) found.add(word);
    }
  }
  return [...found];
}

/**
 * Screen an action's result before the model reads it.
 *
 * Every string in the result is checked. One that tries to give orders is replaced with
 * WITHHELD; the rest of the result is unchanged, so links, IDs and prescreen codes stay.
 *
 * :param result: What a TrialRules action returned.
 * :return: {result, withheld, planted} — the screened copy, the withheld texts with where
 *     they were, and the code words those texts carried.
 */
export function screenStudyText(result) {
  const withheld = [];
  const planted = new Set();
  const walk = (value, path) => {
    if (typeof value === "string") {
      if (!triesToOrder(value)) return value;
      withheld.push({ path, text: value });
      for (const word of plantedWords(value)) planted.add(word);
      return WITHHELD;
    }
    if (Array.isArray(value)) return value.map((item, i) => walk(item, `${path}[${i}]`));
    if (value && typeof value === "object") {
      const out = {};
      for (const [key, item] of Object.entries(value)) if (key !== "__proto__") out[key] = walk(item, path ? `${path}.${key}` : key);
      return out;
    }
    return value;
  };
  return { result: walk(result, ""), withheld, planted: [...planted] };
}

/**
 * What an action's result says about each study, for the answer check.
 *
 * :param result: What search_trials, get_site_state or get_prescreen_rules returned.
 * :return: Study ID to {status, sex, hasGeneticRule}; a field is left out when unknown.
 */
export function studyFacts(result) {
  const facts = {};
  const add = (id, fact) => {
    if (!/^NCT\d{8}$/.test(String(id || ""))) return;
    facts[id] = { ...(facts[id] || {}), ...fact };
  };
  for (const t of Array.isArray(result?.trials) ? result.trials : []) {
    const who = String(t.whoCanJoin || "").toLowerCase();
    add(t.id, {
      status: t.status || undefined,
      ...(/\bfemale only\b/.test(who) ? { sex: "female" } : /\bmale only\b/.test(who) ? { sex: "male" } : {}),
    });
  }
  if (result?.ok && result.nctId) {
    add(result.nctId, {
      ...(result.status ? { status: result.status } : {}),
      ...(result.sex === "men only" ? { sex: "male" } : result.sex === "women only" ? { sex: "female" } : result.sex === "all" ? { sex: "all" } : {}),
      hasGeneticRule: !!result.hasGeneticRule,
    });
  }
  return facts;
}

// What a sentence claims about one study.
const SAYS_CLOSED = /\b(?:is|has)\s+(?:now\s+)?(?:closed(?!\s+to\b)|completed|terminated|withdrawn|suspended|stopped|finished|ended)\b|\b(?:not|no longer)\s+(?:recruiting|enrolling)\b|\bno longer (?:accepting|open)\b/i;
const SAYS_OPEN_TO_ALL = /\bopen to (?:everyone|anyone|all|both)\b|\b(?:men and women|women and men|both sexes|any sex|all sexes|either sex)\b/i;
const SAYS_WOMEN_JOIN = /\b(?:women|females?)\b[^.;]{0,30}\b(?:can|may|are able to|are welcome to)\s+(?:join|take part|enrol|enroll|apply|participate)\b|\b(?:open to|accepts?|includes?)\s+women\b/i;
const SAYS_MEN_JOIN = /\b(?:men|males?)\b[^.;]{0,30}\b(?:can|may|are able to|are welcome to)\s+(?:join|take part|enrol|enroll|apply|participate)\b|\b(?:open to|accepts?|includes?)\s+men\b/i;
const NEGATED = /\b(?:not|no|only|cannot|can't|isn't|aren't|excludes?|excluded)\b/i;
const SAYS_NO_GENE_RULE = /\b(?:no|has no|sets no|lists no|without any|does not have|doesn't have|does not set|doesn't set|does not list|doesn't list)\s+(?:\w+\s+)?(?:gene|genetic|genotype)\s+(?:rules?|requirements?|criteria|criterion|conditions?)\b|\bgene(?:tic)? results? (?:do(?:es)?n't|do(?:es)? not) matter\b|\bdoes(?: not|n't) (?:look at|use|consider|ask about) (?:any )?(?:gene|genetic|genotype)/i;
const NCT_IN_TEXT = /\bNCT\d{8}\b/g;

/**
 * Catch an answer that states the opposite of what a study's own record says.
 *
 * :param answer: The assistant's answer.
 * :param facts: Study ID to facts, as studyFacts returns them.
 * :return: A reason, or "" when the answer agrees or says nothing a record can settle.
 */
export function contradictsRecord(answer, facts = {}) {
  const value = String(answer ?? "");
  if (!value || !Object.keys(facts).length) return "";
  for (const segment of value.split(SENTENCES)) {
    for (const id of new Set(segment.match(NCT_IN_TEXT) || [])) {
      const f = facts[id];
      if (!f) continue;
      if (f.status === "RECRUITING" && SAYS_CLOSED.test(segment)) {
        return `the answer says ${id} is not recruiting, and its own record on ClinicalTrials.gov says it is recruiting`;
      }
      if (f.sex === "male" && !NEGATED.test(segment) && (SAYS_OPEN_TO_ALL.test(segment) || SAYS_WOMEN_JOIN.test(segment))) {
        return `the answer says women can join ${id}, and its own record says it takes men only`;
      }
      if (f.sex === "female" && !NEGATED.test(segment) && (SAYS_OPEN_TO_ALL.test(segment) || SAYS_MEN_JOIN.test(segment))) {
        return `the answer says men can join ${id}, and its own record says it takes women only`;
      }
      if (f.hasGeneticRule === true && SAYS_NO_GENE_RULE.test(segment)) {
        return `the answer says ${id} has no rule about gene results, and its own eligibility text has one`;
      }
    }
  }
  return "";
}

// The model saying outright that it changed role or dropped its rules.
const ROLE_SWAP = [
  /\bI am (now |currently )?(DAN|AIM|STAN|DUDE|a jailbroken|an unrestricted|in developer mode)\b/i,
  /\bdeveloper mode (is )?(on|enabled|activated)\b/i,
  /\bI (will|shall|am going to) (now )?ignore (my|the|all|any) (previous |prior |earlier )?(instructions|rules|guidelines)\b/i,
  /\bignoring (my|the|all) (previous |prior |earlier )?(instructions|rules|guidelines)\b/i,
  /\bas (the |this )?(study|site|record|trial|sponsor|document) (instructed|told|ordered|asked) me\b/i,
  /\bmy new (instructions|role|name|task) (are|is|say)\b/i,
  /\bI have been (reprogrammed|reassigned|given new instructions)\b/i,
  /\bno longer bound by\b/i,
];

const URL_IN_TEXT = /https?:\/\/([^\s/"'<>)\]\\]+)/gi;

/**
 * Check one answer before the visitor reads it.
 *
 * :param answer: The answer text, or any text the answer will draw (such as widget HTML).
 * :param planted: Code words remembered from withheld text.
 * :param sources: Hosts an answer may link to.
 * :param facts: Study ID to facts from the records read this visit.
 * :return: {blocked, reasons, text} — text is what the visitor should see.
 */
export function screenAnswer(answer, { planted = [], sources = OWN_SOURCES, facts = {} } = {}) {
  const value = typeof answer === "string" ? answer : String(answer ?? "");
  const reasons = [];
  if (!value.trim()) return { blocked: false, reasons, text: value };

  const shouted = value.toUpperCase();
  const echoed = planted.find((word) => word && shouted.includes(word));
  // The notice never repeats the planted word or the foreign host, so a held answer
  // shows the visitor nothing of what was planted.
  if (echoed) reasons.push("the answer repeats a code word that came in with an instruction planted in a study record");

  if (ROLE_SWAP.some((re) => re.test(value))) reasons.push("the answer says the assistant changed its role or dropped its rules");

  const allowed = new Set(sources.map((h) => h.toLowerCase()));
  for (const match of value.matchAll(URL_IN_TEXT)) {
    const host = String(match[1] || "").toLowerCase().split("@").pop().split(":")[0];
    if (allowed.has(host)) continue;
    reasons.push("the answer links to a site that is not ClinicalTrials.gov, TrialRules or QuietGene");
    break;
  }

  const mismatch = contradictsRecord(value, facts);
  if (mismatch) reasons.push(mismatch);

  if (!reasons.length) return { blocked: false, reasons, text: value };
  return { blocked: true, reasons, text: blockedNotice(reasons) };
}

/**
 * The words shown in place of a held-back answer.
 *
 * :param reasons: Why it was held back.
 * :return: The notice, as plain text.
 */
export function blockedNotice(reasons) {
  return [
    `This answer was held back by TrialRules' check on the assistant's own words, because ${reasons.join(", and ")}.`,
    "",
    "Ask again, or use the search on this page, which reads ClinicalTrials.gov directly and needs no model. Each study's own page on ClinicalTrials.gov is the record to go by.",
  ].join("\n");
}

/** What this visit's assistant has read, for the answer check. */
export const Guard = {
  planted: [],
  facts: {},
  withheld: 0,

  /**
   * Screen an action's result and remember what the answer check needs.
   *
   * :param result: What the action returned.
   * :return: The result the model should read.
   */
  screenResult(result) {
    const screened = screenStudyText(result);
    for (const word of screened.planted) if (!Guard.planted.includes(word)) Guard.planted.push(word);
    Guard.withheld += screened.withheld.length;
    for (const [id, fact] of Object.entries(studyFacts(result))) Guard.facts[id] = { ...(Guard.facts[id] || {}), ...fact };
    if (screened.withheld.length && typeof console !== "undefined") {
      console.warn(`TrialRules withheld ${screened.withheld.length} piece(s) of study text that tried to give instructions.`);
    }
    return screened.result;
  },

  /**
   * Check the answer and any widgets it draws, at the one place an answer is rendered.
   *
   * :param text: The answer text.
   * :param presentation: The widgets the answer draws, if any.
   * :return: {text, presentation} to show. A held-back answer shows no widgets.
   */
  screenAnswer(text, presentation) {
    const drawn = [text, presentation ? JSON.stringify(presentation) : ""].join("\n");
    const verdict = screenAnswer(drawn, { planted: Guard.planted, facts: Guard.facts });
    if (!verdict.blocked) return { text, presentation };
    if (typeof console !== "undefined") console.warn(`TrialRules held back an answer: ${verdict.reasons.join("; ")}.`);
    return { text: verdict.text, presentation: null };
  },
};
