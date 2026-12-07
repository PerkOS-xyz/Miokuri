import assert from "node:assert/strict";
const { trackRecord } = await import("../lib/record.ts");

let n = 0; const t = (name, fn) => { fn(); n++; console.log("ok", name); };
const now = 1_800_000_000_000;
const old = now - 60 * 60_000;
const gates = (edge) => [{ id: "freshness", pass: true }, { id: "edge", pass: edge }, { id: "sizing", pass: true }];
const bought = (o = {}) => ({
  id: "b1", ts: old, outcome: "COPIED", signal: { side: "yes", marketPda: "M1" },
  risk: { gates: gates(true), pAmm: 0.4, costs: { totalCost: 0.02 } },
  execution: { mode: "onchain", amountInUsdc: 2, sharesOut: 4, avgPrice: 0.5 }, anchor: { tx: "T1" }, ...o,
});
const no = (o = {}) => ({
  id: "n1", ts: old, outcome: "NOT_COPIED", signal: { side: "no", marketPda: "M1" },
  risk: { gates: gates(false), pAmm: 0.6, costs: { totalCost: 0.03 } }, execution: null, anchor: null, ...o,
});
const src = new Map([["M1", 0.55]]), venue = new Map([["M1", 0.52]]);

t("a buy is marked at the source price, fees included in its cost", () => {
  const r = trackRecord([bought()], src, venue, now);
  assert.equal(r.bought.n, 1); assert.equal(r.bought.usdc, 2);
  assert.equal(r.bought.value, 2.2); assert.equal(r.bought.pnl, 0.2); assert.equal(r.bought.valueAtVenue, 2.08);
  assert.equal(r.rows[0].then, 0.5); assert.equal(r.rows[0].perShare, 0.05);
});
t("a no is judged against the quote plus its costs, and counted as avoided or missed", () => {
  // NO side: then = (1 - 0.6) + 0.03 = 0.43, now = 1 - 0.55 = 0.45 → missed 0.02 a share
  const r = trackRecord([no()], src, venue, now);
  assert.equal(r.letGo.judged, 1); assert.equal(r.letGo.missed, 1); assert.equal(r.letGo.avoided, 0); assert.equal(r.letGo.oneShareEach, 0.02);
  const r2 = trackRecord([no({ signal: { side: "yes", marketPda: "M1" } })], src, venue, now);
  // YES side: then = 0.6 + 0.03 = 0.63, now = 0.55 → avoided
  assert.equal(r2.letGo.avoided, 1); assert.equal(r2.letGo.oneShareEach, -0.08);
});
t("young decisions, noes for other gates and unpriced markets are not judged", () => {
  const r = trackRecord([
    no({ id: "young", ts: now - 60_000 }),
    no({ id: "caps", risk: { gates: gates(true), pAmm: 0.6, costs: { totalCost: 0.03 } } }),
    no({ id: "gone", signal: { side: "no", marketPda: "GONE" } }),
  ], src, venue, now);
  assert.equal(r.letGo.n, 3); assert.equal(r.letGo.judged, 0);
  const b = trackRecord([bought({ signal: { side: "yes", marketPda: "GONE" } })], src, venue, now);
  assert.equal(b.bought.n, 1); assert.equal(b.bought.marked, 0); assert.equal(b.bought.pnl, 0);
});
t("failed buys and paper are not counted as money in", () => {
  const r = trackRecord([bought({ execution: { mode: "onchain", amountInUsdc: 2, sharesOut: 4, avgPrice: 0.5, error: "x" } }),
    bought({ id: "p1", outcome: "PAPER", execution: { mode: "paper", amountInUsdc: 2, sharesOut: 4, avgPrice: 0.5 } })], src, venue, now);
  assert.equal(r.bought.n, 0); assert.equal(r.practice.n, 1); assert.equal(r.practice.perShare, 0.05);
});

console.log(`${n} record tests passed`);
