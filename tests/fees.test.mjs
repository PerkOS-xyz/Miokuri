import assert from "node:assert/strict";
const { splitFee, feePoints, barOf, feeSensitivity, feeConfig, feeParts, FEE_TREASURY_DEVNET, LIQUIDITY_FUND_DEVNET } = await import("../lib/fees.ts");
const { pickTrade } = await import("../lib/autopilot.ts");

let n = 0; const t = (name, fn) => { fn(); n++; console.log("ok", name); };
const now = 1_800_000_000_000;
const edgeGate = (need) => ({ id: "edge", pass: true, detail: `gap 5.00 pts − cost 1.00 pts = 4.00 pts net; needs ${need} pts` });
const yes = (o = {}) => ({
  id: "r1", ts: now - 60_000, outcome: "COPIED", signal: { side: "yes", marketPda: "M1" },
  risk: { gates: [edgeGate("2.70")], costs: { edgeNet: 0.04 }, mandate: { maxAvgPrice: 0.5 } },
  execution: { mode: "onchain", tx: "T1", avgPrice: 0.5, amountInUsdc: 2, sharesOut: 4 }, ...o,
});

t("config: 1% by default, half to the devnet treasury and half to the liquidity fund, clamped to 0..2%", () => {
  assert.deepEqual(feeConfig({}), { bps: 100, wallet: FEE_TREASURY_DEVNET, poolShare: 50, poolWallet: LIQUIDITY_FUND_DEVNET });
  assert.equal(feeConfig({ bps: "500" }).bps, 200);
  assert.equal(feeConfig({ bps: "-3" }).bps, 0);
  assert.equal(feeConfig({ bps: "x" }).bps, 100);
});
t("config: the pool share is adjustable 0..100, and off when the fund is the treasury itself", () => {
  assert.equal(feeConfig({ poolShare: "30" }).poolShare, 30);
  assert.equal(feeConfig({ poolShare: "150" }).poolShare, 100);
  assert.equal(feeConfig({ poolShare: "-1" }).poolShare, 0);
  assert.deepEqual(feeConfig({ poolShare: "0" }), { bps: 100, wallet: FEE_TREASURY_DEVNET, poolShare: 0, poolWallet: "" });
  assert.equal(feeConfig({ wallet: "W", poolWallet: "W" }).poolShare, 0);
  assert.equal(feeConfig({ wallet: "W", poolWallet: "P", poolShare: "25" }).poolWallet, "P");
});
t("the fee splits into treasury and pool parts that always add up to the fee", () => {
  assert.deepEqual(feeParts(0.02, 50), { treasury: 0.01, pool: 0.01 });
  assert.deepEqual(feeParts(0.000003, 50), { treasury: 0.000002, pool: 0.000001 });
  assert.deepEqual(feeParts(0.05, 0), { treasury: 0.05, pool: 0 });
  assert.deepEqual(feeParts(0.05, 100), { treasury: 0, pool: 0.05 });
  for (const f of [0.012345, 0.1, 0.987654]) for (const s of [0, 13, 50, 99, 100]) {
    const p = feeParts(f, s);
    assert.equal(Math.round((p.treasury + p.pool) * 1e6), Math.round(f * 1e6));
  }
});
t("the fee comes out of the amount, rounded down to the token's precision", () => {
  assert.deepEqual(splitFee(2, 50), { fee: 0.01, trade: 1.99 });
  assert.deepEqual(splitFee(1.234567, 50), { fee: 0.006172, trade: 1.228395 });
  assert.deepEqual(splitFee(5, 0), { fee: 0, trade: 5 });
});
t("the fee in points per share and the bar read from the edge gate", () => {
  assert.equal(feePoints(50, 0.5), 0.0025);
  assert.equal(barOf(yes()), 0.027);
  assert.equal(barOf({ risk: { gates: [] } }), null);
});
t("sensitivity: a yes survives a fee while its edge minus the fee still clears its bar", () => {
  // edge 4.0 pts, bar 2.7: survives 0.5% (0.25 pts) and 2% (1 pt); a thinner one (2.8 pts) does not survive 0.5%
  const s = feeSensitivity([yes(), yes({ id: "thin", risk: { gates: [edgeGate("2.70")], costs: { edgeNet: 0.028 }, mandate: { maxAvgPrice: 0.5 } } })], [0, 50, 200]);
  assert.equal(s.yes, 2);
  assert.deepEqual(s.levels.map((l) => l.stillYes), [2, 1, 1]);
});
t("the autopilot skips a decision the fee would push under its bar, and says why", () => {
  const base = { rules: { on: true, perTradeUsdc: 2, perDayUsdc: 5, totalUsdc: 10 }, copied: new Set(), live: new Set(["M1"]), spent: { day: 0, total: 0 }, balance: 20, now };
  const thin = yes({ risk: { gates: [edgeGate("2.70")], costs: { edgeNet: 0.028 }, mandate: { maxAvgPrice: 0.5 } } });
  assert.equal(pickTrade({ ...base, receipts: [thin], feeBps: 0 }).ok, true);
  const p = pickTrade({ ...base, receipts: [thin], feeBps: 50 });
  assert.equal(p.ok, false); assert.match(p.why, /fee is counted/);
  assert.equal(pickTrade({ ...base, receipts: [yes()], feeBps: 50 }).ok, true);
});

console.log(`${n} fee tests passed`);
