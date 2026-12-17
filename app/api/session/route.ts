import { msg } from "@/lib/i18n";
import { allowShared, firstTime, tooMany } from "@/lib/rate";
import { venue } from "@/lib/wiring";
import {
  SESSION_TTL_MS, SIGN_IN_MAX_AGE_MS, checkNonce, clearSessionCookie, issueNonce, makeToken, sessionCookie, sessionWallet, sessionsOn, signInMessage,
} from "@/lib/session";

/**
 * Sign in with the wallet.
 *  GET  ?wallet=…   → the message to sign (with a fresh nonce), and who this browser is signed in as now.
 *  POST {wallet, ts, nonce, signature} → checks the signature and sets a week-long HttpOnly session cookie.
 *  DELETE           → signs out.
 * The signed message cannot move funds or change settings; it only proves the wallet.
 */
const json = (body: unknown, init: ResponseInit = {}) => Response.json(body, { ...init, headers: { "cache-control": "private, no-store", ...(init.headers ?? {}) } });

export async function GET(req: Request) {
  const raw = new URL(req.url).searchParams.get("wallet") ?? "";
  if (!sessionsOn()) return json({ on: false, wallet: null });
  let wallet = "";
  try { wallet = venue().normalizeAddress(raw); } catch { return json({ on: true, wallet: sessionWallet(req) }); }
  const ts = Date.now();
  const nonce = issueNonce(wallet, ts)!;
  return json({ on: true, wallet: sessionWallet(req), ts, nonce, message: signInMessage(wallet, ts, nonce) });
}

export async function POST(req: Request) {
  if (!(await allowShared(req, "session", 20))) return tooMany();
  const b = (await req.json().catch(() => ({}))) as { wallet?: string; ts?: number; nonce?: string; signature?: string };
  if (!sessionsOn()) return json({ error: msg("sign-in isn't configured on this deployment") }, { status: 503 });
  const v = venue();
  if (!v.verifySignedMessage) return json({ error: msg("this venue cannot check wallet signatures") }, { status: 400 });
  let wallet = "";
  try { wallet = v.normalizeAddress(String(b.wallet)); } catch { return json({ error: msg("not a wallet address") }, { status: 400 }); }
  const ts = Number(b.ts), nonce = String(b.nonce ?? "");
  if (!Number.isFinite(ts) || !checkNonce(wallet, ts, nonce)) return json({ error: msg("that sign-in request expired: try again") }, { status: 400 });
  if (typeof b.signature !== "string" || !v.verifySignedMessage(wallet, signInMessage(wallet, ts, nonce), b.signature)) {
    return json({ error: msg("the signature does not match this wallet") }, { status: 401 });
  }
  // One sign-in per message: whoever gets hold of the signature afterwards can't use it again.
  if (!(await firstTime(`signin:${nonce}`, 2 * SIGN_IN_MAX_AGE_MS))) return json({ error: msg("that sign-in request expired: try again") }, { status: 400 });
  const token = makeToken(wallet, Date.now() + SESSION_TTL_MS)!;
  return json({ ok: true, wallet }, { headers: { "set-cookie": sessionCookie(token) } });
}

export async function DELETE() {
  return json({ ok: true }, { headers: { "set-cookie": clearSessionCookie() } });
}
