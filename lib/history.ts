import { load } from "./store";
import { sourceById, venue as tradingVenue } from "./wiring";

export interface Point { t: number; p: number }
export interface Mark {
  t: number; p: number;
  kind: "agent" | "visitor" | "refusal" | "paper";
  side: "yes" | "no"; usdc: number;
  receiptId?: string; outcome?: string; headline?: string; pSource?: number; pBefore?: number; tx?: string;
}
export interface History { market: string; source: Point[]; venue: Point[]; marks: Mark[]; warnings: string[] }

const cache = new Map<string, { at: number; v: unknown }>();
async function cached<T>(key: string, ttlMs: number, fn: () => Promise<T>): Promise<T> {
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < ttlMs) return hit.v as T;
  const v = await fn();
  cache.set(key, { at: Date.now(), v });
  return v;
}
const unit = (p: number) => Math.min(1, Math.max(0, p));

/**
 * What the chart needs for one mirror market: the source's price, our venue's price, and one mark per
 * decision. Read-only. The venue series is rebuilt from what the desk already recorded (opening price,
 * the price each receipt saw, the price after each fill) plus the live price.
 */
export async function history(marketPda: string): Promise<History> {
  const d = load();
  const mk = d.markets.find((m) => m.pda === marketPda);
  if (!mk) throw new Error("unknown market");
  const warnings: string[] = [];

  let source: Point[] = [];
  // Read through the adapter this mirror was opened with; without one, say so instead of asking another source.
  try { source = await cached(`src:${mk.pda}`, 60_000, async () => sourceById(mk.sourceId).history(mk.source)); }
  catch (e) { const why = (e as Error).message; warnings.push(why.startsWith("no market-source adapter") ? why.slice(0, 160) : "source price history unavailable"); }

  let live: number | null = null;
  try { const [acct] = await cached(`now:${mk.pda}`, 10_000, () => tradingVenue().readMarkets([mk.pda])); if (acct) live = acct.price; }
  catch { warnings.push("venue price unavailable"); }

  const venue: Point[] = [{ t: mk.createdAt, p: unit(mk.initialPriceBps / 10_000) }];
  const marks: Mark[] = [];
  const receipts = d.receipts.filter((r) => r.signal.marketPda === mk.pda).sort((a, b) => a.ts - b.ts);
  for (const r of receipts) {
    const ex = r.execution;
    const filled = !!ex && ex.mode === "onchain" && !ex.error && !!ex.tx;
    const seen = unit(filled ? ex!.pBefore : r.risk.pAmm);
    venue.push({ t: r.ts, p: seen });
    if (filled) venue.push({ t: r.ts + 1, p: unit(ex!.pAfter) });
    marks.push({
      t: r.ts, p: filled ? unit(ex!.pAfter) : seen,
      kind: r.outcome === "COPIED" ? "agent" : r.outcome === "PAPER" ? "paper" : "refusal",
      side: r.signal.side, usdc: ex && !ex.error ? ex.amountInUsdc : 0,
      receiptId: r.id, outcome: r.outcome, headline: r.headline, pSource: unit(r.signal.pSource), pBefore: seen, tx: ex?.tx,
    });
  }
  if (live != null) venue.push({ t: Date.now(), p: unit(live) });
  venue.sort((a, b) => a.t - b.t);

  // A visitor's fill is on-chain but its price was not recorded: place it on the next price the desk saw.
  for (const v of d.visitorTrades.filter((x) => x.marketPda === mk.pda)) {
    const next = venue.find((pt) => pt.t >= v.ts) ?? venue[venue.length - 1];
    marks.push({ t: v.ts, p: next.p, kind: "visitor", side: v.side === "no" ? "no" : "yes", usdc: v.usdc, tx: v.tx });
  }
  marks.sort((a, b) => a.t - b.t);
  return { market: mk.pda, source, venue, marks, warnings };
}
