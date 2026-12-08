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
const src = new Map([["M1", 0.55]]);
// Selling back into the pool pays 0.5 a share in M1, nothing anywhere else.
const exit = (pda, side, shares) => (pda === "M1" ? shares * 0.5 : null);
const ledger = [{ ts: old, marketPda: "M1", sourceId: "s", side: "yes", usdc: 2, shares: 4, tx: "T1", signalId: "x" }];

t("buys come from the ledger and are valued at the selling price; the crowd's price is only a reference", () => {
  const r = trackRecord([bought()], ledger, src, exit, now);
  assert.equal(r.bought.n, 1); assert.equal(r.bought.usdc, 2);
  assert.equal(r.bought.exit, 2); assert.equal(r.bought.pnl, 0); assert.equal(r.bought.reference, 2.2);
  assert.equal(r.rows[0].then, 0.5); assert.equal(r.rows[0].now, 0.5); assert.equal(r.rows[0].perShare, 0);
});
t("a buy that left the window still counts, and an unpriced position is left out of the result", () => {
  const r = trackRecord([], [...ledger, { ...ledger[0], marketPda: "GONE", tx: "T2", usdc: 3, shares: 5 }], src, exit, now);
  assert.equal(r.bought.n, 2); assert.equal(r.bought.usdc, 5); assert.equal(r.bought.positions, 2); assert.equal(r.bought.priced, 1); assert.equal(r.bought.pnl, 0);
});
t("the same no re-checked every turn is one case, judged by how the crowd moved", () => {
  // NO side: the crowd gave NO 0.50 then (pSource 0.5) and 0.45 now (pSource 0.55): it moved away, so the no looks right.
  const a = no({ id: "n1", signal: { side: "no", marketPda: "M1", pSource: 0.5 } }), b = no({ id: "n2", signal: { side: "no", marketPda: "M1", pSource: 0.5 } });
  const r = trackRecord([a, b], [], src, exit, now);
  assert.equal(r.letGo.n, 2); assert.equal(r.letGo.cases, 1); assert.equal(r.letGo.judged, 1); assert.equal(r.letGo.away, 1); assert.equal(r.letGo.toward, 0);
  const y = trackRecord([no({ signal: { side: "yes", marketPda: "M1", pSource: 0.5 } })], [], src, exit, now);
  assert.equal(y.letGo.toward, 1);
});
t("young decisions, noes for other gates and unpriced markets are not judged", () => {
  const r = trackRecord([
    no({ id: "young", ts: now - 60_000, signal: { side: "no", marketPda: "M1", pSource: 0.5 }, risk: { gates: gates(false), pAmm: 0.61, costs: { totalCost: 0.03 } } }),
    no({ id: "caps", signal: { side: "no", marketPda: "M1", pSource: 0.5 }, risk: { gates: gates(true), pAmm: 0.62, costs: { totalCost: 0.03 } } }),
    no({ id: "gone", signal: { side: "no", marketPda: "GONE", pSource: 0.5 } }),
  ], [], src, exit, now);
  assert.equal(r.letGo.n, 3); assert.equal(r.letGo.cases, 3); assert.equal(r.letGo.judged, 0);
});
t("paper copies are judged at the selling price, never counted as money in", () => {
  const r = trackRecord([bought({ id: "p1", outcome: "PAPER", execution: { mode: "paper", amountInUsdc: 2, sharesOut: 4, avgPrice: 0.45 } })], [], src, exit, now);
  assert.equal(r.bought.n, 0); assert.equal(r.practice.n, 1); assert.equal(r.practice.perShare, 0.05);
});

console.log(`${n} record tests passed`);
