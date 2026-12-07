import assert from "node:assert/strict";
const { column, columns, counts } = await import("../lib/graph.ts");

let n = 0; const t = (name, fn) => { fn(); n++; console.log("ok", name); };
const gates = (fail = []) => ["freshness", "edge", "sizing", "exposure", "mandate"].map((id) => ({ id, label: id, pass: !fail.includes(id), detail: `${id} detail` }));
const rec = (o = {}) => ({
  id: "r1-1", ts: 1000, turn: 1, outcome: "NOT_COPIED", headline: "Not copied", root: "ab".repeat(32), anchor: { tx: "A" },
  signal: { side: "yes", marketPda: "M1", sourceType: "market_prob" },
  risk: { verdict: "BLOCK", gates: gates(["edge", "exposure"]), reason: "edge" }, order: null, execution: null, ...o,
});

t("a Risk no stops at the FIRST gate that said no, and the Trader is never reached", () => {
  const c = column(rec());
  assert.equal(c.stoppedAt, "edge"); assert.equal(c.trader, "not-reached"); assert.equal(c.riskGo, false);
  assert.deepEqual(c.gates.filter((g) => g.primary).map((g) => g.id), ["edge"]);
  assert.equal(c.anchored, true);
});
t("trader states come only from what was recorded", () => {
  const go = { verdict: "GO", gates: gates(), reason: "" };
  assert.equal(column(rec({ outcome: "COPIED", risk: go, order: { action: "execute" }, execution: { mode: "onchain", tx: "T" } })).trader, "bought");
  assert.equal(column(rec({ outcome: "PAPER", risk: go, order: { action: "execute" }, execution: { mode: "paper" } })).trader, "paper");
  assert.equal(column(rec({ outcome: "FAILED", risk: go, order: { action: "execute" }, execution: { mode: "onchain", error: "x" } })).trader, "failed");
  assert.equal(column(rec({ outcome: "NOT_COPIED", risk: go, order: { action: "pass" } })).trader, "passed");
  assert.equal(column(rec({ outcome: "COPIED", risk: go, order: { action: "execute" }, execution: { mode: "onchain", tx: "T" } })).stoppedAt, null);
});
t("anchor states: on Solana, failed, or not yet", () => {
  assert.equal(column(rec({ anchor: { error: "rpc" } })).anchorFailed, true);
  assert.equal(column(rec({ anchor: null })).anchored, false);
});
t("columns: oldest left, newest right, no duplicates, limited to the newest N", () => {
  const rs = [rec({ id: "c", ts: 3 }), rec({ id: "a", ts: 1 }), rec({ id: "b", ts: 2 }), rec({ id: "b", ts: 2 })];
  assert.deepEqual(columns(rs).map((c) => c.id), ["a", "b", "c"]);
  assert.deepEqual(columns(rs, 2).map((c) => c.id), ["b", "c"]);
});
t("counters use exactly the columns shown", () => {
  const go = { verdict: "GO", gates: gates(), reason: "" };
  const cs = columns([rec({ id: "a" }), rec({ id: "b", risk: { verdict: "BLOCK", gates: gates(["exposure"]) } }), rec({ id: "c", outcome: "COPIED", risk: go, order: { action: "execute" }, execution: { mode: "onchain", tx: "T" }, anchor: null })]);
  const k = counts(cs);
  assert.equal(k.decisions, 3); assert.equal(k.saidNo, 2); assert.equal(k.bought, 1); assert.equal(k.anchored, 2);
  assert.equal(k.stops.edge, 1); assert.equal(k.stops.exposure, 1);
});
console.log(`${n} graph tests passed`);
