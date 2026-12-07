import assert from "node:assert/strict";
const { archiveDropped, compact, forRecords, shouldRecord, addPoint, curveOf, HISTORY_EVERY_MS, HISTORY_MAX } = await import("../lib/archive.ts");
const { runPractice, templateById } = await import("../lib/practice.ts");

let n = 0; const t = (name, fn) => { fn(); n++; console.log("ok", name); };
const rec = (id, ts, p, o = {}) => ({ id, ts, turn: 1, outcome: "NOT_COPIED", headline: "h".repeat(200), root: "r", anchor: { tx: "A" }, note: "n", models: {}, inferenceUsd: 0, strategyVersion: 1, order: null,
  signal: { id: "s" + id, side: "yes", marketPda: "M" + id, sourceType: "market_prob", promo: false, claim: "c".repeat(300), evidence: {} },
  risk: { verdict: "BLOCK", gates: [], reason: "r", pAmm: p, sizeUsdc: 0, mandate: null, costs: { totalCost: 0.01, edgeNet: 0.05, fee: 0.004, priceImpact: 0, slippageBuffer: 0, latencyPenalty: 0, inference: 0, gapGross: 0.06 } },
  execution: null, ...o });

t("an archived receipt keeps exactly what a practice record reads, and is much smaller", () => {
  const r = rec("1", 1000, 0.4, { execution: { mode: "onchain", tx: "T", pAfter: 0.42, amountInUsdc: 1, sharesOut: 2, avgPrice: 0.5, feeUsdc: 0, pBefore: 0.4 }, outcome: "COPIED" });
  const c = compact(r);
  assert.deepEqual(c.execution, { mode: "onchain", pAfter: 0.42 });
  assert.equal(c.risk.costs.edgeNet, 0.05);
  assert.ok(JSON.stringify(c).length < JSON.stringify(r).length / 3);
});
t("a practice record is the same before and after its receipts leave the window", () => {
  const full = [rec("1", 1000, 0.4), rec("2", 2000, 0.5), rec("3", 3000, 0.45)];
  const marks = new Map([["M1", 0.5], ["M2", 0.4], ["M3", 0.6]]);
  const a = { since: 0, stakeUsdc: 5, pSourceNow: marks, feeBps: 50, now: 10_000_000 };
  const before = runPractice(templateById("bold"), { ...a, receipts: full });
  const d = { archive: [], receipts: full };
  archiveDropped(d, full.slice(0, 2)); d.receipts = full.slice(2);
  const after = runPractice(templateById("bold"), { ...a, receipts: forRecords(d) });
  assert.equal(after.trades, before.trades); assert.equal(after.pnl, before.pnl); assert.deepEqual(after.strip, before.strip);
});
t("archiving twice never duplicates; the window wins over the archive", () => {
  const d = { archive: [], receipts: [rec("2", 2000, 0.5)] };
  archiveDropped(d, [rec("1", 1000, 0.4)]); archiveDropped(d, [rec("1", 1000, 0.4), rec("2", 2000, 0.5)]);
  assert.equal(d.archive.length, 2);
  assert.deepEqual(forRecords(d).map((r) => r.id), ["1", "2"]);
  assert.equal(forRecords(d)[1].headline.length, 200, "the full receipt is used while it is in the window");
});
t("history: one point an hour, capped, never back-filled", () => {
  assert.equal(shouldRecord([], 0), true);
  assert.equal(shouldRecord([{ at: 0, v: {} }], HISTORY_EVERY_MS - 1), false);
  assert.equal(shouldRecord([{ at: 0, v: {} }], HISTORY_EVERY_MS), true);
  const d = { history: [] };
  for (let i = 0; i < HISTORY_MAX + 5; i++) addPoint(d, { at: i, v: {} });
  assert.equal(d.history.length, HISTORY_MAX); assert.equal(d.history[0].at, 5);
});
t("a curve is the recorded points only, in percent, skipping hours without a priced trade", () => {
  const h = [{ at: 1, v: {} }, { at: 2, v: { "template:bold": [1, 10, 2] } }, { at: 3, v: { "template:bold": [-0.5, 10, 2], other: [5, 5, 1] } }];
  assert.deepEqual(curveOf(h, "template:bold"), [{ at: 2, pct: 10, pnl: 1, priced: 2 }, { at: 3, pct: -5, pnl: -0.5, priced: 2 }]);
  assert.deepEqual(curveOf(h, "nobody"), []);
});
console.log(`${n} archive tests passed`);
