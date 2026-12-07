import { NET } from "./network";
import type { Receipt } from "./types";

/**
 * Miokuri's fee: a small cut of each trade a visitor COPIES from the desk (by hand or by Autopilot), taken from the
 * visitor's own wallet in the same transaction as the buy. The visitor's own moves are free. On devnet it is charged
 * in test money only, to measure how many copies still clear the bar once the fee is part of the cost.
 *
 *   NEXT_PUBLIC_MIOKURI_FEE_BPS     basis points per copied trade (default 50 = 0.5%; 0 turns the fee off)
 *   NEXT_PUBLIC_MIOKURI_FEE_WALLET  owner of the account the fee lands in (default: the devnet fee treasury)
 * Public on purpose: the browser builds the visitor's copy transaction and must charge exactly what the server expects.
 *
 * The fee is part of the copy's cost: a copy is only offered when the desk's net edge still clears it, and the price
 * limit is all-in (what the visitor pays per share, fee included, never above the price the desk allowed itself).
 */
/** The optional Pro plan, priced between TradingView Essential and Composer (see the monetization report). Waitlist only for now. */
export const PRO = { usdPerMonth: 19, cap: 10_000 };

export const FEE_TREASURY_DEVNET = "A9fiHJrijcoYmUdjsoPAKHZZcpSnkbmTv42xNaAuYVBV";

export function feeConfig(env: { bps?: string; wallet?: string } = { bps: process.env.NEXT_PUBLIC_MIOKURI_FEE_BPS, wallet: process.env.NEXT_PUBLIC_MIOKURI_FEE_WALLET }) {
  const raw = Number(env.bps ?? 50);
  const bps = Number.isFinite(raw) ? Math.min(Math.max(Math.round(raw), 0), 200) : 50;
  // On mainnet there is no default treasury: without NEXT_PUBLIC_MIOKURI_FEE_WALLET the fee is off, never sent to a test key.
  if (!env.wallet && NET.isMainnet) return { bps: 0, wallet: "" };
  return { bps, wallet: env.wallet || FEE_TREASURY_DEVNET };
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
