import assert from "node:assert/strict";
const { pickTrade, spentBy, copiedBy, boughtOnchain } = await import("../lib/autopilot.ts");
const { cleanAutopilot, memberMessage } = await import("../lib/member.ts");

let n = 0; const t = (name, fn) => { fn(); n++; console.log("ok", name); };
const now = 1_800_000_000_000;
const rec = (o = {}) => ({
  id: "r9-1", ts: now - 60_000, outcome: "COPIED", execution: { mode: "onchain", tx: "T1" },
  signal: { side: "no", marketPda: "M1", sourceId: "pm" },
  risk: { costs: { edgeNet: 0.05 }, mandate: { maxAvgPrice: 0.6 } }, ...o,
});
const rules = { on: true, perTradeUsdc: 2, perDayUsdc: 5, totalUsdc: 10 };
const base = (o = {}) => ({ receipts: [rec()], rules, copied: new Set(), live: new Set(["M1"]), spent: { day: 0, total: 0 }, balance: 20, now, ...o });

t("copies a fresh buy with the per-trade amount", () => {
  const p = pickTrade(base());
  assert.equal(p.ok, true); assert.equal(p.amount, 2); assert.equal(p.receipt.id, "r9-1");
});
t("with a live fair price, the limit is the fair price minus the bar; without one, nothing is copied", () => {
  // Fair NO price now 70¢, no bar on the receipt (default 5 pts): pay at most 65¢, above Miokuri's old 60¢ limit.
  const p = pickTrade(base({ fairNow: () => 0.7 }));
  assert.equal(p.ok, true); assert.equal(p.maxAvg, 0.65); assert.match(p.limitOf, /fair price minus/);
  const q = pickTrade(base({ fairNow: () => null }));
  assert.equal(q.ok, false); assert.match(q.why, /can't be read/);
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
t("a decision Miokuri did not buy on-chain is never copied with a visitor's money", () => {
  assert.equal(pickTrade(base({ receipts: [rec({ outcome: "NOT_COPIED" })] })).ok, false);
  assert.equal(pickTrade(base({ receipts: [rec({ execution: { mode: "paper" } })] })).ok, false);
  assert.equal(pickTrade(base({ receipts: [rec({ execution: { mode: "onchain", tx: "T1", error: "x" } })] })).ok, false);
  assert.equal(pickTrade(base({ receipts: [rec({ execution: null })] })).ok, false);
  assert.equal(boughtOnchain(rec()), true);
});
t("spentBy reads the wallet's own record: reserved buys count, other wallets and trimming of the shared list don't", () => {
  const d = { autoSpend: { W: { total: 5, recent: [{ id: "a", ts: now - 1000, usdc: 2 }, { id: "b", ts: now - 30 * 3600_000, usdc: 3 }] }, X: { total: 9, recent: [{ id: "c", ts: now, usdc: 9 }] } } };
  assert.deepEqual(spentBy(d, "W", now), { day: 2, total: 5 });
  assert.deepEqual(spentBy(d, "Z", now), { day: 0, total: 0 });
});
t("copiedBy joins the autopilot's record and hand copies", () => {
  const d = { autoSpend: { W: { total: 2, recent: [{ id: "r1", ts: now, usdc: 2 }] } }, visitorTrades: [{ wallet: "W", copyOf: "r2" }, { wallet: "X", copyOf: "r3" }, { wallet: "W" }] };
  assert.deepEqual([...copiedBy(d, "W")].sort(), ["r1", "r2"]);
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
  assert.match(m, /site: miokuri\.xyz/);
  assert.match(m, /lets the autopilot buy inside these limits/);
  assert.doesNotMatch(m, /It cannot move funds/);
  assert.match(memberMessage("W", 1, { favorites: [], strategy: null }), /only saves settings\. It cannot move funds/);
});
console.log(`${n} passed`);
