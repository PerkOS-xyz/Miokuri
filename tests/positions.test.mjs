import assert from "node:assert/strict";
import { test } from "node:test";
const { readWallet, isWallet } = await import("../lib/positions/index.ts");
const { jupiterPerps } = await import("../lib/positions/jupiter.ts");
const { gumPerps } = await import("../lib/positions/gum.ts");
const { phoenixPerps } = await import("../lib/positions/phoenix.ts");
const { pacificaPerps } = await import("../lib/positions/pacifica.ts");
const { jupiterPredictions } = await import("../lib/positions/jupiter-predict.ts");
const { flagsOf } = await import("../lib/positions/flags.ts");

const W = "CsVdJ8WH8Q9eHSTRpwtwN3TYApm24QnLKYUMNxJ3DaED";
const near = (a, b) => assert.ok(Math.abs(a - b) < 1e-6, `${a} is not ${b}`);
/** Answers by the part of the address that matches. */
const serve = (routes) => { globalThis.fetch = async (url) => { const k = Object.keys(routes).find((r) => String(url).includes(r)); return k ? Response.json(routes[k]) : new Response("", { status: 500 }); }; };

test("Jupiter Perps: millionths of a dollar, and the result after every fee", async () => {
  serve({ "/v2/positions": { dataList: [{ asset: "SOL", side: "short", sizeUsd: "1000000000", entryPriceUsd: "60000000", markPriceUsd: "50000000", liquidationPriceUsd: "55000000", openFeesUsd: "600000", closeFeesUsd: "500000", borrowFeesUsd: "400000", pnlBeforeFeesUsd: "166000000", pnlAfterFeesUsd: "164500000", createdTime: 1796938200 }] } });
  const [p] = await jupiterPerps.read(W);
  assert.equal(p.side, "short"); near(p.sizeUsd, 1000); near(p.toLiquidation, 0.1); near(p.paidUsd, 1); near(p.exitUsd, 0.5); near(p.netUsd, 164.5);
});

test("GUM: the market's own fee, and no net result because its funding's sign isn't stated", async () => {
  serve({ "/perps/accounts/": { exists: true, subaccounts: [{ positions: [{ symbol: "NVDA", side: "long", size: "10", avgEntryPrice: "130", markPrice: "140", liquidationPrice: "70", unrealizedPnl: "100" }] }] }, "/perps/markets": [{ symbol: "NVDA", takerFeeBps: 3.5 }] });
  const [p] = await gumPerps.read(W);
  near(p.sizeUsd, 1400); near(p.exitUsd, 0.49); near(p.toLiquidation, 0.5); assert.equal(p.netUsd, null); assert.equal(p.paidUsd, null);
});

test("Phoenix: lots become units, a negative size is a short, and funding paid is a cost", async () => {
  globalThis.__phxMarkets = undefined;
  serve({
    "/view/exchange/markets": [{ symbol: "SOL", baseLotsDecimals: 2, takerFee: 0.0004 }],
    "/trader/state/": { snapshot: { takerFeeOverrideMultiplier: 0.5, subaccounts: [{ positions: [{ symbol: "SOL", basePositionLots: "-1000", entryPriceUsd: "60", accumulatedFundingQuoteLots: "-2000000", unsettledFundingQuoteLots: "-500000" }], margin: { positions: { SOL: { positionValue: { ui: "-500" }, liquidationPrice: { ui: "-1" } } } } }] } },
  });
  const [p] = await phoenixPerps.read(W);
  assert.equal(p.side, "short"); near(p.mark, 50); near(p.priceUsd, 100); near(p.paidUsd, 2.5); near(p.exitUsd, 0.1); near(p.netUsd, 97.4); assert.equal(p.liquidation, null);
});

