import type { Receipt } from "./types";

/**
 * The desk's public track record, from its own receipts, in plain numbers.
 *
 *  - Bought: what each on-chain buy cost (fees included) and what its shares are worth now, marked at the source's
 *    current price (the crowd's fair value) and, for reference, at the venue's own price.
 *  - Let go: for every "no" the edge gate made, what buying one share then would be worth now after the costs Risk
 *    quoted for it. Negative means the no saved money; positive means the no has cost so far. Both go on the record.
 *
 * Markets have not resolved: every number is unrealised and moves with the price. Decisions younger than `minAgeMs`
 * are not judged yet. Pure: same receipts and prices, same record.
 */
export const RECORD = { minAgeMs: 10 * 60_000, rows: 40 };

const tok = (side: "yes" | "no", pYes: number) => (side === "yes" ? pYes : 1 - pYes);
const r2 = (x: number) => Number(x.toFixed(2));
const r4 = (x: number) => Number(x.toFixed(4));

export interface RecordRow {
  id: string;
  ts: number;
  kind: "bought" | "practice" | "let-go";
  marketPda: string;
  side: "yes" | "no";
  /** Price of one share then, in dollars: the average fill for a buy, the quote plus the costs Risk estimated for a no. */
  then: number;
  /** One share now at the source's price, or null when the market has no quote right now. */
  now: number | null;
  /** now - then, per share. Positive is good for a buy and means a missed gain for a no. */
  perShare: number | null;
  usdc?: number;
  shares?: number;
  anchorTx?: string;
  /** The receipt's SHA-256 root, the same one anchored on Solana. */
  root: string;
}

export interface TrackRecord {
  markedAt: number;
  bought: { n: number; usdc: number; value: number; pnl: number; valueAtVenue: number; marked: number };
  practice: { n: number; perShare: number | null };
  letGo: {
    n: number;
    /** Old enough and with a price to mark against. */
    judged: number;
    /** Would have lost money: the no was right so far. */
    avoided: number;
    /** Would have made money: the no cost a gain so far. */
    missed: number;
    /** Result of buying one share on every judged no, in dollars. Negative = money the noes kept. */
    oneShareEach: number;
  };
  rows: RecordRow[];
}

export function trackRecord(receipts: Receipt[], pSourceNow: Map<string, number>, pVenueNow: Map<string, number>, now = Date.now()): TrackRecord {
  const bought = { n: 0, usdc: 0, value: 0, pnl: 0, valueAtVenue: 0, marked: 0 };
  const practice: number[] = [];
  const letGo = { n: 0, judged: 0, avoided: 0, missed: 0, oneShareEach: 0 };
  const rows: RecordRow[] = [];

  for (const r of receipts) {
    const side = r.signal.side;
    const p = pSourceNow.get(r.signal.marketPda);
    const mark = p == null ? null : tok(side, p);
    const ex = r.execution;
    const old = now - r.ts >= RECORD.minAgeMs;

    if (r.outcome === "COPIED" && ex && ex.mode === "onchain" && !ex.error && ex.sharesOut > 0) {
      bought.n++;
      bought.usdc += ex.amountInUsdc;
      const pv = pVenueNow.get(r.signal.marketPda);
      if (mark != null) { bought.marked++; bought.value += ex.sharesOut * mark; bought.pnl += ex.sharesOut * mark - ex.amountInUsdc; }
      if (pv != null) bought.valueAtVenue += ex.sharesOut * tok(side, pv);
      const then = ex.amountInUsdc / ex.sharesOut;
      rows.push({ id: r.id, ts: r.ts, kind: "bought", marketPda: r.signal.marketPda, side, then: r4(then), now: mark == null ? null : r4(mark),
        perShare: mark == null ? null : r4(mark - then), usdc: r2(ex.amountInUsdc), shares: r4(ex.sharesOut), anchorTx: r.anchor?.tx, root: r.root });
    } else if (r.outcome === "PAPER" && ex && !ex.error && ex.avgPrice > 0) {
      if (old && mark != null) practice.push(mark - ex.avgPrice);
      rows.push({ id: r.id, ts: r.ts, kind: "practice", marketPda: r.signal.marketPda, side, then: r4(ex.avgPrice), now: mark == null ? null : r4(mark),
        perShare: mark == null ? null : r4(mark - ex.avgPrice), anchorTx: r.anchor?.tx, root: r.root });
    } else if (r.outcome === "NOT_COPIED") {
      letGo.n++;
      // Only noes the edge gate made can be judged this way: a no for size or caps says nothing about the price.
      const edgeNo = r.risk.gates.find((g) => g.id === "edge")?.pass === false && !r.signal.promo;
      if (!edgeNo || r.risk.pAmm == null) continue;
      const then = tok(side, r.risk.pAmm) + (r.risk.costs?.totalCost ?? 0);
      const per = mark == null ? null : mark - then;
      if (old && per != null) {
        letGo.judged++;
        letGo.oneShareEach += per;
        if (per < 0) letGo.avoided++; else if (per > 0) letGo.missed++;
      }
      rows.push({ id: r.id, ts: r.ts, kind: "let-go", marketPda: r.signal.marketPda, side, then: r4(then), now: mark == null ? null : r4(mark),
        perShare: per == null ? null : r4(per), anchorTx: r.anchor?.tx, root: r.root });
    }
  }

  const avg = practice.length ? practice.reduce((a, b) => a + b, 0) / practice.length : null;
  return {
    markedAt: now,
    bought: { n: bought.n, usdc: r2(bought.usdc), value: r2(bought.value), pnl: r2(bought.pnl), valueAtVenue: r2(bought.valueAtVenue), marked: bought.marked },
    practice: { n: practice.length, perShare: avg == null ? null : r4(avg) },
    letGo: { ...letGo, oneShareEach: r2(letGo.oneShareEach) },
    rows: rows.sort((a, b) => b.ts - a.ts).slice(0, RECORD.rows),
  };
}
