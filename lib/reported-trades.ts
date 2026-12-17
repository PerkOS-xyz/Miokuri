import { msg } from "./i18n";

/**
 * A trade a visitor reports is recorded once. The desk keeps its last 1,000 visitor trades, so that list alone can't
 * say whether an older one was already recorded, and each record can owe money to a market's liquidity fund. Two rules
 * close it: a report must come within a day of the trade, and every recorded signature is kept for longer than that.
 */
export const REPORT_WITHIN_MS = 86_400_000;
const KEEP_MS = 3 * REPORT_WITHIN_MS;

export function claimTrade(used: Record<string, number>, tx: string, tradedAt: number | undefined, now = Date.now()): void {
  if (tradedAt !== undefined && now - tradedAt > REPORT_WITHIN_MS) throw new Error(msg("trade not recorded: that transaction is more than a day old"));
  if (used[tx]) throw new Error(msg("that transaction is already recorded"));
  for (const [k, at] of Object.entries(used)) if (now - at > KEEP_MS) delete used[k];
  used[tx] = now;
}
