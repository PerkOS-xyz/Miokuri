import assert from "node:assert/strict";
import { test } from "node:test";
const { diff, excerpt, isMajor } = await import("../lib/rules/diff.ts");
const { runRules } = await import("../lib/rules/run.ts");
const { ruleStore } = await import("../lib/rules/store.ts");
const { disputed, questionOf, readQuestions } = await import("../lib/rules/sources.ts");
const { changeWord } = await import("../lib/rules/words.ts");
const { EN } = await import("../lib/i18n/index.ts");

/** The few Redis commands the watch uses, in memory. */
function memory() {
  const h = new Map(), hash = (k) => h.get(k) ?? h.set(k, new Map()).get(k);
  const cmd = async ([c, k, ...a]) => {
    switch (c) {
      case "HSET": for (let i = 0; i < a.length; i += 2) hash(k).set(a[i], a[i + 1]); return 1;
      case "HMGET": return a.map((f) => hash(k).get(f) ?? null);
      case "HVALS": return [...hash(k).values()];
      case "HDEL": a.forEach((f) => hash(k).delete(f)); return 1;
      case "HINCRBY": { const n = Number(hash(k).get(a[0]) ?? 0) + a[1]; hash(k).set(a[0], n); return n; }
      case "LPUSH": h.set(k, [...a.slice().reverse(), ...(h.get(k) ?? [])]); return 1;
      case "LTRIM": h.set(k, (h.get(k) ?? []).slice(a[0], a[1] + 1)); return "OK";
      case "LRANGE": return (h.get(k) ?? []).slice(a[0], a[1] + 1);
      case "SADD": h.set(k, new Set([...(h.get(k) ?? []), ...a])); return 1;
      case "SREM": a.forEach((x) => h.get(k)?.delete(x)); return 1;
      case "SMEMBERS": return [...(h.get(k) ?? [])];
      case "SCARD": return (h.get(k) ?? new Set()).size;
      case "SET": if (a[1] === "NX" && h.has(k)) return null; h.set(k, a[0]); return "OK";
      case "GET": return h.get(k) ?? null;
      case "MGET": return [k, ...a].map((x) => h.get(x) ?? null);
    }
    throw new Error(c);
  };
  return { cmd };
}
const M = (id, terms) => ({ venue: "phoenix", id, name: id, terms });
const source = (list) => ({ venue: "phoenix", name: "Phoenix", read: async () => { if (!list.now) throw new Error("down"); return list.now; } });
const none = async () => ({ markets: [], ended: [], unread: 0 });

test("the first reading is the baseline, a change is recorded once, and an unread market is not a change", async () => {
  const store = ruleStore(memory()), list = { now: [M("A", { maxLeverage: 20 }), M("B", { maxLeverage: 5 })] }, run = () => runRules({ sources: [source(list)], store, questions: none });
  assert.equal((await run()).changes, 0);
  list.now = [M("A", { maxLeverage: 10 }), M("B", { maxLeverage: 5 })];
  assert.equal((await run()).changes, 1);
  assert.equal((await run()).changes, 0);
  list.now = null;
  assert.deepEqual((await run()).unread, ["phoenix"]);
  const [c] = await store.changes();
  assert.equal(changeWord(c, EN), "Highest leverage: from 20x to 10x");
  assert.equal((await store.times()).last.perps, 2);
});

test("a market is gone only after two readings without it, and half a list is a broken answer", async () => {
  const store = ruleStore(memory()), all = ["A", "B", "C", "D"].map((i) => M(i, { takerFee: 0.001 })), list = { now: all }, run = () => runRules({ sources: [source(list)], store, questions: none });
  await run();
  list.now = all.slice(0, 1);
  assert.deepEqual((await run()).unread, ["phoenix"]);
  list.now = all.slice(0, 3);
  assert.equal((await run()).changes, 0);
  assert.equal((await run()).changes, 1);
  assert.equal((await run()).changes, 0);
  list.now = all;
  await run();
  const [back, gone] = await store.changes();
  assert.deepEqual([gone.id, gone.to, gone.major, back.to, back.major], ["D", false, true, true, false]);
});

