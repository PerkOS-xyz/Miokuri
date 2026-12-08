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

t("let-gos that 'would have made money' no longer relax the bar", () => {
  const d = desk([letGo("r1", 1), letGo("r2", 2), letGo("r3", 3), letGo("r4", 10), letGo("r5", 11), letGo("r6", 12)]);
  assert.equal(L.proposeLessons(d, pNow, now).length, 0);
});
t("an older relax lesson can't lower the Strategist's bar any more", () => {
  const eff = L.effective(strategy, { [SRC]: { minEdgeBps: 100, lessonId: "l5", turn: 5 } }, SRC);
  assert.equal(eff.strategy.sources[SRC].minEdgeBps, 150);
});
t("a tighter lesson still applies, and a new Strategist number above it wins", () => {
  assert.equal(L.effective(strategy, { [SRC]: { minEdgeBps: 175, lessonId: "l6", turn: 6 } }, SRC).strategy.sources[SRC].minEdgeBps, 175);
  const s2 = { ...strategy, sources: { [SRC]: { mode: "execute", weight: 1, minEdgeBps: 200 } } };
  assert.equal(L.effective(s2, { [SRC]: { minEdgeBps: 175, lessonId: "l6", turn: 6 } }, SRC).strategy.sources[SRC].minEdgeBps, 200);
});
t("a promote lesson no longer moves a paper source to real money; a demote still does the reverse", () => {
  const paper = { ...strategy, sources: { [SRC]: { mode: "paper", weight: 1, minEdgeBps: 150 } } };
  assert.equal(L.effective(paper, { [SRC]: { mode: "execute", lessonId: "l7", turn: 7 } }, SRC).strategy.sources[SRC].mode, "paper");
  assert.equal(L.effective(strategy, { [SRC]: { mode: "paper", lessonId: "l8", turn: 8 } }, SRC).strategy.sources[SRC].mode, "paper");
});
t("never under the rail floor", () => {
  const s3 = { ...strategy, minEdgeBps: 110, sources: { [SRC]: { mode: "execute", weight: 1, minEdgeBps: 110 } } };
  assert.equal(L.relaxFloor(s3, SRC), 100);
});
t("tighten: losing copies ask for more edge, starting from the Strategist's bar", () => {
  const copy = (id, turn) => ({ id, turn, ts: old, outcome: "COPIED", signal: { sourceId: SRC, marketPda: MK, side: "no" }, execution: { avgPrice: 0.7 }, risk: { gates: [] } });
  const d = desk([copy("c1", 10), copy("c2", 11), copy("c3", 12)], { [SRC]: { minEdgeBps: 130, lessonId: "l3", turn: 3 } }, 20);
  const ls = L.proposeLessons(d, pNow, now);
  assert.equal(ls[0].kind, "tighten"); assert.equal(ls[0].changes[0].from, 150); assert.equal(ls[0].changes[0].to, 175);
});
t("cooldown still applies", () => {
  const copy = (id, turn) => ({ id, turn, ts: old, outcome: "COPIED", signal: { sourceId: SRC, marketPda: MK, side: "no" }, execution: { avgPrice: 0.7 }, risk: { gates: [] } });
  const d = desk([copy("c1", 10), copy("c2", 11), copy("c3", 12)], { [SRC]: { minEdgeBps: 175, lessonId: "l9", turn: 9 } }, 12);
  assert.equal(L.proposeLessons(d, pNow, now).length, 0);
});
console.log(`${pass} passed`);
