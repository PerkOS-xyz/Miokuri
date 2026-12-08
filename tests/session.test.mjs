import assert from "node:assert/strict";
process.env.SESSION_SECRET = "test-only-secret";
const S = await import("../lib/session.ts");

let n = 0; const t = (name, fn) => { fn(); n++; console.log("ok", name); };
const W = "7y9ULCCHWvS8tx3WL9KvWjrHUY7Kmrnepg2yLxBhhjyc", X = "5KmiKh1d1zM5vydPvEQycX1BGJK6garEoCZXpmjXxpUW";
const req = (cookie) => new Request("http://localhost/api/me", { headers: cookie ? { cookie } : {} });

t("the sign-in message names the site and the wallet, and says it cannot move funds", () => {
  const m = S.signInMessage(W, 1, "abc");
  assert.match(m, /site: miokuri\.xyz/); assert.match(m, new RegExp(`wallet: ${W}`)); assert.match(m, /cannot move funds/);
});
t("a nonce is bound to its wallet and time, and expires", () => {
  const ts = Date.now(), nonce = S.issueNonce(W, ts);
  assert.equal(S.checkNonce(W, ts, nonce), true);
  assert.equal(S.checkNonce(X, ts, nonce), false, "another wallet");
  assert.equal(S.checkNonce(W, ts + 1, nonce), false, "another time");
  assert.equal(S.checkNonce(W, ts, nonce, ts + S.SIGN_IN_MAX_AGE_MS + 1), false, "too old");
});
t("a session cookie says which wallet, and nothing forged or expired passes", () => {
  const tok = S.makeToken(W, Date.now() + 60_000);
  assert.equal(S.sessionWallet(req(`a=1; ${S.SESSION_COOKIE}=${encodeURIComponent(tok)}`)), W);
  assert.equal(S.sessionWallet(req()), null);
  const [w, exp, sig] = tok.split(".");
  assert.equal(S.readToken(`${X}.${exp}.${sig}`), null, "wallet swapped");
  assert.equal(S.readToken(`${w}.${Number(exp) + 999999}.${sig}`), null, "expiry stretched");
  assert.equal(S.readToken(S.makeToken(W, Date.now() - 1)), null, "expired");
});
t("the cookie is HttpOnly and SameSite", () => {
  const c = S.sessionCookie("x");
  assert.match(c, /HttpOnly/); assert.match(c, /SameSite=Lax/); assert.match(c, /Max-Age=604800/);
});
console.log(`${n} session tests passed`);
