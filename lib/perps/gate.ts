/**
 * Funding Gate, paper only. Perps are the other half of the hackathon's theme; Miokuri does not trade them. It
 * answers one question per market and writes it down: if you copied the crowd's side for a day, would the move it
 * expects pay for getting in, getting out and the funding? Pure and deterministic; safe in the browser.
 */

/** One perp market as read from a venue's public API. Rates are fractions per hour. */
export interface PerpQuote {
  venue: string;
  symbol: string;
  mark: number;
  /** Price 24 hours ago (for the crowd's move). */
  prev24h: number;
  fundingHourly: number;
  nextFundingHourly: number | null;
  /** Taker fee, basis points per side. */
  takerBps: number;
  url: string;
  at: number;
}

export const GATE = {
  /** Share of the last day's move assumed to repeat. A default guess, not measured: shown as such. */
  kappa: 0.5,
  holdHours: 24,
  slippageBps: 2,
  /** What must be left after costs before a paper copy. */
  bufferBps: 10,
  /** Funding against the side above this yearly rate is a "no" on its own. */
  maxAgainstApr: 0.5,
  /** Moves smaller than this are noise, not a call. */
  minMoveBps: 20,
};

export interface PerpVerdict {
  venue: string;
  symbol: string;
  side: "long" | "short";
  movePct: number;
  expectedBps: number;
  feesBps: number;
  fundingBps: number;
  edgeBps: number;
  fundingApr: number;
  verdict: "paper_copy" | "let_go";
  reason: "ok" | "edge" | "funding" | "flip" | "flat";
  line: string;
}

const r1 = (x: number) => Math.round(x * 10) / 10;
const pct = (x: number, d = 1) => `${(x * 100).toFixed(d)}%`;

export function fundingGate(q: PerpQuote, g = GATE): PerpVerdict {
  const move = q.prev24h > 0 ? q.mark / q.prev24h - 1 : 0;
  const side: "long" | "short" = move >= 0 ? "long" : "short";
  const S = side === "long" ? "long" : "short";
  const expectedBps = Math.abs(move) * g.kappa * 10_000;
  const feesBps = 2 * q.takerBps + g.slippageBps;
  // Positive funding: longs pay shorts. What this side pays (positive) or earns (negative) over the hold.
  const sign = side === "long" ? 1 : -1;
  const fundingBps = sign * q.fundingHourly * g.holdHours * 10_000;
  const edgeBps = expectedBps - feesBps - fundingBps;
  const fundingApr = q.fundingHourly * 24 * 365;
  const againstApr = sign * fundingApr;
  const flips = q.nextFundingHourly != null && Math.sign(q.nextFundingHourly) !== Math.sign(q.fundingHourly) && Math.abs(q.nextFundingHourly) > 1e-7;
  const head = `${q.symbol}'s price ${move >= 0 ? "rose" : "fell"} ${pct(Math.abs(move))} in a day.`;
  // The rule assumes part of a day's move repeats. That isn't validated (daily moves barely carry over), so it is said,
  // along with the move it would take to pay for getting in and out.
  const needPct = ((feesBps + Math.max(fundingBps, 0) + g.bufferBps) / g.kappa / 10_000) * 100;
  const rule = `On paper only, by a rule that isn't validated yet (it assumes ${Math.round(g.kappa * 100)}% of the move repeats; daily moves rarely do). Covering costs would need a ${needPct.toFixed(1)}% move.`;
  const base = { venue: q.venue, symbol: q.symbol, side, movePct: move * 100, expectedBps: r1(expectedBps), feesBps: r1(feesBps), fundingBps: r1(fundingBps), edgeBps: r1(edgeBps), fundingApr };

  if (Math.abs(move) * 10_000 < g.minMoveBps) return { ...base, verdict: "let_go", reason: "flat", line: `${q.symbol} barely moved in a day (${pct(move, 2)}): there is no call to copy.` };
  if (againstApr > g.maxAgainstApr) return { ...base, verdict: "let_go", reason: "funding", line: `${head} But ${S}s pay ${pct(againstApr, 0)} a year in funding on ${q.venue}, too expensive to hold. Miokuri would let it go.` };
  if (edgeBps < g.bufferBps) {
    return { ...base, verdict: "let_go", reason: "edge", line: `${head} If ${Math.round(g.kappa * 100)}% of that repeated, a ${S} would earn about ${r1(expectedBps)} bps; getting in and out costs ${r1(feesBps)} and funding ${fundingBps >= 0 ? `costs ${r1(fundingBps)}` : `pays ${r1(-fundingBps)}`}. Not enough left (${r1(edgeBps)} bps), so Miokuri would let it go. ${rule}` };
  }
  if (flips) return { ...base, verdict: "let_go", reason: "flip", line: `${head} The numbers work today, but funding on ${q.venue} is about to change sign. Miokuri waits for it to settle.` };
  return { ...base, verdict: "paper_copy", reason: "ok", line: `${head} If ${Math.round(g.kappa * 100)}% of that repeated, a ${S} would earn about ${r1(expectedBps)} bps against ${r1(feesBps)} in fees and ${fundingBps >= 0 ? `${r1(fundingBps)} paid` : `${r1(-fundingBps)} earned`} in funding: ${r1(edgeBps)} bps left. Miokuri would copy it on paper, at 1x, never with money. ${rule}` };
}
