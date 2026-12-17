import assert from "node:assert/strict";
import { test } from "node:test";
const { intentOf, polymarketLinkOf, sideOf, amountOf, paidOf, pickMarket } = await import("../lib/aun/parse.ts");
const { composeReply, xLength } = await import("../lib/aun/format.ts");
const { runAun } = await import("../lib/aun/run.ts");
const { memoryStore } = await import("../lib/aun/store.ts");
const { oauthHeader, xFromEnv } = await import("../lib/aun/x.ts");
const { tadashiCheck, xrayLines, MIOKURI_END, TADASHI_END } = await import("../lib/aun/checkers.ts");
const { aunConfig } = await import("../lib/aun/index.ts");

const PM = "https://polymarket.com/event/bitcoin-above-100k-on-december-31/will-bitcoin-be-above-100k";
const mention = (o = {}) => ({ id: "1001", text: "@PerkOS_Aun x-ray", authorId: "u1", authorHandle: "ana", urls: [], parent: null, ...o });

test("Aun answers only to x-ray and check, and reads side, amount and price without guessing", () => {
  assert.equal(intentOf(mention()), "xray");
  assert.equal(intentOf(mention({ text: "@PerkOS_Aun look", urls: [PM] })), "xray");
  assert.equal(intentOf(mention({ text: "@PerkOS_Aun check NVDA $500" })), "check");
  assert.equal(intentOf(mention({ text: "@PerkOS_Aun ¿cuánto me cuesta Tesla con $200?" })), "check");
  assert.equal(intentOf(mention({ text: "@PerkOS_Aun gm" })), null);
  // The link can be in the post it replies to.
  assert.equal(polymarketLinkOf(mention({ parent: { id: "9", text: "aped YES", urls: [PM] } })), PM);
  assert.equal(polymarketLinkOf(mention()), null);
  // Side: capital YES/NO only (the word "no" in a sentence is not a side), mention first, else the parent, else YES.
  assert.equal(sideOf(mention({ text: "@PerkOS_Aun x-ray NO" })), "no");
  assert.equal(sideOf(mention({ text: "@PerkOS_Aun x-ray, no idea", parent: { id: "9", text: "bought NO at 30c", urls: [] } })), "no");
  assert.equal(sideOf(mention({ text: "@PerkOS_Aun x-ray, no idea" })), "yes");
  // Amount: from the mention only; default $100; out of range falls back.
  assert.equal(amountOf(mention({ text: "@PerkOS_Aun x-ray $250" })), 250);
  assert.equal(amountOf(mention({ text: "@PerkOS_Aun x-ray $1.5k" })), 1500);
  assert.equal(amountOf(mention()), 100);
  assert.equal(amountOf(mention({ text: "@PerkOS_Aun x-ray $50000" })), 100);
  // What they paid: "paid 30¢", "at 30c", "@ .3", in the mention or the parent.
  assert.equal(paidOf(mention({ text: "@PerkOS_Aun x-ray they paid 30¢" })), 0.3);
  assert.equal(paidOf(mention({ parent: { id: "9", text: "bought YES at 42c", urls: [] } })), 0.42);
  assert.equal(paidOf(mention({ text: "@PerkOS_Aun x-ray at .35" })), 0.35);
  assert.equal(paidOf(mention()), null);
});

test("an event link is narrowed to one market only when the post names exactly one", () => {
  const choices = [
    { slug: "btc-90k", question: "Will Bitcoin be above $90,000 on December 31?" },
    { slug: "btc-100k", question: "Will Bitcoin be above $100,000 on December 31?" },
    { slug: "btc-110k", question: "Will Bitcoin be above $110,000 on December 31?" },
  ];
  assert.equal(pickMarket(choices, mention({ parent: { id: "9", text: "loading up on BTC 100k YES", urls: [] } })), "btc-100k");
  assert.equal(pickMarket(choices, mention({ text: "@PerkOS_Aun x-ray $100,000 one" })), "btc-100k");
  assert.equal(pickMarket(choices, mention({ parent: { id: "9", text: "bitcoin to the moon", urls: [] } })), null);
  const people = [{ slug: "a", question: "Will Gavin Newsom win the 2028 nomination?" }, { slug: "b", question: "Will Pete Buttigieg win the 2028 nomination?" }];
  assert.equal(pickMarket(people, mention({ parent: { id: "9", text: "Buttigieg YES is cheap", urls: [] } })), "b");
  assert.equal(pickMarket(people, mention({ parent: { id: "9", text: "the 2028 nomination, YES", urls: [] } })), null, "a word every market shares says nothing");
  const fed = [
    { slug: "hold", question: "Will there be no change in Fed interest rates after the January 2027 meeting?" },
    { slug: "up25", question: "Will the Fed increase interest rates by 25 bps after the January 2027 meeting?" },
    { slug: "down25", question: "Will the Fed decrease interest rates by 25 bps after the January 2027 meeting?" },
  ];
  assert.equal(pickMarket(fed, mention({ parent: { id: "9", text: "no change in rates at the January meeting, easy", urls: [] } })), "hold");
  assert.equal(pickMarket(fed, mention({ parent: { id: "9", text: "Fed cuts in January, loading YES", urls: [] } })), null);
});

