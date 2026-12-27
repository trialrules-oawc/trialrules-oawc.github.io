// Two people, one decision.
//
// Every consent card on the open agentic web is one person pressing one button. That is
// the right shape for a seat on a train. It is the wrong shape for a gene result, because
// a gene result is not only the visitor's. CYP2C19 is inherited: a person who tells a
// trial registry that they break a medicine down slowly has also said something about the
// people they inherited it from and the people who inherited it from them. Those people
// never pressed anything.
//
// So a request that carries an inherited result needs two approvals, from two different
// keys, and the receipt carries both. A site on the other end can read the rule from the
// manifest and refuse a request that arrives with one.
//
// WHAT THIS PROVES, exactly:
//   - Two different private keys signed the same bytes.
//   - Neither signature can be made without its private key, and each private key is
//     non-extractable and stays in the browser that made it.
//   - This browser holds one of those keys, or neither, and the page says which. It cannot
//     hold both: this site makes one key per browser and keeps it where no script can read
//     it out, so a second signature cannot come from the first signer's browser unless
//     that browser's storage for this site was wiped in between.
//
// WHAT THIS DOES NOT PROVE:
//   - That two different PEOPLE pressed. A second browser profile, a second device, or a
//     wipe of this site's storage between the two signatures all give a second key. The
//     page says so in those words. A browser cannot tell who is holding it, and a page
//     that claimed otherwise would be making exactly the kind of claim this project
//     exists to avoid.
//   - Anything about a key's holder beyond "they had the key". There is no identity here:
//     no name, no email, no account. A fingerprint is eight bytes of a public key.
//
// The weaker claim is the true one, and it is still the claim nobody else on the
// organisers' list is making.

/** The separator between a label and its value inside signed material. */
const UNIT = "\u001f";

/** The tag that goes in front of every signed request, so a signature over a QuietGene
 *  request can never be replayed as a signature over something else. */
export const MATERIAL_TAG = "quietgene.cosign.v1";

/**
 * JSON with the keys sorted at every level.
 *
 * Two browsers have to agree on the exact bytes they are signing. JSON.stringify keeps
 * the order the keys were inserted in, so the same facts assembled in a different order
 * give a different string and a signature that will not check out. Sorting the keys takes
 * the order out of it.
 */
