import { msg } from "./i18n";

/**
 * Copy X-ray, the arithmetic: what copying a trade costs right now, as one number, and whether it still fits. Pure
 * functions, no network: the server reads prices and hands them in. Nothing here predicts an outcome; it only adds up
 * costs against a price limit or against the crowd's own price.
 */

/** When the cost of getting in, above the crowd's own price, is more than this, the check says "let go". */
export const XRAY_MAX_COST = 0.03;
/** …or when it is more than this share of the money put in (on cheap shares a few cents are a big slice). */
export const XRAY_MAX_SHARE = 0.03;
/** When the price is this much above what the trader you are copying paid, the check says "too late"… */
export const XRAY_LATE = 0.05;
/** …or this much more per share in relative terms (on a 7¢ share, 2¢ more is 29% more). */
export const XRAY_LATE_SHARE = 0.15;

/** The bar a copy must clear when a receipt doesn't say its own: 5 points, the desk's floor today. */
export const DEFAULT_BAR = 0.05;

/**
 * The copy rule (one place, used by every copy button, Copy X-ray and the Autopilot): a copier may pay at most the fair
 * price minus the bar, fee included. The fair price is the crowd's chance for that side, or the lower of the crowd's and
 * the perp's on a price question. So a copy goes through only while it still beats its costs by the same margin
 * Miokuri asked of itself, at the price the copier actually pays.
 */
export const copyLimit = (fair: number, bar: number | null) => fair - (bar ?? DEFAULT_BAR);

export type CopyNowVerdict = "worth" | "late" | "gap-gone" | "no-reference" | "still-no" | "clears-now" | "closed";

/**
 * A Miokuri receipt, re-priced now on its own market. `allIn` is what one share costs a copier today, the copy fee
 * included (the same rule the browser enforces before it signs).
 */
export function judgeCopyNow(a: {
  kind: "buy" | "no"; stake: number; sharesOut: number; spot: number; crowd: number | null; limit: number | null; bar: number | null; closed?: boolean;
}): { verdict: CopyNowVerdict; allIn: number; cost: number; edge: number | null } {
  const allIn = a.sharesOut > 0 ? a.stake / a.sharesOut : 1;
  const cost = Math.max(0, allIn - a.spot);
  const edge = a.crowd == null ? null : a.crowd - allIn;
  if (a.closed) return { verdict: "closed", allIn, cost, edge };
  // The copy rule: what is left under the fair price, at the price the copier pays (fee included), must clear the bar.
  // Without a fair price there is nothing to check the copy against: fail closed, no button.
  if (a.kind === "buy") return { verdict: a.crowd == null ? "no-reference" : allIn <= copyLimit(a.crowd, a.bar) + 1e-9 ? "worth" : "gap-gone", allIn, cost, edge };
  // A "no" is re-checked against the same bar it had to clear, after today's costs. Only the desk buys; this informs.
  return { verdict: edge != null && a.bar != null && edge >= a.bar ? "clears-now" : "still-no", allIn, cost, edge };
}

export interface BookLevel { price: number; size: number }

/**
 * Buy `usdc` worth of one outcome on an order book, cheapest asks first, and add the taker fee on top:
 * fee = shares × rate × (p × (1 − p))^exponent per fill (Polymarket's published formula with exponent 1).
 * Returns what was filled; `filledUsdc` below `usdc` means the book ran out.
 */
export function fillBook(asks: BookLevel[], usdc: number, fee: { rate: number; exponent: number } | null) {
  const levels = asks.filter((l) => l.price > 0 && l.price < 1 && l.size > 0).sort((x, y) => x.price - y.price);
  let left = usdc, shares = 0, feeUsdc = 0;
  for (const l of levels) {
    if (left <= 1e-9) break;
    const take = Math.min(l.size, left / l.price);
    shares += take; left -= take * l.price;
    if (fee && fee.rate > 0) feeUsdc += take * fee.rate * Math.pow(l.price * (1 - l.price), fee.exponent || 1);
  }
  const filledUsdc = usdc - left;
  return { shares, filledUsdc, feeUsdc, best: levels[0]?.price ?? null, avg: shares > 0 ? (filledUsdc + feeUsdc) / shares : null };
}

export type LinkVerdict = "low-cost" | "let-go" | "too-late" | "no-book";

/**
 * A pasted market, priced for a copier: the crowd's price is the mid, and `avg` is what a share costs all in (asks
 * walked, fee added). Optional `theirPrice`: what the trader being copied paid.
 */
export function judgeLink(a: { mid: number; avg: number | null; theirPrice?: number | null }): { verdict: LinkVerdict; cost: number | null; share: number | null; late: number | null } {
  if (a.avg == null) return { verdict: "no-book", cost: null, share: null, late: null };
  const cost = a.avg - a.mid;
  // The slice of every dollar that is gone on entry, if the crowd's price is fair: (all-in − crowd) / all-in.
  const share = Math.max(0, cost) / a.avg;
  const late = a.theirPrice != null ? a.avg - a.theirPrice : null;
  const tooLate = late != null && a.theirPrice != null && (late >= XRAY_LATE || late / a.theirPrice >= XRAY_LATE_SHARE);
  const verdict: LinkVerdict = tooLate ? "too-late" : cost > XRAY_MAX_COST || share > XRAY_MAX_SHARE ? "let-go" : "low-cost";
  return { verdict, cost, share, late };
}

/** "polymarket.com/event/<event>/<market>" or ".../market/<slug>" → the slugs, or null when it isn't a Polymarket link. */
export function parsePolymarketLink(text: string): { event?: string; market?: string } | null {
  let u: URL;
  try { u = new URL(text.trim().startsWith("http") ? text.trim() : `https://${text.trim()}`); } catch { return null; }
  if (!/(^|\.)polymarket\.com$/i.test(u.hostname)) return null;
  const parts = u.pathname.split("/").filter(Boolean).map((p) => decodeURIComponent(p));
  const clean = (s?: string) => (s && /^[a-z0-9-]{3,200}$/i.test(s) ? s.toLowerCase() : undefined);
  // A language prefix ("/es/event/…") comes first on translated pages.
  const lead = /^[a-z]{2}(-[a-z]{2})?$/i.test(parts[0] ?? "") ? parts.slice(1) : parts;
  if (lead[0] === "event") { const event = clean(lead[1]), market = clean(lead[2]); return event ? { event, ...(market ? { market } : {}) } : null; }
  if (lead[0] === "market") { const market = clean(lead[1]); return market ? { market } : null; }
  return null;
}

/** The card's headline for a link check: what it says about the cost of copying, never about the outcome. Show `word` with t(). */
export const LINK_WORDS: Record<LinkVerdict, { word: string; seal: boolean; good: boolean }> = {
  "low-cost": { word: msg("Low cost to copy"), seal: false, good: true },
  "let-go": { word: msg("Let go||verdict on a trade someone wants to copy: better not"), seal: true, good: false },
  "too-late": { word: msg("Too late||verdict on a trade someone wants to copy"), seal: true, good: false },
  "no-book": { word: msg("No sellers||verdict on a trade someone wants to copy"), seal: false, good: false },
};
