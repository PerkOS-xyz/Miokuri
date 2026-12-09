import type { MarketAccount } from "@pm-amm/sdk";
import { splitFee } from "./fees";
import { quoteSwap } from "./solana/pm-amm-helpers";
import { judgeCopyNow, type CopyNowVerdict } from "./xray-math";

/**
 * One rule for every copy button (public desk, Simple, Pro, receipt page): the same test Copy X-ray runs on the server
 * and the one `buy()` enforces before signing. A copy is offered only when, at the live pool price and with Miokuri's
 * fee included, it is still inside the desk's limit and still under the fair price (the crowd's chance, or the lower
 * of the crowd's and the perp's on a price question). Pure apart from the pool math; works in the browser.
 */
export interface CopyCheck {
  ok: boolean;
  verdict: CopyNowVerdict | "already" | "failed" | "no-price";
  /** What one share costs a copier now, fee included. */
  allIn: number | null;
  fee: number;
  /** Short reason for a button or a note. */
  text: string;
}

const c1 = (x: number) => `${(x * 100).toFixed(1)}¢`;

export function copyCheck(a: {
  acct: MarketAccount | null | undefined;
  side: "yes" | "no";
  stake: number;
  feeBps: number;
  /** The desk's own limit (the receipt's mandate). */
  limit: number;
  /** The fair price for this side: the crowd's chance (or the lower of crowd and perp). Null when it can't be read. */
  fair: number | null;
  already?: boolean;
  failed?: boolean;
}): CopyCheck {
  const fee = splitFee(a.stake, a.feeBps);
  if (a.failed) return { ok: false, verdict: "failed", allIn: null, fee: fee.fee, text: "That buy didn't go through, so there's nothing to copy." };
  if (a.already) return { ok: false, verdict: "already", allIn: null, fee: fee.fee, text: "You copied this one already." };
  if (!a.acct) return { ok: false, verdict: "no-price", allIn: null, fee: fee.fee, text: "Reading the market…" };
  let out = 0;
  try { out = quoteSwap(a.acct, a.side === "yes" ? "usdcToYes" : "usdcToNo", Math.round(fee.trade * 1e6)).out / 1e6; }
  catch { return { ok: false, verdict: "closed", allIn: null, fee: fee.fee, text: "This market has closed." }; }
  const j = judgeCopyNow({ kind: "buy", stake: a.stake, sharesOut: out, spot: 0, crowd: a.fair, limit: a.limit, bar: null });
  const text = {
    worth: `Still worth copying: ${c1(j.allIn)} a share with the fee, inside the ${c1(a.limit)} limit.`,
    late: `Too late: ${c1(j.allIn)} a share with the fee, past the ${c1(a.limit)} limit Miokuri set.`,
    "gap-gone": `The gap is gone: ${c1(j.allIn)} a share with the fee, but the fair price is now ${a.fair == null ? "lower" : c1(a.fair)}.`,
    "no-reference": "The crowd's price can't be read right now, so there's nothing to check the copy against.",
    "still-no": "", "clears-now": "", closed: "This market has closed.",
  }[j.verdict];
  return { ok: j.verdict === "worth", verdict: j.verdict, allIn: j.allIn, fee: fee.fee, text };
}
