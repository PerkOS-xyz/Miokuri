import { RAILS } from "../config";
import { msg } from "../i18n";
import type { CostBreakdown, Gate, RiskVerdict, Side, Signal, Strategy } from "../types";

/** All Risk needs to know about the market it is pricing: its state and what a buy would do. Built by the desk from the venue port. */
export interface MarketView {
  /** YES price, 0..1. */
  price: number;
  secondsLeft: number;
  resolved: boolean;
  expired: boolean;
  feeBps: number;
  /** Display name of the quote currency. */
  unit: string;
  quote(side: Side, amount: number): { sharesOut: number; fee: number; priceAfter: number };
}

export interface Book { bankrollUsdc: number; spentMarket: number; spentSource: number; spentToday: number; lossToday: number; killSwitch: boolean; inferenceUsdEst: number }

const pts = (v: number) => `${(v * 100).toFixed(2)} pts`;
const LADDER = [1, 0.8, 0.65, 0.5, 0.4, 0.3, 0.22, 0.15, 0.1, 0.06, 0.04];

function costsAt(m: MarketView, s: Signal, usdc: number, pWin: number, pTok: number, infUsd: number): CostBreakdown & { avg: number; shares: number; pYesAfter: number } {
  const q = m.quote(s.side, usdc);
  const shares = q.sharesOut;
  const avg = shares > 0 ? usdc / shares : 1;
  const fee = shares > 0 ? q.fee / shares : m.feeBps / 10_000;
  const priceImpact = Math.max(avg - pTok - fee, 0);
  const slippageBuffer = avg * (100 / 10_000);
  const latencyPenalty = (s.latencySec / 3600) * (RAILS.latencyPenaltyBpsPerHour / 10_000);
  const inference = shares > 0 ? infUsd / shares : 0;
  const gapGross = pWin - pTok;
  const totalCost = fee + priceImpact + slippageBuffer + latencyPenalty + inference;
  return { gapGross, fee, priceImpact, slippageBuffer, latencyPenalty, inference, totalCost, edgeNet: gapGross - totalCost, avg, shares, pYesAfter: q.priceAfter };
}

