import assert from "node:assert/strict";
const { repeatOf, unchangedNo, dailyReset, CAPS } = await import("../lib/caps.ts");

let n = 0; const t = (name, fn) => { fn(); n++; console.log("ok", name); };
const now = 1_800_000_000_000, H = 3_600_000;
const gates = (fail) => ["freshness", "edge", "sizing", "exposure", "mandate"].map((id) => ({ id, pass: id !== fail }));
const capped = { verdict: "BLOCK", gates: gates("exposure") };
const rec = (o = {}) => ({ id: "r1", ts: now - H, outcome: "NOT_COPIED", signal: { marketPda: "M1", side: "yes" }, risk: capped, ...o });
const sig = { marketPda: "M1", side: "yes" };

t("a capped no that repeats the last one on the same market and side is a repeat", () => {
  assert.equal(repeatOf([rec()], [], sig, capped, now)?.id, "r1");
});
t("not a repeat: other gate, a buy since, a newer edge no, other side, or too old", () => {
  assert.equal(repeatOf([rec()], [], sig, { verdict: "BLOCK", gates: gates("edge") }, now), null);
  assert.equal(repeatOf([rec()], [{ ts: now - 10 * 60_000, usdc: 2 }], sig, capped, now), null);
  assert.equal(repeatOf([rec(), rec({ id: "r2", ts: now - 60_000, risk: { verdict: "BLOCK", gates: gates("edge") } })], [], sig, capped, now), null);
  assert.equal(repeatOf([rec()], [], { marketPda: "M1", side: "no" }, capped, now), null);
  assert.equal(repeatOf([rec({ ts: now - CAPS.repeatWindowMs - 1 })], [], sig, capped, now), null);
});
t("an edge no with nothing moved is the same decision; any move, a buy or another gate makes it new", () => {
  const edgeNo = { verdict: "BLOCK", pAmm: 0.4, gates: gates("edge") };
  const r = rec({ risk: edgeNo, signal: { marketPda: "M1", side: "yes", pSource: 0.5 } });
  const s = { marketPda: "M1", side: "yes", pSource: 0.502 };
  assert.equal(unchangedNo([r], [], s, edgeNo, now)?.id, "r1");
  assert.equal(unchangedNo([r], [], { ...s, pSource: 0.51 }, edgeNo, now), null);
  assert.equal(unchangedNo([r], [], s, { ...edgeNo, pAmm: 0.41 }, now), null);
  assert.equal(unchangedNo([r], [], s, { ...edgeNo, gates: gates("sizing") }, now), null);
  assert.equal(unchangedNo([r], [{ ts: now - 60_000, usdc: 2 }], s, edgeNo, now), null);
  assert.equal(unchangedNo([r], [], s, { verdict: "GO", pAmm: 0.4, gates: gates(null) }, now), null);
});
t("the daily cap frees room when the oldest spend leaves the rolling day", () => {
  const ledger = [{ ts: now - 20 * H, usdc: 100 }, { ts: now - 2 * H, usdc: 50 }];
  const r = dailyReset(ledger, 150, now);
  assert.equal(r.full, true); assert.equal(r.spent, 150); assert.equal(r.resetsAt, now - 20 * H + CAPS.dayMs);
  assert.deepEqual(dailyReset([{ ts: now - H, usdc: 20 }], 150, now), { spent: 20, full: false, resetsAt: null });
  assert.equal(dailyReset([{ ts: now - 30 * H, usdc: 150 }], 150, now).full, false);
});

console.log(`${n} caps tests passed`);
