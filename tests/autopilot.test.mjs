import assert from "node:assert/strict";
const { pickTrade, spentBy } = await import("../lib/autopilot.ts");
const { cleanAutopilot, memberMessage } = await import("../lib/member.ts");

let n = 0; const t = (name, fn) => { fn(); n++; console.log("ok", name); };
const now = 1_800_000_000_000;
const rec = (o = {}) => ({
  id: "r9-1", ts: now - 60_000, outcome: "COPIED",
  signal: { side: "no", marketPda: "M1", sourceId: "pm" },
  risk: { costs: { edgeNet: 0.05 }, mandate: { maxAvgPrice: 0.6 } }, ...o,
});
const rules = { on: true, perTradeUsdc: 2, perDayUsdc: 5, totalUsdc: 10 };
const base = (o = {}) => ({ receipts: [rec()], rules, copied: new Set(), live: new Set(["M1"]), spent: { day: 0, total: 0 }, balance: 20, now, ...o });

t("copies a fresh buy with the per-trade amount", () => {
  const p = pickTrade(base());
  assert.equal(p.ok, true); assert.equal(p.amount, 2); assert.equal(p.receipt.id, "r9-1");
});
t("off, total reached, day reached", () => {
  assert.match(pickTrade(base({ rules: { ...rules, on: false } })).why, /off/);
  assert.match(pickTrade(base({ spent: { day: 0, total: 9.5 } })).why, /total limit/);
  assert.match(pickTrade(base({ spent: { day: 4.5, total: 4.5 } })).why, /today's limit/);
});
t("amount is cut to what is left of the day and to the balance", () => {
  assert.equal(pickTrade(base({ spent: { day: 3.5, total: 3.5 } })).amount, 1.5);
  assert.equal(pickTrade(base({ balance: 1.2 })).amount, 1.2);
  assert.match(pickTrade(base({ balance: 0.5 })).why, /Not enough test money/);
});
t("never copies paper, old, closed, already-copied or under-edge decisions", () => {
  assert.equal(pickTrade(base({ receipts: [rec({ outcome: "PAPER" })] })).ok, false);
  assert.equal(pickTrade(base({ receipts: [rec({ ts: now - 7 * 3600_000 })] })).ok, false);
  assert.equal(pickTrade(base({ live: new Set() })).ok, false);
  assert.equal(pickTrade(base({ copied: new Set(["r9-1"]) })).ok, false);
  assert.equal(pickTrade(base({ minEdgeBps: 600 })).ok, false);
});
t("spentBy counts only autopilot trades, day and total", () => {
  const d = { visitorTrades: [
    { wallet: "W", usdc: 2, ts: now - 1000, auto: true }, { wallet: "W", usdc: 3, ts: now - 2 * 86_400_000, auto: true },
    { wallet: "W", usdc: 7, ts: now - 1000 }, { wallet: "X", usdc: 9, ts: now - 1000, auto: true },
  ] };
  assert.deepEqual(spentBy(d, "W", now), { day: 2, total: 5 });
});
t("limits are bounded and ordered", () => {
  assert.deepEqual(cleanAutopilot({ on: true, perTradeUsdc: 2, perDayUsdc: 10, totalUsdc: 25 }), { on: true, perTradeUsdc: 2, perDayUsdc: 10, totalUsdc: 25 });
  assert.throws(() => cleanAutopilot({ on: true, perTradeUsdc: 20, perDayUsdc: 30, totalUsdc: 40 }), /a trade/);
  assert.throws(() => cleanAutopilot({ on: true, perTradeUsdc: 5, perDayUsdc: 2, totalUsdc: 40 }), /a day/);
  assert.throws(() => cleanAutopilot({ on: true, perTradeUsdc: 2, perDayUsdc: 10, totalUsdc: 500 }), /total/);
});
t("the signed message spells out the autopilot limits", () => {
  const m = memberMessage("W", 1, { favorites: [], strategy: null, autopilot: { on: true, perTradeUsdc: 2, perDayUsdc: 10, totalUsdc: 25 } });
  assert.match(m, /Autopilot ON: .*at most 2 test mUSDC a trade, 10 a day, 25 in total/);
  assert.doesNotMatch(memberMessage("W", 1, { favorites: [], strategy: null }), /Autopilot/);
});
console.log(`${n} passed`);
