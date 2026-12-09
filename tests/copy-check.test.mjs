import assert from "node:assert/strict";
import { test } from "node:test";
const { copyCheck } = await import("../lib/copy-check.ts");
const base = { side: "yes", stake: 5, feeBps: 100, bar: 0.05, fair: 0.65 };

test("a failed buy, an existing copy and an unread market are never copyable, and say why", () => {
  assert.equal(copyCheck({ ...base, acct: {}, failed: true }).verdict, "failed");
  assert.equal(copyCheck({ ...base, acct: {}, already: true }).verdict, "already");
  const r = copyCheck({ ...base, acct: null });
  assert.equal(r.ok, false); assert.equal(r.verdict, "no-price");
  assert.equal(r.fee, 0.05);
  assert.ok(Math.abs(r.limit - 0.6) < 1e-12, "the copy limit is the fair price minus the bar");
});
