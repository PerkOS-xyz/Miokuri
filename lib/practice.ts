import { feePoints } from "./fees";
import { msg } from "./i18n";
import type { Receipt } from "./types";

/**
 * Practice strategies: plain-language rules a visitor can pick and run on the desk's real decisions with pretend money,
 * forward only, and a public ranking of how they are doing.
 *
 * Honest by construction:
 *  - Forward only. A practice counts the desk's decisions made AFTER it started, never earlier ones. Templates have a
 *    fixed public start (TEMPLATES_SINCE). Nothing here is a backtest presented as a result.
 *  - Real costs. A practice "buys" at the price the desk was quoted (or, when the desk bought that decision itself, the
 *    price after the desk's own buy), plus the costs Risk estimated for that trade, plus Miokuri's copy fee. It is marked at the source's price now. Markets have not resolved: every number is unrealised.
 *  - One position per market and side per day, so a market that moves every few minutes is not bought twelve times.
 *  - Ranked only with at least MIN_TRADES priced trades; the rest are listed as "too early".
 *
 * Pure: same receipts, prices and time, same results.
 */
export const PRACTICE = { minTrades: 3, minAgeMs: 10 * 60_000, stakes: [1, 5, 10] as const };
/** When the public templates started counting: the moment this feature went live. */
export const TEMPLATES_SINCE = Date.parse("2026-12-07T17:10:00Z");

/** What a strategy decides with: the same fields for the templates and for creators' own strategies. */
export interface Rules {
  sources: ("market_prob" | "wallet" | "x_call")[] | "any";
  /** Net edge after costs, in probability points. */
  minEdge: number;
  minPrice: number;
  maxPrice: number;
  perDay: number;
  /** Only the trades the desk itself bought. */
  onlyDeskYes?: boolean;
}

export interface Template extends Rules {
  id: string;
  name: string;
  /** One line a beginner can read. Show name and rule with t(). */
  rule: string;
}

export const TEMPLATES: Template[] = [
  { id: "copy-miokuri", name: msg("Copy Miokuri"), rule: msg("Buy when Miokuri buys, only if it still beats its costs at the price you'd pay."), sources: "any", minEdge: 0, minPrice: 0, maxPrice: 1, perDay: 10, onlyDeskYes: true },
  { id: "careful", name: msg("Careful"), rule: msg("At least 4 points of edge after costs, prices between 15¢ and 85¢, at most 3 a day."), sources: "any", minEdge: 0.04, minPrice: 0.15, maxPrice: 0.85, perDay: 3 },
  { id: "crowd", name: msg("Follow the crowd"), rule: msg("Polymarket price moves only, with at least 1.5 points of edge after costs."), sources: ["market_prob"], minEdge: 0.015, minPrice: 0.05, maxPrice: 0.95, perDay: 8 },
  { id: "wallets", name: msg("Follow the wallets"), rule: msg("Trades by tracked Polymarket wallets only, with at least 1 point of edge after costs."), sources: ["wallet"], minEdge: 0.01, minPrice: 0.05, maxPrice: 0.95, perDay: 8 },
];
/**
 * Retired from the public list: "Bold" took any price, and very cheap and very expensive contracts are where the
 * evidence says traders lose most (the longshot bias). Kept so members who picked it keep their record.
 */
const RETIRED: Template[] = [
  { id: "bold", name: msg("Bold"), rule: msg("Any signal with half a point of edge after costs, any price, up to 10 a day."), sources: "any", minEdge: 0.005, minPrice: 0, maxPrice: 1, perDay: 10 },
];
export const templateById = (id: string) => TEMPLATES.find((t) => t.id === id) ?? RETIRED.find((t) => t.id === id) ?? null;

const tok = (side: "yes" | "no", pYes: number) => (side === "yes" ? pYes : 1 - pYes);
const day = (ts: number) => new Date(ts).toISOString().slice(0, 10);

export interface PracticeTrade { receiptId: string; ts: number; marketPda: string; side: "yes" | "no"; then: number; now: number | null; usdc: number; shares: number }
export interface PracticeResult {
  trades: number;
  priced: number;
  invested: number;
  value: number;
  pnl: number;
  /** pnl / invested over priced trades, or null before the first priced trade. */
  returnPct: number | null;
  best: number | null;
  worst: number | null;
  recent: PracticeTrade[];
  /** Each priced trade's result at today's price, in the order it was taken (the last 40). Not a curve over time:
   *  no past prices are stored, so this is one bar per trade, all marked now. */
  strip: { pnl: number; ts: number }[];
  /** When the first and the last trade were taken, or null before the first. */
  firstTs: number | null;
  lastTs: number | null;
}

