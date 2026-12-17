/**
 * A wallet's open positions on Solana mainnet, whatever market they are on. The core (flags, page, API) knows only these
 * types; each market is one adapter in this folder that implements PositionSource. Read-only: nothing here signs or trades.
 */
interface Base {
  /** The adapter's id: "jupiter", "gum", "phoenix", "pacifica", "jupiter-predict". */
  venue: string;
  venueName: string;
  /** What you'd have if you got out now, minus what you put in: price result, fees and funding so far, and the cost of closing. Null when a part is unknown. */
  netUsd: number | null;
  /** When it was opened (ISO), if the market says so. */
  openedAt: string | null;
  url: string;
}
export interface PerpPosition extends Base {
  kind: "perp";
  symbol: string;
  side: "long" | "short";
  sizeUsd: number;
  entry: number;
  mark: number;
  /** Null when no price would close it with what the account holds today. */
  liquidation: number | null;
  /** How far the price is from that, as a share of the price now. Never negative. */
  toLiquidation: number | null;
  /** The result from the price alone. */
  priceUsd: number;
  /** Fees and funding it has paid so far (negative: it has been paid). Null when the market doesn't say. */
  paidUsd: number | null;
  /** Is the fee for opening it inside those? Only Jupiter Perps says what it was; elsewhere it is left out, and said so. */
  openFeeCounted: boolean;
  /** What closing it would cost in fees. */
  exitUsd: number | null;
}
export interface PredictionPosition extends Base {
  kind: "prediction";
  /** The market's id at its source: "POLY-701504". */
  marketId: string;
  event: string;
  question: string;
  side: "yes" | "no";
  shares: number;
  costUsd: number;
  /** At the price shown. */
  valueUsd: number;
  /** At the price someone pays now. Null when nobody is buying. */
  sellUsd: number | null;
  open: boolean;
  closesAt: string | null;
  /** A payout waiting to be collected, in dollars. */
  claimUsd: number;
}
export type Position = PerpPosition | PredictionPosition;

export interface PositionSource {
  id: string;
  name: string;
  /** Throws when the market could not be read: "no positions" is an answer, "no answer" is not. */
  read(wallet: string): Promise<Position[]>;
}

export interface WalletCheck {
  wallet: string;
  at: string;
  positions: Position[];
  /** Which markets answered. One that didn't is named: its positions may exist. */
  sources: { id: string; name: string; ok: boolean }[];
}

export const num = (x: unknown): number => { const n = typeof x === "number" ? x : typeof x === "string" && x.trim() !== "" ? Number(x) : NaN; return Number.isFinite(n) ? n : NaN; };
/** A number the position makes no sense without. */
export function need(x: unknown, what: string): number { const n = num(x); if (Number.isNaN(n)) throw new Error(`unreadable ${what}`); return n; }
export const orNull = (x: unknown): number | null => { const n = num(x); return Number.isNaN(n) ? null : n; };
/** The share of the price left before liquidation. A price at or past it is 0. */
export const distance = (side: "long" | "short", mark: number, liq: number | null) => (liq == null || !(mark > 0) ? null : Math.max(0, side === "long" ? (mark - liq) / mark : (liq - mark) / mark));

export async function getJson<T>(url: string, ms = 9000): Promise<T> {
  const res = await fetch(url, { headers: { accept: "application/json" }, cache: "no-store", signal: AbortSignal.timeout(ms) });
  if (!res.ok) throw new Error(`${new URL(url).host} ${res.status}`);
  return (await res.json()) as T;
}
