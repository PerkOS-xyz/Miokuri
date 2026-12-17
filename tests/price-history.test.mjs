import assert from "node:assert/strict";
import { test } from "node:test";
const { weekOfPrices } = await import("../lib/sources/polymarket.ts");

test("Polymarket's week of prices: one an hour and the latest, oldest first, and an empty answer is empty", async () => {
  const T = 1796940000, data = Array.from({ length: 30 }, (_, i) => ({ timestamp: T + i * 300, price: 0.4 + i / 1000 }));
  let asked = "";
  globalThis.fetch = async (u) => { asked = String(u); return Response.json({ data: data.slice().reverse(), pagination: {} }); };
  const h = await weekOfPrices("123");
  assert.match(asked, /data-api\.polymarket\.com\/v2\/prices-history\?token_id=123&interval=1w$/);
  assert.deepEqual(h.map((x) => x.t), [T, T + 3600, T + 7200, T + 29 * 300]);
  globalThis.fetch = async () => Response.json({ data: [] });
  assert.deepEqual(await weekOfPrices("123"), []);
});
