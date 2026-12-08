import assert from "node:assert/strict";
const { tieredStore } = await import("../lib/stores/tiered.ts");
const { pack, unpack, versionOf } = await import("../lib/stores/codec.ts");

let n = 0; const t = async (name, fn) => { await fn(); n++; console.log("ok", name); };

/** In-memory Redis answering the commands the store uses, counting them and the bytes it returns. */
function fakeRedis() {
  const kv = new Map();
  const stats = { commands: 0, bytesOut: 0, down: false };
  const run = (c) => {
    const [op, ...a] = c;
    switch (op) {
      case "GET": return kv.get(a[0]) ?? null;
      case "MGET": return a.map((k) => kv.get(k) ?? null);
      case "SET": {
        const [k, v, ...flags] = a;
        if (flags.includes("NX") && kv.has(k)) return null;
        kv.set(k, String(v)); return "OK";
      }
      case "MSETNX": {
        for (let i = 0; i < a.length; i += 2) if (kv.has(a[i])) return 0;
        for (let i = 0; i < a.length; i += 2) kv.set(a[i], a[i + 1]);
        return 1;
      }
      case "DEL": return a.reduce((s, k) => s + (kv.delete(k) ? 1 : 0), 0);
      case "EVAL": { const k = a[2]; if (kv.get(k) === a[3]) { kv.delete(k); return 1; } return 0; }
      default: throw new Error("unsupported " + op);
    }
  };
  const out = (r) => { stats.bytesOut += JSON.stringify(r ?? null).length; return r; };
  return {
    kv, stats,
    client: {
      async cmd(c) { if (stats.down) throw new Error("store 503"); stats.commands++; return out(run(c)); },
      async multi(cs) { if (stats.down) throw new Error("store 503"); stats.commands += cs.length; return cs.map(run); },
    },
  };
}

function fakeDurable() {
  const docs = new Map();
  const d = { docs, reads: 0, writes: 0, failing: false, down: false };
  d.store = {
    id: "firestore",
    async get(k) { if (d.down) throw new Error("firestore 503"); d.reads++; return docs.get(k) ?? null; },
    async set(k, v) { if (d.failing || d.down) throw new Error("firestore 503"); d.writes++; docs.set(k, v); },
  };
  return d;
}

const quiet = () => {};
const doc = (n) => JSON.stringify({ records: Array.from({ length: n }, (_, i) => ({ id: `r${i}`, note: "edge survived fees and funding", px: 0.42 + i / 1e4 })) });
const K = "perkos-agent:desk:v1";

await t("packing round-trips, shrinks the desk and still reads plain JSON written before", () => {
  const v = doc(400);
  assert.equal(unpack(pack(v)), v);
  assert.ok(pack(v).length < v.length / 4, `packed ${pack(v).length} vs ${v.length}`);
  assert.equal(unpack(v), v);
});

await t("a write lands in Redis packed, and in the durable copy once", async () => {
  const r = fakeRedis(), d = fakeDurable();
  const s = tieredStore(r.client, d.store, quiet);
  const v = doc(50);
  await s.set(K, v);
  assert.ok(r.kv.get(K).startsWith("gz1:"));
  assert.equal(r.kv.get(`${K}:ver`), versionOf(v));
  assert.equal(d.docs.get(K), v);
  await s.set(K, v);
  assert.equal(d.writes, 1, "the same version is not written to the durable store twice");
  assert.deepEqual(await s.status(K), { version: versionOf(v), durable: versionOf(v), error: null });
});

await t("polling an unchanged desk costs one small command and no download", async () => {
  const r = fakeRedis(), d = fakeDurable();
  await tieredStore(r.client, d.store, quiet).set(K, doc(300));
  const reader = tieredStore(r.client, d.store, quiet); // another instance
  assert.equal(await reader.get(K), doc(300));
  const before = { ...r.stats };
  for (let i = 0; i < 20; i++) assert.equal(await reader.get(K), doc(300));
  assert.equal(r.stats.commands - before.commands, 20);
  assert.ok(r.stats.bytesOut - before.bytesOut < 20 * 40, `bytes ${r.stats.bytesOut - before.bytesOut}`);
  assert.equal(d.reads, 0);
});

