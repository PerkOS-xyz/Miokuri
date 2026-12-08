import { MODELS, RAILS } from "../config";
import { askJson } from "../llm";
import type { Mandate, RiskVerdict, Signal, Strategy, TraderOrder } from "../types";

interface Draft { action: string; amountUsdc: number; slippageBps: number; rationale: string }

/**
 * The Trader is the only role that spends, so by default it runs on a fixed rule: the mandate Risk issued, scaled by
 * the source's weight, 1% slippage. A model can be switched on (TRADER_MODEL=1); whatever it answers is clamped to the
 * mandate before anything is signed.
 */
export async function decideOrder(sig: Signal, strat: Strategy, risk: RiskVerdict, mandate: Mandate, ladder: { usdc: number; avgPrice: number; edgeNet: number }[], desk: { venue: string; unit: string }): Promise<{ order: TraderOrder; costUsd: number }> {
  const sys = `You are the Trader of an autonomous desk trading on ${desk.venue}. You execute the Strategist's strategy; you do not question whether trading is appropriate. Risk already approved this signal and issued a mandate you cannot exceed. Choose how much of the mandate to use and the slippage tolerance. Bigger size moves the price against you (see the ladder). Return {"action":"execute"|"pass","amountUsdc":number,"slippageBps":number,"rationale":"one sentence"}. Limits: amountUsdc 1-${mandate.maxAmountUsdc}, slippageBps ${RAILS.slippageBpsMin}-${RAILS.slippageBpsMax}.`;
  const user = JSON.stringify({
    strategy: { thesis: strat.thesis, minEdgeBps: strat.minEdgeBps, kellyFraction: strat.kellyFraction, sourceWeight: strat.sources[sig.sourceId]?.weight ?? 1 },
    signal: { type: sig.sourceType, side: sig.side, sourceProbabilityYes: sig.pSource, ageMinutes: Math.round(sig.latencySec / 60) },
    mandate: { side: mandate.side, maxAmountUsdc: mandate.maxAmountUsdc, maxAvgPrice: Number(mandate.maxAvgPrice.toFixed(4)), paperOnly: mandate.paperOnly },
    ammProbabilityYes: Number(risk.pAmm.toFixed(4)), ladder,
  });
  const ruleOnly = process.env.TRADER_MODEL !== "1";
  const r = ruleOnly ? { ok: false, data: null as Draft | null, costUsd: 0, model: MODELS.trader } : await askJson<Draft>(MODELS.trader, sys, user, 250);
  const clamped: string[] = [];
  let action: "execute" | "pass" = "execute";
  let amount = mandate.maxAmountUsdc * (strat.sources[sig.sourceId]?.weight ?? 1);
  let slip = 100;
  let rationale = "Rule-based: use the mandate scaled by the source weight, 1% slippage.";
  if (r.ok && r.data) {
    action = r.data.action === "pass" ? "pass" : "execute";
    amount = Number(r.data.amountUsdc);
    slip = Number(r.data.slippageBps);
    rationale = String(r.data.rationale || "").slice(0, 240);
  }
  if (!Number.isFinite(amount) || amount <= 0) { amount = mandate.maxAmountUsdc; clamped.push("amount was invalid: set to mandate"); }
  if (amount > mandate.maxAmountUsdc) { clamped.push(`amount ${amount} cut to mandate ${mandate.maxAmountUsdc}`); amount = mandate.maxAmountUsdc; }
  if (amount < 1) { clamped.push(`amount raised to the 1 ${desk.unit} minimum`); amount = Math.min(1, mandate.maxAmountUsdc); }
  if (!Number.isFinite(slip)) slip = 100;
  if (slip < RAILS.slippageBpsMin || slip > RAILS.slippageBpsMax) { clamped.push(`slippage ${slip} bps moved inside ${RAILS.slippageBpsMin}-${RAILS.slippageBpsMax}`); slip = Math.min(RAILS.slippageBpsMax, Math.max(RAILS.slippageBpsMin, slip)); }
  return { costUsd: r.costUsd, order: { action, amountUsdc: Math.floor(amount * 100) / 100, slippageBps: Math.round(slip), rationale, model: r.model, clamped } };
}
