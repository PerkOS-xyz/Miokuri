/**
 * Grading the paper perps rule after the fact. Every call is kept in compact form and, once its hold period has
 * passed, graded with the price at that moment: what a 1x position on that side would have made, after the fees and
 * funding the call itself quoted. "Would copy" calls show whether the rule earns; "let go" calls show what passing
 * cost or saved. Pure: the server hands in the prices.
 */

export interface PerpCall {
  id: string;
  ts: number;
  venue: string;
  symbol: string;
  side: "long" | "short";
  verdict: "paper_copy" | "let_go";
  /** Mark when the call was made. */
  mark: number;
  feesBps: number;
  fundingBps: number;
  holdHours: number;
  /** Set once graded: the price after the hold, and the result in bps after costs. */
  exit?: number;
  resultBps?: number;
}

/** Result in bps of a 1x position held from `mark` to `exit`, after the call's own fees and funding. */
export function resultBps(c: Pick<PerpCall, "side" | "mark" | "feesBps" | "fundingBps">, exit: number): number {
  const move = (exit / c.mark - 1) * 10_000;
  return (c.side === "long" ? move : -move) - c.feesBps - c.fundingBps;
}

/** Calls whose hold period is over and that aren't graded yet. */
export const due = (calls: PerpCall[], now = Date.now()) => calls.filter((c) => c.resultBps == null && now - c.ts >= c.holdHours * 3_600_000);

export function grade(c: PerpCall, exit: number): PerpCall {
  return { ...c, exit, resultBps: Math.round(resultBps(c, exit) * 10) / 10 };
}

export interface PerpRecord {
  graded: number;
  wouldCopy: { n: number; avgBps: number | null; positive: number };
  letGo: { n: number; avgBps: number | null; positive: number };
  /** The oldest call still waiting for its grade, so the page can say when the next ones land. */
  nextAt: number | null;
  /** Hours from `now` until then, rounded. */
  nextInHours: number | null;
}

export function perpRecord(calls: PerpCall[], now = Date.now()): PerpRecord {
  const g = calls.filter((c) => c.resultBps != null);
  const sum = (xs: PerpCall[]) => {
    const n = xs.length;
    return { n, avgBps: n ? Math.round((xs.reduce((a, c) => a + c.resultBps!, 0) / n) * 10) / 10 : null, positive: xs.filter((c) => c.resultBps! > 0).length };
  };
  const waiting = calls.filter((c) => c.resultBps == null).map((c) => c.ts + c.holdHours * 3_600_000);
  const nextAt = waiting.length ? Math.min(...waiting) : null;
  return { graded: g.length, wouldCopy: sum(g.filter((c) => c.verdict === "paper_copy")), letGo: sum(g.filter((c) => c.verdict === "let_go")), nextAt,
    nextInHours: nextAt == null ? null : Math.max(0, Math.round((nextAt - now) / 3_600_000)) };
}

/** The price at `ts` from hourly candles (oldest first): the open of the first candle starting at or after it. */
export function priceAt(candles: { t: number; o: number }[], ts: number): number | null {
  const c = candles.find((x) => x.t >= ts);
  return c && c.o > 0 ? c.o : null;
}
