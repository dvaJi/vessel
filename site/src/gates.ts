// vessel.site.gates - the request-gate exhibit, shown on the home page and beside the role table in the docs.

import { readFileSync } from "node:fs";
import { join } from "node:path";
import { esc } from "./shared";

/** A canvas over the still image that stands in for it without WebGL2, WebAssembly or script. */
export function plate(exhibit: string, still: string, alt: string): string {
  return `<img class="plate-still" src="/stills/${still}" alt="${esc(alt)}" decoding="async" /><canvas aria-hidden="true" data-canvas="${exhibit}"></canvas>`;
}

/** One example, then what to do with it. */
export function tryLine(what: string, act: string): string {
  return `<p class="try">${what} <span class="try-act">${act}</span></p>`;
}

const LANES = ["status", "plan.create", "apply", "deploy", "rollback", "audit.list"];
const ROLES = ["observer", "deployment_agent", "production_ci", "edge_operator", "administrator"];

/** The policy's own answer, asked of the same wasm the page runs, for the state shown before script. */
function verdicts(role: number): boolean[] {
  const bytes = readFileSync(join(import.meta.dir, "../public/wasm/harbor.wasm"));
  const { harbor_allowed } = new WebAssembly.Instance(new WebAssembly.Module(bytes), {}).exports as Record<string, (r: number, l: number, p: number) => number>;
  return LANES.map((_, lane) => harbor_allowed(role, lane, 0) === 1);
}

/** Role tabs, the lanes with their verdicts, and the environment switch. harbor.js drives it. */
export function gatesExhibit(): string {
  const open = verdicts(1);
  return `<div class="tabs" role="tablist" aria-label="Caller role" data-tabs hidden>${ROLES.map((r, i) => `<button type="button" role="tab" id="role-${i}" aria-controls="gates" aria-selected="${i === 1}" data-role="${i}">${r}</button>`).join("")}</div>
${tryLine("Requests reach the daemon. The identity gate runs the shipped <code>policy.blood</code>.", "Pick a role.")}
<div class="gates" id="gates" role="tabpanel" aria-labelledby="role-1" data-exhibit="gates">
  <div class="gate-names" aria-hidden="true"><span>caller</span><span>bridge</span><span>identity</span><span>daemon</span></div>
  <ul class="lanes">${LANES.map((op, i) => `<li data-lane="${op}" data-open="${open[i] ? "yes" : "no"}"><code>${op}</code><span data-verdict>${open[i] ? "allowed" : "forbidden"}</span></li>`).join("")}</ul>
  <div class="plate plate-gates">${plate("gates", "gates.webp", "Request lanes crossing four gates. Refused requests stop at the identity gate.")}</div>
</div>
<div class="gate-foot">
  <fieldset class="field segmented"><legend class="field-label">Target</legend><div class="seg-control"><label><input type="radio" name="gate-env" value="staging" checked /><span>staging</span></label><label><input type="radio" name="gate-env" value="production" /><span>production</span></label></div></fieldset>
  <p id="gate-summary" role="status" aria-live="polite">deployment_agent in staging may call ${LANES.filter((_, i) => open[i]).join(", ")}.</p>
</div>`;
}
