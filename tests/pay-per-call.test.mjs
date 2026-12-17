import assert from "node:assert/strict";
import { beforeEach, test } from "node:test";

// A Redis over REST, in memory: what the payments and the day's free calls need.
process.env.KV_REST_API_URL = "https://redis.test"; process.env.KV_REST_API_TOKEN = "x"; process.env.API_FREE_PER_DAY = "2";
const store = new Map(), list = [], FEE_PAYER = "CjNFTjvBhbJJd2B5ePPMHRLx1ELZpa8dwQgGL727eKww";
let network = "solana:5eykt4UsFv8P8NJdTREpY1vzqKqZKvdp";
const run = ([c, k, ...a]) => {
  if (c === "GET") return store.get(k) ?? null;
  if (c === "SET") { if (a.includes("NX") && store.has(k)) return null; store.set(k, a[0]); return "OK"; }
  if (c === "DEL") { store.delete(k); return 1; }
  if (c === "LPUSH") { list.push(a[0]); return 1; }
  if (c === "EVAL") { const n = Number(store.get(a[1]) ?? 0) + 1; store.set(a[1], String(n)); return n; }
  throw new Error(c);
};
globalThis.fetch = async (url, init) => (String(url).startsWith("https://redis.test") ? Response.json({ result: run(JSON.parse(init.body)) }) : Response.json({ kinds: [{ x402Version: 2, scheme: "exact", network, extra: { feePayer: FEE_PAYER } }] }));

const { payPerCall, terms } = await import("../lib/x402/pay-per-call.ts");
const { gate } = await import("../lib/x402/gate.ts");
const { encode, H_REQUIRED, H_SIGNATURE } = await import("../lib/x402/protocol.ts");
const { catalogEntry, CALLS, SERVICE } = await import("../lib/x402/catalog.ts");

const tx = (n, sig = 0) => Buffer.concat([Buffer.from([1]), Buffer.alloc(64, sig), Buffer.alloc(120, n)]).toString("base64");
const fac = (o = {}) => { const f = { name: "test", settled: 0, feePayer: async () => FEE_PAYER, verify: async () => ({ isValid: true, payer: "buyer" }), settle: async () => { f.settled++; return { success: true, transaction: "sig1", network, payer: "buyer" }; }, ...o }; return f; };
const URL_ = "https://www.miokuri.xyz/api/rules?venue=phoenix";
const R = await terms(fac());
const pay = (n, o = {}) => new Request(o.url ?? URL_, { headers: { [H_SIGNATURE]: encode({ x402Version: 2, accepted: { ...R, ...o.accepted }, payload: { transaction: tx(n, o.sig) } }) } });
const answer = async () => ({ body: { count: 0 } });
beforeEach(() => { store.clear(); list.length = 0; });

test("the price: five cents of USDC on Solana mainnet, to PerkOS's treasury", () => {
  assert.deepEqual([R.amount, R.asset, R.payTo, R.network], ["50000", "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v", "4uremahnJMbAiKJZV5zmftaYhjc78hX2jcGvtPqh2txv", network]);
});

test("a paid call delivers once settled, and the same payment never buys a second answer", async () => {
  const f = fac();
  let worked = 0;
  const once = async () => ({ body: { n: ++worked } });
  const a = await payPerCall(pay(1), R, once, f);
  assert.equal(a.status, 200); assert.deepEqual(await a.json(), { n: 1 });
  assert.equal(JSON.parse(list[0]).path, "/api/rules");
  assert.deepEqual(await (await payPerCall(pay(1), R, once, f)).json(), { n: 1 });
  assert.equal((await payPerCall(pay(1, { sig: 7, url: "https://www.miokuri.xyz/api/positions?wallet=x" }), R, once, f)).status, 402);
  assert.deepEqual([worked, f.settled], [1, 1]);
});

test("nothing is charged when there is no answer, the terms differ, or the payment isn't valid", async () => {
  const f = fac();
  assert.equal((await payPerCall(pay(2), R, async () => Response.json({}, { status: 503 }), f)).status, 503);
  assert.equal((await payPerCall(pay(2, { accepted: { amount: "1" } }), R, answer, f)).status, 402);
  assert.equal((await payPerCall(pay(2), R, answer, fac({ verify: async () => ({ isValid: false, invalidReason: "insufficient_funds" }) }))).status, 402);
  assert.equal(f.settled, 0);
  assert.equal((await payPerCall(pay(2), R, answer, f)).status, 200);
});

test("the door of the API: free calls first, then a price instead of a block; the site's own page has its own count", async () => {
  const ask = (headers = {}) => gate(new Request(URL_, { headers: { "x-forwarded-for": "203.0.113.9", ...headers } }), answer);
  assert.equal((await ask()).status, 200); assert.equal((await ask()).status, 200);
  const r = await ask();
  assert.equal(r.status, 402);
  assert.match((await r.json()).error.message, /2 free calls .* \$0\.05 in USDC/);
  const pr = JSON.parse(Buffer.from(r.headers.get(H_REQUIRED), "base64").toString());
  assert.equal(pr.resource.url, URL_); assert.equal(pr.accepts[0].payTo, R.payTo);
  assert.equal((await ask({ "sec-fetch-site": "same-origin" })).status, 200);
});

test("what the catalogs read fits their limits", () => {
  assert.ok(SERVICE.serviceName.length <= 32 && SERVICE.tags.length <= 5 && SERVICE.tags.every((x) => x.length <= 32));
  for (const p of Object.keys(CALLS)) { const c = catalogEntry(p); assert.ok(c.description.length < 500); assert.equal(c.extensions.bazaar.info.input.method, "GET"); }
  assert.equal(catalogEntry("/api/x"), null);
});
