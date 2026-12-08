import type { LedgerEntry, Receipt } from "./types";

/**
 * The desk's public track record, in plain numbers that hold up.
 *
 *  - Bought: every confirmed buy in the ledger (not only the receipts still in the window), valued at what selling the
 *    shares back into the pool would pay right now, fees included. The source's price (the crowd) is shown only as a
 *    reference: the desk buys *because* the pool is below it, so marking at it would count the entry discount as skill.
 *  - Let go: one row per distinct case (market, side, pool price): the desk re-checks a frozen pool every turn, and the
 *    same no is not counted again. A no is judged by how the crowd's price moved after it, not by a what-if profit:
 *    a no is right when the crowd moved away from that side.
 *
 * Markets have not resolved: every number is unrealised and moves with the price. Decisions younger than `minAgeMs`
 * are not judged yet. Pure: same inputs, same record.
 */
export const RECORD = { minAgeMs: 10 * 60_000, rows: 40, flat: 0.005 };

const tok = (side: "yes" | "no", pYes: number) => (side === "yes" ? pYes : 1 - pYes);
const r2 = (x: number) => Number(x.toFixed(2));
const r4 = (x: number) => Number(x.toFixed(4));

/** USDC that selling `shares` of `side` back into this market's pool would pay now, fees included; null when it can't be priced. */
export type ExitQuote = (marketPda: string, side: "yes" | "no", shares: number) => number | null;

export interface RecordRow {
  id: string;
  ts: number;
  kind: "bought" | "practice" | "let-go";
  marketPda: string;
  side: "yes" | "no";
  /** Buy or practice: price paid per share. Let go: the crowd's price for that side when the desk said no. */
  then: number;
  /** Buy or practice: what one share sells for now. Let go: the crowd's price now. Null when unpriced. */
  now: number | null;
  /** now − then. For a buy, the result per share at the selling price; for a no, how far the crowd moved toward that side. */
  perShare: number | null;
  usdc?: number;
  shares?: number;
  anchorTx?: string;
  /** The receipt's SHA-256 root, the same one anchored on Solana. */
  root: string;
}

export interface TrackRecord {
  markedAt: number;
  bought: {
    /** Confirmed buys, all time. */
    n: number;
    usdc: number;
    /** What selling every position now would pay, fees included (priced positions only). */
    exit: number;
    /** exit − cost of the priced positions. The headline. */
    pnl: number;
    /** The same shares at the crowd's price: a reference, never the result. */
    reference: number;
    positions: number;
    priced: number;
    /** Share of the result that comes from the single biggest position (0–1), so one lucky trade can't pass for a pattern. */
    topShare: number | null;
  };
  practice: { n: number; perShare: number | null };
  letGo: {
    /** Every no the desk wrote, repeats included. */
    n: number;
    /** Distinct cases: one per market, side and pool price. */
    cases: number;
    /** Cases old enough, made at the price gate, with a crowd price then and now. */
    judged: number;
    /** The crowd moved away from that side: the no looks right so far. */
    away: number;
    /** The crowd moved toward that side: the no looks wrong so far. */
    toward: number;
    /** Less than half a point either way. */
    flat: number;
  };
  rows: RecordRow[];
}