test("a reply fits X's 280 characters: shorter lines first, the A. dropped next, the link and the ending never cut", () => {
  const url = "https://www.miokuri.xyz/x/abcdef123456?s=xm";
  const short = composeReply({ lines: ["Low cost to copy."], url, disclaimer: MIOKURI_END });
  assert.equal(short, `Low cost to copy. ${url} · ${MIOKURI_END} A.`);
  const long = "x".repeat(260);
  const t = composeReply({ lines: [long, "Too late."], url, disclaimer: TADASHI_END });
  assert.ok(t.startsWith("Too late. ") && t.endsWith(`${TADASHI_END} A.`));
  assert.ok(xLength(t) <= 280);
  // A link is 23 whatever its length; 見 weighs 2.
  assert.equal(xLength(`a ${url}`), 25);
  assert.equal(xLength("見送り"), 6);
  // Nothing fits: link and ending alone.
  assert.equal(composeReply({ lines: [long], url, disclaimer: MIOKURI_END }), `${url} · ${MIOKURI_END}`);
});

test("the X-ray line names the verdict, the all-in price and what they paid", () => {
  const k = { v: 1, at: 0, url: PM, question: "Will Bitcoin be above $100,000?", side: "yes", usdc: 100, theirPrice: 0.3, mid: 0.355, best: 0.36, avg: 0.371, shares: 269.5, filledUsdc: 99, feeUsdc: 1, feeRate: 0.01, verdict: "too-late", cost: 0.016, late: 0.071, share: 0.043, mirror: null, perp: null };
  const lines = xrayLines(k);
  assert.match(lines[0], /Too late\. YES costs 37\.1¢ all in for \$100; they paid 30\.0¢\. Gone on entry 4\.3%\./);
  assert.ok(lines.every((l) => !/devnet/i.test(l)), "no devnet in Miokuri lines: X-ray uses real Polymarket prices");
  assert.deepEqual(xrayLines({ ...k, verdict: "no-book", avg: null }), ["No sellers on YES right now."]);
});

test("Tadashi gets the mention text with the key, the idempotency key, the source and who asked; 409 retries, 422 answers its hint", async () => {
  let sent;
  const ok = tadashiCheck({ base: "https://t.test", key: "k-test", fetcher: async (url, init) => { sent = { url, init }; return new Response(JSON.stringify({ summary: { url: "https://t.test/r/abc", shortLine: "NVDAx is the lowest total for $500.", shortLineAlt: "NVDAx: lowest total." } }), { status: 200 }); } });
  const m = mention({ id: "777", text: "@PerkOS_Aun check NVDA $500" });
  assert.equal(ok.wants(m), true);
  const r = await ok.run(m);
  assert.equal(sent.url, "https://t.test/api/receipts");
  assert.equal(sent.init.headers["x-tadashi-key"], "k-test");
  const body = JSON.parse(sent.init.body);
  assert.deepEqual(body, { text: "check NVDA $500", idempotencyKey: "x:777", source: "aun", requestedBy: { platform: "x", userId: "u1", handle: "ana", postId: "777" } });
  assert.equal(r.url, "https://t.test/r/abc?s=aun");
  assert.deepEqual(r.lines, ["NVDAx is the lowest total for $500.", "NVDAx: lowest total."]);
  assert.equal(r.disclaimer, TADASHI_END);
  const away = tadashiCheck({ base: "https://t.test", fetcher: async () => new Response(JSON.stringify({ summary: { url: "https://elsewhere.test/r/abc", shortLine: "x" } }), { status: 200 }) });
  assert.equal((await away.run({ id: "1", text: "check NVDA $500", author: "a" })).silent, "tadashi link to another site");
  const tagged = tadashiCheck({ base: "https://t.test", fetcher: async () => new Response(JSON.stringify({ summary: { url: "https://t.test/es/r/abc?s=aun", shortLine: "TSLAon es el menor costo total con $200." } }), { status: 200 }) });
  assert.equal((await tagged.run(m)).url, "https://t.test/es/r/abc?s=aun", "the source is not added twice");
  const busy = tadashiCheck({ base: "https://t.test", fetcher: async () => new Response("{}", { status: 409 }) });
  assert.deepEqual(await busy.run(m), { retry: true });
  const unknown = tadashiCheck({ base: "https://t.test", fetcher: async () => new Response(JSON.stringify({ error: "unknown-stock", hint: "I don't know FOO. Try NVDA, TSLA or AAPL." }), { status: 422 }) });
  assert.deepEqual((await unknown.run(m)).lines, ["I don't know FOO. Try NVDA, TSLA or AAPL."]);
  const rate = tadashiCheck({ base: "https://t.test", fetcher: async () => new Response(JSON.stringify({ error: "partner-rate" }), { status: 429 }) });
  assert.deepEqual(await rate.run(m), { retry: true });
  const cap = tadashiCheck({ base: "https://t.test", fetcher: async () => new Response(JSON.stringify({ error: "partner-daily-cap" }), { status: 429 }) });
  assert.ok("silent" in (await cap.run(m)));
  const down = tadashiCheck({ base: "https://t.test", fetcher: async () => new Response("{}", { status: 502 }) });
  assert.ok("silent" in (await down.run(m)));
});

