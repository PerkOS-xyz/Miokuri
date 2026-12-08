import assert from "node:assert/strict";
const { allow, allowShared, clientKey } = await import("../lib/rate.ts");

let n = 0; const t = async (name, fn) => { await fn(); n++; console.log("ok", name); };

/** Redis answering the one script allowShared sends (INCR + PEXPIRE on first hit), shared by every "instance". */
function fakeRedis() {
  const kv = new Map();
  const s = { kv, commands: 0, down: false };
  s.client = {
    async cmd(c) {
      if (s.down) throw new Error("store 503");
      s.commands++;
      assert.equal(c[0], "EVAL");
      const key = c[3];
      const v = (kv.get(key) ?? 0) + 1; kv.set(key, v);
      return v;
    },
    async multi() { throw new Error("unused"); },
  };
  return s;
}
const req = (ip) => new Request("https://miokuri.xyz/api/x", { headers: { "x-forwarded-for": ip } });
// Each simulated instance has its own memory: reset the per-instance map between "instances".
const freshInstance = () => { globalThis.__rate = new Map(); };
const now = 1_800_000_000_000;

// Per-instance limit (kept from before allowShared existed).
await t("the client is the first address in x-forwarded-for", () => {
  assert.equal(clientKey(new Request("http://x/api/me", { headers: { "x-forwarded-for": "1.2.3.4, 10.0.0.1" } })), "1.2.3.4");
});
await t("a client gets `limit` requests per window, then is refused, then recovers", () => {
  freshInstance();
  const at = 1_000_000;
  for (let i = 0; i < 3; i++) assert.equal(allow(req("5.5.5.5"), "t1", 3, 60_000, at + i), true);
  assert.equal(allow(req("5.5.5.5"), "t1", 3, 60_000, at + 10), false);
  assert.equal(allow(req("6.6.6.6"), "t1", 3, 60_000, at + 10), true, "another client is not affected");
  assert.equal(allow(req("5.5.5.5"), "t2", 3, 60_000, at + 10), true, "another route is not affected");
  assert.equal(allow(req("5.5.5.5"), "t1", 3, 60_000, at + 70_000), true, "the window moves on");
});

await t("the limit holds across instances: hits spread over many instances still add up", async () => {
  const r = fakeRedis();
  let allowed = 0;
  for (let i = 0; i < 30; i++) { freshInstance(); if (await allowShared(req("1.2.3.4"), "visit", 10, 60_000, now + i, r.client)) allowed++; }
  assert.equal(allowed, 10);
});

await t("clients and routes are counted apart", async () => {
  const r = fakeRedis(); freshInstance();
  for (let i = 0; i < 5; i++) await allowShared(req("1.1.1.1"), "session", 5, 60_000, now, r.client);
  assert.equal(await allowShared(req("1.1.1.1"), "session", 5, 60_000, now, r.client), false);
  assert.equal(await allowShared(req("2.2.2.2"), "session", 5, 60_000, now, r.client), true);
  assert.equal(await allowShared(req("1.1.1.1"), "social", 5, 60_000, now, r.client), true);
});

await t("a new window starts the count again", async () => {
  const r = fakeRedis();
  for (let i = 0; i < 3; i++) { freshInstance(); await allowShared(req("9.9.9.9"), "prepare", 2, 60_000, now, r.client); }
  freshInstance();
  assert.equal(await allowShared(req("9.9.9.9"), "prepare", 2, 60_000, now + 60_000, r.client), true);
});

await t("addresses are never stored as they are", async () => {
  const r = fakeRedis(); freshInstance();
  await allowShared(req("203.0.113.7"), "visit", 5, 60_000, now, r.client);
  const key = [...r.kv.keys()][0];
  assert.match(key, /^rate:visit:[A-Za-z0-9_-]{16}:\d+$/);
  assert.ok(!key.includes("203.0.113.7"));
});

await t("the per-instance brake answers first, without asking Redis", async () => {
  const r = fakeRedis(); freshInstance();
  for (let i = 0; i < 3; i++) allow(req("5.5.5.5"), "waitlist", 3, 60_000, now);
  assert.equal(await allowShared(req("5.5.5.5"), "waitlist", 3, 60_000, now, r.client), false);
  assert.equal(r.commands, 0);
});

await t("Redis down or missing: the per-instance brake still applies", async () => {
  const r = fakeRedis(); r.down = true; freshInstance();
  assert.equal(await allowShared(req("7.7.7.7"), "me-save", 2, 60_000, now, r.client), true);
  assert.equal(await allowShared(req("7.7.7.7"), "me-save", 2, 60_000, now, null), true);
  assert.equal(await allowShared(req("7.7.7.7"), "me-save", 2, 60_000, now, null), false);
});

console.log(`${n} rate limit checks passed`);
