import assert from "node:assert/strict";
const { narrate, payout, GATE_WORDS } = await import("../lib/explain.ts");

const base = (over) => ({
  outcome: "NOT_COPIED",
  signal: { side: "no", pSource: 0.35, sourceType: "market_prob" },
  risk: { pAmm: 0.48, costs: { gapGross: 0.13, totalCost: 0.026, edgeNet: 0.104 }, gates: [{ id: "freshness", pass: true }, { id: "edge", pass: true }, { id: "sizing", pass: true }, { id: "exposure", pass: true }, { id: "mandate", pass: true }] },
  ...over,
});
let n = 0; const t = (name, fn) => { fn(); n++; console.log("ok", name); };

t("bought: names the chance, the price and the edge", () => {
  const x = narrate(base({ outcome: "COPIED" }));
  assert.equal(x.verdict, "bought");
  assert.match(x.line, /Polymarket gives NO a 65% chance, and here NO costs 52¢/);
  assert.match(x.line, /10\.4 pts were left in its favour, so Miokuri bought NO/);
});
t("let go at the edge gate: gap vs cost", () => {
  const r = base({ risk: { ...base().risk, costs: { gapGross: 0.021, totalCost: 0.025, edgeNet: -0.004 }, gates: [{ id: "freshness", pass: true }, { id: "edge", pass: false }] } });
  const x = narrate(r);
  assert.equal(x.verdict, "let go");
  assert.match(x.line, /difference \(2\.1 pts\) didn't cover the cost of copying it \(2\.5 pts\)/);
});
t("let go when the price is already above the chance", () => {
  const r = base({ risk: { ...base().risk, costs: { gapGross: -0.03, totalCost: 0.02, edgeNet: -0.05 }, gates: [{ id: "edge", pass: false }] } });
  assert.match(narrate(r).line, /nothing to gain/);
});
t("let go at the exposure limit", () => {
  const r = base({ risk: { ...base().risk, gates: [{ id: "freshness", pass: true }, { id: "edge", pass: true }, { id: "sizing", pass: true }, { id: "exposure", pass: false }] } });
  assert.match(narrate(r).line, /as much as its limits allow/);
});
t("paper copy explains why it's practice", () => {
  assert.match(narrate(base({ outcome: "PAPER", signal: { side: "yes", pSource: 0.7, sourceType: "x_call" } })).line, /A post on X pointed to YES.*practice copy/);
});
t("promo source", () => {
  assert.match(narrate(base({ signal: { side: "yes", pSource: 0.5, sourceType: "x_call", promo: true }, risk: { ...base().risk, gates: [{ id: "mandate", pass: false }] } })).line, /advert/);
});
t("payout: back, profit, loss, break-even", () => {
  const p = payout(5, 9.63);
  assert.equal(p.back, 9.63); assert.ok(Math.abs(p.profit - 4.63) < 1e-9); assert.equal(p.lose, 5); assert.ok(Math.abs(p.breakEven - 0.519) < 0.001);
});
t("every real gate has words", () => {
  for (const id of ["freshness", "edge", "sizing", "exposure", "mandate"]) assert.ok(GATE_WORDS[id]?.pass && GATE_WORDS[id]?.fail);
});
console.log(`${n} passed`);
