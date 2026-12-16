import assert from "node:assert/strict";
import { test } from "node:test";
const { jupiterPredictRef } = await import("../lib/refs/jupiter-predict.ts");

/** Answers like Jupiter's GET /markets/:id, in micro-USD; resets the adapter's cache and spacing each time. */
function serve(body, ok = true) {
  globalThis.__jupRef = undefined;
  const seen = [];
  globalThis.fetch = async (url) => { seen.push(String(url)); return { ok, status: ok ? 200 : 503, json: async () => body }; };
  return seen;
}
const OPEN = { status: "open", eventId: "POLY-89502", pricing: { buyYesPriceUsd: 375000, sellYesPriceUsd: 370000, buyNoPriceUsd: 630000, sellNoPriceUsd: 625000 } };

test("Jupiter Predict: a Polymarket market is read as POLY-<id> and linked to its event page", async () => {
  const seen = serve(OPEN);
  const q = await jupiterPredictRef.quote("polymarket", "1339768");
  assert.match(seen[0], /\/markets\/POLY-1339768$/);
  assert.equal(q.buyYes, 0.375);
  assert.equal(q.sellNo, 0.625);
  // A market id alone opens a 404 on jup.ag; the event page is the one that works.
  assert.equal(q.url, "https://jup.ag/prediction/POLY-89502");
});

test("Jupiter Predict: closed markets, missing prices and other sources give nothing", async () => {
  serve({ ...OPEN, status: "closed" });
  assert.equal(await jupiterPredictRef.quote("polymarket", "1"), null);
  serve({ ...OPEN, pricing: { ...OPEN.pricing, buyNoPriceUsd: 0 } });
  assert.equal(await jupiterPredictRef.quote("polymarket", "2"), null);
  const seen = serve(OPEN);
  assert.equal(await jupiterPredictRef.quote("social", "3"), null);
  assert.equal(seen.length, 0);
});

test("Jupiter Predict: without an event id the link falls back to the Predict home", async () => {
  serve({ ...OPEN, eventId: undefined });
  const q = await jupiterPredictRef.quote("polymarket", "4");
  assert.equal(q.url, "https://jup.ag/prediction");
});

/** Redis and Jupiter behind one fetch, like production: every server instance shares them. */
function world({ status = 200 } = {}) {
  const kv = new Map(), calls = { jupiter: 0 };
  const w = { calls, kv, status };
  globalThis.fetch = async (url, init) => {
    if (String(url).startsWith("https://redis.test")) {
      const [cmd, key, value, ...opts] = JSON.parse(init.body);
      if (cmd === "GET") return Response.json({ result: kv.get(key) ?? null });
      assert.equal(cmd, "SET");
      if (opts.includes("NX")) return Response.json({ result: "OK" });
      kv.set(key, value);
      return Response.json({ result: "OK" });
    }
    calls.jupiter++;
    return w.status === 200 ? Response.json(OPEN) : new Response("busy", { status: w.status });
  };
  return w;
}
const withRedis = async (fn) => {
  process.env.KV_REST_API_URL = "https://redis.test"; process.env.KV_REST_API_TOKEN = "t";
  try { await fn(); } finally { delete process.env.KV_REST_API_URL; delete process.env.KV_REST_API_TOKEN; }
};

test("Jupiter Predict: a second server instance reuses the first one's answer", () => withRedis(async () => {
  const w = world();
  globalThis.__jupRef = undefined;
  assert.equal((await jupiterPredictRef.quote("polymarket", "5")).buyYes, 0.375);
  globalThis.__jupRef = undefined; // another instance: same Redis, empty memory
  assert.equal((await jupiterPredictRef.quote("polymarket", "5")).buyYes, 0.375);
  assert.equal(w.calls.jupiter, 1);
}));

test("Jupiter Predict: an answer that could not be read is never cached as 'not offered'", () => withRedis(async () => {
  const w = world({ status: 429 });
  globalThis.__jupRef = undefined;
  assert.equal(await jupiterPredictRef.quote("polymarket", "6"), null);
  assert.equal([...w.kv.keys()].some((k) => k.includes("POLY-6")), false);
  w.status = 200; globalThis.__jupRef.next = 0;
  assert.equal((await jupiterPredictRef.quote("polymarket", "6")).buyYes, 0.375);
}));