// A fake X and a fake checker: no network.
const source = (mentions) => ({ id: "fake", async fetchSince(since) { const i = since ? mentions.findIndex((m) => m.id === since) + 1 : 0; const rest = mentions.slice(i); return { mentions: rest.slice(0, 10), newestId: rest.at(-1)?.id ?? null }; } });
const poster = () => { const sent = []; return { sent, id: "fake", async reply(to, text) { sent.push({ to, text }); return { id: `r${to}` }; } }; };
const echo = { id: "echo", wants: (m) => /x-ray/.test(m.text), async run(m) { return { product: "miokuri", lines: [`Checked ${m.id}.`], url: `https://www.miokuri.xyz/x/${m.id}?s=xm`, disclaimer: MIOKURI_END }; } };

test("the dry run does everything except post, and answers each mention once", async () => {
  const store = memoryStore(), p = poster();
  const ms = [mention({ id: "1" }), mention({ id: "2", text: "@PerkOS_Aun gm" }), mention({ id: "3", authorId: "bot" }), mention({ id: "4", protectedAuthor: true })];
  const out = await runAun({ source: source(ms), poster: p, checkers: [echo], store, config: { enabled: false, dryRun: true, selfId: "bot" } });
  assert.equal(p.sent.length, 0, "nothing is posted in a dry run");
  assert.deepEqual(out.handled.map((h) => h.outcome), ["dry", "skipped:no command", "skipped:own post", "skipped:protected author"]);
  assert.match(out.handled[0].reply, /^Checked 1\. https:\/\/www\.miokuri\.xyz\/x\/1\?s=xm · Cost check, not a prediction\. NFA\. A\.$/);
  // The same mentions again (cursor reset): already done, nothing new.
  await store.set("aun:since", "");
  const again = await runAun({ source: source(ms), poster: p, checkers: [echo], store, config: { enabled: false, dryRun: true } });
  assert.equal(again.handled.length, 0);
  assert.equal((await store.readLog("aun:log", 10)).length, 4);
});

test("live posting needs AUN_ENABLED on and the dry run off; off by default; no X keys means nothing runs", async () => {
  assert.deepEqual(aunConfig({}).mode, "dry");
  assert.equal(aunConfig({ AUN_ENABLED: "on" }).mode, "dry");
  assert.equal(aunConfig({ AUN_ENABLED: "on", AUN_DRY_RUN: "off" }).mode, "live");
  assert.equal(aunConfig({ AUN_DRY_RUN: "off" }).mode, "off");
  assert.equal(xFromEnv({ AUN_X_API_KEY: "a" }), null);
  const none = await runAun({ source: null, poster: null, checkers: [echo], store: memoryStore(), config: { enabled: true, dryRun: false } });
  assert.equal(none.ran, false);
  const store = memoryStore(), p = poster();
  const off = await runAun({ source: source([mention()]), poster: p, checkers: [echo], store, config: { enabled: false, dryRun: false } });
  assert.equal(off.ran, false);
  const live = await runAun({ source: source([mention({ id: "5" })]), poster: p, checkers: [echo], store, config: { enabled: true, dryRun: false } });
  assert.equal(p.sent.length, 1);
  assert.equal(p.sent[0].to, "5");
  assert.equal(live.handled[0].outcome, "replied");
});

