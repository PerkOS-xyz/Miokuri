import { exitFn } from "./exit";
import { findReceipt, hydrate, load } from "./store";
import { anchor, venue } from "./wiring";

/**
 * One decision, ready to share: what the market asked, what Miokuri decided and the math behind it, how it looks at
 * today's price (good or bad, both shown), and how to check it on Solana. Read from the desk's own receipt.
 */
const tok = (side: "yes" | "no", pYes: number) => (side === "yes" ? pYes : 1 - pYes);
/** The headline word on the card and page: what Miokuri did, never the side it took. */
export const WORD = { Bought: "Copied", Practice: "Practice copy", "Said no": "Let go", Failed: "Didn't go through" } as const;
const GATE: Record<string, string> = { freshness: "the signal was too old", edge: "what was left after costs was under the desk's bar", sizing: "there was too little room to size it", exposure: "the desk's limits were full", mandate: "the source isn't trusted for real money" };

export async function receiptPage(id: string) {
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
  const c0 = (x: number) => `${Math.abs(Math.round(x * 100))}¢`;
  const result = !judged ? null
    : verdict === "Said no"
      ? (Math.abs(perShare!) < 0.005 ? { good: true, text: "Since then, the crowd's price for that side has barely moved" }
        : perShare! < 0 ? { good: true, text: `Since then, the crowd moved ${c0(perShare!)} away from that side: the no looks right so far` }
        : { good: false, text: `Since then, the crowd moved ${c0(perShare!)} toward that side: the no looks wrong so far` })
      : { good: perShare! >= 0, text: `${perShare! >= 0 ? "Up" : "Down"} ${c0(perShare!)} a share at what selling would pay now` };

  return {
    id: r.id, ts: r.ts, outcome: r.outcome, verdict, side: r.signal.side,
    question: market?.name ?? "A market Miokuri watched",
    /** "Bought NO" / "Passed on YES": reads right for either side. */
    action: `${verdict === "Said no" ? "Passed on" : verdict === "Failed" ? "Failed to buy" : verdict === "Practice" ? "Practice-bought" : verdict} ${r.signal.side.toUpperCase()}`,
    /** The decision in one word for the card, separate from the side so "NO" never reads as the verdict. */
    word: WORD[verdict],
    /** How the outside signal priced it, in words that fit the kind of signal. */
    sourceLine: r.signal.sourceType === "wallet" ? `A tracked Polymarket wallet paid` : r.signal.sourceType === "x_call" ? `A call on X put ${r.signal.side.toUpperCase()} at` : `Polymarket put ${r.signal.side.toUpperCase()} at`,
    crowd: tok(r.signal.side, r.signal.pSource), quote: r.risk.pAmm != null ? tok(r.signal.side, r.risk.pAmm) : null,
    /** The perp's second opinion at decision time (price questions only), and the fair price Risk used: the lower of the two. */
    perp: r.signal.perp ? { asset: r.signal.perp.asset, venue: r.signal.perp.venue, chance: tok(r.signal.side, r.signal.perp.perpYes) } : null,
    fair: r.signal.perp ? Math.min(tok(r.signal.side, r.signal.pSource), tok(r.signal.side, r.signal.perp.perpYes)) : tok(r.signal.side, r.signal.pSource),
    math: { gap: c.gapGross, cost: c.totalCost, net: c.edgeNet, bar: Number(r.risk.gates.find((g) => g.id === "edge")?.detail.match(/needs ([\d.]+) pts/)?.[1] ?? NaN) / 100 },
    why: r.outcome === "NOT_COPIED" ? (failed ? GATE[failed.id] ?? failed.label : "the trader passed") : null,
    headline: r.headline, then, now: nowFor, result,
    /** The most Miokuri would pay a share, which a copy also respects. */
    limit: r.risk.mandate?.maxAvgPrice ?? null,
    usdc: ex && !ex.error && r.outcome === "COPIED" ? ex.amountInUsdc : null,
    root: r.root, anchorUrl: r.anchor?.tx ? an.url(r.anchor.tx) : null, txUrl: ex?.tx ? v.txUrl(ex.tx) : null,
    /** How many visitor wallets copied this decision with their own signature (each checked on chain when recorded). */
    copiedBy: d.visitorTrades.filter((t) => t.copyOf === r.id).length,
  };
}

/**
 * A decision from before full receipts were kept past the window: only the summary the desk archived for its records
 * (no body, so the hash can't be recomputed here). Null when the id was never seen.
 */
export async function archivedPage(id: string) {
  if (!/^r\d{1,7}-\d{1,9}$/.test(id)) return null;
  await hydrate();
  const d = load();
  const a = d.archive?.find((x) => x.id === id);
  if (!a) return null;
  const market = d.markets.find((m) => m.pda === a.signal.marketPda);
  const word = a.outcome === "COPIED" ? "Copied" : a.outcome === "PAPER" ? "Practice copy" : a.outcome === "NOT_COPIED" ? "Let go" : "Didn't go through";
  return { id, ts: a.ts, word, side: a.signal.side, question: market?.name ?? "A market Miokuri watched", net: a.risk.costs?.edgeNet ?? null };
}

export type ReceiptPage = NonNullable<Awaited<ReturnType<typeof receiptPage>>>;

/** One line for link previews. */
export function receiptSummary(p: ReceiptPage): string {
  const pts = (x: number) => `${(x * 100).toFixed(1)} pts`;
  const m = p.math;
  const math = Number.isFinite(m.bar) ? `gap ${pts(m.gap)} − cost ${pts(m.cost)} = ${pts(m.net)} net, needs ${pts(m.bar)}` : `net edge ${pts(m.net)}`;
  return `${p.action}: ${math}.${p.why ? ` Stopped because ${p.why}.` : ""}${p.result ? ` ${p.result.text}.` : ""} Hashed and anchored on Solana.`;
}
