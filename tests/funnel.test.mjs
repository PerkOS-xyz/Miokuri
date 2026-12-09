import assert from "node:assert/strict";
import { test } from "node:test";
const { countEvent, funnelDays, isFunnelEvent } = await import("../lib/funnel.ts");

test("events are counted per day, anonymously, and only known names are accepted", async () => {
  const now = Date.UTC(2026, 11, 9, 12);
  await countEvent("receipt_view", now); await countEvent("receipt_view", now); await countEvent("share_click", now - 86_400_000);
  const days = await funnelDays(2, now);
  assert.deepEqual(days.map((d) => d.day), ["2026-12-08", "2026-12-09"]);
  assert.equal(days[1].events.receipt_view, 2); assert.equal(days[0].events.share_click, 1); assert.equal(days[1].events.copy_open, 0);
  assert.equal(isFunnelEvent("receipt_view"), true); assert.equal(isFunnelEvent("anything"), false);
});
