import { exitFn } from "./exit";
import { sideWord } from "./explain";
import { EN, LOCALE, msg, type T } from "./i18n";
import { findReceipt, hydrate, load } from "./store";
import { anchor, venue } from "./wiring";

/**
 * One decision, ready to share: what the market asked, what Miokuri decided and the math behind it, how it looks at
 * today's price (good or bad, both shown), and how to check it on Solana. Read from the desk's own receipt.
 * The words around it come in the page's language (`t`); the receipt's own recorded text stays as it was hashed.
 */
const tok = (side: "yes" | "no", pYes: number) => (side === "yes" ? pYes : 1 - pYes);
/** The headline word on the card and page: what Miokuri did, never the side it took. Show it with t(). */
const WORD = {
  Bought: msg("Copied||what the desk did with a signal"), Practice: msg("Practice copy||what the desk did with a signal"),
  "Said no": msg("Let go||what the desk did with a signal"), Failed: msg("Didn't go through||what the desk did with a signal"),
} as const;
const ACTION = { Bought: msg("Bought {side}"), Practice: msg("Practice-bought {side}"), "Said no": msg("Passed on {side}"), Failed: msg("Failed to buy {side}") } as const;
const GATE: Record<string, string> = {
  freshness: msg("the signal was too old||completes: Because …"), edge: msg("what was left after costs was under the desk's bar||completes: Because …"),
  sizing: msg("there was too little room to size it||completes: Because …"), exposure: msg("the desk's limits were full||completes: Because …"),
  mandate: msg("the source isn't trusted for real money||completes: Because …"),
};

/** "-1.2 pts": probability points with their sign. */
export const signedPts = (x: number, t: T = EN) => t("{n} pts||percentage points, short", { n: (x * 100).toFixed(1) });

/** "Mon, 15 Dec 2026 14:03 UTC", with the page's own month and day names. */
export function utcStamp(ts: number, t: T = EN): string {
  const d = new Date(ts);
  if (t.lang === "en") return d.toUTCString().replace(/:\d\d GMT/, " UTC");
  return `${d.toLocaleString(LOCALE[t.lang], { weekday: "short", day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit", hourCycle: "h23", timeZone: "UTC" })} UTC`;
}

