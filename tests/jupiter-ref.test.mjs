import assert from "node:assert/strict";
import { test } from "node:test";
const { jupiterPredictRef } = await import("../lib/refs/jupiter-predict.ts");

/** Answers like Jupiter's GET /markets/:id, in micro-USD; resets the adapter's cache and spacing each time. */
function serve(body, ok = true) {
  globalThis.__jupRef = undefined;
  const seen = [];
  globalThis.fetch = async (url) => { seen.push(String(url)); return { ok, json: async () => body }; };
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