export function trackRecord(receipts: Receipt[], ledger: LedgerEntry[], pSourceNow: Map<string, number>, exitUsdc: ExitQuote, now = Date.now()): TrackRecord {
  const rows: RecordRow[] = [];

  // Bought: from the ledger, grouped into positions (one market and side), each valued at a single sell of all its shares.
  const pos = new Map<string, { marketPda: string; side: "yes" | "no"; usdc: number; shares: number }>();
  for (const e of ledger) {
    const k = `${e.marketPda}|${e.side}`;
    const p = pos.get(k) ?? { marketPda: e.marketPda, side: e.side as "yes" | "no", usdc: 0, shares: 0 };
    p.usdc += e.usdc; p.shares += e.shares;
    pos.set(k, p);
  }
  let usdc = 0, exit = 0, cost = 0, reference = 0, priced = 0;
  const results: number[] = [];
  for (const p of pos.values()) {
    usdc += p.usdc;
    const mark = pSourceNow.get(p.marketPda);
    if (mark != null) reference += p.shares * tok(p.side, mark);
    const x = p.shares > 0 ? exitUsdc(p.marketPda, p.side, p.shares) : null;
    if (x == null) continue;
    priced++; exit += x; cost += p.usdc; results.push(x - p.usdc);
  }
  const absSum = results.reduce((a, b) => a + Math.abs(b), 0);
  const topShare = absSum > 0 ? Math.max(...results.map((x) => Math.abs(x))) / absSum : null;

  // Practice and the rows for recent buys: from the receipts still in the window.
  const practice: number[] = [];
  const perShareExit = (marketPda: string, side: "yes" | "no", shares: number) => {
    const x = exitUsdc(marketPda, side, shares);
    return x == null || shares <= 0 ? null : x / shares;
  };
  // Let go: the latest receipt of each distinct case.
  const cases = new Map<string, Receipt>();
  let noes = 0;
  for (const r of receipts) {
    const side = r.signal.side;
    const ex = r.execution;
    const old = now - r.ts >= RECORD.minAgeMs;
    if (r.outcome === "COPIED" && ex && ex.mode === "onchain" && !ex.error && ex.sharesOut > 0) {
      const then = ex.amountInUsdc / ex.sharesOut;
      const nowP = perShareExit(r.signal.marketPda, side, ex.sharesOut);
      rows.push({ id: r.id, ts: r.ts, kind: "bought", marketPda: r.signal.marketPda, side, then: r4(then), now: nowP == null ? null : r4(nowP),
        perShare: nowP == null ? null : r4(nowP - then), usdc: r2(ex.amountInUsdc), shares: r4(ex.sharesOut), anchorTx: r.anchor?.tx, root: r.root });
    } else if (r.outcome === "PAPER" && ex && !ex.error && ex.avgPrice > 0) {
      const shares = ex.sharesOut > 0 ? ex.sharesOut : 1;
      const nowP = perShareExit(r.signal.marketPda, side, shares);
      if (old && nowP != null) practice.push(nowP - ex.avgPrice);
      rows.push({ id: r.id, ts: r.ts, kind: "practice", marketPda: r.signal.marketPda, side, then: r4(ex.avgPrice), now: nowP == null ? null : r4(nowP),
        perShare: nowP == null ? null : r4(nowP - ex.avgPrice), anchorTx: r.anchor?.tx, root: r.root });
    } else if (r.outcome === "NOT_COPIED") {
      noes++;
      const key = `${r.signal.marketPda}|${side}|${r.risk.pAmm == null ? "-" : r.risk.pAmm.toFixed(3)}`;
      cases.set(key, r);
    }
  }

  const letGo = { n: noes, cases: cases.size, judged: 0, away: 0, toward: 0, flat: 0 };
  for (const r of cases.values()) {
    const side = r.signal.side;
    const p = pSourceNow.get(r.signal.marketPda);
    const thenP = Number.isFinite(r.signal.pSource) ? tok(side, r.signal.pSource) : null;
    const nowP = p == null ? null : tok(side, p);
    const moved = thenP == null || nowP == null ? null : nowP - thenP;
    // Only noes the price gate made say anything about the price; a no for size or caps does not.
    const edgeNo = r.risk.gates.find((g) => g.id === "edge")?.pass === false && !r.signal.promo;
    if (edgeNo && moved != null && now - r.ts >= RECORD.minAgeMs) {
      letGo.judged++;
      if (moved > RECORD.flat) letGo.toward++; else if (moved < -RECORD.flat) letGo.away++; else letGo.flat++;
    }
    rows.push({ id: r.id, ts: r.ts, kind: "let-go", marketPda: r.signal.marketPda, side, then: thenP == null ? 0 : r4(thenP), now: nowP == null ? null : r4(nowP),
      perShare: moved == null ? null : r4(moved), anchorTx: r.anchor?.tx, root: r.root });
  }

  const avg = practice.length ? practice.reduce((a, b) => a + b, 0) / practice.length : null;
  return {
    markedAt: now,
    bought: { n: ledger.length, usdc: r2(usdc), exit: r2(exit), pnl: r2(exit - cost), reference: r2(reference), positions: pos.size, priced, topShare: topShare == null ? null : Number(topShare.toFixed(2)) },
    practice: { n: practice.length, perShare: avg == null ? null : r4(avg) },
    letGo,
    rows: rows.sort((a, b) => b.ts - a.ts).slice(0, RECORD.rows),
  };
}
