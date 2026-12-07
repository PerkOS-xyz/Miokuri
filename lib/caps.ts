import type { LedgerEntry, Receipt, RiskVerdict, Signal } from "./types";

/**
 * When the caps are full, the same "no" would be written again every turn for every market that still has an edge:
 * nothing about the decision is new, only the clock. This module groups those repeats.
 *
 *  - repeatOf: the receipt a capped no repeats (same market and side, stopped by the caps, no buy since), or null.
 *    The desk writes the first one as a receipt and only counts the rest, so the record stays one receipt per decision.
 *  - dailyReset: when the rolling 24 h spend frees enough room for the smallest trade again.
 */
export const CAPS = { dayMs: 24 * 3_600_000, repeatWindowMs: 6 * 3_600_000, minTradeUsdc: 1 };

const firstFail = (risk: RiskVerdict) => risk.gates.find((g) => !g.pass)?.id ?? null;

export function repeatOf(receipts: Receipt[], ledger: LedgerEntry[], sig: Signal, risk: RiskVerdict, now = Date.now()): Receipt | null {
  if (risk.verdict !== "BLOCK" || firstFail(risk) !== "exposure") return null;
  for (let i = receipts.length - 1; i >= 0; i--) {
    const r = receipts[i];
    if (now - r.ts > CAPS.repeatWindowMs) break;
    if (r.signal.marketPda !== sig.marketPda || r.signal.side !== sig.side) continue;
    if (r.outcome !== "NOT_COPIED" || firstFail(r.risk) !== "exposure") return null;
    // A buy since then changed what is committed: that is a new decision, not a repeat.
    return ledger.some((e) => e.ts > r.ts) ? null : r;
  }
  return null;
}

/** Spend in the rolling day, whether it leaves room for the smallest trade, and when it will again if not. */
export function dailyReset(ledger: LedgerEntry[], capUsdc: number, now = Date.now()): { spent: number; full: boolean; resetsAt: number | null } {
  const today = ledger.filter((e) => now - e.ts < CAPS.dayMs).sort((a, b) => a.ts - b.ts);
  let spent = today.reduce((a, e) => a + e.usdc, 0);
  const full = capUsdc - spent < CAPS.minTradeUsdc;
  if (!full) return { spent: Number(spent.toFixed(2)), full, resetsAt: null };
  const total = spent;
  for (const e of today) {
    spent -= e.usdc;
    if (capUsdc - spent >= CAPS.minTradeUsdc) return { spent: Number(total.toFixed(2)), full, resetsAt: e.ts + CAPS.dayMs };
  }
  return { spent: Number(total.toFixed(2)), full, resetsAt: null };
}
