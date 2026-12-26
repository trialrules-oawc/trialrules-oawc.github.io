// The one rule this site applies to a referral slip, and the words it applies it in.
//
// This is the half of the two-person idea that makes it a rule rather than a feature: a
// card the sending site draws is that site's own choice, and a visitor can always find a
// site that draws none. What changes the shape of the thing is the receiving end turning
// down a disclosure one person made alone. So these checks hold the refusal, its reasons,
// and the limits of what accepting one means.
// Run: node --test tests/slip-desk.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { webcrypto } from "node:crypto";
import { judge, readPasted, handoffLink, INTAKE_RULE, WHAT_ACCEPTING_MEANS } from "../slip-desk.js";
import { approve, pack, toFragment, DOES_NOT_PROVE } from "../cosign.js";

const subtle = webcrypto.subtle;
const newKeys = () => subtle.generateKey({ name: "ECDSA", namedCurve: "P-256" }, false, ["sign", "verify"]);

const SLIP = {
  kind: "referral-slip",
  slipId: "slip-7f3a",
  madeAt: "2026-12-26T18:00:00.000Z",
  study: "NCT05926271",
  gene: "CYP2C19",
  inPlainWords: "That the person who made it meets this study's gene rule for CYP2C19.",
  goesTo: "Whoever they hand it to.",
  asks: "Nothing.",
  saysOfTheHolder: "meets the gene rule for NCT05926271",
  meetsRule: true,
};

const signedBy = async (...keys) => pack(SLIP, await Promise.all(
  keys.map((k, i) => approve(SLIP, i === 0 ? "first" : "second", k, subtle, `t${i}`)),
));

test("a slip with one approval is turned down, and the reason names the people it speaks for", async () => {
  const verdict = await judge(await signedBy(await newKeys()), subtle);
  assert.equal(verdict.accepted, false);
  assert.match(verdict.headline, /speaks for more than one person/);
  // The wording changed on the QuietGene side after a walk found that "they" had not
  // been introduced: the reason now names who shares the result before saying anything
  // about them. Both sites read the same file, so this follows it.
  assert.match(verdict.reason, /your parents, your brothers and sisters and your children/);
  assert.match(verdict.reason, /two approvals from two different keys/);
});

test("one key approving twice is turned down, under its own headline", async () => {
  const key = await newKeys();
  const verdict = await judge(await signedBy(key, key), subtle);
  assert.equal(verdict.accepted, false);
  assert.match(verdict.headline, /one key approved twice/);
  assert.doesNotMatch(verdict.headline, /speaks for more than one person/, "two reasons should not share one headline");
});

test("two different keys over the same words are accepted", async () => {
  const verdict = await judge(await signedBy(await newKeys(), await newKeys()), subtle);
  assert.equal(verdict.accepted, true);
  assert.match(verdict.headline, /two different keys approved these exact words/);
  assert.equal(verdict.signers.length, 2);
  assert.ok(verdict.signers.every((one) => one.valid));
});

test("a slip edited between the two signatures is turned down before anything else", async () => {
  const signed = await signedBy(await newKeys(), await newKeys());
  signed.request = { ...SLIP, study: "NCT00000001" };
  const verdict = await judge(signed, subtle);
  assert.equal(verdict.accepted, false);
  assert.match(verdict.headline, /a signature does not check out/);
  assert.match(verdict.reason, /changed after it was signed/);
});

test("accepting is said no more strongly than it is true", async () => {
  const verdict = await judge(await signedBy(await newKeys(), await newKeys()), subtle);
  assert.equal(verdict.reason, WHAT_ACCEPTING_MEANS);
  assert.match(verdict.reason, /does not admit anyone to a study/);
  assert.match(verdict.reason, /The study still decides who joins/);
  assert.equal(verdict.limits, DOES_NOT_PROVE);
});

