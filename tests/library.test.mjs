import assert from "node:assert/strict";
const { libraryRows, sortRows } = await import("../lib/library.ts");
const { runPractice, templateById } = await import("../lib/practice.ts");

let n = 0; const t = (name, fn) => { fn(); n++; console.log("ok", name); };
const res = (o = {}) => ({ trades: 4, priced: 4, invested: 20, value: 22, pnl: 2, returnPct: 10, best: 1.5, worst: -0.5, recent: [], strip: [], firstTs: 1, lastTs: 2, ...o });
const rules = { sources: ["x_call"], minEdge: 0.02, minPrice: 0, maxPrice: 1, perDay: 3 };
const row = (o = {}) => ({ who: "template:careful", kind: "template", template: "careful", name: "Careful", since: 100, stakeUsdc: 5, result: res(), ...o });

t("templates show their rule and sources; a paid creator strategy hides both but keeps its record", () => {
  const cards = [{ id: "s1", owner: "OWNERwallet1111", priceUsdc: 5, followers: 3, creator: { name: "Ana" }, visible: false },
    { id: "s2", owner: "OWNERwallet2222", priceUsdc: 0, followers: 1, creator: null, visible: true }];
  const [tpl, paid, free] = libraryRows([row(),
    row({ who: "strategy:s1", kind: "strategy", template: "strategy:s1", name: "Edge by Ana", rules }),
    row({ who: "strategy:s2", kind: "strategy", template: "strategy:s2", name: "Calls by OWNE", rules })], cards);
  assert.equal(tpl.rule, templateById("careful").rule); assert.equal(tpl.sources, "any");
  assert.equal(paid.name, "Edge"); assert.equal(paid.by, "Ana"); assert.equal(paid.sources, null); assert.match(paid.rule, /subscribers/); assert.equal(paid.priceUsdc, 5);
  assert.equal(paid.result.returnPct, 10);
  assert.deepEqual(free.sources, ["x_call"]); assert.match(free.rule, /X calls/); assert.equal(free.by, "OWNE…2222");
});
t("a visitor's practice is listed under a short wallet", () => {
  const [m] = libraryRows([row({ who: "Wallet1234567890abcd", kind: "member" })], []);
  assert.equal(m.kind, "member"); assert.equal(m.by, "Wall…abcd");
});
t("records too short to compare are not ranked and go last when sorting by result", () => {
  const rows = libraryRows([row({ who: "a", result: res({ returnPct: 50, priced: 2 }) }), row({ who: "b", result: res({ returnPct: -3 }) }), row({ who: "c", result: res({ returnPct: 8 }) })], []);
  assert.deepEqual(sortRows(rows, "result").map((r) => r.id), ["c", "b", "a"]);
  assert.equal(rows[0].ranked, false);
});
t("the losing strategy stays on the board in every sort", () => {
  const rows = libraryRows([row({ who: "w", result: res({ returnPct: -12, worst: -3 }) }), row({ who: "x", result: res({ worst: -0.2 }) })], []);
  for (const k of ["result", "worst", "trades", "longest", "newest"]) assert.equal(sortRows(rows, k).length, 2);
  assert.deepEqual(sortRows(rows, "worst").map((r) => r.id), ["x", "w"]);
});
t("the trade strip is one bar per priced trade, in order, marked at today's price", () => {
  const rec = (id, ts, p) => ({ id, ts, outcome: "NOT_COPIED", signal: { side: "yes", marketPda: "M" + id, sourceType: "market_prob", promo: false }, risk: { pAmm: p, costs: { totalCost: 0.01, edgeNet: 0.05 } }, execution: null });
  const r = runPractice(templateById("bold"), { receipts: [rec("1", 1000, 0.4), rec("2", 2000, 0.5)], since: 0, stakeUsdc: 5, pSourceNow: new Map([["M1", 0.5], ["M2", 0.4]]), feeBps: 0, now: 10_000_000 });
  assert.equal(r.strip.length, 2); assert.equal(r.strip[0].ts, 1000);
  assert.ok(r.strip[0].pnl > 0 && r.strip[1].pnl < 0);
  assert.equal(r.firstTs, 1000); assert.equal(r.lastTs, 2000);
});
console.log(`${n} library tests passed`);
