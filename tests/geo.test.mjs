import assert from "node:assert/strict";
import { test } from "node:test";
const { geoOf } = await import("../lib/geo.ts");
const from = (c) => new Headers(c ? { "x-vercel-ip-country": c } : {});

test("real money: our own list and the countries Jupiter Predict refuses are both blocked", () => {
  for (const c of ["US", "GB", "BR", "DE", "KR", "AU"]) assert.equal(geoOf(from(c), { mainnet: true }).blocked, true, c);
  for (const c of ["MX", "CO", "JP"]) assert.equal(geoOf(from(c), { mainnet: true }).blocked, false, c);
});
test("no country: blocked where the block is enforced, left alone on devnet", () => {
  assert.deepEqual(geoOf(from(null), { mainnet: true }), { country: null, blocked: true, enforced: true });
  assert.deepEqual(geoOf(from(null), { mainnet: false }), { country: null, blocked: false, enforced: false });
});
