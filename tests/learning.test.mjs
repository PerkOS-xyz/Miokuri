import assert from "node:assert/strict";
const L = await import("../lib/learning.ts");
const SRC = "polymarket:1", MK = "M1", now = Date.now(), old = now - 60 * 60_000;
const strategy = { version: 4, minEdgeBps: 150, kellyFraction: 0.2, sources: { [SRC]: { mode: "execute", weight: 1, minEdgeBps: 150 } } };
// A let-go at the edge gate that "would have made" money: NO side, AMM NO then 0.50, cost 0.02, source NO now 0.60.
const letGo = (id, turn) => ({ id, turn, ts: old, outcome: "NOT_COPIED", signal: { sourceId: SRC, marketPda: MK, side: "no", promo: false },
  risk: { pAmm: 0.5, costs: { totalCost: 0.02 }, gates: [{ id: "edge", pass: false }] } });
const pNow = new Map([[MK, 0.40]]);
const desk = (receipts, learned = {}, turn = 20) => ({ turn, strategy, sources: [{ id: SRC, label: "Polymarket", promo: false, evidence: 4 }], receipts, learned, lessons: [], lessonSeq: 0 });
let pass = 0; const t = (name, fn) => { fn(); pass++; console.log("ok", name); };

t("relax with fresh let-gos", () => {
  const d = desk([letGo("r1", 1), letGo("r2", 2), letGo("r3", 3)]);
  const ls = L.proposeLessons(d, pNow, now);
  assert.equal(ls.length, 1); assert.equal(ls[0].kind, "relax"); assert.deepEqual(ls[0].changes[0], { field: "minEdgeBps", from: 150, to: 140 });
});
t("the same evidence cannot support a second lesson", () => {
  const d = desk([letGo("r1", 1), letGo("r2", 2), letGo("r3", 3)], { [SRC]: { minEdgeBps: 140, lessonId: "l3-1", turn: 3 } }, 20);
  assert.equal(L.proposeLessons(d, pNow, now).length, 0);
  const rec = L.recordOf(d.receipts, SRC, pNow, now, 3); assert.equal(rec.letGo, 0);
});
t("new decisions after the lesson do count", () => {
  const d = desk([letGo("r1", 1), letGo("r2", 2), letGo("r3", 3), letGo("r4", 10), letGo("r5", 11), letGo("r6", 12)], { [SRC]: { minEdgeBps: 140, lessonId: "l3-1", turn: 3 } }, 20);
  const ls = L.proposeLessons(d, pNow, now);
  assert.equal(ls.length, 1); assert.deepEqual(ls[0].evidence, ["r4", "r5", "r6"]); assert.equal(ls[0].changes[0].to, 130);
});
t("relax stops 0.3 pts under the Strategist", () => {
  const d = desk([letGo("r4", 10), letGo("r5", 11), letGo("r6", 12)], { [SRC]: { minEdgeBps: 120, lessonId: "l3-1", turn: 3 } }, 20);
  assert.equal(L.proposeLessons(d, pNow, now).length, 0);
});
t("an older lesson below the bound is clamped back up", () => {
  const eff = L.effective(strategy, { [SRC]: { minEdgeBps: 100, lessonId: "l5", turn: 5 } }, SRC);
  assert.equal(eff.strategy.sources[SRC].minEdgeBps, 120);
});
t("a new Strategist number re-bounds old lessons", () => {
  const s2 = { ...strategy, sources: { [SRC]: { mode: "execute", weight: 1, minEdgeBps: 200 } } };
  assert.equal(L.effective(s2, { [SRC]: { minEdgeBps: 140, lessonId: "l5", turn: 5 } }, SRC).strategy.sources[SRC].minEdgeBps, 170);
});
t("never under the rail floor", () => {
  const s3 = { ...strategy, minEdgeBps: 110, sources: { [SRC]: { mode: "execute", weight: 1, minEdgeBps: 110 } } };
  assert.equal(L.relaxFloor(s3, SRC), 100);
});
t("cooldown still applies", () => {
  const d = desk([letGo("r4", 10), letGo("r5", 11), letGo("r6", 12)], { [SRC]: { minEdgeBps: 140, lessonId: "l9", turn: 9 } }, 12);
  assert.equal(L.proposeLessons(d, pNow, now).length, 0);
});
t("tighten is not bounded by the relax floor", () => {
  const copy = (id, turn) => ({ id, turn, ts: old, outcome: "COPIED", signal: { sourceId: SRC, marketPda: MK, side: "no" }, execution: { avgPrice: 0.7 }, risk: { gates: [] } });
  const d = desk([copy("c1", 10), copy("c2", 11), copy("c3", 12)], { [SRC]: { minEdgeBps: 130, lessonId: "l3", turn: 3 } }, 20);
  const ls = L.proposeLessons(d, pNow, now);
  assert.equal(ls[0].kind, "tighten"); assert.equal(ls[0].changes[0].to, 155);
});
console.log(`${pass} passed`);
