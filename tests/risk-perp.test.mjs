import assert from "node:assert/strict";
import { test } from "node:test";
const { assess } = await import("../lib/agents/risk.ts");

// A deep pool at 40¢ YES: buying barely moves it; 1% fee.
const market = { price: 0.4, secondsLeft: 86_400 * 20, resolved: false, expired: false, feeBps: 100, unit: "mUSDC",
  quote: (side, amount) => { const p = side === "yes" ? 0.4 : 0.6; const fee = amount * 0.01; return { sharesOut: (amount - fee) / p, fee, priceAfter: 0.4 } } };
const strat = { version: 1, minEdgeBps: 500, kellyFraction: 0.25, sources: { s: { mode: "execute", weight: 1 } } };
const book = { bankrollUsdc: 1000, spentMarket: 0, spentSource: 0, spentToday: 0, lossToday: 0, killSwitch: false, inferenceUsdEst: 0 };
const sig = (o = {}) => ({ id: "x", sourceId: "s", sourceType: "market_prob", marketPda: "M", side: "yes", pSource: 0.55, latencySec: 60, evidence: 4, promo: false, promoReasons: [], ...o });

test("without a second opinion, a 15-point gap over a 40¢ pool clears a 5-point bar", () => {
  assert.equal(assess(sig(), market, strat, book).gates.find((g) => g.id === "edge").pass, true);
});
test("a perp that implies only 42% makes the same trade a no: the lower fair price wins", () => {
  const r = assess(sig({ perp: { perpYes: 0.42, asset: "BTC", venue: "Pacifica", spot: 47_000, vol: 0.8 } }), market, strat, book);
  const edge = r.gates.find((g) => g.id === "edge");
  assert.equal(edge.pass, false);
  assert.match(edge.detail, /lower of the crowd \(55\.0%\) and the BTC perp \(42\.0%\)/);
});
test("a perp that agrees or is higher never loosens the bar: the crowd's price still caps it", () => {
  const a = assess(sig({ perp: { perpYes: 0.9, asset: "BTC", venue: "Pacifica", spot: 47_000, vol: 0.8 } }), market, strat, book);
  const b = assess(sig(), market, strat, book);
  assert.equal(a.gates.find((g) => g.id === "edge").pass, b.gates.find((g) => g.id === "edge").pass);
  assert.equal(a.costs.edgeNet, b.costs.edgeNet);
});
