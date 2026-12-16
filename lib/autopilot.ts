import { msg } from "./i18n";
import { NET } from "./network";
import { copyLimit } from "./xray-math";
import { barOf, feePoints } from "./fees";
import { takes, type Rules } from "./practice";
import type { AutoSpend, AutopilotRules, DeskData, Receipt } from "./types";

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
/** A strategy's pick is a price the desk was quoted a moment ago: act on it soon or not at all. */
export const STRATEGY_PICK_MAX_AGE_MS = 30 * 60_000;

/** A creator's strategy the autopilot follows, and what it already did for it today (one per market and side a day, and the strategy's own daily count). */
export interface Followed { id: string; name: string; rules: Rules; today: { taken: Set<string>; count: number } }

export interface Spent { day: number; total: number }

/** What this wallet's autopilot spent today and in total, from its own never-trimmed record (reserved buys count). */
export function spentBy(d: Pick<DeskData, "autoSpend">, wallet: string, now: number): Spent {
  const s = d.autoSpend[wallet];
  if (!s) return { day: 0, total: 0 };
  return { day: s.recent.filter((e) => now - e.ts < DAY).reduce((a, e) => a + e.usdc, 0), total: s.total };
}

/** Decisions this wallet already copied: by the autopilot (its own record) or by hand (the trade list). */
export function copiedBy(d: Pick<DeskData, "autoSpend" | "visitorTrades">, wallet: string): Set<string> {
  return new Set([...(d.autoSpend[wallet]?.recent ?? []).map((e) => e.id), ...d.visitorTrades.filter((t) => t.wallet === wallet && t.copyOf).map((t) => t.copyOf!)]);
}

/** Two days of buys are kept per wallet: enough for every check above. */
export const pruneSpend = (s: AutoSpend, now: number) => { s.recent = s.recent.filter((e) => now - e.ts < 2 * DAY); };

/**
 * Only decisions Miokuri itself bought with its own money, confirmed on-chain. A refused or paper decision is never
 * copied with a visitor's money, whatever a strategy's rules say: a stranger can paste a call, but a call alone must
 * never move anyone's funds.
 */
export const boughtOnchain = (r: Receipt) => r.outcome === "COPIED" && r.execution?.mode === "onchain" && !!r.execution.tx && !r.execution.error;

export type AutoPick =
  | { ok: true; receipt: Receipt; amount: number; why: string; /** All-in price limit per share. */ maxAvg: number; /** "desk" or "strategy:<id>". */ via: string; limitOf: string }
  | { ok: false; why: string };

/**
 * Which decision to copy now, and with how much, or why not.
 *  - Only decisions Miokuri bought on-chain with its own money, younger than 6 h, on a live market.
 *  - Not one this wallet already copied (by hand or by autopilot).
 *  - Only if the visitor's own minimum edge, when set, is met.
 *  - Only if the desk's edge still clears the same bar after Miokuri's fee (feeBps), at the price the desk allowed.
 *  - Amount: the per-trade limit, cut to what is left of the day and the total, and to the wallet's balance.
 */
