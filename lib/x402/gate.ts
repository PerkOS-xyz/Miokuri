import { visitorKey, withinBudget } from "../rate";
import { challenge, payPerCall, terms } from "./pay-per-call";
import { PRICE_USD } from "./price";
import { H_SIGNATURE } from "./protocol";

const day = 86_400_000;
const env = (name: string, otherwise: number) => { const n = Number(process.env[name]); return Number.isFinite(n) && n > 0 ? Math.floor(n) : otherwise; };
/** Calls a day for free from one address (UTC): a program's, and the ones this site's own pages make for a person. */
export const freeCalls = () => ({ program: env("API_FREE_PER_DAY", 20), page: env("API_FREE_PER_DAY_PAGE", 100) });

const json = (body: unknown, status = 200, headers: Record<string, string> = {}) => Response.json(body, { status, headers: { "cache-control": "no-store", "access-control-allow-origin": "*", ...headers } });
export const apiError = (code: string, message: string, status: number, headers?: Record<string, string>) => json({ error: { code, message } }, status, headers);

/**
 * One call to the public API. Nobody is blocked: a few a day are free, and past them the answer is a price (402) that a
 * program pays in USDC with x402 and gets the same data. `answer` returns a Response when there is nothing to charge for.
 */
export async function gate(req: Request, answer: () => Promise<{ body: unknown } | Response>): Promise<Response> {
  try {
    if (req.headers.get(H_SIGNATURE)) {
      const r = await terms();
      return r ? await payPerCall(req, r, answer) : apiError("payment-unavailable", "Paying per call is off right now. Nothing was charged.", 503);
    }
    const page = req.headers.get("sec-fetch-site") === "same-origin", free = freeCalls()[page ? "page" : "program"];
    if (!(await withinBudget(`api:${page ? "page" : "program"}:${visitorKey(req)}`, free, day))) {
      const r = await terms();
      const left = `The ${free} free calls of the day from this address are used. They start again at 00:00 UTC.`;
      return r ? challenge(req, r, `${left} To go on now, pay $${PRICE_USD} in USDC on Solana for this call with x402.`) : apiError("rate-limited", left, 429, { "retry-after": "3600" });
    }
    const out = await answer();
    return out instanceof Response ? out : json(out.body);
  } catch {
    return apiError("unavailable", "The answer could not be worked out right now. Nothing was charged.", 503, { "retry-after": "10" });
  }
}
