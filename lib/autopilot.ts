import { barOf, feePoints } from "./fees";
import type { AutopilotRules, DeskData, Receipt } from "./types";

/**
 * The autopilot copies Miokuri's own buys into a visitor's wallet, with the permission the visitor delegated and
 * inside the limits the visitor signed. It never invents a trade: it only repeats a decision that already passed
 * all five Risk gates, never above the price Miokuri allowed itself, and it writes down every buy and every no.
 *
 * `pickTrade` is the whole decision and has no I/O, so it can be tested; `lib/autopilot-run.ts` does the I/O.
 */

const DAY = 86_400_000;
/** Only recent decisions: older ones were priced for a market that has moved on. */
export const AUTOPILOT_MAX_AGE_MS = 6 * 3600_000;

export interface Spent { day: number; total: number }

export function spentBy(d: Pick<DeskData, "visitorTrades">, wallet: string, now: number): Spent {
  const mine = d.visitorTrades.filter((t) => t.wallet === wallet && t.auto);
  return { day: mine.filter((t) => now - t.ts < DAY).reduce((a, t) => a + t.usdc, 0), total: mine.reduce((a, t) => a + t.usdc, 0) };
}

export type AutoPick =
  | { ok: true; receipt: Receipt; amount: number; why: string }
  | { ok: false; why: string };

/**
 * Which decision to copy now, and with how much, or why not.
 *  - Only COPIED decisions (Miokuri bought with real test money), younger than 6 h, on a live market.
 *  - Not one this wallet already copied (by hand or by autopilot).
 *  - Only if the visitor's own minimum edge, when set, is met.
 *  - Only if the desk's edge still clears the same bar after Miokuri's fee (feeBps), at the price the desk allowed.
 *  - Amount: the per-trade limit, cut to what is left of the day and the total, and to the wallet's balance.
 */
export function pickTrade(a: {
  receipts: Receipt[]; rules: AutopilotRules; minEdgeBps?: number; copied: Set<string>; live: Set<string>;
  spent: Spent; balance: number; now: number; feeBps?: number;
}): AutoPick {
  const { rules, spent } = a;
  if (!rules.on) return { ok: false, why: "Autopilot is off." };
  const leftDay = rules.perDayUsdc - spent.day, leftTotal = rules.totalUsdc - spent.total;
  if (leftTotal < 1) return { ok: false, why: `Reached your total limit of $${rules.totalUsdc}. Raise it to keep going.` };
  if (leftDay < 1) return { ok: false, why: `Reached today's limit of $${rules.perDayUsdc}. It picks up again within 24 hours.` };
  const amount = Math.floor(Math.min(rules.perTradeUsdc, leftDay, leftTotal, a.balance) * 100) / 100;
  if (amount < 1) return { ok: false, why: "Not enough test money in your wallet for a trade." };
  const fresh = a.receipts
    .filter((r) => r.outcome === "COPIED" && r.risk.mandate && a.now - r.ts < AUTOPILOT_MAX_AGE_MS && a.live.has(r.signal.marketPda) && !a.copied.has(r.id))
    .filter((r) => a.minEdgeBps == null || r.risk.costs.edgeNet * 10_000 >= a.minEdgeBps)
    .sort((x, y) => y.ts - x.ts);
  const fee = a.feeBps ?? 0;
  const clears = fresh.filter((r) => r.risk.costs.edgeNet - feePoints(fee, r.risk.mandate!.maxAvgPrice) >= (barOf(r) ?? 0));
  const r = clears[0];
  if (!r && fresh.length) return { ok: false, why: `Miokuri's recent buy doesn't clear its own bar once the ${(fee / 100).toFixed(2)}% fee is counted, so it isn't copied.` };
  if (!r) return { ok: false, why: "Nothing new to copy: Miokuri hasn't bought anything recent that fits your rules." };
  return { ok: true, receipt: r, amount, why: `Miokuri bought ${r.signal.side.toUpperCase()} (receipt ${r.id}) with ${(r.risk.costs.edgeNet * 100).toFixed(1)} pts of edge after costs.` };
}
