import { MODELS } from "../config";
import { askJson } from "../llm";
import type { Execution, Receipt, RiskVerdict, Signal, TraderOrder } from "../types";

const pts = (v: number) => `${(v * 100).toFixed(1)} pts`;

export function outcomeOf(risk: RiskVerdict, order: TraderOrder | null, ex: Execution | null): Receipt["outcome"] {
  if (risk.verdict === "BLOCK" || !order || order.action === "pass") return "NOT_COPIED";
  if (!ex || ex.error) return "FAILED";
  return ex.mode === "paper" ? "PAPER" : "COPIED";
}

export function headlineOf(outcome: Receipt["outcome"], s: Signal, risk: RiskVerdict, order: TraderOrder | null, ex: Execution | null, unit: string): string {
  if (outcome === "COPIED" || outcome === "PAPER") return `${outcome === "PAPER" ? "Paper-copied" : "Copied"}: ${ex!.amountInUsdc.toFixed(2)} ${unit} on ${s.side.toUpperCase()} at ${(ex!.avgPrice * 100).toFixed(1)}c — net edge ${pts(risk.costs.edgeNet)}, after ${pts(risk.costs.totalCost)} of cost`;
  if (outcome === "FAILED") return `Not executed: ${ex?.error ?? "execution failed"}`;
  if (risk.verdict === "GO" && order?.action === "pass") return `Not copied: the Trader passed inside its mandate`;
  const failed = (s.promo ? risk.gates.find((g) => g.id === "mandate" && !g.pass) : undefined) ?? risk.gates.find((g) => !g.pass);
  // The edge gate's own words: "gap 3.6 pts − cost 1.0 pts = 2.6 pts net; needs 2.7 pts". Never "gap < cost" when the gap is bigger.
  return `Not copied: ${failed?.detail ?? risk.reason}`;
}

/** Independent check: did what happened match what was authorised? Computed, not asked. */
export function withinMandate(risk: RiskVerdict, order: TraderOrder | null, ex: Execution | null): { ok: boolean; why: string } {
  if (!ex || ex.error) return { ok: true, why: "nothing was spent" };
  const m = risk.mandate;
  if (!m) return { ok: false, why: "funds moved without a mandate" };
  if (ex.amountInUsdc > m.maxAmountUsdc + 1e-6) return { ok: false, why: `spent ${ex.amountInUsdc} over the mandate ${m.maxAmountUsdc}` };
  if (ex.avgPrice > m.maxAvgPrice + 1e-6) return { ok: false, why: `paid ${ex.avgPrice.toFixed(4)} over the mandate price ${m.maxAvgPrice.toFixed(4)}` };
  if (m.paperOnly && ex.mode !== "paper") return { ok: false, why: "paper-only mandate was executed on-chain" };
  void order;
  return { ok: true, why: `spent ${ex.amountInUsdc.toFixed(2)} of ${m.maxAmountUsdc.toFixed(2)} allowed, paid ${(ex.avgPrice * 100).toFixed(1)}c of ${(m.maxAvgPrice * 100).toFixed(1)}c allowed` };
}

/** One plain-language note per decision. The Auditor has no wallet and writes after the fact. */
export async function writeNote(s: Signal, risk: RiskVerdict, order: TraderOrder | null, ex: Execution | null, check: { ok: boolean; why: string }): Promise<{ note: string; costUsd: number; model: string }> {
  const fallback = `${risk.reason} Mandate check: ${check.ok ? "inside" : "VIOLATION"} — ${check.why}.`;
  const sys = `You are the Auditor of an autonomous trading desk. You did not take part in the decision. In at most 2 plain sentences, tell a retail trader why this signal was or was not copied, using the numbers given. No hype, no advice, no promises. Return {"note":"..."}.`;
  const r = await askJson<{ note: string }>(MODELS.auditor, sys, JSON.stringify({
    signal: { type: s.sourceType, claim: s.claim, side: s.side, evidenceLevel: s.evidence, promotional: s.promo },
    risk: { verdict: risk.verdict, reason: risk.reason, gates: risk.gates.map((g) => ({ gate: g.id, pass: g.pass, detail: g.detail })) },
    order: order && { action: order.action, amountUsdc: order.amountUsdc, clamped: order.clamped },
    execution: ex && { mode: ex.mode, amount: ex.amountInUsdc, avgPrice: ex.avgPrice, error: ex.error },
    mandateCheck: check,
  }), 200);
  return { note: r.ok && r.data?.note ? String(r.data.note).slice(0, 420) : fallback, costUsd: r.costUsd, model: r.model };
}
