// The one key this browser holds for this site.
//
// It is made the first time it is needed, it is non-extractable, and it lives in
// IndexedDB, so no script can read it out, this page's own scripts included. One key per
// browser for this origin is not an accident: it is what makes the two-signature rule
// mean something. A visitor who approves as the first of two and then opens the second
// person's page in the same browser gets the same key back, and the check refuses it as
// one key approving twice. To hold a second key they would need a second browser profile,
// a second device, or to wipe this site's storage, which throws the first key away.
//
// Both the signed receipt and the second person's page ask for the key here, so there is
// one key and one place it is kept, rather than two copies of this code that could drift.

/** The database and store the key lives in. Named here so one change moves both callers. */
export const KEY_STORE = { dbName: "biopassport-keys", storeName: "keys", recordName: "receipt" };

/** This browser's ECDSA P-256 pair for this site, made on first use. */
export async function keyPair() {
  if (typeof indexedDB === "undefined" || !globalThis.crypto?.subtle) {
    throw new Error("this browser has no Web Crypto or IndexedDB");
  }
  const db = await new Promise((resolve, reject) => {
    const req = indexedDB.open(KEY_STORE.dbName, 1);
    req.onupgradeneeded = () => req.result.createObjectStore(KEY_STORE.storeName);
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
  const get = () => new Promise((resolve, reject) => {
    const r = db.transaction(KEY_STORE.storeName).objectStore(KEY_STORE.storeName).get(KEY_STORE.recordName);
    r.onsuccess = () => resolve(r.result);
    r.onerror = () => reject(r.error);
  });
  let pair = await get();
  if (!pair) {
    pair = await crypto.subtle.generateKey({ name: "ECDSA", namedCurve: "P-256" }, false, ["sign", "verify"]);
    await new Promise((resolve, reject) => {
      const tx = db.transaction(KEY_STORE.storeName, "readwrite");
      tx.objectStore(KEY_STORE.storeName).put(pair, KEY_STORE.recordName);
      tx.oncomplete = resolve;
      tx.onerror = () => reject(tx.error);
    });
  }
  return pair;
}

/** The public half, in the four-field shape the rest of the project uses. */
export async function publicJwk() {
  const jwk = await crypto.subtle.exportKey("jwk", (await keyPair()).publicKey);
  return { kty: jwk.kty, crv: jwk.crv, x: jwk.x, y: jwk.y };
}