test("Pacifica: funding is already signed, and a wallet without positions asks nothing else", async () => {
  serve({ "/positions?": { success: true, data: [{ symbol: "BTC", side: "bid", amount: "0.1", entry_price: "50000", funding: "-5", liquidation_price: "-3", created_at: 1796938200000 }] }, "/info/prices": { success: true, data: [{ symbol: "BTC", mark: "46000" }] }, "/account?": { success: true, data: { taker_fee: "0.0004" } } });
  const [p] = await pacificaPerps.read(W);
  near(p.priceUsd, -400); near(p.paidUsd, 5); near(p.exitUsd, 1.84); near(p.netUsd, -406.84); assert.equal(p.liquidation, null);
  serve({ "/positions?": { success: true, data: [] } });
  assert.deepEqual(await pacificaPerps.read(W), []);
});

const PRED = { marketId: "POLY-7", eventId: "POLY-1", isYes: true, contractsDecimal: "100", totalCostUsd: "40000000", valueUsd: "50000000", sellPriceUsd: "450000", claimable: false, claimed: false, payoutUsd: "0", openedAt: 1796938200, eventMetadata: { title: "E" }, marketMetadata: { title: "Q", status: "open", closeTime: 1800000000 } };
test("Jupiter Prediction: what selling pays now, what is waiting to be collected, and nothing already collected", async () => {
  serve({ "/positions?": { data: [PRED, { ...PRED, marketId: "POLY-8", claimable: true, payoutUsd: "100000000", marketMetadata: { ...PRED.marketMetadata, status: "closed" } }, { ...PRED, marketId: "POLY-9", claimed: true }] } });
  const [a, b, c] = await jupiterPredictions.read(W);
  near(a.sellUsd, 45); near(a.netUsd, 5); assert.equal(b.claimUsd, 100); near(b.netUsd, 60); assert.equal(b.sellUsd, null); assert.equal(c, undefined);
});

test("a market that doesn't answer is tried again, then named: never shown as empty", async () => {
  let n = 0;
  const c = await readWallet(W, [{ id: "a", name: "A", read: async () => { if (n++) return []; throw new Error("x"); } }, { id: "b", name: "B", read: async () => { throw new Error("x"); } }]);
  assert.deepEqual(c.sources, [{ id: "a", name: "A", ok: true }, { id: "b", name: "B", ok: false }]);
  assert.equal(isWallet(W), true); assert.equal(isWallet("0x12"), false); assert.equal(isWallet(`${W}/../x`), false);
});

const perp = { kind: "perp", venue: "phoenix", symbol: "NVDA", side: "long", toLiquidation: 0.5, openedAt: null };
const change = (o) => ({ at: "2026-12-15T00:00:00Z", venue: "phoenix", id: "NVDA", name: "NVIDIA", field: "maxLeverage", from: 20, to: 10, major: true, ...o });
const now = new Date("2026-12-17T12:00:00Z"), codes = (f) => f.map((x) => x.code);
test("flags: each one by its written rule", () => {
  const m = (terms) => ({ venue: "phoenix", id: "NVDA", name: "NVIDIA", terms });
  assert.deepEqual(codes(flagsOf(perp, m({ status: "active", earnings: "2027-02-20" }), [], now)), []);
  assert.deepEqual(codes(flagsOf({ ...perp, toLiquidation: 0.099 }, m({ status: "postOnly", earnings: "2026-12-20" }), [change({})], now)), ["liquidation", "status", "rule", "earnings"]);
  // Another market, a minor change, or one from before it was opened: not about this position.
  assert.deepEqual(codes(flagsOf({ ...perp, openedAt: "2026-12-16T00:00:00Z" }, null, [change({}), change({ at: "2026-12-17T00:00:00Z", venue: "gum" }), change({ at: "2026-12-17T00:00:00Z", major: false })], now)), []);
  const q = { kind: "prediction", venue: "jupiter-predict", marketId: "POLY-7", openedAt: null, open: true, valueUsd: 100, sellUsd: 90, claimUsd: 0, closesAt: "2026-12-18T12:00:00Z" };
  assert.deepEqual(codes(flagsOf(q, { venue: "jupiter-predict", id: "POLY-7", name: "Q", terms: { dispute: true } }, [], now)), ["dispute", "sell-gap", "closes"]);
  assert.deepEqual(codes(flagsOf({ ...q, sellUsd: null, closesAt: null }, null, [], now)), ["no-buyer"]);
});
