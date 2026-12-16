import assert from "node:assert/strict";
import { test } from "node:test";
const { turnCheck, anchorCheck, overall } = await import("../lib/health.ts");
const now = 1_800_000_000_000, ago = (min) => now - min * 60_000;

test("turns: on time, late, stopped, and a kill switch is a warning, not an outage", () => {
  assert.equal(turnCheck({ lastTurnAt: ago(4), now }).level, "ok");
  assert.equal(turnCheck({ lastTurnAt: ago(20), now }).level, "warn");
  assert.equal(turnCheck({ lastTurnAt: ago(90), now }).level, "down");
  assert.deepEqual(turnCheck({ lastTurnAt: ago(90), killSwitch: true, now }), { level: "warn", code: "kill-switch-on" });
  assert.equal(turnCheck({ lastTurnAt: 0, now }).code, "no-turns-yet");
});
test("anchor wallet: a balance that could not be read is never reported as empty", () => {
  assert.deepEqual(anchorCheck(null), { level: "warn", code: "unread" });
  assert.equal(anchorCheck(0).level, "down");
  assert.equal(anchorCheck(0.005).level, "warn");
  assert.equal(anchorCheck(1).level, "ok");
});
test("the overall status is the worst of the checks", () => {
  const ok = { level: "ok", code: "" }, warn = { level: "warn", code: "" }, down = { level: "down", code: "" };
  assert.equal(overall({ a: ok, b: ok }), "ok");
  assert.equal(overall({ a: ok, b: warn }), "warn");
  assert.equal(overall({ a: warn, b: down }), "down");
});
