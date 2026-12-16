import assert from "node:assert/strict";
const { createDoor, secondsToTomorrow, visitorKind } = await import("../lib/access/door.ts");
const { fromOwnPages, newPass, readPass } = await import("../lib/access/pass.ts");

let n = 0; const t = async (name, fn) => { await fn(); n++; console.log("ok", name); };
const CHROME = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/128.0.0.0 Safari/537.36";
const make = (over = {}) => {
  const counts = new Map(), at = { now: new Date("2026-12-16T12:00:00Z") };
  const door = createDoor({ count: async (k) => { counts.set(k, (counts.get(k) ?? 0) + 1); return counts.get(k); }, hash: String, limits: () => ({ program: 2, person: 3, address: 5, search: 4 }), now: () => at.now, ...over });
  const ask = async (v = {}) => { const w = []; const r = await door.ask({ address: "1.1.1.1", userAgent: CHROME, ...v }, (p) => w.push(p)); await Promise.all(w); return r.over; };
  return { at, ask };
};

await t("tells search engines from other programs, and both from browsers", () => {
  assert.equal(visitorKind("Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)"), "search");
  assert.equal(visitorKind("curl/8.7.1"), "program");
  assert.equal(visitorKind(null), "program");
  assert.equal(visitorKind(CHROME), "person");
});
await t("stops a program after its pages, and starts again the next day", async () => {
  const { ask, at } = make();
  assert.deepEqual([await ask({ userAgent: "node" }), await ask({ userAgent: "node" }), await ask({ userAgent: "node" })], [false, false, true]);
  at.now = new Date("2026-12-17T00:00:01Z");
  assert.equal(await ask({ userAgent: "node" }), false);
  assert.equal(secondsToTomorrow(new Date("2026-12-16T23:59:00Z")), 60);
});
await t("gives a person their pages, then more with a pass", async () => {
  const { ask } = make();
  for (let i = 0; i < 4; i++) assert.equal(await ask(), false);
  assert.deepEqual([await ask(), await ask({ pass: "p" })], [true, false]);
});
await t("counts the links a page gets ready apart from the pages a person reads", async () => {
  const { ask } = make();
  for (let i = 0; i < 25; i++) assert.equal(await ask({ byThePage: true }), false);
  assert.equal(await ask(), false);
  await ask({ byThePage: true });
  assert.equal(await ask({ byThePage: true }), true);
  assert.equal(await ask(), false);
});
await t("stops a program that changes its name on every page, by its connection", async () => {
  const { ask } = make(); const out = [];
  for (let i = 0; i < 7; i++) out.push(await ask({ userAgent: `${CHROME} v${i}` }));
  assert.equal(out.at(-1), true);
});
await t("serves the page when the count can't be kept", async () => {
  const { ask } = make({ count: async () => { throw new Error("store 503"); } });
  for (let i = 0; i < 9; i++) assert.equal(await ask({ userAgent: "node" }), false);
});
await t("a pass is good for a day, only if the server signed it", () => {
  const now = Date.parse("2026-12-16T12:00:00Z"), p = newPass("s", now);
  assert.equal(readPass("s", p, now), p.split(".")[0]);
  assert.equal(readPass("s", p, now + 86_401_000), null);
  assert.equal(readPass("other", p, now), null);
  assert.equal(readPass("s", "a.b.c", now), null);
});
await t("only the site's own button can ask for a pass", () => {
  const own = (h) => fromOwnPages(new Headers({ host: "www.miokuri.xyz", ...h }));
  assert.equal(own({ "sec-fetch-site": "same-origin" }), true);
  assert.equal(own({ referer: "https://www.miokuri.xyz/x" }), true);
  for (const h of [{}, { "sec-fetch-site": "none" }, { "sec-fetch-site": "cross-site" }, { referer: "https://evil.example/" }]) assert.equal(own(h), false);
});
console.log(`${n} ok`);
