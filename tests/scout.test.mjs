import assert from "node:assert/strict";
const { statedYes } = await import("../lib/agents/scout.ts");
const cases = [
  ["NO call, '15% at most' on the event, market 19.3%", [0.15, "no", 0.193, null], 0.15],
  ["NO call, '80% it won't happen', market 40%", [0.8, "no", 0.4, null], 0.2],
  ["YES call, '70% this happens', market 50%", [0.7, "yes", 0.5, null], 0.7],
  ["YES call, 'only 30% it fails', market 50%", [0.3, "yes", 0.5, null], 0.7],
  ["both readings agree: read as the event", [0.45, "no", 0.6, null], 0.45],
  ["neither agrees: read as the event", [0.9, "no", 0.05, null], 0.9],
  ["judge sure it is the chance of NO", [0.15, "no", 0.193, "no"], 0.85],
  ["judge sure it is the chance of YES", [0.8, "no", 0.4, "yes"], 0.8],
];
let n = 0;
for (const [name, args, want] of cases) { assert.ok(Math.abs(statedYes(...args) - want) < 1e-9, `${name}: got ${statedYes(...args)}`); n++; console.log("ok", name); }
console.log(`${n} passed`);
