// TrialRules' desk for a referral slip, and the one rule it applies there.
//
// This is the half of the two-person idea that makes it a rule rather than a feature. A
// consent card on the sending site is something that site chose to draw; a visitor can
// always find a site that draws no card. What changes the shape of the thing is the
// receiving end refusing a disclosure that one person made alone, and saying so in words
// the person can read.
//
// So: a slip naming an inherited gene is accepted here only with two approvals, made with
// two different keys, over the same bytes. The rule is published in this site's manifest
// under intake_policy, so an agent can read it before it sends anything, and it is
// checked here in the visitor's own browser with the same cosign.js that QuietGene signs
// with, byte for byte.
//
// What accepting means, and what it does not: this desk checks signatures and nothing
// else. It does not admit anyone to a study, it does not speak for a study team, and it
// does not know who either signer is. It says that two different keys approved these
// exact words. The study still decides who joins.
import { fromFragment, verifyCoSigned, approvalsNeeded, summaryLines, approve, pack, toFragment, DOES_NOT_PROVE } from "./cosign.js";
import { keyPair, publicJwk } from "./browser-key.js";

/** The rule this desk applies, in the same words the manifest publishes. */
export const INTAKE_RULE = "A slip that names an inherited gene is accepted here only when two approvals are attached, each made with a different key, over the same bytes. A slip with one approval is turned down, and so is one where a single key approved twice.";

/** What accepting a slip means here, said no more strongly than it is true. */
export const WHAT_ACCEPTING_MEANS = "This desk checked two signatures and nothing else. It does not admit anyone to a study, it does not speak for a study team, and it does not know who either signer is. The study still decides who joins.";

/**
 * Pull a packed slip out of whatever the visitor pasted.
 *
 * They will paste one of three things, because those are the three that exist: the link
 * the other person sent back, the long part of that link on its own, or the slip as JSON.
 * Guessing between them is this function's whole job, and anything else is turned down
 * with a sentence rather than a stack trace.
 */
export function readPasted(text) {
  const raw = String(text || "").trim();
  if (!raw) throw new Error("Paste the link the slip came back on, or the slip itself.");
  // A link: take whatever follows the #, and drop a cosigned= in front of it.
  const hash = raw.indexOf("#");
  if (/^https?:\/\//i.test(raw)) {
    if (hash === -1) throw new Error("That link carries no slip. The slip travels after the # in the address, so copy the whole thing.");
    return fromFragment(raw.slice(hash + 1).replace(/^cosigned=/, ""));
  }
  if (raw.startsWith("{")) {
    const parsed = JSON.parse(raw);
    if (!parsed?.request || !Array.isArray(parsed.approvals)) throw new Error("That JSON is not a slip with its approvals.");
    return parsed;
  }
  return fromFragment(raw.replace(/^#/, "").replace(/^cosigned=/, ""));
}

/**
 * The desk's verdict on a slip.
 *
 * :return: {accepted, headline, reason, lines, signers, limits}
 */
export async function judge(signed, subtle, ownPublicJwk = null) {
  const result = await verifyCoSigned(signed, subtle, ownPublicJwk);
  const need = approvalsNeeded(signed?.request);
  const broken = result.approvals.filter((one) => !one.valid);
  const signers = result.approvals.map((one) => ({
    role: one.role,
    fingerprint: one.fingerprint,
    valid: one.valid,
    note: one.note,
  }));
  const lines = summaryLines(signed?.request);

  if (broken.length) {
    return {
      accepted: false,
      headline: "Turned down: a signature does not check out.",
      reason: broken[0].note,
      lines, signers, limits: DOES_NOT_PROVE,
    };
  }
  if (need.needsTwo && result.distinctKeys < 2) {
    const one = result.approvals.length === 1;
    return {
      accepted: false,
      // Two different reasons, so two different headlines: a visitor who reads only the
      // first line should not have to work out which of them happened.
      headline: one
        ? "Turned down: this slip speaks for more than one person."
        : "Turned down: one key approved twice.",
      reason: one
        ? `${need.because} A slip naming ${signed.request.gene} is accepted here only with two approvals from two different keys, and this one carries ${result.approvals.length === 1 ? "one" : String(result.approvals.length)}.`
        : "Both approvals on this slip were made with the same key, so one key approved twice. Two different keys are needed.",
      lines, signers, limits: DOES_NOT_PROVE,
    };
  }
  return {
    accepted: true,
    headline: "Accepted: two different keys approved these exact words.",
    reason: WHAT_ACCEPTING_MEANS,
    lines, signers, limits: DOES_NOT_PROVE,
  };
}

/**
 * Make a slip here, signed once, so a visitor can watch the rule turn one down.
 *
 * It is built and signed in the visitor's own browser rather than kept on the page as a
 * canned example, so what they watch being refused is a real signature over real bytes.
 */
export async function oneApprovalExample(subtle, at = new Date().toISOString()) {
  const slip = {
    kind: "referral-slip",
    slipId: "slip-example",
    madeAt: at,
    study: "NCT05926271",
    gene: "CYP2C19",
    inPlainWords: "That the person who made it meets this study's gene rule for CYP2C19. The rule is on the study's own public page, so anyone holding both can work out roughly what their result is.",
    goesTo: "This desk, as an example made in your own browser.",
    asks: "Nothing. It is here to be turned down, because it carries one approval.",
    saysOfTheHolder: "meets the gene rule for NCT05926271",
    meetsRule: true,
  };
  return pack(slip, [await approve(slip, "first", await keyPair(), subtle, at)]);
}

/** The link that would carry this slip to a second person, for the page to show. */
export function handoffLink(signed, base) {
  const url = new URL("index.html", base);
  url.hash = `cosigned=${toFragment(signed)}`;
  return url.href;
}

export { publicJwk };