const G = (o) => questionOf({ id: 7, question: "Q?", description: "It pays if the official count says so by June 30.", endDate: "2026-12-31T12:00:00Z", umaResolutionStatuses: "[]", ...o });
test("a question: an edit of its rules shows the part that changed; spacing and minutes don't count", async () => {
  const store = ruleStore(memory()), q = { m: G({}) }, run = () => runRules({ sources: [], store, seed: ["POLY-7"], questions: async () => ({ markets: [q.m], ended: [], unread: 0 }) });
  assert.equal((await run()).changes, 0);
  q.m = G({ description: "It pays if  the official count\nsays so by June 30. ", endDate: "2026-12-31T12:20:00Z" });
  assert.equal((await run()).changes, 0);
  q.m = G({ description: "It pays if the official count says so by July 31.", umaResolutionStatuses: '["proposed","disputed"]' });
  assert.equal((await run()).changes, 2);
  const r = (await store.changes()).find((c) => c.field === "rules");
  assert.match(r.from, /June 30\.$/); assert.match(r.to, /July 31\.$/);
  assert.equal((await run()).changes, 0);
});

test("the difference between two texts, and fields that only one reading has", () => {
  const a = Array.from({ length: 40 }, (_, i) => `w${i}`), b = [...a]; b[20] = "X";
  assert.deepEqual(excerpt(a.join(" "), b.join(" "), 1), ["… w19 w20 w21 …", "… w19 X w21 …"]);
  assert.deepEqual(diff(M("A", { status: "active" }), M("A", { status: "active", takerFee: 1 }), "t"), []);
  assert.equal(diff(M("A", { takerFee: 0.1 + 0.2 }), M("A", { takerFee: 0.3 }), "t").length, 0);
});

test("a dispute is over once something follows it; ended questions stop being read, unread ones don't", async () => {
  assert.equal(disputed('["proposed","disputed"]'), true); assert.equal(disputed('["disputed","resolved"]'), false); assert.equal(disputed("x"), false);
  globalThis.fetch = async (u) => Response.json(String(u).includes("closed=false") ? [{ id: "1", question: "a", description: "x" }] : [{ id: "2", question: "b", description: "x" }]);
  const r = await readQuestions(["POLY-1", "POLY-2", "POLY-3", "bad"]);
  assert.deepEqual([r.markets.map((m) => m.id), r.ended, r.unread], [["POLY-1"], ["POLY-2"], 1]);
});

test("what matters to someone already in: worse terms, not better ones", () => {
  const is = [["maxLeverage", 20, 10], ["takerFee", 0.001, 0.002], ["maintenance", 50, 60], ["status", "active", "reduceOnly"], ["closes", "2026-12-31", "2026-12-28"], ["closes", "2026-12-31", null], ["dispute", false, true], ["source", "a", "b"]];
  const not = [["maxLeverage", 10, 20], ["takerFee", 0.002, 0.001], ["status", "postOnly", "active"], ["closes", "2026-12-31T00:00:00Z", "2026-12-31T05:00:00Z"], ["dispute", true, false], ["earnings", "2027-01-01", "2027-01-02"]];
  for (const c of is) assert.equal(isMajor(...c), true, c.join(" "));
  for (const c of not) assert.equal(isMajor(...c), false, c.join(" "));
});

test("a longer starting list is added once to a watch that is already running, and ended questions don't come back", async () => {
  const store = ruleStore(memory()), asked = [];
  const run = (seed, ended = []) => runRules({ sources: [], store, seed, questions: async (ids) => { asked.push([...ids].sort()); return { markets: [], ended, unread: 0 }; } });
  await run(["POLY-1", "POLY-2"], ["POLY-2"]);
  await run(["POLY-1", "POLY-2"]);
  assert.deepEqual(asked.at(-1), ["POLY-1"]);
  await run(["POLY-1", "POLY-2", "POLY-3"], ["POLY-2"]);
  assert.deepEqual(asked.at(-1), ["POLY-1", "POLY-2", "POLY-3"]);
  await run(["POLY-1", "POLY-2", "POLY-3"]);
  assert.deepEqual(asked.at(-1), ["POLY-1", "POLY-3"]);
});
