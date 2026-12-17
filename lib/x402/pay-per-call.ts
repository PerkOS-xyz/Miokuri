// Paying for one API call with x402, without a key or an account (the same code as in Tadashi): a program asks, gets a 402 that says what it costs,
// sends the same request with a signed USDC payment, and gets the answer. Past the day's free calls, nobody is blocked: the next one has a price.
//
// The order is the protocol's: check the payment, work out the answer, put the payment on Solana, and only then hand the
// answer over. Nothing is charged for an answer Miokuri couldn't give, and nothing is delivered before it is paid.
import { withinBudget, withinSpend, visitorKey } from "../rate";
import { redisFromEnv } from "../stores/redis";
import { catalogEntry, SERVICE } from "./catalog";
import { httpFacilitator, type Facilitator } from "./facilitator";
import { PRICE_USD, treasuryWallet, USDC_MAINNET } from "./price";
import { encode, H_REQUIRED, H_RESPONSE, H_SIGNATURE, messageHash, parsePayment, sameTerms, SOLANA_DEVNET, SOLANA_MAINNET, type PaymentRequired, type Requirements, type Settlement } from "./protocol";

const redis = () => { const r = redisFromEnv(); if (!r) throw new Error("paying per call needs a Redis store"); return r; };
/** What payments need to remember: each one is used once. */
const kv = {
  get: (k: string) => redis().cmd<string>(["GET", k]),
  set: (k: string, v: string, seconds: number) => redis().cmd(["SET", k, v, "EX", seconds]),
  setNx: async (k: string, v: string, seconds: number) => (await redis().cmd<string>(["SET", k, v, "NX", "EX", seconds])) === "OK",
  setNxForever: async (k: string, v: string) => (await redis().cmd<string>(["SET", k, v, "NX"])) === "OK",
  del: (k: string) => redis().cmd(["DEL", k]),
  push: (k: string, v: string) => redis().cmd(["LPUSH", k, v]),
};

export const X402_PAYMENTS = "miokuri:x402:payments";
const ORIGIN = "https://www.miokuri.xyz";

/** Mainnet and USDC, always, on the deployed site. Another network only to test it on a developer's machine. */
function rail() {
  const test = process.env.X402_NETWORK === "solana-devnet" && !process.env.VERCEL;
  return test ? { network: SOLANA_DEVNET, asset: process.env.X402_ASSET || "4zMMC9srt5Ri5X14GAgXhaHii3GnPAEERYPJgZJDncDU" } : { network: SOLANA_MAINNET, asset: USDC_MAINNET };
}

const g = globalThis as unknown as { __x402Terms?: { at: number; terms: Requirements | null } };

/** The facilitator's account, remembered for a day: if it stops answering for a moment, the price is still shown. */
async function feePayer_(network: string, facilitator: Facilitator): Promise<string | null> {
  const key = `miokuri:x402:feepayer:${network}`, now = await facilitator.feePayer(network).catch(() => null);
  if (now) { await kv.set(key, now, 86_400).catch(() => {}); return now; }
  return kv.get(key).catch(() => null);
}

/** What one call costs and where it is paid. Null when paying per call is off: no treasury, switched off, or no facilitator. */
export async function terms(facilitator: Facilitator = httpFacilitator): Promise<Requirements | null> {
  if (process.env.X402 === "off") return null;
  const hit = g.__x402Terms;
  if (hit && Date.now() - hit.at < 60_000) return hit.terms;
  const payTo = treasuryWallet();
  const { network, asset } = rail();
  const feePayer = payTo ? await feePayer_(network, facilitator) : null;
  const out: Requirements | null = payTo && feePayer ? { scheme: "exact", network, amount: String(Math.round(PRICE_USD * 1e6)), asset, payTo, maxTimeoutSeconds: 60, extra: { feePayer } } : null;
  g.__x402Terms = { at: Date.now(), terms: out };
  return out;
}

const NO_STORE = { "cache-control": "no-store" };

export function paymentRequired(req: Request, r: Requirements, error: string): PaymentRequired {
  const u = new URL(req.url);
  const listed = catalogEntry(u.pathname);
  return {
    x402Version: 2,
    error,
    resource: { url: `${ORIGIN}${u.pathname}${u.search}`, description: listed?.description ?? "Miokuri: open perps and prediction positions on Solana, and what changed in their rules.", mimeType: "application/json", ...SERVICE },
    accepts: [r],
    ...(listed ? { extensions: listed.extensions } : {}),
  };
}

/** The 402: what it costs in the header (the protocol's place for it) and again in the body, for whoever reads it. */
export function challenge(req: Request, r: Requirements, message?: string, extra: Record<string, string> = {}): Response {
  const pr = paymentRequired(req, r, message ?? `Pay $${PRICE_USD} in USDC on Solana for this call with x402, or come back tomorrow: a few calls a day are free.`);
  return Response.json(
    { error: { code: "payment-required", message: pr.error }, x402Version: 2, accepts: pr.accepts },
    { status: 402, headers: { ...NO_STORE, [H_REQUIRED]: encode(pr), ...extra } },
  );
}

interface Kept { state: "working" | "pending" | "settled" | "used"; url: string; body?: unknown; settlement?: Settlement }
const keptKey = (hash: string) => `miokuri:x402:pay:${hash}`;
const ANSWER_SECONDS = 600;
const USED_SECONDS = 30 * 86_400;
const json = (code: string, message: string, status: number, headers: Record<string, string> = {}) => Response.json({ error: { code, message } }, { status, headers: { ...NO_STORE, ...headers } });

