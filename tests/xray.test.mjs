import assert from "node:assert/strict";
import { test } from "node:test";
const { judgeCopyNow, fillBook, judgeLink, parsePolymarketLink } = await import("../lib/xray-math.ts");

test("a copy is worth it only while what's left under the fair price, fee included, clears the bar", () => {
  // $5 buys 9 shares: 55.6¢ a share all in. Fair 62¢, bar 5 pts → may pay up to 57¢.
  const ok = judgeCopyNow({ kind: "buy", stake: 5, sharesOut: 9, spot: 0.54, crowd: 0.62, limit: null, bar: 0.05 });
  assert.equal(ok.verdict, "worth");
  assert.ok(Math.abs(ok.allIn - 5 / 9) < 1e-12);
  assert.ok(Math.abs(ok.cost - (5 / 9 - 0.54)) < 1e-12);
  // The desk's own old limit no longer decides: 55.6¢ is fine even with a 50¢ limit, as long as the gap clears the bar.
  assert.equal(judgeCopyNow({ kind: "buy", stake: 5, sharesOut: 9, spot: 0.54, crowd: 0.62, limit: 0.5, bar: 0.05 }).verdict, "worth");
  // Fair 59¢: only 3.4 pts left, under the 5-point bar.
  assert.equal(judgeCopyNow({ kind: "buy", stake: 5, sharesOut: 9, spot: 0.54, crowd: 0.59, limit: 0.6, bar: 0.05 }).verdict, "gap-gone");
  // No bar on the receipt: the default 5 points.
  assert.equal(judgeCopyNow({ kind: "buy", stake: 5, sharesOut: 9, spot: 0.54, crowd: 0.6, limit: null, bar: null }).verdict, "gap-gone");
  // No fair price to check against: no copy.
  assert.equal(judgeCopyNow({ kind: "buy", stake: 5, sharesOut: 9, spot: 0.54, crowd: null, limit: 0.6, bar: 0.05 }).verdict, "no-reference");
  assert.equal(judgeCopyNow({ kind: "buy", stake: 5, sharesOut: 9, spot: 0.54, crowd: 0.62, limit: 0.6, bar: 0.05, closed: true }).verdict, "closed");
});

test("a no is re-checked against its own bar, after today's costs", () => {
  assert.equal(judgeCopyNow({ kind: "no", stake: 5, sharesOut: 10, spot: 0.49, crowd: 0.52, limit: null, bar: 0.05 }).verdict, "still-no");
  assert.equal(judgeCopyNow({ kind: "no", stake: 5, sharesOut: 10, spot: 0.49, crowd: 0.58, limit: null, bar: 0.05 }).verdict, "clears-now");
  assert.equal(judgeCopyNow({ kind: "no", stake: 5, sharesOut: 10, spot: 0.49, crowd: null, limit: null, bar: 0.05 }).verdict, "still-no");
});

test("filling an order book walks the cheapest asks and adds Polymarket's taker fee", () => {
  const asks = [{ price: 0.52, size: 50 }, { price: 0.5, size: 100 }];
  const f = fillBook(asks, 75, { rate: 0.01, exponent: 1 });
  // 100 shares at 50¢ ($50), then $25 / 52¢ = 48.08 shares.
  assert.ok(Math.abs(f.shares - (100 + 25 / 0.52)) < 1e-9);
  assert.equal(f.best, 0.5);
  const fee = 100 * 0.01 * 0.5 * 0.5 + (25 / 0.52) * 0.01 * 0.52 * 0.48;
  assert.ok(Math.abs(f.feeUsdc - fee) < 1e-9);
  assert.ok(Math.abs(f.avg - (75 + fee) / f.shares) < 1e-12);
  const thin = fillBook(asks, 1000, null);
  assert.ok(thin.filledUsdc < 1000 && thin.feeUsdc === 0);
  assert.equal(fillBook([], 10, null).avg, null);
});

test("a pasted market's verdict is about cost and lateness, never the outcome", () => {
  assert.equal(judgeLink({ mid: 0.5, avg: 0.51 }).verdict, "low-cost");
  // A cheap share: half a cent over an 8.3¢ crowd price is 5.7% of the money, not "low cost".
  const cheap = judgeLink({ mid: 0.083, avg: 0.088 });
  assert.equal(cheap.verdict, "let-go");
  assert.ok(Math.abs(cheap.share - 0.005 / 0.088) < 1e-12);
  assert.equal(judgeLink({ mid: 0.5, avg: 0.54 }).verdict, "let-go");
  assert.equal(judgeLink({ mid: 0.5, avg: 0.51, theirPrice: 0.45 }).verdict, "too-late");
  // 8.8¢ against their 7¢ is under 5¢ but 26% more a share: too late.
  assert.equal(judgeLink({ mid: 0.087, avg: 0.088, theirPrice: 0.07 }).verdict, "too-late");
  assert.equal(judgeLink({ mid: 0.5, avg: 0.505, theirPrice: 0.49 }).verdict, "low-cost");
  assert.equal(judgeLink({ mid: 0.5, avg: null }).verdict, "no-book");
});

test("Polymarket links are read, anything else is refused", () => {
  assert.deepEqual(parsePolymarketLink("https://polymarket.com/event/fed-decision-in-december/will-the-fed-cut"), { event: "fed-decision-in-december", market: "will-the-fed-cut" });
  assert.deepEqual(parsePolymarketLink("polymarket.com/event/some-event?tid=1"), { event: "some-event" });
  assert.deepEqual(parsePolymarketLink("https://polymarket.com/es/event/some-event"), { event: "some-event" });
  assert.deepEqual(parsePolymarketLink("https://polymarket.com/market/a-market"), { market: "a-market" });
  assert.equal(parsePolymarketLink("https://evil.com/event/x"), null);
  assert.equal(parsePolymarketLink("https://polymarket.com/profile/0xabc"), null);
  assert.equal(parsePolymarketLink("not a link"), null);
});