await t("a reader sees another instance's write on its next read", async () => {
  const r = fakeRedis(), d = fakeDurable();
  const a = tieredStore(r.client, d.store, quiet), b = tieredStore(r.client, d.store, quiet);
  await a.set(K, doc(1)); assert.equal(await b.get(K), doc(1));
  await a.set(K, doc(2)); assert.equal(await b.get(K), doc(2));
});

await t("an empty Redis is refilled from the durable copy, without overwriting a newer write", async () => {
  const r = fakeRedis(), d = fakeDurable();
  d.docs.set(K, doc(7));
  const s = tieredStore(r.client, d.store, quiet);
  assert.equal(await s.get(K), doc(7));
  assert.equal(unpack(r.kv.get(K)), doc(7));
  assert.equal(r.kv.get(`${K}:durable`), versionOf(doc(7)), "the refill knows the durable copy already has it");
  assert.equal(await tieredStore(r.client, d.store, quiet).get(K), doc(7));
  assert.equal(d.reads, 1, "a second instance reads Redis, not the durable store");

  const r2 = fakeRedis(); r2.kv.set(K, pack(doc(9)));
  // MSETNX refuses because the key exists: the refill never clobbers.
  await r2.client.cmd(["MSETNX", K, pack(doc(7)), `${K}:ver`, "x"]);
  assert.equal(unpack(r2.kv.get(K)), doc(9));
});

await t("a missing desk is null everywhere, so the store's guard can refuse to start an empty one", async () => {
  const s = tieredStore(fakeRedis().client, fakeDurable().store, quiet);
  assert.equal(await s.get(K), null);
});

await t("Redis down: reads come from the durable copy; writes fail loudly", async () => {
  const r = fakeRedis(), d = fakeDurable();
  const s = tieredStore(r.client, d.store, quiet);
  await s.set(K, doc(3));
  const cold = tieredStore(r.client, d.store, quiet);
  r.stats.down = true;
  assert.equal(await cold.get(K), doc(3));
  await assert.rejects(cold.set(K, doc(4)), /503/);
  await assert.rejects(cold.lock(K, 30, "me"), /503/);
});

await t("both down: the read fails instead of answering with nothing", async () => {
  const r = fakeRedis(), d = fakeDurable();
  r.stats.down = true; d.down = true;
  await assert.rejects(tieredStore(r.client, d.store, quiet).get(K), /503/);
});

await t("a failed durable write keeps the Redis write, is recorded, and catches up on the next write", async () => {
  const r = fakeRedis(), d = fakeDurable();
  const logs = [];
  const s = tieredStore(r.client, d.store, (m) => logs.push(m));
  d.failing = true;
  await s.set(K, doc(5));
  assert.equal(await s.get(K), doc(5));
  assert.equal(d.docs.get(K), undefined);
  const st = await s.status(K);
  assert.equal(st.durable, null);
  assert.match(JSON.parse(st.error).msg, /503/);
  assert.match(logs[0], /durable copy .* is behind/);
  d.failing = false;
  await s.set(K, doc(6));
  assert.equal(d.docs.get(K), doc(6));
  assert.equal((await s.status(K)).error, null);
});

await t("the writer lease: one holder at a time, and only the holder releases it", async () => {
  const r = fakeRedis();
  const s = tieredStore(r.client, fakeDurable().store, quiet);
  assert.equal(await s.lock(K, 30, "a"), true);
  assert.equal(await s.lock(K, 30, "b"), false);
  await s.unlock(K, "b");
  assert.equal(await s.lock(K, 30, "b"), false);
  await s.unlock(K, "a");
  assert.equal(await s.lock(K, 30, "b"), true);
});

console.log(`${n} tiered store checks passed`);