/**
 * One paid call. `answer` works out the response body, or returns a Response when there is nothing to charge for (a
 * request that isn't valid, a source that didn't answer).
 */
export async function payPerCall(req: Request, r: Requirements, answer: () => Promise<{ body: unknown } | Response>, facilitator: Facilitator = httpFacilitator): Promise<Response> {
  if (!(await withinBudget(`x402:${visitorKey(req)}`, 120, 60_000))) return json("rate-limited", "Too many paid calls this minute from this address. Nothing was charged.", 429, { "retry-after": "60" });
  const payment = parsePayment(req.headers.get(H_SIGNATURE) ?? "");
  if (!payment) return json("invalid-payment", `The ${H_SIGNATURE} header is not a valid x402 v2 payment for Solana. Nothing was charged.`, 400, { [H_REQUIRED]: encode(paymentRequired(req, r, "invalid_payload")) });
  if (!sameTerms(payment.accepted, r)) return challenge(req, r, "The payment is for other terms than the ones in force. Nothing was charged.");

  const u = new URL(req.url);
  const url = u.pathname + u.search;
  const id = messageHash(payment.payload.transaction)!;
  const key = keptKey(id);
  const keep = (k: Kept, seconds: number) => kv.set(key, JSON.stringify(k), seconds).catch(() => {});

  // The same payment again: the answer it already paid for (a connection that dropped), never a second one.
  if (!(await kv.setNx(key, JSON.stringify({ state: "working", url } satisfies Kept), 120))) {
    const raw = await kv.get(key);
    const was = raw ? (JSON.parse(raw) as Kept) : null;
    if (was && was.url !== url) return challenge(req, r, "That payment was used for another call. Sign a new one.");
    if (was?.state === "settled") return deliver(was.body, was.settlement!);
    if (was?.state === "pending") return settle(was.body, true);
    if (was?.state === "used") return challenge(req, r, "That payment was already used. Sign a new one.");
    return json("in-progress", "This payment is being processed. Ask again in a moment with the same payment.", 409, { "retry-after": "2" });
  }

  let payer: string | undefined;
  try {
    // The facilitator charges per request: made-up payments from many addresses must not add up.
    if (!(await withinSpend("x402-verify", 600, 60_000))) throw new Error("too many payments to check this minute");
    const v = await facilitator.verify(payment, r);
    if (!v.isValid) {
      await kv.del(key);
      return challenge(req, r, `The payment was not accepted: ${v.invalidReason ?? "invalid"}. Nothing was charged.`, { [H_RESPONSE]: encode({ success: false, errorReason: v.invalidReason ?? "invalid_payload", transaction: "", network: r.network, payer: v.payer } satisfies Settlement) });
    }
    payer = v.payer;
  } catch {
    await kv.del(key);
    return json("payment-unavailable", "The payment could not be checked right now. Nothing was charged.", 503, { "retry-after": "10" });
  }

  let out: { body: unknown } | Response;
  try {
    out = await answer();
  } catch (e) {
    await kv.del(key);
    throw e;
  }
  if (out instanceof Response) {
    await kv.del(key);
    return out;
  }
  return settle(out.body, false);

  async function settle(body: unknown, waiting: boolean): Promise<Response> {
    let s: Settlement;
    try {
      s = await facilitator.settle(payment!, r);
    } catch {
      s = { success: false, errorReason: "settlement_pending", transaction: "", network: r.network, payer };
    }
    if (!s.success && s.errorReason === "settlement_pending") {
      // Nobody knows yet whether it went through: the answer waits here for the same payment to come back for it.
      await keep({ state: "pending", url, body }, ANSWER_SECONDS);
      return challenge(req, r, "The payment is still being confirmed on Solana. Send the same request with the same payment in a few seconds: don't sign a new one.", { [H_RESPONSE]: encode(s), "retry-after": "3" });
    }
    if (!s.success || !s.transaction || s.network !== r.network) {
      await keep({ state: "used", url }, USED_SECONDS);
      return challenge(req, r, `The payment did not go through: ${s.errorReason ?? "unexpected_settle_error"}.`, { [H_RESPONSE]: encode({ ...s, success: false }) });
    }
    // One transaction on Solana pays for one thing, whatever it looked like when it arrived.
    // The money already arrived here, so a Redis that doesn't answer must not keep the answer from whoever paid.
    const mark = `miokuri:x402:paid:${s.transaction}`;
    const first = await kv.setNxForever(mark, `x402 ${id}`).catch(() => true);
    // Marked already, by this same payment: fine while its answer waits to be handed over, a repeat if it starts anew.
    if (!first && (!waiting || (await kv.get(mark).catch(() => null)) !== `x402 ${id}`)) {
      await keep({ state: "used", url }, USED_SECONDS);
      return challenge(req, r, "That payment was already used. Sign a new one.");
    }
    if (first) await kv.push(X402_PAYMENTS, JSON.stringify({ at: new Date().toISOString(), signature: s.transaction, payer: s.payer ?? payer ?? null, amount: r.amount, asset: r.asset, network: r.network, path: u.pathname })).catch(() => {});
    await keep({ state: "settled", url, body, settlement: s }, ANSWER_SECONDS);
    return deliver(body, s);
  }
}

const deliver = (body: unknown, s: Settlement) => Response.json(body, { headers: { ...NO_STORE, [H_RESPONSE]: encode(s) } });