test("every verdict carries the limits, not only the ones that accept", async () => {
  for (const signed of [await signedBy(await newKeys()), await signedBy(await newKeys(), await newKeys())]) {
    const verdict = await judge(signed, subtle);
    assert.match(verdict.limits, /two different people/);
  }
});

test("a slip arrives as a link, as the long part of one, or as JSON", async () => {
  const signed = await signedBy(await newKeys(), await newKeys());
  const fragment = toFragment(signed);
  const link = `https://trialrules-oawc.github.io/index.html#cosigned=${fragment}`;
  assert.deepEqual(readPasted(link).request, SLIP);
  assert.deepEqual(readPasted(fragment).request, SLIP);
  assert.deepEqual(readPasted(`#cosigned=${fragment}`).request, SLIP);
  assert.deepEqual(readPasted(JSON.stringify(signed)).request, SLIP);
  assert.deepEqual(readPasted(`  ${link}  `).request, SLIP);
});

test("anything else is turned down with a sentence a visitor can act on", () => {
  assert.throws(() => readPasted(""), /Paste the link/);
  assert.throws(() => readPasted("   "), /Paste the link/);
  assert.throws(() => readPasted("https://trialrules-oawc.github.io/"), /carries no slip/);
  assert.throws(() => readPasted('{"hello":1}'), /not a slip with its approvals/);
  assert.throws(() => readPasted("not a slip at all"), /./);
});

test("the link this desk hands back carries the slip after the #, where nothing sends it", async () => {
  const signed = await signedBy(await newKeys());
  const link = handoffLink(signed, "https://trialrules-oawc.github.io/index.html");
  assert.match(link, /#cosigned=/);
  assert.ok(link.indexOf("?") === -1 || link.indexOf("?") > link.indexOf("#"), "nothing goes in the query, which a server would see");
  assert.deepEqual(readPasted(link).request, SLIP);
});

test("the rule the page shows is the rule the manifest publishes", () => {
  const manifest = JSON.parse(readFileSync(new URL("../agent-manifest.json", import.meta.url), "utf8"));
  assert.ok(manifest.intake_policy, "the manifest should publish the rule an agent has to meet");
  assert.equal(manifest.intake_policy.rule, INTAKE_RULE, "a rule stated twice in different words is two rules");
  assert.equal(manifest.intake_policy.protocol, "quietgene.cosign.v1");
  assert.equal(manifest.intake_policy.accepting_means, WHAT_ACCEPTING_MEANS);
  assert.match(manifest.intake_policy.does_not_prove, /two different people/);
  assert.match(manifest.intake_policy.not_required_by_any_study, /No study asks for a slip like this/);
  const page = readFileSync(new URL("../index.html", import.meta.url), "utf8");
  assert.match(page, /two approvals/, "and the page should say it in words a visitor reads");
  assert.match(page, /intake_policy/, "and point at where a machine reads it");
});

test("this site's signing file is the one QuietGene signs with, not a second version of it", () => {
  // Two copies that drift would turn the rule into two rules, one per site. The file
  // carries no imports, so the two are held to being byte for byte the same.
  const ours = readFileSync(new URL("../cosign.js", import.meta.url), "utf8");
  assert.doesNotMatch(ours, /^import /m, "cosign.js should pull in nothing, so a copy of it cannot drift by its imports");
  assert.match(ours, /export const MATERIAL_TAG = "quietgene\.cosign\.v1";/);
  assert.match(ours, /A second browser profile, a second device, or clearing this site's storage/);
});

test("the page never promises that handing in a slip gets anyone into a study", () => {
  const page = readFileSync(new URL("../index.html", import.meta.url), "utf8");
  const desk = page.slice(page.indexOf('id="slip-desk"'), page.indexOf('id="limits"'));
  for (const promise of [/enrol/i, /enroll/i, /admits? you/i, /guarantee/i, /you will be accepted/i]) {
    assert.ok(!promise.test(desk), `the desk should not say ${promise}`);
  }
});