test("caps: 5 a person a day and 100 a day, charged only for replies; one run at a time", async () => {
  const store = memoryStore();
  const ms = Array.from({ length: 7 }, (_, i) => mention({ id: String(100 + i) }));
  const out = await runAun({ source: source(ms), poster: null, checkers: [echo], store, config: { enabled: false, dryRun: true } });
  assert.deepEqual(out.handled.map((h) => h.outcome), ["dry", "dry", "dry", "dry", "dry", "skipped:per-user cap", "skipped:per-user cap"]);
  const store2 = memoryStore();
  const many = Array.from({ length: 4 }, (_, i) => mention({ id: String(200 + i), authorId: `u${i}` }));
  const capped = await runAun({ source: source(many), poster: null, checkers: [echo], store: store2, config: { enabled: false, dryRun: true, perDay: 2 } });
  assert.deepEqual(capped.handled.map((h) => h.outcome), ["dry", "dry", "skipped:daily cap", "skipped:daily cap"]);
  const store3 = memoryStore();
  await store3.setNx("aun:lock", "someone", 60);
  const locked = await runAun({ source: source(ms), poster: null, checkers: [echo], store: store3, config: { enabled: false, dryRun: true } });
  assert.equal(locked.ran, false);
});

test("a product that is still working (409) leaves the mention for the next run", async () => {
  const store = memoryStore();
  let calls = 0;
  const slow = { id: "slow", wants: () => true, async run() { calls++; return calls === 1 ? { retry: true } : { product: "tadashi", lines: ["Done."], url: "https://t.test/r/1", disclaimer: TADASHI_END }; } };
  const ms = [mention({ id: "300", text: "@PerkOS_Aun check NVDA" })];
  const first = await runAun({ source: source(ms), poster: null, checkers: [slow], store, config: { enabled: false, dryRun: true } });
  assert.equal(first.handled.length, 0);
  const second = await runAun({ source: source(ms), poster: null, checkers: [slow], store, config: { enabled: false, dryRun: true } });
  assert.equal(second.handled[0].outcome, "dry");
});

test("X requests are signed with OAuth 1.0a (the documented example signature)", () => {
  const k = { apiKey: "xvz1evFS4wEEPTGEFPHBog", apiSecret: "kAcSOqF21Fu85e7zjz7ZN2U4ZRhfV3WpwPAoE3Z7kBw", token: "370773112-GmHxMAgYyLbNEtIKZeRNFsMKPR9EyMZeS9weJAEb", tokenSecret: "LswwdoUaIvS8ltyTt5jkRh4J50vUPVVHtR2YPi5kE" };
  const h = oauthHeader(k, "POST", "https://api.twitter.com/1.1/statuses/update.json?include_entities=true", "kYjzVBB8Y0ZFabxSWbWovY3uYSQ2pTgmZeNu2VS4cg", 1318622958, { status: "Hello Ladies + Gentlemen, a signed OAuth request!" });
  assert.match(h, /oauth_signature="hCtSmYh%2BiHYCEqBWrE7C7hYmtUk%3D"/);
  assert.match(h, /^OAuth oauth_consumer_key="xvz1evFS4wEEPTGEFPHBog"/);
});

test("the log token opens Aun's log only: valid, wrong, missing, and closed when not configured", async () => {
  const { aunLogAuthorized, bearerMatches } = await import("../lib/aun/auth.ts");
  const req = (h) => new Request("https://www.miokuri.xyz/api/aun", { headers: h ? { authorization: h } : {} });
  const env = { AUN_LOG_TOKEN: "log-test-token" };
  assert.equal(aunLogAuthorized(req("Bearer log-test-token"), env), true);
  assert.equal(aunLogAuthorized(req("Bearer log-test-tokeX"), env), false);
  assert.equal(aunLogAuthorized(req("Bearer log-test-token-longer"), env), false);
  assert.equal(aunLogAuthorized(req("log-test-token"), env), false);
  assert.equal(aunLogAuthorized(req(null), env), false);
  assert.equal(aunLogAuthorized(req("Bearer "), { AUN_LOG_TOKEN: "" }), false);
  assert.equal(aunLogAuthorized(req("Bearer undefined"), {}), false);
  assert.equal(bearerMatches("Bearer ", ""), false);
});
