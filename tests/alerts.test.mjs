import assert from "node:assert/strict";
import { test } from "node:test";

process.env.TELEGRAM_BOT_TOKEN = "123:test"; process.env.KV_REST_API_URL = "https://redis.test"; process.env.KV_REST_API_TOKEN = "x";
const h = new Map(), hash = (k) => h.get(k) ?? h.set(k, new Map()).get(k);
const redis = ([c, k, ...a]) => {
  switch (c) {
    case "SET": if (a.includes("NX") && h.has(k)) return null; h.set(k, String(a[0])); return "OK";
    case "GET": return h.get(k) ?? null;
    case "DEL": return h.delete(k) ? 1 : 0;
    case "HSET": hash(k).set(a[0], a[1]); return 1;
    case "HMGET": return a.map((f) => hash(k).get(f) ?? null);
    case "HDEL": a.forEach((f) => hash(k).delete(f)); return 1;
    case "HVALS": return [...hash(k).values()];
    case "HLEN": return hash(k).size;
    case "HGETALL": return [...hash(k)].flat();
  }
  throw new Error(c);
};
const said = [];
let telegramSays = { ok: true, result: {} };
globalThis.fetch = async (url, init) => {
  const b = JSON.parse(init.body);
  if (String(url).startsWith("https://redis.test")) return Response.json({ result: redis(b) });
  const method = String(url).split("/").at(-1);
  if (method === "getMe") return Response.json({ ok: true, result: { username: "SomeBot" } });
  said.push({ method, ...b });
  return Response.json(telegramSays);
};
const { news, forget } = await import("../lib/alerts/news.ts");
const { runAlerts } = await import("../lib/alerts/run.ts");
const { alertsFromEnv } = await import("../lib/alerts/index.ts");
const { telegram, setWebhook, fromTelegram } = await import("../lib/alerts/telegram.ts");

const W = "CsVdJ8WH8Q9eHSTRpwtwN3TYApm24QnLKYUMNxJ3DaED", V = "4uremahnJMbAiKJZV5zmftaYhjc78hX2jcGvtPqh2txv";
const perp = (pct, o = {}) => ({ position: { kind: "perp", venue: "phoenix", venueName: "Phoenix", symbol: "SOL", side: "long", entry: 60, toLiquidation: pct / 100, ...o }, flags: pct < 10 ? [{ code: "liquidation", pct }] : [] });
const ALL = new Set(["phoenix", "jupiter-predict"]);
const mark = (list, now = 1) => Object.fromEntries(list.flatMap((n) => n.keys).map((k) => [k, now]));

test("nearing liquidation: told at each step, not again in between, and again after moving away", () => {
  let sent = mark(news([perp(9)], {}));
  assert.equal(news([perp(8)], sent).length, 0);
  const nearer = news([perp(4.5)], sent); assert.equal(nearer.length, 1);
  sent = { ...sent, ...mark(nearer) };
  // Back to 7%: past the 5% step, still inside the 10% one. Bouncing around 10% says nothing new either.
  sent = forget([perp(7)], sent, ALL, 2); assert.equal(news([perp(4.5)], sent).length, 1); assert.equal(news([perp(9)], sent).length, 0);
  sent = forget([perp(11)], sent, ALL, 2); assert.equal(news([perp(9.9)], sent).length, 0);
  sent = forget([perp(13)], sent, ALL, 2); assert.equal(news([perp(9.9)], sent).length, 1);
  // Falling straight to 1%: one message, not three.
  assert.equal(news([perp(1)], {}).length, 1);
});
test("a market that didn't answer forgets nothing; what only fits the page is never sent", () => {
  const sent = mark(news([perp(9)], {}));
  assert.deepEqual(forget([], sent, new Set(), 9e12), sent);
  assert.deepEqual(forget([], sent, ALL, 2), {});
  assert.deepEqual(news([{ position: perp(50).position, flags: [{ code: "no-buyer" }, { code: "sell-gap", usd: 1, pct: 9 }] }], {}), []);
});

const store = alertsFromEnv(), checked = (list) => async (wallet, sources) => ({ wallet, positions: list(), rulesRead: true, sources: sources.map((s) => ({ id: s.id, name: s.name, ok: true })) });

test("a link works once and links one wallet per chat; /stop deletes it all", async () => {
  const a = await store.pending(W, "es"), s = await store.open(a, "77");
  assert.equal(s.wallet, W); assert.equal((await store.open(a, "77")).id, s.id); assert.equal(await store.open(a, "88"), null);
  await store.open(await store.pending(V, "en"), "77");
  assert.deepEqual((await store.all()).map((x) => x.wallet), [V]);
  await store.close("77");
  assert.equal(await store.count(), 0); assert.equal((await store.memory()).size, 0);
  assert.match(await telegram.link("abc"), /^https:\/\/t\.me\/SomeBot\?start=abc$/);
});

test("a pass: tells what is new in the person's language, once; a message that failed is tried again; a blocked chat ends", async () => {
  await store.open(await store.pending(W, "es"), "77");
  said.length = 0;
  const run = () => runAlerts({ store, channel: telegram, check: checked(() => [perp(8)]), apartMs: 0 });
  telegramSays = { ok: false, error_code: 500 };
  assert.equal((await run()).failed, 1);
  telegramSays = { ok: true, result: {} };
  assert.equal((await run()).sent, 1);
  assert.equal((await run()).sent, 0);
  assert.match(said.at(-1).text, /^Miokuri: algo que mirar en CsVd…DaED\n\n• SOL \(Phoenix\): El precio está a 8% de su precio de liquidación\n\nhttps:\/\/www\.miokuri\.xyz\/es\/positions\?wallet=/);
  telegramSays = { ok: false, error_code: 403, description: "Forbidden: bot was blocked by the user" };
  assert.equal((await runAlerts({ store, channel: telegram, check: checked(() => [perp(1)]), apartMs: 0 })).ended, 1);
  assert.equal(await store.count(), 0);
  telegramSays = { ok: true, result: {} };
});

test("someone who leaves while their wallet is being read is not brought back", async () => {
  await store.open(await store.pending(W, "en"), "77");
  await runAlerts({ store, channel: telegram, apartMs: 0, check: async (...a) => { await store.close("77"); return checked(() => [])(...a); } });
  assert.equal(await store.count(), 0);
});

test("only Telegram can call the webhook: the secret it was given, worked out from the token", async () => {
  said.length = 0;
  await setWebhook("https://www.miokuri.xyz/api/telegram/webhook");
  const given = said[0].secret_token, ask = (s) => fromTelegram(new Request("https://x.test", { headers: { "x-telegram-bot-api-secret-token": s } }));
  assert.ok(!given.includes("123") || given.length === 64); assert.equal(ask(given), true); assert.equal(ask("no"), false);
});