export function pickTrade(a: {
  receipts: Receipt[]; rules: AutopilotRules; minEdgeBps?: number; copied: Set<string>; live: Set<string>;
  spent: Spent; balance: number; now: number; feeBps?: number; follow?: Followed | null;
  /** The fair price now for a receipt's side (the crowd's chance, or the lower of crowd and perp); null when it can't be read. */
  fairNow?: (r: Receipt) => number | null;
}): AutoPick {
  const { rules, spent } = a;
  if (!rules.on) return { ok: false, why: msg("Autopilot is off.") };
  const leftDay = rules.perDayUsdc - spent.day, leftTotal = rules.totalUsdc - spent.total;
  if (leftTotal < 1) return { ok: false, why: `Reached your total limit of $${rules.totalUsdc}. Raise it to keep going.` };
  if (leftDay < 1) return { ok: false, why: `Reached today's limit of $${rules.perDayUsdc}. It picks up again within 24 hours.` };
  const amount = Math.floor(Math.min(rules.perTradeUsdc, leftDay, leftTotal, a.balance) * 100) / 100;
  if (amount < 1) return { ok: false, why: `Not enough ${NET.money} in your wallet for a trade.` };
  if (a.follow) return pickFromStrategy(a.follow, a, amount);
  const fresh = a.receipts
    .filter((r) => boughtOnchain(r) && r.risk.mandate && a.now - r.ts < AUTOPILOT_MAX_AGE_MS && a.live.has(r.signal.marketPda) && !a.copied.has(r.id))
    .filter((r) => a.minEdgeBps == null || r.risk.costs.edgeNet * 10_000 >= a.minEdgeBps)
    .sort((x, y) => y.ts - x.ts);
  const fee = a.feeBps ?? 0;
  // The copy rule (lib/xray-math copyLimit): pay at most the fair price now minus the bar, fee included. The run then
  // checks the live price against it and sends nothing above it. Without a fair price, nothing is copied.
  if (a.fairNow) {
    const r = fresh.find((x) => a.fairNow!(x) != null);
    if (!r) return { ok: false, why: fresh.length ? msg("The fair price for Miokuri's recent buys can't be read right now, so nothing is copied.") : msg("Nothing new to copy: Miokuri hasn't bought anything recent that fits your rules.") };
    const maxAvg = Number(copyLimit(a.fairNow(r)!, barOf(r)).toFixed(4));
    return { ok: true, receipt: r, amount, maxAvg, via: "desk", limitOf: "the fair price minus Miokuri's bar",
      why: `Miokuri bought ${r.signal.side.toUpperCase()} (receipt ${r.id}) with ${(r.risk.costs.edgeNet * 100).toFixed(1)} pts of edge after costs.` };
  }
  const clears = fresh.filter((r) => r.risk.costs.edgeNet - feePoints(fee, r.risk.mandate!.maxAvgPrice) >= (barOf(r) ?? 0));
  const r = clears[0];
  if (!r && fresh.length) return { ok: false, why: `Miokuri's recent buy doesn't clear its own bar once the ${(fee / 100).toFixed(2)}% fee is counted, so it isn't copied.` };
  if (!r) return { ok: false, why: msg("Nothing new to copy: Miokuri hasn't bought anything recent that fits your rules.") };
  return { ok: true, receipt: r, amount, maxAvg: r.risk.mandate!.maxAvgPrice, via: "desk", limitOf: "Miokuri's limit",
    why: `Miokuri bought ${r.signal.side.toUpperCase()} (receipt ${r.id}) with ${(r.risk.costs.edgeNet * 100).toFixed(1)} pts of edge after costs.` };
}

/**
 * Following a creator's strategy: the newest decision Miokuri bought on-chain (under 30 minutes old, live market, not copied yet) that the
 * strategy's own rules take after costs and Miokuri's fee, inside the strategy's daily count and one per market and
 * side a day. The price limit is what the strategy would pay (the quote plus Risk's costs plus the fee, all-in), or
 * Miokuri's own limit when Miokuri bought that decision itself.
 */
function pickFromStrategy(f: Followed, a: { receipts: Receipt[]; copied: Set<string>; live: Set<string>; now: number; feeBps?: number; fairNow?: (r: Receipt) => number | null }, amount: number): AutoPick {
  if (f.today.count >= f.rules.perDay) return { ok: false, why: `${f.name} already made its ${f.rules.perDay} trade${f.rules.perDay === 1 ? "" : "s"} for today.` };
  const fee = a.feeBps ?? 0;
  const pick = a.receipts
    .filter((r) => boughtOnchain(r) && a.now - r.ts < STRATEGY_PICK_MAX_AGE_MS && a.live.has(r.signal.marketPda) && !a.copied.has(r.id) && !f.today.taken.has(`${r.signal.marketPda}:${r.signal.side}`))
    .map((r) => ({ r, t: takes(f.rules, r, fee) }))
    .filter((x) => x.t.ok)
    .sort((x, y) => y.r.ts - x.r.ts)[0];
  if (!pick) return { ok: false, why: `Nothing new from ${f.name}: none of Miokuri's recent on-chain buys fit its rules.` };
  const r = pick.r;
  // When Miokuri itself bought that decision, its own buy moved the price: a follower may pay up to the limit Miokuri
  // allowed itself, the same rule as copying Miokuri directly.
  const fair = a.fairNow ? a.fairNow(r) : undefined;
  if (fair === null) return { ok: false, why: `The fair price for ${f.name}'s pick can't be read right now, so nothing is copied.` };
  const deskLimit = fair !== undefined ? copyLimit(fair, barOf(r)) : r.risk.mandate ? r.risk.mandate.maxAvgPrice : 0;
  const maxAvg = Number(Math.max(pick.t.then, deskLimit).toFixed(4));
  return { ok: true, receipt: r, amount, maxAvg, via: `strategy:${f.id}`, limitOf: deskLimit > pick.t.then ? "Miokuri's limit" : `${f.name}'s limit`,
    why: `${f.name} takes ${r.signal.side.toUpperCase()} (receipt ${r.id}) with ${(r.risk.costs.edgeNet * 100).toFixed(1)} pts of edge after costs.` };
}
