import { usual } from "../rules/diff";
import type { Market, RuleChange } from "../rules/types";
import type { Position } from "./types";

/**
 * What deserves a look in an open position, by fixed rules with the numbers written down. A fact each time, never an
 * order: Miokuri says what is so, and the person decides.
 */
export const RULES = { nearLiquidation: 0.1, earningsDays: 7, closingHours: 48, sellGap: 0.05, changeDays: 30 };

export type Flag =
  | { code: "liquidation"; pct: number }
  | { code: "status"; status: string }
  | { code: "dispute" }
  | { code: "rule"; change: RuleChange }
  | { code: "claim"; usd: number }
  | { code: "no-buyer" }
  | { code: "sell-gap"; usd: number; pct: number }
  | { code: "closes"; at: string }
  | { code: "earnings"; date: string };

export function flagsOf(p: Position, market: Market | null, changes: RuleChange[], now: Date): Flag[] {
  const out: Flag[] = [], t = now.getTime();
  if (p.kind === "perp") {
    if (p.toLiquidation != null && p.toLiquidation < RULES.nearLiquidation) out.push({ code: "liquidation", pct: Math.round(p.toLiquidation * 1000) / 10 });
    const status = market?.terms.status;
    if (typeof status === "string" && !usual(status)) out.push({ code: "status", status });
  } else {
    if (p.claimUsd > 0) out.push({ code: "claim", usd: p.claimUsd });
    if (market?.terms.dispute === true) out.push({ code: "dispute" });
  }
  // Since it was opened, or the last 30 days when the market doesn't say when that was.
  const from = p.openedAt ? Date.parse(p.openedAt) : t - RULES.changeDays * 86_400_000;
  const id = p.kind === "perp" ? p.symbol : p.marketId;
  for (const c of changes) if (c.major && c.venue === p.venue && c.id === id && Date.parse(c.at) >= from) out.push({ code: "rule", change: c });
  if (p.kind === "prediction" && p.open) {
    if (p.sellUsd == null) out.push({ code: "no-buyer" });
    else if (p.valueUsd > 0 && (p.valueUsd - p.sellUsd) / p.valueUsd > RULES.sellGap) out.push({ code: "sell-gap", usd: p.valueUsd - p.sellUsd, pct: Math.round(((p.valueUsd - p.sellUsd) / p.valueUsd) * 100) });
    const left = p.closesAt ? Date.parse(p.closesAt) - t : NaN;
    if (left > 0 && left < RULES.closingHours * 3_600_000) out.push({ code: "closes", at: p.closesAt! });
  }
  const earnings = p.kind === "perp" ? market?.terms.earnings : null;
  if (typeof earnings === "string") {
    const days = (Date.parse(`${earnings}T23:59:59Z`) - t) / 86_400_000;
    if (days >= 0 && days <= RULES.earningsDays + 1) out.push({ code: "earnings", date: earnings });
  }
  return out;
}
