import assert from "node:assert/strict";
const { pickTrade, STRATEGY_PICK_MAX_AGE_MS } = await import("../lib/autopilot.ts");
const { cleanAutopilot, memberMessage } = await import("../lib/member.ts");

let n = 0; const t = (name, fn) => { fn(); n++; console.log("ok", name); };
const now = 1_800_000_000_000;
let seq = 0;
const rec = (o = {}) => ({
  id: `r${++seq}`, ts: now - 5 * 60_000, outcome: "COPIED", execution: { mode: "onchain", tx: "T" },
  signal: { side: "yes", marketPda: "M1", sourceType: "market_prob", ...(o.signal ?? {}) },
  risk: { pAmm: 0.4, costs: { totalCost: 0.01, edgeNet: 0.03 }, gates: [], mandate: null, ...(o.risk ?? {}) },
  ...Object.fromEntries(Object.entries(o).filter(([k]) => k !== "signal" && k !== "risk")),
});
const rules = { on: true, perTradeUsdc: 2, perDayUsdc: 10, totalUsdc: 25 };
const strat = (o = {}) => ({ id: "s1", name: "Patient Edge", rules: { sources: "any", minEdge: 0.02, minPrice: 0, maxPrice: 1, perDay: 3 }, today: { taken: new Set(), count: 0 }, ...o });
const base = (o = {}) => ({ rules, copied: new Set(), live: new Set(["M1", "M2"]), spent: { day: 0, total: 0 }, balance: 20, now, feeBps: 50, ...o });

t("never follows a pick Miokuri did not buy on-chain, whatever the strategy's rules (a pasted call can't steer followers)", () => {
  assert.equal(pickTrade({ ...base(), receipts: [rec({ outcome: "NOT_COPIED", execution: null })], follow: strat() }).ok, false);
  assert.equal(pickTrade({ ...base(), receipts: [rec({ execution: { mode: "paper" } })], follow: strat() }).ok, false);
});
t("follows a strategy's pick of a Miokuri buy, with the strategy's all-in limit", () => {
  const r = rec();
  const p = pickTrade({ ...base(), receipts: [r], follow: strat() });
  assert.equal(p.ok, true); assert.equal(p.receipt.id, r.id); assert.equal(p.via, "strategy:s1");
  // quote 0.40 + cost 0.01 + fee 0.002 = 0.412
  assert.equal(p.maxAvg, 0.412); assert.match(p.limitOf, /Patient Edge/);
});
t("the lower of the strategy's limit and Miokuri's own is the one that counts", () => {
  const pick = (maxAvgPrice, o = {}) => pickTrade({ ...base(), receipts: [rec({ risk: { mandate: { maxAvgPrice } } })], follow: strat(), ...o });
  const loose = pick(0.47), tight = pick(0.405);
  assert.equal(loose.maxAvg, 0.412); assert.match(loose.limitOf, /Patient Edge/);
  assert.equal(tight.maxAvg, 0.405); assert.equal(tight.limitOf, "Miokuri's limit");
  // With a live fair price, Miokuri's limit is that price minus its bar: a fair price that fell lowers the limit...
  const fell = pick(0.47, { fairNow: () => 0.41 });
  assert.ok(fell.maxAvg < 0.41); assert.equal(fell.limitOf, "the fair price minus Miokuri's bar");
  // ...and one that rose never lets a follower pay more than the strategy would.
  assert.equal(pick(0.47, { fairNow: () => 0.9 }).maxAvg, 0.412);
  assert.equal(pick(0.47, { fairNow: () => null }).ok, false, "no fair price, no copy");
});
t("skips what the strategy's rules don't take, old picks, closed markets and copied receipts", () => {
  assert.equal(pickTrade({ ...base(), receipts: [rec({ risk: { costs: { totalCost: 0.01, edgeNet: 0.021 } } })], follow: strat() }).ok, false, "edge after the fee is under the strategy's bar");
  assert.equal(pickTrade({ ...base(), receipts: [rec({ ts: now - STRATEGY_PICK_MAX_AGE_MS - 1 })], follow: strat() }).ok, false, "too old");
  assert.equal(pickTrade({ ...base(), receipts: [rec({ signal: { marketPda: "CLOSED" } })], follow: strat() }).ok, false, "not live");
  const r = rec();
  assert.equal(pickTrade({ ...base({ copied: new Set([r.id]) }), receipts: [r], follow: strat() }).ok, false, "already copied");
});
t("respects the strategy's daily count and one per market and side a day", () => {
  assert.match(pickTrade({ ...base(), receipts: [rec()], follow: strat({ today: { taken: new Set(), count: 3 } }) }).why, /already made its 3 trades/);
  assert.equal(pickTrade({ ...base(), receipts: [rec()], follow: strat({ today: { taken: new Set(["M1:yes"]), count: 1 } }) }).ok, false);
  assert.equal(pickTrade({ ...base(), receipts: [rec({ signal: { marketPda: "M2" } })], follow: strat({ today: { taken: new Set(["M1:yes"]), count: 1 } }) }).ok, true);
});
t("the wallet's own limits still come first", () => {
  assert.match(pickTrade({ ...base({ spent: { day: 9.5, total: 9.5 } }), receipts: [rec()], follow: strat() }).why, /today's limit/);
});
t("without a strategy it still copies only Miokuri's own buys", () => {
  const p = pickTrade({ ...base(), receipts: [rec()], follow: null });
  assert.equal(p.ok, false); assert.match(p.why, /Nothing new to copy/);
});
t("the signed limits say what the autopilot follows; only strategy ids are accepted", () => {
  const a = cleanAutopilot({ on: true, perTradeUsdc: 2, perDayUsdc: 10, totalUsdc: 25, follow: "strategy:s7" });
  assert.equal(a.follow, "strategy:s7");
  assert.match(memberMessage("W", 1, { favorites: [], strategy: null, autopilot: a }), /Autopilot ON: follow strategy s7/);
  assert.equal(cleanAutopilot({ on: true, perTradeUsdc: 2, perDayUsdc: 10, totalUsdc: 25, follow: "desk" }).follow, undefined);
  assert.throws(() => cleanAutopilot({ on: true, perTradeUsdc: 2, perDayUsdc: 10, totalUsdc: 25, follow: "anything" }));
});

console.log(`${n} autopilot-follow tests passed`);
