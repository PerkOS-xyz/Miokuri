/**
 * "Two markets, one question": the chance a perp market implies for a price question a prediction market asks.
 *
 * A prediction market asks "Will BTC dip to $40,000 by Dec 31?". A perp market doesn't answer that directly, but its
 * price and how much that price has been moving say how far $40,000 is in "typical moves" before the date. This file
 * turns that into a chance with the textbook model: price moves as a random walk in log terms, no drift, the
 * volatility of the last 30 days. Pure functions, no network. An estimate for comparison, never a prediction.
 */

export type Asset = "BTC" | "ETH" | "SOL";
/** touch-down: "dip to", touch-up: "reach", above/below: where the price closes on the date. */
export type QuestionKind = "touch-down" | "touch-up" | "above" | "below";
export interface PriceQuestion { asset: Asset; level: number; kind: QuestionKind }

/** Standard normal CDF (Abramowitz–Stegun 7.1.26, error under 1.5e-7). */
export function normCdf(x: number): number {
  const t = 1 / (1 + 0.3275911 * Math.abs(x) / Math.SQRT2);
  const y = 1 - (((((1.061405429 * t - 1.453152027) * t) + 1.421413741) * t - 0.284496736) * t + 0.254829592) * t * Math.exp(-(x * x) / 2);
  return x >= 0 ? (1 + y) / 2 : (1 - y) / 2;
}

/** Annualised volatility from daily closes (oldest first), crypto trades every day. Null with fewer than 10 returns. */
export function realizedVol(closes: number[]): number | null {
  const c = closes.filter((x) => Number.isFinite(x) && x > 0);
  if (c.length < 11) return null;
  const r: number[] = [];
  for (let i = 1; i < c.length; i++) r.push(Math.log(c[i] / c[i - 1]));
  const m = r.reduce((a, b) => a + b, 0) / r.length;
  const v = r.reduce((a, b) => a + (b - m) ** 2, 0) / (r.length - 1);
  return Math.sqrt(v * 365);
}

/** Chance the price touches `level` before `years` run out (driftless random walk in log price: reflection principle). */
export function touchProb(spot: number, level: number, vol: number, years: number): number {
  if (spot <= 0 || level <= 0) return 0;
  const dist = Math.abs(Math.log(level / spot));
  if (dist === 0) return 1;
  if (vol <= 0 || years <= 0) return 0;
  return Math.min(1, 2 * normCdf(-dist / (vol * Math.sqrt(years))));
}

/** Chance the price is above `level` when `years` run out (lognormal, no drift). */
export function aboveProb(spot: number, level: number, vol: number, years: number): number {
  if (spot <= 0 || level <= 0) return 0;
  if (vol <= 0 || years <= 0) return spot > level ? 1 : 0;
  const s = vol * Math.sqrt(years);
  return normCdf((Math.log(spot / level) - (s * s) / 2) / s);
}

/** The chance for YES, given the question and today's spot and volatility. */
export function impliedYes(q: PriceQuestion, spot: number, vol: number, years: number): number {
  switch (q.kind) {
    // Already past the level: a touch question is effectively settled.
    case "touch-down": return spot <= q.level ? 1 : touchProb(spot, q.level, vol, years);
    case "touch-up": return spot >= q.level ? 1 : touchProb(spot, q.level, vol, years);
    case "above": return aboveProb(spot, q.level, vol, years);
    case "below": return 1 - aboveProb(spot, q.level, vol, years);
  }
}

const ASSETS: [RegExp, Asset][] = [[/\b(bitcoin|btc)\b/i, "BTC"], [/\b(ethereum|eth|ether)\b/i, "ETH"], [/\b(solana|sol)\b/i, "SOL"]];

/**
 * Reads a plain price question: "Will Bitcoin dip to $40,000 by December 31, 2026?", "Will ETH reach $5k in
 * December?", "Will Solana be above $200 on December 31?". Null for anything else, never a guess.
 */
export function parseQuestion(question: string): PriceQuestion | null {
  const q = question.replace(/\s+/g, " ");
  const asset = ASSETS.find(([re]) => re.test(q))?.[1];
  if (!asset) return null;
  const m = q.match(/\$\s?([\d,]+(?:\.\d+)?)\s?(k|K|m|M)?\b/);
  if (!m) return null;
  const level = Number(m[1].replace(/,/g, "")) * (m[2] ? (m[2].toLowerCase() === "k" ? 1_000 : 1_000_000) : 1);
  if (!(level > 0)) return null;
  // Only one price in the question: a range ("between $X and $Y") is a different question.
  if ((q.match(/\$/g) ?? []).length !== 1) return null;
  let kind: QuestionKind | null = null;
  if (/\b(dip|fall|drop|crash|sink|go down)s?\b/i.test(q)) kind = "touch-down";
  else if (/\b(reach|hit|climb|rise|go up|break|touch)(es|s)?\b/i.test(q)) kind = "touch-up";
  else if (/\b(above|over|higher than|greater than)\b/i.test(q)) kind = "above";
  else if (/\b(below|under|lower than|less than)\b/i.test(q)) kind = "below";
  return kind ? { asset, level, kind } : null;
}

export interface TwoMarkets {
  asset: Asset; level: number; kind: QuestionKind;
  /** The perp's price now and its volatility (annualised, last 30 days). */
  spot: number; vol: number; days: number;
  /** The perp-implied chance for YES (an estimate). */
  perpYes: number;
  /** The prediction market's chance for YES, and the gap: crowd − perp, in probability points. */
  crowdYes: number | null; gap: number | null;
  venue: string;
}

export function twoMarkets(a: { question: string; endMs: number; crowdYes: number | null; spot: number; vol: number; venue: string; now?: number }): TwoMarkets | null {
  const q = parseQuestion(a.question);
  if (!q || !(a.spot > 0) || !(a.vol > 0)) return null;
  const now = a.now ?? Date.now();
  const days = Math.max(0, (a.endMs - now) / 86_400_000);
  if (days <= 0) return null;
  const perpYes = impliedYes(q, a.spot, a.vol, days / 365);
  return { ...q, spot: a.spot, vol: a.vol, days, perpYes, crowdYes: a.crowdYes, gap: a.crowdYes == null ? null : a.crowdYes - perpYes, venue: a.venue };
}

/** In words: "the level is 1.0 typical moves away", for the card. */
export function movesAway(t: Pick<TwoMarkets, "spot" | "level" | "vol" | "days">): number {
  return Math.abs(Math.log(t.level / t.spot)) / (t.vol * Math.sqrt(t.days / 365));
}
