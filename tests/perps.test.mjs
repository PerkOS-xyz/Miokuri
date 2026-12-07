import assert from "node:assert/strict";
const { fundingGate, GATE } = await import("../lib/perps/gate.ts");
const q = (o) => ({ venue: "Pacifica", symbol: "BTC", mark: 100, prev24h: 100, fundingHourly: 0.0000125, nextFundingHourly: 0.0000125, takerBps: 4, url: "", at: 0, ...o });
let n = 0; const t = (name, fn) => { fn(); n++; console.log("ok", name); };
t("big move, cheap funding: paper copy", () => {
  const v = fundingGate(q({ mark: 109.9 })); // +9.9%
  assert.equal(v.side, "long"); assert.equal(v.verdict, "paper_copy"); assert.ok(v.edgeBps > 400);
  assert.match(v.line, /on paper, at 1x, never with money/);
});
t("small move: costs eat it", () => {
  const v = fundingGate(q({ mark: 100.3 })); // +0.3% → expected 15 bps, fees 10, funding 3 → 2 left
  assert.equal(v.verdict, "let_go"); assert.equal(v.reason, "edge"); assert.ok(v.edgeBps < GATE.bufferBps);
});
t("funding against the side above 50%/yr: let go", () => {
  const v = fundingGate(q({ mark: 102, fundingHourly: 0.0003, nextFundingHourly: 0.0003 })); // longs pay ~263%/yr
  assert.equal(v.reason, "funding"); assert.match(v.line, /263% a year/);
});
t("negative funding pays the long", () => {
  const v = fundingGate(q({ mark: 105, fundingHourly: -0.00009, nextFundingHourly: -0.00009 }));
  assert.ok(v.fundingBps < 0); assert.equal(v.verdict, "paper_copy"); assert.match(v.line, /earned in funding/);
});
t("falling price: short, and positive funding pays shorts", () => {
  const v = fundingGate(q({ mark: 95, fundingHourly: 0.0001, nextFundingHourly: 0.0001 }));
  assert.equal(v.side, "short"); assert.ok(v.fundingBps < 0);
});
t("flat market: no call", () => { assert.equal(fundingGate(q({ mark: 100.1 })).reason, "flat"); });
t("funding about to flip: wait", () => {
  const v = fundingGate(q({ mark: 108, fundingHourly: -0.00001, nextFundingHourly: 0.00004 }));
  assert.equal(v.reason, "flip");
});
console.log(`${n} passed`);