/** Deterministic rails. No model is involved: same inputs, same verdict. */
export function assess(s: Signal, m: MarketView, strat: Strategy, book: Book): RiskVerdict {
  const st = m;
  const pAmm = st.price;
  // The fair price for the side bought: the crowd's, or the perp's when it is lower (a second opinion only ever makes
  // Risk stricter: both markets must say the price is cheap after costs).
  const crowdWin = s.side === "yes" ? s.pSource : 1 - s.pSource;
  const perpWin = s.perp ? (s.side === "yes" ? s.perp.perpYes : 1 - s.perp.perpYes) : null;
  const pWin = perpWin == null ? crowdWin : Math.min(crowdWin, perpWin);
  const pTok = s.side === "yes" ? pAmm : 1 - pAmm;
  const srcSet = strat.sources[s.sourceId];
  // A per-source bar (learned or set by the Strategist) is still clamped to the rails here: Risk trusts no number it did not bound.
  const minEdge = Math.min(Math.max(srcSet?.minEdgeBps ?? strat.minEdgeBps, RAILS.minEdgeBpsFloor), RAILS.minEdgeBpsCeil) / 10_000;
  const kf = Math.min(Math.max(strat.kellyFraction, RAILS.kellyMin), RAILS.kellyMax) * Math.min(Math.max(srcSet?.weight ?? 1, 0), 1);
  const gates: Gate[] = [];
  const mode = srcSet?.mode ?? "ignore";

  // 1 · freshness
  const maxLat = RAILS.maxLatencySec[s.sourceType];
  const open = !st.resolved && !st.expired && st.secondsLeft > 600;
  const fresh = s.latencySec <= maxLat && open;
  gates.push({ id: "freshness", label: msg("Signal is fresh and the market is open"), pass: fresh,
    detail: !open ? "market closed or about to close" : `signal age ${Math.round(s.latencySec / 60)} min, limit ${Math.round(maxLat / 60)} min` });

  // 2 · edge net of the cost of copying: largest size that still clears the bar
  let size = 0;
  let c = open ? costsAt(m, s, RAILS.maxTradeUsdc * LADDER[LADDER.length - 1], pWin, pTok, book.inferenceUsdEst) : null;
  if (open) for (const f of LADDER) {
    const t = costsAt(m, s, RAILS.maxTradeUsdc * f, pWin, pTok, book.inferenceUsdEst);
    // Never push the market past the source's own price: the last share bought must still be worth buying.
    const overshoot = (s.side === "yes" ? t.pYesAfter : 1 - t.pYesAfter) > pWin;
    if (t.edgeNet >= minEdge && !overshoot) { size = RAILS.maxTradeUsdc * f; c = t; break; }
  }
  const edgeOk = size > 0;
  gates.push({ id: "edge", label: msg("Edge survives the cost of copying"), pass: edgeOk,
    detail: (c ? `gap ${pts(c.gapGross)} − cost ${pts(c.totalCost)} = ${pts(c.edgeNet)} net; needs ${pts(minEdge)}` : "no quote")
      + (perpWin != null ? `; fair price = the lower of the crowd (${(crowdWin * 100).toFixed(1)}%) and the ${s.perp!.asset} perp (${(perpWin * 100).toFixed(1)}%)` : "") });

  // 3 · sizing: fractional Kelly on the price actually paid
  let sizeOk = false;
  if (edgeOk && c) {
    const kelly = Math.max((pWin - c.avg) / (1 - c.avg), 0) * kf * book.bankrollUsdc;
    if (kelly < size) { size = Math.floor(kelly * 100) / 100; if (size >= 1) c = costsAt(m, s, size, pWin, pTok, book.inferenceUsdEst); }
    sizeOk = size >= 1;
    gates.push({ id: "sizing", label: msg("Size fits fractional Kelly"), pass: sizeOk,
      detail: `${kf.toFixed(2)}× Kelly on ${book.bankrollUsdc.toFixed(0)} ${m.unit} allows ${kelly.toFixed(2)}; trade cap ${RAILS.maxTradeUsdc}` });
  } else gates.push({ id: "sizing", label: msg("Size fits fractional Kelly"), pass: false, detail: "not sized: no edge to size" });

  // 4 · exposure caps
  const room = Math.min(RAILS.maxMarketExposureUsdc - book.spentMarket, RAILS.maxSourceExposureUsdc - book.spentSource, RAILS.maxDailySpendUsdc - book.spentToday);
  let expoOk = false;
  if (sizeOk) {
    if (room < size) { size = Math.floor(Math.max(room, 0) * 100) / 100; if (size >= 1 && c) c = costsAt(m, s, size, pWin, pTok, book.inferenceUsdEst); }
    expoOk = size >= 1;
  }
  gates.push({ id: "exposure", label: msg("Inside market, source and daily caps"), pass: expoOk,
    detail: !sizeOk ? "not evaluated: nothing to size" : `room ${Math.max(room, 0).toFixed(2)} ${m.unit} (market ${book.spentMarket.toFixed(0)}/${RAILS.maxMarketExposureUsdc}, source ${book.spentSource.toFixed(0)}/${RAILS.maxSourceExposureUsdc}, today ${book.spentToday.toFixed(0)}/${RAILS.maxDailySpendUsdc})` });

  // 5 · mandate: who is allowed to move money, and for which sources
  const lossOk = book.lossToday < RAILS.maxDailyLossUsdc;
  const mandateOk = !book.killSwitch && !s.promo && mode !== "ignore" && lossOk;
  const paperOnly = mode === "paper" || s.evidence < RAILS.minEvidenceToExecute;
  gates.push({ id: "mandate", label: msg("Mandate allows this source"), pass: mandateOk,
    detail: book.killSwitch ? "kill switch is on" : s.promo ? `promotional source (${s.promoReasons[0] ?? "flagged"}): never copied`
      : mode === "ignore" ? "strategy ignores this source" : !lossOk ? `daily loss ${book.lossToday.toFixed(2)} reached the cap ${RAILS.maxDailyLossUsdc}`
      : paperOnly ? `paper only (evidence level ${s.evidence}, strategy mode ${mode})` : "strategy mode: execute" });

  // The edge gate reports the numbers at the final size, after Kelly and the caps trimmed it.
  if (edgeOk && c) gates[1].detail = `gap ${pts(c.gapGross)} − cost ${pts(c.totalCost)} = ${pts(c.edgeNet)} net at ${size.toFixed(2)} ${m.unit}; needs ${pts(minEdge)}`;
  const go = gates.every((g) => g.pass);
  // A promotional source or the kill switch is the headline reason, whatever the numbers say.
  const failed = (s.promo || book.killSwitch ? gates.find((g) => g.id === "mandate" && !g.pass) : undefined) ?? gates.find((g) => !g.pass);
  const costs: CostBreakdown = c ? { gapGross: c.gapGross, fee: c.fee, priceImpact: c.priceImpact, slippageBuffer: c.slippageBuffer, latencyPenalty: c.latencyPenalty, inference: c.inference, totalCost: c.totalCost, edgeNet: c.edgeNet }
    : { gapGross: pWin - pTok, fee: 0, priceImpact: 0, slippageBuffer: 0, latencyPenalty: 0, inference: 0, totalCost: 0, edgeNet: 0 };
  const lat = (s.latencySec / 3600) * (RAILS.latencyPenaltyBpsPerHour / 10_000);
  return {
    verdict: go ? "GO" : "BLOCK", gates, costs, pAmm, sizeUsdc: go ? size : 0,
    mandate: go ? { side: s.side, maxAmountUsdc: size, maxAvgPrice: Math.min(pWin - minEdge - lat, 0.99), expiresAt: Math.floor(Date.now() / 1000) + RAILS.mandateTtlSec, paperOnly } : null,
    reason: go ? `Edge ${pts(costs.edgeNet)} after ${pts(costs.totalCost)} of copy cost. Up to ${size.toFixed(2)} ${m.unit} on ${s.side.toUpperCase()}.`
      : failed!.id === "edge" ? (costs.edgeNet > 0
        ? `Gap ${pts(costs.gapGross)} covers ${pts(costs.totalCost)} of copy cost, but the ${pts(costs.edgeNet)} left is under the ${pts(minEdge)} bar.`
        : `Gap ${pts(costs.gapGross)} does not cover ${pts(costs.totalCost)} of copy cost (needs ${pts(minEdge)} net).`) : `Blocked at the ${failed!.id} gate: ${failed!.detail}.`,
  };
}