export async function receiptPage(id: string, t: T = EN) {
  if (!/^r\d{1,7}-\d{1,9}$/.test(id)) return null;
  await hydrate();
  const d = load();
  const r = await findReceipt(id);
  if (!r) return null;
  const v = venue(), an = anchor();
  const market = d.markets.find((m) => m.pda === r.signal.marketPda);
  // Today's price: the last source price the desk recorded for this market.
  const last = [...d.receipts].reverse().find((x) => x.signal.marketPda === r.signal.marketPda && x.signal.sourceType === "market_prob");
  const now = last ? tok(r.signal.side, last.signal.pSource) : null;
  const failed = r.risk.gates.find((g) => !g.pass) ?? null;
  const c = r.risk.costs;
  const ex = r.execution;

  let verdict: "Bought" | "Practice" | "Said no" | "Failed";
  let then: number | null = null;
  if (r.outcome === "COPIED" && ex && !ex.error) { verdict = "Bought"; then = ex.amountInUsdc / Math.max(ex.sharesOut, 1e-9); }
  else if (r.outcome === "PAPER" && ex && !ex.error) { verdict = "Practice"; then = ex.avgPrice; }
  // A no is judged by how the crowd moved since (its price for that side then, and now), never by a what-if gain.
  else if (r.outcome === "NOT_COPIED") { verdict = "Said no"; if (failed?.id === "edge") then = tok(r.signal.side, r.signal.pSource); }
  else verdict = "Failed";
  // A buy is valued at what selling it back into the pool would pay now, like the record (not at the crowd's price).
  let sellNow: number | null = null;
  if ((verdict === "Bought" || verdict === "Practice") && then != null && market) {
    const shares = ex && ex.sharesOut > 0 ? ex.sharesOut : 5 / then;
    const x = (await exitFn(d))(market.pda, r.signal.side, shares);
    sellNow = x == null || shares <= 0 ? null : x / shares;
  }
  const nowFor = verdict === "Said no" ? now : sellNow;
  const perShare = then != null && nowFor != null ? nowFor - then : null;
  const judged = perShare != null && Date.now() - r.ts >= 10 * 60_000;
  const c0 = (x: number) => `${Math.abs(x * 100).toFixed(1)}¢`;
  const result = !judged ? null
    : verdict === "Said no"
      ? (Math.abs(perShare!) < 0.005 ? { good: true, text: t("Since then, the crowd's price for that side has barely moved.") }
        : perShare! < 0 ? { good: true, text: t("Since then, the crowd moved {cents} away from that side: the no looks right so far.", { cents: c0(perShare!) }) }
        : { good: false, text: t("Since then, the crowd moved {cents} toward that side: the no looks wrong so far.", { cents: c0(perShare!) }) })
      : { good: perShare! >= 0, text: perShare! >= 0 ? t("Up {cents} a share at what selling would pay now.", { cents: c0(perShare!) }) : t("Down {cents} a share at what selling would pay now.", { cents: c0(perShare!) }) };
  const side = sideWord(r.signal.side, t);

  return {
    id: r.id, ts: r.ts, outcome: r.outcome, verdict, side: r.signal.side,
    question: market?.name ?? t("A market Miokuri watched"),
    /** "Bought NO" / "Passed on YES": reads right for either side. */
    action: t(ACTION[verdict], { side }),
    /** The decision in one word for the card, separate from the side so "NO" never reads as the verdict. */
    word: t(WORD[verdict]),
    /** How the outside signal priced it, in words that fit the kind of signal. */
    sourceLine: r.signal.sourceType === "wallet" ? t("A tracked Polymarket wallet paid for {side}||a price follows", { side }) : r.signal.sourceType === "x_call" ? t("A call on X put {side} at||a price follows", { side }) : t("Polymarket put {side} at||a price follows", { side }),
    crowd: tok(r.signal.side, r.signal.pSource), quote: r.risk.pAmm != null ? tok(r.signal.side, r.risk.pAmm) : null,
    /** The perp's second opinion at decision time (price questions only), and the fair price Risk used: the lower of the two. */
    perp: r.signal.perp ? { asset: r.signal.perp.asset, venue: r.signal.perp.venue, chance: tok(r.signal.side, r.signal.perp.perpYes) } : null,
    fair: r.signal.perp ? Math.min(tok(r.signal.side, r.signal.pSource), tok(r.signal.side, r.signal.perp.perpYes)) : tok(r.signal.side, r.signal.pSource),
    math: { gap: c.gapGross, cost: c.totalCost, net: c.edgeNet, bar: Number(r.risk.gates.find((g) => g.id === "edge")?.detail.match(/needs ([\d.]+) pts/)?.[1] ?? NaN) / 100 },
    why: r.outcome === "NOT_COPIED" ? (failed ? (GATE[failed.id] ? t(GATE[failed.id]) : failed.label) : t("the trader passed||completes: Because …")) : null,
    headline: r.headline, then, now: nowFor, result,
    /** The most Miokuri would pay a share, which a copy also respects. */
    limit: r.risk.mandate?.maxAvgPrice ?? null,
    usdc: ex && !ex.error && r.outcome === "COPIED" ? ex.amountInUsdc : null,
    root: r.root, anchorUrl: r.anchor?.tx ? an.url(r.anchor.tx) : null, txUrl: ex?.tx ? v.txUrl(ex.tx) : null,
    /** How many visitor wallets copied this decision with their own signature (each checked on chain when recorded). */
    copiedBy: d.visitorTrades.filter((x) => x.copyOf === r.id).length,
  };
}

/**
 * A decision from before full receipts were kept past the window: only the summary the desk archived for its records
 * (no body, so the hash can't be recomputed here). Null when the id was never seen.
 */
export async function archivedPage(id: string, t: T = EN) {
  if (!/^r\d{1,7}-\d{1,9}$/.test(id)) return null;
  await hydrate();
  const d = load();
  const a = d.archive?.find((x) => x.id === id);
  if (!a) return null;
  const market = d.markets.find((m) => m.pda === a.signal.marketPda);
  const word = t(WORD[a.outcome === "COPIED" ? "Bought" : a.outcome === "PAPER" ? "Practice" : a.outcome === "NOT_COPIED" ? "Said no" : "Failed"]);
  return { id, ts: a.ts, word, side: a.signal.side, question: market?.name ?? t("A market Miokuri watched"), net: a.risk.costs?.edgeNet ?? null };
}

export type ReceiptPage = NonNullable<Awaited<ReturnType<typeof receiptPage>>>;

/** One line for link previews. */
export function receiptSummary(p: ReceiptPage, t: T = EN): string {
  const m = p.math;
  return [
    Number.isFinite(m.bar)
      ? t("{action}: gap {gap} − cost {cost} = {net} net, needs {bar}.", { action: p.action, gap: signedPts(m.gap, t), cost: signedPts(m.cost, t), net: signedPts(m.net, t), bar: signedPts(m.bar, t) })
      : t("{action}: net edge {net}.", { action: p.action, net: signedPts(m.net, t) }),
    p.why && t("Stopped because {why}.", { why: p.why }), p.result?.text, t("Hashed and anchored on Solana."),
  ].filter(Boolean).join(" ");
}
