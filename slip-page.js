// Wires the intake desk on the page. The judging itself is in slip-desk.js, which has no
// DOM in it, so the rule can be tested without a browser.
import { judge, readPasted, oneApprovalExample, handoffLink, publicJwk, INTAKE_RULE, WHAT_ACCEPTING_MEANS } from "./slip-desk.js";

const escapeHtml = (text) => String(text).replace(/[&<>"']/g, (c) => (
  { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

const el = (id) => document.getElementById(id);
const subtle = () => (window.crypto || globalThis.crypto).subtle;

/** Draw a verdict. Everything in it came from another browser, so everything is escaped. */
function draw(verdict) {
  const out = el("slip-out");
  if (!out) return;
  const tone = verdict.accepted ? "#0f766e" : "#b91c1c";
  const rows = verdict.lines.map((row) => (
    `<p style="margin:2px 0"><b>${escapeHtml(row.label)}:</b> ${escapeHtml(row.value)}</p>`
  )).join("");
  const signers = verdict.signers.map((one) => (
    `<li>${escapeHtml(one.role === "first" ? "First approval" : "Second approval")}, key `
    + `<code>${escapeHtml(one.fingerprint)}</code>: `
    + `${one.valid ? "checks out" : escapeHtml(one.note || "does not check out")}</li>`
  )).join("");
  out.innerHTML = `<div class="note" style="border-color:${tone}">`
    + `<p style="margin:0 0 6px;font-weight:700;color:${tone}">${escapeHtml(verdict.headline)}</p>`
    + `<p style="margin:0 0 8px">${escapeHtml(verdict.reason)}</p>`
    + (rows ? `<div style="margin-bottom:8px">${rows}</div>` : "")
    + (signers ? `<ul style="margin:4px 0 8px">${signers}</ul>` : "")
    + `<p style="margin:0;font-size:13px"><b>What two approvals do not prove:</b> ${escapeHtml(verdict.limits)}</p>`
    + `</div>`;
}

function fail(message) {
  const out = el("slip-out");
  if (out) out.innerHTML = `<div class="note" style="border-color:#b91c1c"><p style="margin:0">${escapeHtml(message)}</p></div>`;
}

async function check() {
  let signed;
  try {
    signed = readPasted(el("slip-input")?.value);
  } catch (error) {
    return fail(error.message);
  }
  let mine = null;
  try { mine = await publicJwk(); } catch { mine = null; }
  try {
    draw(await judge(signed, subtle(), mine));
  } catch (error) {
    fail(`This slip could not be checked: ${error.message}`);
  }
}

async function example() {
  try {
    const signed = await oneApprovalExample(subtle());
    const input = el("slip-input");
    if (input) input.value = handoffLink(signed, location.href);
    draw(await judge(signed, subtle(), await publicJwk().catch(() => null)));
  } catch (error) {
    fail(`This browser could not make an example: ${error.message}`);
  }
}

el("slip-check")?.addEventListener("click", check);
el("slip-example")?.addEventListener("click", example);

// If a slip arrives in the address, judge it without being asked: that is how the second
// person's link gets here, and making them press again would be a step for nothing.
const hash = (location.hash || "").replace(/^#/, "");
if (hash.startsWith("cosigned=")) {
  const input = el("slip-input");
  if (input) input.value = location.href;
  el("slip-desk")?.scrollIntoView?.({ block: "start" });
  check();
}

export { INTAKE_RULE, WHAT_ACCEPTING_MEANS };
