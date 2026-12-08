import assert from "node:assert/strict";
const { TEMPLATES, templateById, takes, runPractice, board, PRACTICE } = await import("../lib/practice.ts");

let n = 0; const t = (name, fn) => { fn(); n++; console.log("ok", name); };
const now = 1_800_000_000_000, H = 3_600_000;
let seq = 0;
const rec = (o = {}) => ({
  id: `r${++seq}`, ts: now - 2 * H, outcome: "NOT_COPIED",
  signal: { side: "yes", marketPda: "M1", sourceType: "market_prob", ...(o.signal ?? {}) },
  risk: { pAmm: 0.4, costs: { totalCost: 0.01, edgeNet: 0.05 }, ...(o.risk ?? {}) }, ...o,
  ...(o.signal ? { signal: { side: "yes", marketPda: "M1", sourceType: "market_prob", ...o.signal } } : {}),
  ...(o.risk ? { risk: { pAmm: 0.4, costs: { totalCost: 0.01, edgeNet: 0.05 }, ...o.risk } } : {}),
});
const marks = new Map([["M1", 0.5], ["M2", 0.3], ["M3", 0.6]]);
const careful = templateById("careful"), copy = templateById("copy-miokuri"), crowd = templateById("crowd");

t("templates have plain rules and unique ids", () => {
  assert.equal(new Set(TEMPLATES.map((x) => x.id)).size, TEMPLATES.length);
  for (const x of TEMPLATES) assert.ok(x.rule.length > 10);
});
t("a take uses the quoted price plus the costs and the fee, and checks the edge after the fee", () => {
  const r = takes(careful, rec(), 50);
  // quote 0.40 + cost 0.01 + fee 0.40*0.005=0.002 → 0.412; edge 0.05 - 0.002 = 0.048 ≥ 0.04
  assert.equal(r.ok, true); assert.equal(Number(r.then.toFixed(4)), 0.412);
  assert.equal(takes(careful, rec({ risk: { costs: { totalCost: 0.01, edgeNet: 0.041 } } }), 50).ok, false);
  assert.equal(takes(careful, rec({ risk: { pAmm: 0.9 } }), 50).ok, false, "price band");
  assert.equal(takes(crowd, rec({ signal: { sourceType: "wallet" } }), 50).ok, false, "source filter");
  assert.equal(takes(copy, rec(), 50).ok, false, "copy only the desk's buys");
  assert.equal(takes(copy, rec({ outcome: "COPIED" }), 50).ok, true);
  assert.equal(takes(careful, rec({ signal: { promo: true } }), 50).ok, false, "never promo");
});
t("when the desk bought the decision itself, a follower starts from the price after the desk's buy", () => {
  // YES quoted at 0.40, the desk's buy moved it to 0.43: then = 0.43 + 0.01, edge = 0.05 - 0.03 = 0.02
  const bought = rec({ outcome: "COPIED", execution: { mode: "onchain", pAfter: 0.43, amountInUsdc: 5, sharesOut: 12, avgPrice: 0.41 } });
  const r = takes(templateById("bold"), bought, 0);
  assert.equal(r.ok, true); assert.equal(Number(r.then.toFixed(4)), 0.44);
  assert.equal(takes(careful, bought, 0).ok, false, "careful needs 4 pts: only 2 are left after the desk's move");
  // paper fills move nothing
  assert.equal(Number(takes(templateById("bold"), rec({ outcome: "PAPER", execution: { mode: "paper", pAfter: 0.43 } }), 0).then.toFixed(4)), 0.41);
});
t("forward only, one per market and side a day, and the daily cap", () => {
  const rs = [
    rec({ ts: now - 30 * H }),                                  // before since: ignored
    rec({ ts: now - 3 * H }), rec({ ts: now - 2 * H }),           // same market/side/day: one
    rec({ ts: now - 2 * H, signal: { marketPda: "M2" } }),
    rec({ ts: now - 2 * H, signal: { marketPda: "M3" } }),
    rec({ ts: now - 2 * H, signal: { marketPda: "M3", side: "no" }, risk: { pAmm: 0.4 } }), // 4th of the day: over careful's 3
    rec({ ts: now - 60_000, signal: { marketPda: "M2", side: "no" } }), // too young to judge
  ];
  const r = runPractice(careful, { receipts: rs, since: now - 24 * H, stakeUsdc: 5, pSourceNow: marks, feeBps: 0, now });
  assert.equal(r.trades, 3);
});
t("results are marked at the source price now, after costs", () => {
  // one trade: then 0.41 (0.40 + 0.01), now 0.50 → $5 buys 12.195 shares worth 6.10
  const r = runPractice(careful, { receipts: [rec()], since: now - 24 * H, stakeUsdc: 5, pSourceNow: marks, feeBps: 0, now });
  assert.equal(r.invested, 5); assert.equal(r.value, 6.1); assert.equal(r.pnl, 1.1); assert.equal(r.returnPct, 22);
  const gone = runPractice(careful, { receipts: [rec({ signal: { marketPda: "GONE" } })], since: 0, stakeUsdc: 5, pSourceNow: marks, feeBps: 0, now });
  assert.equal(gone.trades, 1); assert.equal(gone.priced, 0); assert.equal(gone.returnPct, null);
});
t("the board ranks only practices with enough priced trades", () => {
  const rs = ["M1", "M2", "M3"].map((m) => rec({ signal: { marketPda: m } }));
  const b = board([
    { who: "T", kind: "template", template: "bold", name: "Bold", since: now - 24 * H, stakeUsdc: 5 },
    { who: "W", kind: "member", template: "careful", name: "Careful", since: now - H / 2, stakeUsdc: 5 },
  ], { receipts: rs, pSourceNow: marks, feeBps: 50, now });
  assert.equal(b.ranked.length, 1); assert.equal(b.ranked[0].who, "T"); assert.ok(b.ranked[0].result.priced >= PRACTICE.minTrades);
  assert.equal(b.early.length, 1); assert.equal(b.early[0].result.trades, 0, "started after those decisions: nothing counts");
});

t("with a selling quote, practice is valued at what selling would pay, not at the crowd's price", () => {
  const rs = [rec({ id: "x1" })];
  const atCrowd = runPractice(careful, { receipts: rs, since: 0, stakeUsdc: 5, pSourceNow: marks, feeBps: 50, now });
  // Selling pays 0.40 a share: under the 0.412 paid, so a small loss instead of the crowd-marked gain.
  const atExit = runPractice(careful, { receipts: rs, since: 0, stakeUsdc: 5, pSourceNow: marks, feeBps: 50, now, exitNow: (pda, side, shares) => shares * 0.4 });
  assert.ok(atCrowd.pnl > 0); assert.ok(atExit.pnl < 0); assert.equal(atExit.recent[0].now, 0.4);
  const unsellable = runPractice(careful, { receipts: rs, since: 0, stakeUsdc: 5, pSourceNow: marks, feeBps: 50, now, exitNow: () => null });
  assert.equal(unsellable.priced, 0);
});
console.log(`${n} practice tests passed`);
