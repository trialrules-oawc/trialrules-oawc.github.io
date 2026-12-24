// "Check a claim yourself": runs the check TrialNode's bridge runs on every call from
// another site (runtime/action-transport.js calls validateData on the call's arguments),
// with the bridge's own three action schemas, so a judge can see the refusal happen.
import { validateData } from "./runtime/actions.js";
import { registerActions } from "./bridge/bridge-actions.js";

const schemas = [];
registerActions({ register: (def) => schemas.push({ name: def.name, inputSchema: def.inputSchema }) });

function fields(schema) {
  const props = Object.entries(schema.properties || {});
  if (!props.length) return "no fields";
  return props.map(([k, v]) => (v.maxLength ? `${k} (${v.minLength === v.maxLength ? "exactly" : "up to"} ${v.maxLength} characters)` : k)).join(", ");
}

export function tryCall(name, args) {
  const entry = schemas.find((s) => s.name === name);
  try {
    validateData(entry.inputSchema, args);
    return { accepted: true };
  } catch (error) {
    return { accepted: false, reason: error.message };
  }
}

function line(cls, text) {
  const p = document.createElement("p");
  p.className = cls;
  p.textContent = text;
  return p;
}

function run() {
  const out = document.querySelector("#claim-out");
  const bad = { gene: "CYP2C19", result: "poor metabolizer" };
  const good = { gene: "CYP2C19", location: "Netherlands" };
  const refused = tryCall("search_trials", bad);
  const allowed = tryCall("search_trials", good);
  out.replaceChildren(
    line(refused.accepted ? "no" : "ok", `search_trials ${JSON.stringify(bad)}: ${refused.accepted ? "accepted (the claim failed)" : `refused: ${refused.reason}`}`),
    line(allowed.accepted ? "ok" : "no", `search_trials ${JSON.stringify(good)}: ${allowed.accepted ? "accepted" : `refused: ${allowed.reason}`}`),
    line("", "Fields each action takes: " + schemas.map((s) => `${s.name}: ${fields(s.inputSchema)}`).join("; ") + "."),
  );
}

if (typeof document !== "undefined") {
  document.querySelector("#claim-run")?.addEventListener("click", run);
}
