import { msg } from "./i18n";
import type { Gate, Receipt } from "./types";

/**
 * The decision graph's view of recorded receipts. Each column is ONE receipt: the five seats are views of that same
 * decision, not extra agents or separate jobs. Nothing here is invented: no timings (none are recorded per seat), no
 * "running" state, no decision that is not a stored receipt. Pure, so it can be tested.
 */
export type TraderStep = "bought" | "paper" | "failed" | "passed" | "not-reached";
export type GateStep = { id: Gate["id"]; label: string; pass: boolean; detail: string; /** The first gate that said no. */ primary: boolean };

export interface Column {
  id: string; ts: number; turn: number; outcome: Receipt["outcome"]; side: "yes" | "no"; marketPda: string; sourceType: string;
  headline: string; reason: string;
  /** Risk said GO (all five gates passed). */
  riskGo: boolean;
  gates: GateStep[];
  /** The gate where Risk stopped it, or null when Risk said GO. */
  stoppedAt: Gate["id"] | null;
  trader: TraderStep;
  /** Every recorded decision gets a receipt; `anchored` when its root was written on-chain. */
  anchored: boolean;
  anchorFailed: boolean;
  root: string;
  txUrl: string | null;
  anchorUrl: string | null;
}

export const GATE_ORDER: Gate["id"][] = ["freshness", "edge", "sizing", "exposure", "mandate"];
/** Plain names for beginners. Show them with t(). */
export const GATE_NAME: Record<Gate["id"], string> = {
  freshness: msg("Fresh||name of a check: the signal is recent"), edge: msg("Worth it||name of a check: the gain beats the costs"),
  sizing: msg("Size||name of a check: the amount to buy"), exposure: msg("Room left||name of a check: spending limits"),
  mandate: msg("Allowed||name of a check: the source may trade"),
};

type Linked = Receipt & { txUrl?: string | null; anchorUrl?: string | null };

export function column(r: Linked): Column {
  const byId = new Map(r.risk.gates.map((g) => [g.id, g]));
  const firstFail = r.risk.verdict === "BLOCK" ? (GATE_ORDER.find((id) => byId.get(id) && !byId.get(id)!.pass) ?? null) : null;
  const gates = GATE_ORDER.filter((id) => byId.has(id)).map((id) => {
    const g = byId.get(id)!;
    return { id, label: g.label, pass: g.pass, detail: g.detail, primary: id === firstFail };
  });
  const ex = r.execution;
  const trader: TraderStep = !r.order ? "not-reached"
    : r.order.action === "pass" ? "passed"
    : ex?.error || r.outcome === "FAILED" ? "failed"
    : ex?.mode === "onchain" && r.outcome === "COPIED" ? "bought"
    : ex?.mode === "paper" || r.outcome === "PAPER" ? "paper"
    : "failed";
  return {
    id: r.id, ts: r.ts, turn: r.turn, outcome: r.outcome, side: r.signal.side, marketPda: r.signal.marketPda, sourceType: r.signal.sourceType,
    headline: r.headline, reason: r.risk.reason, riskGo: r.risk.verdict === "GO", gates, stoppedAt: firstFail, trader,
    anchored: !!r.anchor?.tx, anchorFailed: !!r.anchor?.error && !r.anchor?.tx, root: r.root,
    txUrl: r.txUrl ?? null, anchorUrl: r.anchorUrl ?? null,
  };
}

export interface GraphCounts { decisions: number; saidNo: number; riskStopped: number; bought: number; paper: number; failed: number; anchored: number; stops: Record<Gate["id"], number> }

/** Counters over exactly the columns shown, so every number on screen has the same scope. */
export function counts(cols: Column[]): GraphCounts {
  const stops = Object.fromEntries(GATE_ORDER.map((g) => [g, 0])) as Record<Gate["id"], number>;
  for (const c of cols) if (c.stoppedAt) stops[c.stoppedAt]++;
  return {
    decisions: cols.length,
    saidNo: cols.filter((c) => c.outcome === "NOT_COPIED").length,
    riskStopped: cols.filter((c) => !c.riskGo).length,
    bought: cols.filter((c) => c.trader === "bought").length,
    paper: cols.filter((c) => c.trader === "paper").length,
    failed: cols.filter((c) => c.trader === "failed").length,
    anchored: cols.filter((c) => c.anchored).length,
    stops,
  };
}

/** Oldest left, newest right; ties by id so the order never jumps between refreshes. */
export function columns(receipts: Linked[], limit = 40): Column[] {
  const seen = new Set<string>();
  return receipts
    .filter((r) => (seen.has(r.id) ? false : (seen.add(r.id), true)))
    .sort((a, b) => b.ts - a.ts || (a.id < b.id ? 1 : -1))
    .slice(0, limit)
    .reverse()
    .map(column);
}
