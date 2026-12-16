import assert from "node:assert/strict";
import { test } from "node:test";
import { LANGS, dict, keys } from "../scripts/i18n-keys.mjs";
const { EN, alternates, bare, href, makeT } = await import("../lib/i18n/index.ts");

const { found, bad } = keys();
const marks = (s, re) => (s.match(re) ?? []).sort().join(" ");

test("texts for translation carry their values in {braces}", () => assert.deepEqual(bad, []));
for (const lang of LANGS) {
  const d = dict(lang);
  test(`${lang}: every text in the code is translated, and nothing else`, () => {
    assert.deepEqual([...found.keys()].filter((k) => !d[k]?.trim()).slice(0, 10), []);
    assert.deepEqual(Object.keys(d).filter((k) => !found.has(k)).slice(0, 10), []);
  });
  test(`${lang}: values and <tags> survive the translation`, () => {
    for (const [k, v] of Object.entries(d)) {
      assert.equal(marks(v, /\{\w+\}/g), marks(k, /\{\w+\}/g), k);
      assert.equal(marks(v, /<\/?\w+\/?>/g), marks(k, /<\/?\w+\/?>/g), k);
      assert.ok(!v.includes("||"), k);
    }
  });
  test(`${lang}: house wording, a trade is a trade`, () => {
    const no = { es: /\bapuest|\bapostar/i, pt: /\bapost/i, ja: /賭け|ベット|ギャンブル/ }[lang];
    assert.deepEqual(Object.values(d).filter((v) => no.test(v)), []);
  });
}

test("a text without a translation stays in English, with its values and without the translators' note", () => {
  const t = makeT("es", { "{n} left": "quedan {n}" });
  assert.equal(t("{n} left", { n: 3 }), "quedan 3");
  assert.equal(t("Close||market state"), "Close");
  assert.equal(EN.n(1, "{n} wallet", "{n} wallets"), "1 wallet");
  assert.equal(EN.n(0, "{n} wallet", "{n} wallets"), "0 wallets");
  assert.equal(t("toString"), "toString");
});
test("addresses: English has no prefix, the others carry theirs, and query and anchor survive", () => {
  assert.equal(href("en", "/x"), "/x");
  assert.equal(href("es", "/"), "/es");
  assert.equal(href("es", "/r/r1-2?s=xm#top"), "/es/r/r1-2?s=xm#top");
  assert.equal(href("es", "/?view=me"), "/es?view=me");
  assert.equal(href("ja", "/es/x"), "/ja/x");
  assert.equal(href("en", "/es"), "/");
  assert.equal(href("es", "https://x.com/a"), "https://x.com/a");
  assert.equal(bare("/pt/x"), "/x");
  assert.equal(bare("/pto"), "/pto");
  assert.equal(alternates("es", "/x").languages["x-default"], "/x");
});
