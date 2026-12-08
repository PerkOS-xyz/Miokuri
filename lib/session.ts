import { createHash, createHmac, randomBytes, timingSafeEqual } from "node:crypto";

/**
 * Sign in with a Solana wallet: one message the wallet signs (it cannot move funds or change settings), then a
 * signed, HttpOnly cookie that says "this browser is that wallet" for a week. The desk uses it to show a wallet's
 * private data (its limits, autopilot log, unpublished strategies, paid picks it subscribed to) only to that wallet,
 * and to let only that wallet ask its autopilot to "check now".
 *
 * Stateless: the cookie and the sign-in nonce are HMACs with a server key, so any instance can check them. The key
 * comes from SESSION_SECRET, or is derived one-way from CRON_SECRET / ADMIN_TOKEN when that is not set. With no
 * secret at all, sessions work only on a developer's own machine (a key that lives as long as the process); on a
 * deployed host they are off and private data is never returned.
 */
export const SESSION_COOKIE = "mk_session";
export const SESSION_TTL_MS = 7 * 86_400_000;
/** A sign-in message is only accepted this soon after it was issued. */
export const SIGN_IN_MAX_AGE_MS = 5 * 60_000;
const SITE = "miokuri.xyz";

const g = globalThis as unknown as { __devSessionKey?: Buffer };
const deployed = () => process.env.NODE_ENV === "production" || !!(process.env.VERCEL || process.env.AWS_LAMBDA_FUNCTION_NAME || process.env.NETLIFY || process.env.K_SERVICE);

function key(): Buffer | null {
  const secret = process.env.SESSION_SECRET || process.env.CRON_SECRET || process.env.ADMIN_TOKEN || "";
  if (secret) return createHash("sha256").update(`miokuri-session-v1:${secret}`).digest();
  if (deployed()) return null;
  return (g.__devSessionKey ??= randomBytes(32));
}
export const sessionsOn = () => key() !== null;

const mac = (k: Buffer, s: string) => createHmac("sha256", k).update(s).digest("base64url");
const same = (a: string, b: string) => { const x = Buffer.from(a), y = Buffer.from(b); return x.length === y.length && timingSafeEqual(x, y); };

/** The exact text the wallet signs to sign in. */
export function signInMessage(wallet: string, ts: number, nonce: string): string {
  return `Miokuri: sign in\nsite: ${SITE}\nwallet: ${wallet}\nissued: ${ts}\nnonce: ${nonce}\nThis only proves you own this wallet. It cannot move funds or change any setting.`;
}

/** A nonce bound to the wallet and the time, so a signature for one wallet or moment can't be reused for another. */
export function issueNonce(wallet: string, ts: number): string | null {
  const k = key(); return k ? mac(k, `nonce:${wallet}:${ts}`).slice(0, 24) : null;
}
export function checkNonce(wallet: string, ts: number, nonce: string, now = Date.now()): boolean {
  const want = issueNonce(wallet, ts);
  return !!want && same(want, nonce) && ts <= now + 30_000 && now - ts <= SIGN_IN_MAX_AGE_MS;
}

/** "wallet.expires.mac" */
export function makeToken(wallet: string, expires: number): string | null {
  const k = key(); if (!k) return null;
  const body = `${wallet}.${expires}`;
  return `${body}.${mac(k, `session:${body}`)}`;
}
export function readToken(token: string | undefined | null, now = Date.now()): string | null {
  const k = key(); if (!k || !token) return null;
  const parts = token.split(".");
  if (parts.length !== 3) return null;
  const [wallet, exp, sig] = parts;
  if (!same(mac(k, `session:${wallet}.${exp}`), sig)) return null;
  if (!(Number(exp) > now)) return null;
  return wallet;
}

/** The wallet this request is signed in as, or null. */
export function sessionWallet(req: Request): string | null {
  const raw = req.headers.get("cookie") ?? "";
  const m = raw.split(/;\s*/).find((c) => c.startsWith(`${SESSION_COOKIE}=`));
  return readToken(m ? decodeURIComponent(m.slice(SESSION_COOKIE.length + 1)) : null);
}

export function sessionCookie(token: string, maxAgeMs = SESSION_TTL_MS): string {
  return `${SESSION_COOKIE}=${encodeURIComponent(token)}; Path=/; Max-Age=${Math.floor(maxAgeMs / 1000)}; HttpOnly; SameSite=Lax${deployed() ? "; Secure" : ""}`;
}
export const clearSessionCookie = () => `${SESSION_COOKIE}=; Path=/; Max-Age=0; HttpOnly; SameSite=Lax${deployed() ? "; Secure" : ""}`;
