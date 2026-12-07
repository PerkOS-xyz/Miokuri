import type { DeskData, Receipt } from "./types";

/**
 * What outlives the receipt window.
 *
 * The desk keeps its latest 150 full receipts. Practice records are computed from receipts, so without this a
 * strategy would lose its first trades once they scroll out. Every receipt that leaves the window is kept here in a
 * compact form: only the fields a practice record reads (price, costs, outcome, source, side, the desk's own fill).
 * The full receipt, hash and anchor stay checkable on Solana and at /api/receipt while stored; this keeps the record.
 *
 * Strategy history: once an hour, each public strategy's forward result is written down as it stands then. That is
 * the curve the library draws. Nothing is back-filled: a point exists only for an hour that was actually recorded.
 */
export const ARCHIVE_MAX = 3000;
export const HISTORY_EVERY_MS = 55 * 60_000;
export const HISTORY_MAX = 24 * 21; // three weeks of hourly points

export type Archived = Pick<Receipt, "id" | "ts" | "outcome"> & {
  signal: Pick<Receipt["signal"], "side" | "marketPda" | "sourceType" | "promo">;
  risk: { pAmm: number | null; costs: { totalCost: number; edgeNet: number } | null };
  execution: { mode: "onchain" | "paper"; error?: string; pAfter?: number } | null;
};

export function compact(r: Receipt): Archived {
  const ex = r.execution;
  return {
    id: r.id, ts: r.ts, outcome: r.outcome,
    signal: { side: r.signal.side, marketPda: r.signal.marketPda, sourceType: r.signal.sourceType, promo: r.signal.promo },
    risk: { pAmm: r.risk.pAmm ?? null, costs: r.risk.costs ? { totalCost: r.risk.costs.totalCost, edgeNet: r.risk.costs.edgeNet } : null },
    execution: ex ? { mode: ex.mode, ...(ex.error ? { error: ex.error } : {}), ...(Number.isFinite(ex.pAfter) ? { pAfter: ex.pAfter } : {}) } : null,
  };
}

/** Keep the receipts that leave the window, compactly, oldest first, without duplicates. */
export function archiveDropped(d: Pick<DeskData, "archive">, dropped: Receipt[]): void {
  if (!dropped.length) return;
  const have = new Set(d.archive.map((a) => a.id));
  for (const r of dropped) if (!have.has(r.id)) d.archive.push(compact(r));
  if (d.archive.length > ARCHIVE_MAX) d.archive = d.archive.slice(-ARCHIVE_MAX);
}

/** Everything a practice record may count: the archived receipts, then the full ones still in the window. */
export function forRecords(d: Pick<DeskData, "archive" | "receipts">): Receipt[] {
  const inWindow = new Set(d.receipts.map((r) => r.id));
  return [...((d.archive ?? []).filter((a) => !inWindow.has(a.id)) as unknown as Receipt[]), ...d.receipts];
}

/** One hourly point: per strategy id, [pnl, invested, priced trades]. */
export interface HistoryPoint { at: number; v: Record<string, [number, number, number]> }

export function shouldRecord(history: HistoryPoint[], now: number): boolean {
  const last = history[history.length - 1];
  return !last || now - last.at >= HISTORY_EVERY_MS;
}

export function addPoint(d: Pick<DeskData, "history">, point: HistoryPoint): void {
  d.history.push(point);
  if (d.history.length > HISTORY_MAX) d.history = d.history.slice(-HISTORY_MAX);
}

/** A strategy's recorded curve: result after costs, in percent, at each recorded hour it had a priced trade. */
export function curveOf(history: HistoryPoint[], id: string): { at: number; pct: number; pnl: number; priced: number }[] {
  return history.flatMap((h) => {
    const x = h.v[id];
    if (!x || x[1] <= 0) return [];
    return [{ at: h.at, pct: Number(((x[0] / x[1]) * 100).toFixed(2)), pnl: x[0], priced: x[2] }];
  });
}
