import assert from "node:assert/strict";
const { allow, clientKey } = await import("../lib/rate.ts");
let n = 0; const t = (name, fn) => { fn(); n++; console.log("ok", name); };
const req = (ip) => new Request("http://x/api/me", { headers: { "x-forwarded-for": `${ip}, 10.0.0.1` } });

t("the client is the first address in x-forwarded-for", () => { assert.equal(clientKey(req("1.2.3.4")), "1.2.3.4"); });
t("a client gets `limit` requests per window, then is refused, then recovers", () => {
  const now = 1_000_000;
  for (let i = 0; i < 3; i++) assert.equal(allow(req("5.5.5.5"), "t1", 3, 60_000, now + i), true);
  assert.equal(allow(req("5.5.5.5"), "t1", 3, 60_000, now + 10), false);
  assert.equal(allow(req("6.6.6.6"), "t1", 3, 60_000, now + 10), true, "another client is not affected");
  assert.equal(allow(req("5.5.5.5"), "t2", 3, 60_000, now + 10), true, "another route is not affected");
  assert.equal(allow(req("5.5.5.5"), "t1", 3, 60_000, now + 70_000), true, "the window moves on");
});
console.log(`${n} rate tests passed`);