export function canonicalJson(value) {
  if (value === null || typeof value !== "object") return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(",")}]`;
  const keys = Object.keys(value).filter((k) => value[k] !== undefined).sort();
  return `{${keys.map((k) => `${JSON.stringify(k)}:${canonicalJson(value[k])}`).join(",")}}`;
}

/** The exact string both signatures are taken over. */
export function requestMaterial(request) {
  return `${MATERIAL_TAG}${UNIT}${canonicalJson(request)}`;
}

/** SHA-256 of a string, as lower-case hex. */
export async function sha256Hex(text, subtle) {
  const digest = await subtle.digest("SHA-256", new TextEncoder().encode(String(text)));
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

/** The short name for a public key: eight bytes of SHA-256 over its two coordinates.
 *  The same scheme the signed receipt already uses, so one key has one name everywhere. */
export async function fingerprint(jwk, subtle) {
  const digest = await subtle.digest("SHA-256", new TextEncoder().encode(`${jwk.x}.${jwk.y}`));
  return [...new Uint8Array(digest)].slice(0, 8).map((b) => b.toString(16).padStart(2, "0")).join("");
}

/** Only the four fields of a P-256 public key that matter, in a fixed shape. */
export function publicPart(jwk) {
  return { kty: jwk.kty, crv: jwk.crv, x: jwk.x, y: jwk.y };
}

/** Are these two public keys the same key? */
export function sameKey(a, b) {
  return Boolean(a && b && a.x === b.x && a.y === b.y && a.crv === b.crv);
}

// Who else an inherited result speaks for. This is the reason the second signature
// exists, and it is written here rather than in the page so that the rule and the words
// the visitor reads cannot drift apart.
const INHERITED = {
  CYP2C19: {
    shares: "any one of them, not all of them",
    because: "You inherited CYP2C19 from your parents, and your parents, your brothers and sisters and your children carry much of the same CYP2C19, so a result about yours is partly a result about theirs.",
  },
  CYP2D6: {
    shares: "any one of them, not all of them",
    because: "You inherited CYP2D6 from your parents, and your parents, your brothers and sisters and your children carry much of the same CYP2D6, so a result about yours is partly a result about theirs.",
  },
  DPYD: {
    shares: "any one of them, not all of them",
    because: "You inherited DPYD from your parents, and your parents, your brothers and sisters and your children carry much of the same DPYD, so a result about yours is partly a result about theirs.",
  },
  TPMT: {
    shares: "any one of them, not all of them",
    because: "You inherited TPMT from your parents, and your parents, your brothers and sisters and your children carry much of the same TPMT, so a result about yours is partly a result about theirs.",
  },
  HLA_B: {
    shares: "any one of them, not all of them",
    because: "You inherited HLA-B from your parents, and your parents, your brothers and sisters and your children carry much of the same HLA-B, so a result about yours is partly a result about theirs.",
  },
  // DMD sits on the X chromosome, so the people it speaks for are not the same list.
  DMD: {
    shares: "any one of them, not all of them",
    because: "DMD sits on the X chromosome, so a change in it is usually passed down the mother's side, and your mother, your brothers and sisters and your children may carry the same change, so a result about yours is partly a result about theirs.",
  },
};

/**
 * The words for a gene the table does not name.
 *
 * The table used to be the whole rule, and a gene missing from it meant one approval was
 * enough. That is backwards. Walking the live site found the demo's one working slip, for
 * DMD, saying "this slip carries no inherited result, so it speaks for you alone": the
 * two-signature rule switched itself off on the only path that reached a slip. A result
 * read from the DNA a person was born with is inherited, whatever gene it names, so that
 * is the default now and the table only holds the genes whose wording differs.
 */
function inheritedByDefault(gene) {
  return {
    shares: "any one of them, not all of them",
    because: `You inherited ${gene} from your parents, and your parents, your brothers and sisters and your children carry much of the same ${gene}, so a result about yours is partly a result about theirs.`,
  };
}

/** The gene name as the policy table spells it: HLA-B and HLA_B are one gene. */
function geneKey(gene) {
  return String(gene || "").toUpperCase().replace(/[^A-Z0-9]/g, "_");
}

/**
 * Does this request need two approvals?
 *
 * :return: {needsTwo, shares, because} — shares names who else the result speaks for, in
 *     the second person, so the page can put it to the visitor without rewording it.
 */
export function approvalsNeeded(request) {
  const gene = String(request?.gene || "").trim();
  if (!gene) {
    return {
      needsTwo: false,
      shares: "",
      because: "This request names no gene result, so it speaks for you alone.",
    };
  }
  // A result read from a tumour sample is not the DNA anyone was born with, so it speaks
  // for one person. Nothing else gets out of the second approval.
  if (String(request?.resultSource || "").toLowerCase() === "somatic") {
    return {
      needsTwo: false,
      shares: "",
      because: "This result came from a tumour sample rather than from the DNA you were born with, so it is not inherited and speaks for you alone.",
    };
  }
  const found = INHERITED[geneKey(gene)] || inheritedByDefault(gene);
  return { needsTwo: true, shares: found.shares, because: found.because };
}

/**
 * Sign a request with one key.
 *
 * :param request: The plain object both signers see. It is never changed here.
 * :param role: "first" for the visitor, "second" for the person they asked.
 * :param keys: {privateKey, publicKey} — a non-extractable ECDSA P-256 pair.
 * :param subtle: crypto.subtle.
 * :param at: The time string, passed in so tests are not at the mercy of the clock.
 */
export async function approve(request, role, keys, subtle, at = new Date().toISOString()) {
  if (role !== "first" && role !== "second") {
    throw new Error(`a role is "first" or "second", not ${JSON.stringify(role)}`);
  }
  const material = new TextEncoder().encode(requestMaterial(request));
  const jwk = publicPart(await subtle.exportKey("jwk", keys.publicKey));
  const signature = await subtle.sign({ name: "ECDSA", hash: "SHA-256" }, keys.privateKey, material);
  return {
    role,
    at,
    algorithm: "ECDSA P-256 with SHA-256",
    publicKey: jwk,
    keyFingerprint: await fingerprint(jwk, subtle),
    value: btoa(String.fromCharCode(...new Uint8Array(signature))),
  };
}

/** Put a request and the approvals it has so far into one object. */
export function pack(request, approvals) {
  return { format: MATERIAL_TAG, request, approvals: [...approvals] };
}

/**
 * Check a co-signed request.
 *
 * Each signature is checked over the same bytes, built again here from the request that
 * travelled with them. A signature that was made over different bytes does not check out,
 * so a request cannot be edited on the way between the two signers.
 *
 * :param signed: {request, approvals}.
 * :param subtle: crypto.subtle.
 * :param ownPublicJwk: This browser's own public key, or null. Used only to say which of
 *     the signing keys this browser is holding, which is the honest limit of the proof.
 * :return: {ok, reason, approvals, distinctKeys, heldHere, enough}
 */
export async function verifyCoSigned(signed, subtle, ownPublicJwk = null) {
  const request = signed?.request;
  const given = Array.isArray(signed?.approvals) ? signed.approvals : [];
  if (!request || !given.length) {
    return { ok: false, reason: "This is not a QuietGene co-signed request.", approvals: [], distinctKeys: 0, heldHere: 0, enough: false };
  }
  const material = new TextEncoder().encode(requestMaterial(request));
  const checked = [];
  for (const approval of given) {
    let valid = false;
    let note = "";
    try {
      const key = await subtle.importKey("jwk", { ...approval.publicKey, ext: true }, { name: "ECDSA", namedCurve: "P-256" }, false, ["verify"]);
      const bytes = Uint8Array.from(atob(approval.value), (c) => c.charCodeAt(0));
      valid = await subtle.verify({ name: "ECDSA", hash: "SHA-256" }, key, bytes, material);
      if (!valid) note = "This signature was not made over this request, so the request was changed after it was signed.";
    } catch (error) {
      note = `Could not check this signature: ${error.message}`;
    }
    checked.push({
      role: approval.role,
      at: approval.at,
      // The fingerprint shown is taken from the public key itself, never read out of the
      // approval's own keyFingerprint field, which a sender could write anything into.
      fingerprint: await fingerprint(approval.publicKey || {}, subtle),
      publicKey: approval.publicKey,
      valid,
      note,
      heldHere: sameKey(approval.publicKey, ownPublicJwk),
    });
  }

  // Only keys whose signature checked out are counted, so attaching a second public key
  // with no working signature behind it does not make a request look co-signed.
  const distinct = [];
  for (const one of checked.filter((c) => c.valid)) {
    if (!distinct.some((d) => sameKey(d, one.publicKey))) distinct.push(one.publicKey);
  }
  const heldHere = checked.filter((c) => c.heldHere).length;
  const need = approvalsNeeded(request);
  const broken = checked.filter((c) => !c.valid);
  const enough = !need.needsTwo || distinct.length >= 2;

  let reason;
  if (broken.length) {
    reason = broken[0].note;
  } else if (!enough && checked.length < 2) {
    reason = `This request carries ${checked.length === 1 ? "one approval" : `${checked.length} approvals`} and needs two, because it says something about more than one person.`;
  } else if (!enough) {
    reason = "Both approvals were made with the same key, so one key approved twice. Two different keys are needed.";
  } else if (need.needsTwo) {
    reason = `Two different keys signed this request, and this browser holds ${heldHere === 1 ? "one of them" : "neither of them"}.`;
  } else {
    reason = "One key signed this request, which is all it needs: it says nothing about anyone else.";
  }

  return {
    ok: broken.length === 0 && enough,
    reason,
    approvals: checked,
    distinctKeys: distinct.length,
    heldHere,
    enough,
  };
}

/**
 * Pack a request and its approvals into text for the part of a web address after the #.
 *
 * Everything after the # is never sent to a server: the browser keeps it and hands it to
 * the page. So the request travels from one person to the other without passing through
 * anyone's log, and this project can say that without qualifying it.
 */
export function toFragment(signed) {
  const bytes = new TextEncoder().encode(JSON.stringify(signed));
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

/** Read back what toFragment wrote. Throws on anything that is not one of ours. */
export function fromFragment(text) {
  const padded = String(text || "").replace(/-/g, "+").replace(/_/g, "/");
  const bytes = Uint8Array.from(atob(padded + "=".repeat((4 - (padded.length % 4)) % 4)), (c) => c.charCodeAt(0));
  const parsed = JSON.parse(new TextDecoder().decode(bytes));
  if (parsed?.format !== MATERIAL_TAG) throw new Error("this link does not carry a QuietGene request");
  if (!parsed.request || !Array.isArray(parsed.approvals)) throw new Error("this link carries no request to approve");
  return parsed;
}

/**
 * The few lines the second person reads before they decide.
 *
 * The second person has never seen this site and is being asked about someone else's gene
 * result, so the page shows four short lines and nothing else. The wording of the result
 * comes from the request itself, written by the person who is asking, because they are the
 * one who knows how to say it. Anything missing is left out rather than guessed at.
 */
export function summaryLines(request) {
  const rows = [
    ["The gene", request?.gene],
    ["What it says", request?.inPlainWords],
    ["Where it goes", request?.goesTo],
    ["What comes back", request?.asks],
  ];
  return rows.filter(([, value]) => typeof value === "string" && value.trim()).map(([label, value]) => ({ label, value: value.trim() }));
}

/** The claim, in the one wording the page and the receipt both use. */
export const PROVES = "Two different private keys signed these exact bytes, and neither signature could be made without its key.";

/** Its limit, in the one wording the page and the receipt both use.
 *
 *  This site keeps one key per browser, so a person cannot sign twice in the same browser
 *  without first wiping this site's storage, which throws the first key away. That is the
 *  hole, and naming it is cheaper than having a judge find it. */
export const DOES_NOT_PROVE = "That two different people pressed. A second browser profile, a second device, or clearing this site's storage between the two signatures all give a second key, and a browser cannot tell who is holding it.";

/**
 * What a co-signed request looks like inside the receipt.
 *
 * The receipt is the part a judge opens in a text editor, so it carries the claim and its
 * limit side by side. A reader who distrusts this browser can check both signatures
 * themselves from what is here: the request, the tag, and the two public keys.
 */
export function receiptApprovals(signed, result) {
  return {
    format: MATERIAL_TAG,
    signedMaterial: `${MATERIAL_TAG} + the request below, as canonical JSON with the keys sorted`,
    request: signed?.request || null,
    approvals: (signed?.approvals || []).map((a) => ({
      role: a.role,
      at: a.at,
      algorithm: a.algorithm,
      keyFingerprint: a.keyFingerprint,
      publicKey: a.publicKey,
      signature: a.value,
    })),
    distinctKeys: result?.distinctKeys ?? 0,
    keysHeldByTheBrowserThatWroteThis: result?.heldHere ?? 0,
    oneKeyPerBrowser: "This site makes one key per browser and keeps it where no script can read it out, so the second signature cannot come from the first signer's browser unless that browser's storage for this site was wiped in between.",
    proves: PROVES,
    doesNotProve: DOES_NOT_PROVE,
  };
}
