import assert from "node:assert/strict";
import { generateKeyPairSync, createVerify } from "node:crypto";
const { firestoreStore, parseServiceAccount } = await import("../lib/stores/firestore.ts");

let n = 0; const t = async (name, fn) => { await fn(); n++; console.log("ok", name); };

const ROOT = "projects/p1/databases/(default)/documents";
const API = `https://firestore.googleapis.com/v1/${ROOT}`;

/** Enough of Firestore's REST API for the adapter: get, batchGet, commit with preconditions, and the token endpoint. */
function fakeFirestore(publicKey) {
  const docs = new Map();
  let clock = 0;
  const s = { docs, tokens: 0, commits: 0, beforeBatchGet: null };
  const json = (status, body) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
  s.fetch = async (url, init = {}) => {
    url = String(url);
    if (url === "https://oauth2.googleapis.com/token") {
      const jwt = new URLSearchParams(String(init.body)).get("assertion");
      const [h, p, sig] = jwt.split(".");
      assert.ok(createVerify("RSA-SHA256").update(`${h}.${p}`).verify(publicKey, Buffer.from(sig, "base64url")), "JWT signed by the service account");
      const claims = JSON.parse(Buffer.from(p, "base64url").toString());
      assert.equal(claims.scope, "https://www.googleapis.com/auth/datastore");
      s.tokens++;
      return json(200, { access_token: "tok", expires_in: 3600 });
    }
    assert.equal(init.headers.authorization, "Bearer tok");
    if (url === `${API}:batchGet`) {
      if (s.beforeBatchGet) { const f = s.beforeBatchGet; s.beforeBatchGet = null; await f(); }
      const { documents } = JSON.parse(init.body);
      return json(200, documents.map((name) => (docs.has(name) ? { found: { name, ...docs.get(name) } } : { missing: name })));
    }
    if (url === `${API}:commit`) {
      const { writes } = JSON.parse(init.body);
      for (const w of writes) {
        const pre = w.currentDocument; if (!pre) continue;
        const cur = docs.get(w.update.name);
        if (pre.exists === false && cur) return json(400, { error: { status: "FAILED_PRECONDITION" } });
        if (pre.updateTime && cur?.updateTime !== pre.updateTime) return json(400, { error: { status: "FAILED_PRECONDITION" } });
      }
      const at = `2026-12-07T00:00:${String(++clock).padStart(2, "0")}Z`;
      for (const w of writes) {
        if (w.delete) docs.delete(w.delete);
        else docs.set(w.update.name, { fields: w.update.fields, updateTime: at });
      }
      s.commits++;
      return json(200, { commitTime: at });
    }
    const name = decodeURIComponent(url.slice(`https://firestore.googleapis.com/v1/`.length));
    return docs.has(name) ? json(200, { name, ...docs.get(name) }) : json(404, { error: { status: "NOT_FOUND" } });
  };
  return s;
}

const { privateKey, publicKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
const pem = privateKey.export({ type: "pkcs8", format: "pem" });
const account = { project_id: "p1", client_email: "desk@p1.iam.gserviceaccount.com", private_key: pem };
const K = "perkos-agent:desk:v1";
const big = (seed) => JSON.stringify(Array.from({ length: 3000 }, (_, i) => ({ i, seed, h: (i * 2654435761 + seed).toString(36).repeat(3) })));
const chunksOf = (fs) => [...fs.docs.keys()].filter((k) => k.includes("/chunks/"));

await t("the service account loads from JSON or base64, with escaped newlines in the key", () => {
  const raw = JSON.stringify({ ...account, private_key: pem.replace(/\n/g, "\\n") });
  assert.equal(parseServiceAccount(raw).private_key, pem);
  assert.equal(parseServiceAccount(Buffer.from(raw).toString("base64")).client_email, account.client_email);
  assert.throws(() => parseServiceAccount("{}"), /needs project_id/);
});

await t("a large desk is split into chunks and read back exactly", async () => {
  const fs = fakeFirestore(publicKey);
  const s = firestoreStore("p1", account, { fetchImpl: fs.fetch, chunkBytes: 20_000 });
  const v = big(1);
  assert.equal(await s.get(K), null);
  await s.set(K, v);
  assert.ok(chunksOf(fs).length > 1, `chunks: ${chunksOf(fs).length}`);
  assert.equal(await s.get(K), v);
  assert.equal(fs.tokens, 1, "the access token is reused");
});

await t("a new version replaces the old chunks in one commit, and an unchanged one writes nothing", async () => {
  const fs = fakeFirestore(publicKey);
  const s = firestoreStore("p1", account, { fetchImpl: fs.fetch, chunkBytes: 20_000 });
  await s.set(K, big(1));
  const first = chunksOf(fs);
  await s.set(K, big(2));
  assert.equal(fs.commits, 2);
  assert.ok(chunksOf(fs).every((c) => !first.includes(c)), "old chunks deleted");
  assert.equal(await s.get(K), big(2));
  await s.set(K, big(2));
  assert.equal(fs.commits, 2);
});

await t("a writer holding a stale head cannot replace a newer document", async () => {
  const fs = fakeFirestore(publicKey);
  const s = firestoreStore("p1", account, { fetchImpl: fs.fetch });
  await s.set(K, big(1));
  const realFetch = fs.fetch;
  let raced = false;
  // Another writer commits between this writer's head read and its commit.
  fs.fetch = async (url, init) => {
    if (!raced && String(url).endsWith(":commit")) { raced = true; await firestoreStore("p1", account, { fetchImpl: realFetch }).set(K, big(3)); }
    return realFetch(url, init);
  };
  await assert.rejects(firestoreStore("p1", account, { fetchImpl: (u, i) => fs.fetch(u, i) }).set(K, big(2)), /firestore 400/);
  assert.equal(await s.get(K), big(3));
});

await t("a read that races a write reads again instead of returning half a document", async () => {
  const fs = fakeFirestore(publicKey);
  const s = firestoreStore("p1", account, { fetchImpl: fs.fetch, chunkBytes: 20_000 });
  await s.set(K, big(1));
  fs.beforeBatchGet = () => firestoreStore("p1", account, { fetchImpl: fs.fetch, chunkBytes: 20_000 }).set(K, big(2));
  assert.equal(await s.get(K), big(2));
});

await t("the emulator needs no credentials", async () => {
  const seen = [];
  const s = firestoreStore("demo", null, { emulatorHost: "127.0.0.1:8080", fetchImpl: async (url, init) => { seen.push([String(url), init.headers.authorization]); return new Response("{}", { status: 404 }); } });
  assert.equal(await s.get(K), null);
  assert.deepEqual(seen[0], [`http://127.0.0.1:8080/v1/projects/demo/databases/(default)/documents/miokuri-desk/${encodeURIComponent(K)}`, "Bearer owner"]);
});

console.log(`${n} firestore checks passed`);
