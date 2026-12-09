import assert from "node:assert/strict";
import { test } from "node:test";
const { resultBps, due, grade, perpRecord, priceAt } = await import("../lib/perps/score.ts");
const H = 3_600_000, now = 1_800_000_000_000;
const call = (o = {}) => ({ id: "p1", ts: now - 30 * H, venue: "Pacifica", symbol: "BTC", side: "long", verdict: "paper_copy", mark: 100, feesBps: 10, fundingBps: 3, holdHours: 24, ...o });

test("a long that rose 1% made 100 bps before costs, 87 after", () => {
  assert.ok(Math.abs(resultBps(call(), 101) - 87) < 1e-9);
  assert.ok(Math.abs(resultBps(call({ side: "short" }), 101) + 113) < 1e-9);
});
test("only calls whose hold is over and that aren't graded are due", () => {
  const fresh = call({ id: "p2", ts: now - 2 * H }), done = grade(call({ id: "p3" }), 99);
  assert.deepEqual(due([call(), fresh, done], now).map((c) => c.id), ["p1"]);
});
test("the record averages the graded calls apart for 'would copy' and 'let go'", () => {
  const r = perpRecord([grade(call(), 101), grade(call({ id: "p2" }), 99), grade(call({ id: "p3", verdict: "let_go" }), 102), call({ id: "p4", ts: now - H })]);
  assert.equal(r.graded, 3);
  assert.deepEqual(r.wouldCopy, { n: 2, avgBps: -13, positive: 1 });
  assert.equal(r.letGo.n, 1); assert.equal(r.letGo.positive, 1);
  assert.equal(r.nextAt, now - H + 24 * H);
});
test("the price at a moment is the open of the first hourly candle at or after it", () => {
  const c = [{ t: 0, o: 10 }, { t: H, o: 11 }, { t: 2 * H, o: 12 }];
  assert.equal(priceAt(c, H / 2), 11); assert.equal(priceAt(c, H), 11); assert.equal(priceAt(c, 3 * H), null);
});