/** Would this template take this decision? Uses only what the receipt itself recorded at the time. */
export function takes(t: Rules, r: Receipt, feeBps: number): { ok: boolean; then: number } {
  const no = { ok: false, then: 0 };
  if (r.signal.promo || r.risk.pAmm == null || !r.risk.costs) return no;
  if (t.onlyDeskYes && r.outcome !== "COPIED") return no;
  if (t.sources !== "any" && !(t.sources as string[]).includes(r.signal.sourceType)) return no;
  // When Miokuri bought this decision on-chain, its own buy moved the price: anyone following starts from the price
  // AFTER that buy, not the quote Miokuri saw. The move comes off the edge too.
  const before = tok(r.signal.side, r.risk.pAmm);
  const ex = r.execution;
  const after = r.outcome === "COPIED" && ex && !ex.error && ex.mode === "onchain" && Number.isFinite(ex.pAfter) ? tok(r.signal.side, ex.pAfter) : before;
  const quote = Math.max(before, after);
  const then = quote + r.risk.costs.totalCost + feePoints(feeBps, quote);
  const edge = r.risk.costs.edgeNet - (quote - before) - feePoints(feeBps, quote);
  if (!(then > 0 && then < 1)) return no;
  if (quote < t.minPrice || quote > t.maxPrice) return no;
  // Copying Miokuri's own buys is held to the same test as everything else: still a gain after costs at the price
  // a follower would pay (after Miokuri's own buy moved it, and after the copy fee).
  if (t.onlyDeskYes ? edge <= 0 : edge < t.minEdge) return no;
  return { ok: true, then };
}

/**
 * `exitNow` (when given) values each trade at what selling its shares back into the pool would pay now, fees included,
 * like the desk's own record; without it, at the crowd's price (`pSourceNow`), which flatters: the desk and its
 * templates buy because the pool is under that price.
 */
export function runPractice(t: Rules, a: { receipts: Receipt[]; since: number; stakeUsdc: number; pSourceNow: Map<string, number>; feeBps: number; now?: number; exitNow?: (marketPda: string, side: "yes" | "no", shares: number) => number | null }): PracticeResult {
  const now = a.now ?? Date.now();
  const taken = new Set<string>();
  const perDay = new Map<string, number>();
  const trades: PracticeTrade[] = [];
  for (const r of [...a.receipts].sort((x, y) => x.ts - y.ts)) {
    if (r.ts < a.since || now - r.ts < PRACTICE.minAgeMs) continue;
    const d = day(r.ts), key = `${d}:${r.signal.marketPda}:${r.signal.side}`;
    if (taken.has(key) || (perDay.get(d) ?? 0) >= t.perDay) continue;
    const pick = takes(t, r, a.feeBps);
    if (!pick.ok) continue;
    taken.add(key); perDay.set(d, (perDay.get(d) ?? 0) + 1);
    const shares = a.stakeUsdc / pick.then;
    const p = a.pSourceNow.get(r.signal.marketPda);
    const exit = a.exitNow ? a.exitNow(r.signal.marketPda, r.signal.side, shares) : undefined;
    const nowP = exit !== undefined ? (exit == null || shares <= 0 ? null : exit / shares) : p == null ? null : tok(r.signal.side, p);
    trades.push({ receiptId: r.id, ts: r.ts, marketPda: r.signal.marketPda, side: r.signal.side, then: Number(pick.then.toFixed(4)),
      now: nowP == null ? null : Number(nowP.toFixed(4)), usdc: a.stakeUsdc, shares: Number(shares.toFixed(4)) });
  }
  const priced = trades.filter((x) => x.now != null);
  const invested = priced.reduce((s, x) => s + x.usdc, 0);
  const value = priced.reduce((s, x) => s + x.shares * (x.now as number), 0);
  const per = priced.map((x) => x.shares * (x.now as number) - x.usdc);
  const r2 = (x: number) => Number(x.toFixed(2));
  return {
    trades: trades.length, priced: priced.length, invested: r2(invested), value: r2(value), pnl: r2(value - invested),
    returnPct: invested > 0 ? Number((((value - invested) / invested) * 100).toFixed(1)) : null,
    best: per.length ? r2(Math.max(...per)) : null, worst: per.length ? r2(Math.min(...per)) : null,
    recent: trades.slice(-5).reverse(),
    strip: priced.slice(-40).map((x) => ({ pnl: r2(x.shares * (x.now as number) - x.usdc), ts: x.ts })),
    firstTs: trades[0]?.ts ?? null, lastTs: trades[trades.length - 1]?.ts ?? null,
  };
}

export interface BoardRow { who: string; kind: "template" | "member" | "strategy"; template: string; name: string; since: number; stakeUsdc: number; rules?: Rules; result: PracticeResult }

/** Templates and members' practices, ranked by return after costs; fewer than MIN_TRADES priced trades go last, unranked. */
export function board(rows: Omit<BoardRow, "result">[], a: { receipts: Receipt[]; pSourceNow: Map<string, number>; feeBps: number; now?: number; exitNow?: (marketPda: string, side: "yes" | "no", shares: number) => number | null }): { ranked: BoardRow[]; early: BoardRow[] } {
  const all = rows.flatMap((row) => {
    const t = row.rules ?? templateById(row.template);
    return t ? [{ ...row, result: runPractice(t, { receipts: a.receipts, since: row.since, stakeUsdc: row.stakeUsdc, pSourceNow: a.pSourceNow, feeBps: a.feeBps, now: a.now, exitNow: a.exitNow }) }] : [];
  });
  const ready = (x: BoardRow) => x.result.priced >= PRACTICE.minTrades && x.result.returnPct != null;
  return {
    ranked: all.filter(ready).sort((x, y) => (y.result.returnPct! - x.result.returnPct!) || (y.result.priced - x.result.priced)),
    early: all.filter((x) => !ready(x)).sort((x, y) => y.result.trades - x.result.trades),
  };
}
