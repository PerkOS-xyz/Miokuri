import type { MarketAccount } from "@pm-amm/sdk";
import { signedPoints } from "./explain";
import { splitFee } from "./fees";
import { EN, type T } from "./i18n";
import { quoteSwap } from "./solana/pm-amm-helpers";
import { DEFAULT_BAR, copyLimit, judgeCopyNow, type CopyNowVerdict } from "./xray-math";

/**
 * One rule for every copy button (public desk, Simple, Pro, receipt page): the same test Copy X-ray runs on the server
 * and the Autopilot runs. A copy is offered only when, at the live pool price and with Miokuri's fee included, what is
 * left under the fair price (the crowd's chance, or the lower of the crowd's and the perp's on a price question)
 * still clears the bar Miokuri asked of itself. `limit` is the most a share may cost (fair − bar): the wallet is told
 * to buy nothing above it. Pure apart from the pool math; works in the browser.
 */
export interface CopyCheck {
  ok: boolean;
  verdict: CopyNowVerdict | "already" | "failed" | "no-price";
  /** What one share costs a copier now, fee included. */
  allIn: number | null;
  /** The most a share may cost for the copy to still clear the bar (fair − bar), or null without a fair price. */
  limit: number | null;
  fee: number;
  /** Short reason for a button or a note. */
  text: string;
}

const c1 = (x: number) => `${(x * 100).toFixed(1)}¢`;
export { signedPoints };

export function copyCheck(a: {
  acct: MarketAccount | null | undefined;
  side: "yes" | "no";
  stake: number;
  feeBps: number;
  /** The bar the decision had to clear (null: the default 5 points). */
  bar: number | null;
  /** The fair price for this side: the crowd's chance (or the lower of crowd and perp). Null when it can't be read. */
  fair: number | null;
  already?: boolean;
  failed?: boolean;
}, t: T = EN): CopyCheck {
  const fee = splitFee(a.stake, a.feeBps);
  const limit = a.fair == null ? null : copyLimit(a.fair, a.bar);
  const bar = a.bar ?? DEFAULT_BAR;
  if (a.failed) return { ok: false, verdict: "failed", allIn: null, limit, fee: fee.fee, text: t("That buy didn't go through, so there's nothing to copy.") };
  if (a.already) return { ok: false, verdict: "already", allIn: null, limit, fee: fee.fee, text: t("You copied this one already.") };
  if (!a.acct) return { ok: false, verdict: "no-price", allIn: null, limit, fee: fee.fee, text: t("Reading the market…") };
  let out = 0;
  try { out = quoteSwap(a.acct, a.side === "yes" ? "usdcToYes" : "usdcToNo", Math.round(fee.trade * 1e6)).out / 1e6; }
  catch { return { ok: false, verdict: "closed", allIn: null, limit, fee: fee.fee, text: t("This market has closed.") }; }
  const j = judgeCopyNow({ kind: "buy", stake: a.stake, sharesOut: out, spot: 0, crowd: a.fair, limit: null, bar: a.bar });
  const v = { price: c1(j.allIn), left: a.fair == null ? "" : signedPoints(a.fair - j.allIn, t), fair: a.fair == null ? "" : c1(a.fair), bar: (bar * 100).toFixed(1) };
  const text = {
    worth: t("Still worth copying: {price} a share with the fee leaves {left} under the fair price {fair}, above the {bar}-point bar.", v),
    late: "",
    "gap-gone": t("Not worth copying now: {price} a share with the fee leaves {left} under the fair price {fair}, under the {bar}-point bar.", v),
    "no-reference": t("The crowd's price can't be read right now, so there's nothing to check the copy against."),
    "still-no": "", "clears-now": "", closed: t("This market has closed."),
  }[j.verdict];
  return { ok: j.verdict === "worth", verdict: j.verdict, allIn: j.allIn, limit, fee: fee.fee, text };
}

/** The fair price for one side of a market as the desk serves it: the crowd's chance, or the lower of the crowd's and the perp's. */
export function fairFor(mk: { pSource?: number | null; perp?: { perpYes: number } | null } | null | undefined, side: "yes" | "no"): number | null {
  if (!mk || mk.pSource == null) return null;
  const crowd = side === "yes" ? mk.pSource : 1 - mk.pSource;
  const perp = mk.perp ? (side === "yes" ? mk.perp.perpYes : 1 - mk.perp.perpYes) : null;
  return perp == null ? crowd : Math.min(crowd, perp);
}
