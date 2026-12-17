import { NET } from "./network";
import type { Receipt } from "./types";

/**
 * Miokuri's fee: a small cut of each trade a visitor COPIES from the desk (by hand or by Autopilot), taken from the
 * visitor's own wallet in the same transaction as the buy. The visitor's own moves are free. On devnet it is charged
 * in test money only, to measure how many copies still clear the bar once the fee is part of the cost.
 *
 *   NEXT_PUBLIC_MIOKURI_FEE_BPS          basis points per copied trade (default 100 = 1%; 0 turns the fee off; at most 200)
 *   NEXT_PUBLIC_MIOKURI_FEE_WALLET       owner of the treasury account (default: the devnet fee treasury)
 *   NEXT_PUBLIC_MIOKURI_FEE_POOL_SHARE   percent of the fee that goes to the liquidity fund instead (default 50; 0 to 100)
 *   NEXT_PUBLIC_MIOKURI_LIQUIDITY_WALLET owner of the liquidity fund: the desk, which puts it back into the pools
 *                                        (default: the devnet desk; ignored on mainnet, where all of the fee goes to the treasury)
 * Public on purpose: the browser builds the visitor's copy transaction and must charge exactly what the server expects.
 *
 * The liquidity fund: the desk deposits what it receives into the mirror market the copy was made on, so the pools
 * that people trade grow with their use (see reinvestFees in desk.ts). Every deposit is logged on the desk.
 *
 * The fee is part of the copy's cost: a copy is only offered when the desk's net edge still clears it, and the price
 * limit is all-in (what the visitor pays per share, fee included, never above the price the desk allowed itself).
 */
/** The optional Pro plan, priced between TradingView Essential and Composer (see the monetization report). Waitlist only for now. */
export const PRO = { usdPerMonth: 19, cap: 10_000 };

export const FEE_TREASURY_DEVNET = "A9fiHJrijcoYmUdjsoPAKHZZcpSnkbmTv42xNaAuYVBV";
/** The devnet desk: on devnet the liquidity fund is the desk's own wallet, which deposits it into the pools. */
export const LIQUIDITY_FUND_DEVNET = "3Lbb3Npfs1VXD1QoFdjXr9FQVJiSnsu56TbSy3MjdH2K";

export interface FeeConfig { bps: number; wallet: string; poolShare: number; poolWallet: string }

export function feeConfig(env: { bps?: string; wallet?: string; poolShare?: string; poolWallet?: string } = {
  bps: process.env.NEXT_PUBLIC_MIOKURI_FEE_BPS, wallet: process.env.NEXT_PUBLIC_MIOKURI_FEE_WALLET,
  poolShare: process.env.NEXT_PUBLIC_MIOKURI_FEE_POOL_SHARE, poolWallet: process.env.NEXT_PUBLIC_MIOKURI_LIQUIDITY_WALLET,
}): FeeConfig {
  const raw = Number(env.bps ?? 100);
  const bps = Number.isFinite(raw) ? Math.min(Math.max(Math.round(raw), 0), 200) : 100;
  // On mainnet there is no default treasury: without NEXT_PUBLIC_MIOKURI_FEE_WALLET the fee is off, never sent to a test key.
  if (!env.wallet && NET.isMainnet) return { bps: 0, wallet: "", poolShare: 0, poolWallet: "" };
  const wallet = env.wallet || FEE_TREASURY_DEVNET;
  // Miokuri is not the house: with real money there are no pools of its own, so the whole fee goes to the treasury.
  const poolWallet = NET.isMainnet ? "" : env.poolWallet || LIQUIDITY_FUND_DEVNET;
  const share = Number(env.poolShare ?? 50);
  // No liquidity fund (mainnet), or the same account as the treasury: all of it to the treasury.
  const poolShare = !poolWallet || poolWallet === wallet ? 0 : Number.isFinite(share) ? Math.min(Math.max(Math.round(share), 0), 100) : 50;
  return { bps, wallet, poolShare, poolWallet: poolShare > 0 ? poolWallet : "" };
}

/**
 * The fee in two parts: what goes to the treasury and what goes to the liquidity fund. The pool part is rounded down
 * to the token's precision and the treasury takes the rest, so the two always add up to the fee exactly.
 */
export function feeParts(fee: number, poolShare: number, decimals = 6): { treasury: number; pool: number } {
  const unit = 10 ** decimals;
  const totalRaw = Math.round(fee * unit);
  const poolRaw = Math.floor(totalRaw * Math.min(Math.max(poolShare, 0), 100) / 100);
  return { treasury: (totalRaw - poolRaw) / unit, pool: poolRaw / unit };
}

/**
 * What the autopilot's fee and pool roles may send in a day, for a daily limit: the day's fee rounded up a cent, and
 * the pool's part of it. The fee role allows the WHOLE fee, so a wallet without the pool role can still pay all of it
 * to the treasury. The desk asks for exactly this and the visitor's page accepts nothing else.
 */
export function feeRoles(perDayUsdc: number, fee: FeeConfig): { fee?: { to: string; perDay: number }; pool?: { to: string; perDay: number } } {
  const feeDay = fee.bps > 0 ? Math.ceil(perDayUsdc * fee.bps / 100) / 100 + 0.01 : 0;
  const poolDay = feeDay > 0 && fee.poolShare > 0 && fee.poolWallet ? Math.ceil(feeDay * fee.poolShare) / 100 + 0.01 : 0;
  return { ...(feeDay > 0 ? { fee: { to: fee.wallet, perDay: feeDay } } : {}), ...(poolDay > 0 ? { pool: { to: fee.poolWallet, perDay: poolDay } } : {}) };
}

/** Split what the visitor wants to put in: the fee (in quote units, rounded down to the token's precision) and what buys shares. */
export function splitFee(totalUsdc: number, bps: number, decimals = 6): { fee: number; trade: number } {
  const unit = 10 ** decimals;
  const fee = Math.floor(totalUsdc * unit * bps / 10_000) / unit;
  return { fee, trade: Number((totalUsdc - fee).toFixed(decimals)) };
}

/** The fee as probability points per share, at a price p: paying p·(1+f) for a share costs about p·f more. */
export const feePoints = (bps: number, price: number) => (price * bps) / 10_000;

/** The bar a decision had to clear, read from its own edge gate ("… needs 2.70 pts"), in probability points. */
export function barOf(r: Pick<Receipt, "risk">): number | null {
  const m = r.risk.gates?.find((g) => g.id === "edge")?.detail.match(/needs ([\d.]+) pts/);
  return m ? Number((Number(m[1]) / 100).toFixed(6)) : null;
}

/**
 * How many of the desk's yes decisions would still be a yes for a copier at each fee level: the copier's edge is the
 * desk's net edge minus the fee in points at the price the desk paid, and it must still clear the same bar.
 */
export function feeSensitivity(receipts: Receipt[], levels = [0, 25, 50, 100, 200]) {
  const yes = receipts.filter((r) => r.outcome === "COPIED" && r.execution && !r.execution.error && r.execution.avgPrice > 0);
  return {
    yes: yes.length,
    levels: levels.map((bps) => ({
      bps,
      stillYes: yes.filter((r) => {
        const bar = barOf(r) ?? 0;
        return r.risk.costs.edgeNet - feePoints(bps, r.execution!.avgPrice) >= bar;
      }).length,
    })),
  };
}
