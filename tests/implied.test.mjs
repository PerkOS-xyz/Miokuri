import assert from "node:assert/strict";
import { test } from "node:test";
const { normCdf, realizedVol, touchProb, aboveProb, impliedYes, parseQuestion, twoMarkets } = await import("../lib/implied.ts");

test("the normal CDF matches known values", () => {
  assert.ok(Math.abs(normCdf(0) - 0.5) < 1e-7);
  assert.ok(Math.abs(normCdf(1.96) - 0.975) < 1e-4);
  assert.ok(Math.abs(normCdf(-1) - 0.158655) < 1e-5);
});

test("realised volatility: flat prices are zero, too few days is null", () => {
  assert.equal(realizedVol(Array(20).fill(100)), 0);
  assert.equal(realizedVol([1, 2, 3]), null);
  // Alternating ±1% daily moves: about 1% a day, ~19% a year.
  const c = [100]; for (let i = 0; i < 30; i++) c.push(c[i] * (i % 2 ? 1.01 : 0.99));
  assert.ok(Math.abs(realizedVol(c) - 0.01 * Math.sqrt(365)) < 0.005);
});

test("touch and close chances behave", () => {
  // BTC at 47,400, 76% vol, 23.5 days, dip to 40,000: about 38%.
  const p = touchProb(47_400, 40_000, 0.76, 23.5 / 365);
  assert.ok(p > 0.33 && p < 0.43, String(p));
  // Twice as far away is much less likely; already there is certain.
  assert.ok(touchProb(47_400, 30_000, 0.76, 23.5 / 365) < p / 5);
  assert.equal(impliedYes({ asset: "BTC", level: 50_000, kind: "touch-down" }, 47_400, 0.76, 0.1), 1);
  // At the money, closing above is a little under half (no drift in log price).
  const a = aboveProb(100, 100, 0.5, 0.25);
  assert.ok(a < 0.5 && a > 0.4);
  assert.ok(Math.abs(impliedYes({ asset: "ETH", level: 100, kind: "below" }, 100, 0.5, 0.25) - (1 - a)) < 1e-12);
});

test("plain price questions are read; anything else is refused", () => {
  assert.deepEqual(parseQuestion("Will Bitcoin dip to $40,000 by December 31, 2026?"), { asset: "BTC", level: 40_000, kind: "touch-down" });
  assert.deepEqual(parseQuestion("Will ETH reach $5k in December?"), { asset: "ETH", level: 5_000, kind: "touch-up" });
  assert.deepEqual(parseQuestion("Will Solana be above $200 on December 31?"), { asset: "SOL", level: 200, kind: "above" });
  assert.deepEqual(parseQuestion("Will the price of Bitcoin be below $60,000 on Dec 31?"), { asset: "BTC", level: 60_000, kind: "below" });
  assert.equal(parseQuestion("Will Bitcoin be between $40,000 and $50,000 on Dec 31?"), null);
  assert.equal(parseQuestion("Will the average Ornn H200 rental price in December 2026 be above $6.25?"), null);
  assert.equal(parseQuestion("Will Variational launch a token by December 31, 2026?"), null);
});

test("two markets: the gap is crowd minus perp; past the date there is nothing to compare", () => {
  const now = Date.UTC(2026, 11, 8);
  const t = twoMarkets({ question: "Will Bitcoin dip to $40,000 by December 31, 2026?", endMs: now + 23.5 * 86_400_000, crowdYes: 0.358, spot: 47_400, vol: 0.76, venue: "Pacifica", now });
  assert.ok(t && Math.abs(t.gap - (0.358 - t.perpYes)) < 1e-12 && Math.abs(t.days - 23.5) < 1e-9);
  assert.equal(twoMarkets({ question: "Will Bitcoin dip to $40,000 by December 31, 2026?", endMs: now - 1, crowdYes: 0.3, spot: 47_400, vol: 0.76, venue: "Pacifica", now }), null);
});
