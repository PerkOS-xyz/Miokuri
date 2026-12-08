import { NET } from "./network";
import type { LiquidityFund } from "./types";

/**
 * The liquidity fund: the part of Miokuri's copy fee that goes back into the pools (NEXT_PUBLIC_MIOKURI_FEE_POOL_SHARE).
 * Each copy's pool part is owed to the market it was made on; the desk deposits it there as liquidity once it adds
 * up to at least REINVEST_MIN_USDC, so the pools people trade get deeper with their use. Every deposit is logged.
 * Pure bookkeeping here; the deposits themselves are made by the desk's turn (desk.ts).
 */
/** $1 with real money; 10 cents on devnet, so the first deposits show up at test-money volume. */
export const REINVEST_MIN_USDC = NET.isMainnet ? 1 : 0.1;
/** At most this many deposits a turn: each is a transaction, and the turn has a time budget. */
export const REINVEST_PER_TURN = 3;

const six = (x: number) => Math.round(x * 1e6) / 1e6;

export const emptyFund = (): LiquidityFund => ({ owed: {}, deposits: [], received: 0, deposited: 0 });

/** A verified copy paid `usdc` to the fund for `marketPda`. */
export function creditPool(f: LiquidityFund, marketPda: string, usdc: number): void {
  if (!(usdc > 0)) return;
  f.owed[marketPda] = six((f.owed[marketPda] ?? 0) + usdc);
  f.received = six(f.received + usdc);
}

/** What is owed to a market that closed (resolved or expired) goes to the newest live market: it still goes back to a pool. */
export function reassignClosed(f: LiquidityFund, liveNewestLast: string[]): void {
  const target = liveNewestLast[liveNewestLast.length - 1];
  if (!target) return;
  const live = new Set(liveNewestLast);
  for (const [pda, usdc] of Object.entries(f.owed)) {
    if (live.has(pda)) continue;
    delete f.owed[pda];
    if (usdc > 0) f.owed[target] = six((f.owed[target] ?? 0) + usdc);
  }
}

/** The deposits to make now: live markets owed at least the minimum, largest first, never more than the wallet holds. */
export function reinvestPlan(f: LiquidityFund, live: Set<string>, balance: number, min = REINVEST_MIN_USDC, max = REINVEST_PER_TURN): { marketPda: string; usdc: number }[] {
  let left = balance;
  const out: { marketPda: string; usdc: number }[] = [];
  for (const [marketPda, owed] of Object.entries(f.owed).sort((a, b) => b[1] - a[1])) {
    if (out.length >= max) break;
    if (!live.has(marketPda) || owed < min) continue;
    const usdc = Math.floor(Math.min(owed, left) * 1e6) / 1e6;
    if (usdc < min) continue;
    out.push({ marketPda, usdc });
    left = six(left - usdc);
  }
  return out;
}

/** A deposit landed: it is no longer owed. */
export function recordDeposit(f: LiquidityFund, marketPda: string, usdc: number, tx: string, ts = Date.now()): void {
  const rest = six((f.owed[marketPda] ?? 0) - usdc);
  if (rest > 0) f.owed[marketPda] = rest; else delete f.owed[marketPda];
  f.deposited = six(f.deposited + usdc);
  f.deposits.push({ ts, marketPda, usdc: six(usdc), tx });
  if (f.deposits.length > 200) f.deposits = f.deposits.slice(-200);
}

export const owedTotal = (f: LiquidityFund): number => six(Object.values(f.owed).reduce((a, b) => a + b, 0));
