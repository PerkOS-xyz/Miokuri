import assert from "node:assert/strict";
import { test } from "node:test";
const { claimTrade, REPORT_WITHIN_MS } = await import("../lib/reported-trades.ts");
const now = 1_800_000_000_000;

test("a trade is recorded once, however many others came after it", () => {
  const used = {};
  claimTrade(used, "tx0", now - 1000, now);
  for (let i = 1; i <= 2000; i++) claimTrade(used, `tx${i}`, now, now + i);
  assert.throws(() => claimTrade(used, "tx0", now - 1000, now + 5000), /already recorded/);
});
test("an old trade is refused, so a signature forgotten after three days can't come back", () => {
  const used = {};
  claimTrade(used, "tx0", now, now);
  const later = now + 4 * REPORT_WITHIN_MS;
  claimTrade(used, "other", later, later);
  assert.equal(used.tx0, undefined);
  assert.throws(() => claimTrade(used, "tx0", now, later), /more than a day old/);
});
