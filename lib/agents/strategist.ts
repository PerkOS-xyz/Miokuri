import { MODELS, RAILS } from "../config";
import { askJson } from "../llm";
import type { Source, Strategy } from "../types";

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

export interface SourceBrief { id: string; type: string; label: string; evidence: number; promo: boolean; signals: number; copied: number; paper: number; refused: number; copyPnl: number; sourcePnl: number }

interface Draft { minEdgeBps: number; kellyFraction: number; thesis: string; sources: Record<string, { mode: string; weight: number; why: string }> }

/** The Strategist decides WHAT to follow and how hard. It never sees a wallet and cannot trade. */
export async function writeStrategy(prev: Strategy | null, sources: Source[], briefs: SourceBrief[], desk: { venue: string }): Promise<{ strategy: Strategy; costUsd: number }> {
  const sys = `You are the Strategist of an autonomous trading desk that copies outside signals into ${desk.venue}. You do not trade: a separate Trader executes your strategy inside hard limits set by a deterministic Risk engine. Decide which sources to follow and how demanding to be. Bounds: minEdgeBps ${RAILS.minEdgeBpsFloor}-${RAILS.minEdgeBpsCeil} (net edge required after all copy costs, in basis points of probability), kellyFraction ${RAILS.kellyMin}-${RAILS.kellyMax}. Source modes: "execute" (real trades), "paper" (simulated, to build a track record), "ignore". Return {"minEdgeBps":number,"kellyFraction":number,"thesis":"2 sentences","sources":{"<id>":{"mode":"execute"|"paper"|"ignore","weight":0-1,"why":"short"}}}.`;
  const r = await askJson<Draft>(MODELS.strategist, sys, JSON.stringify({ previous: prev && { minEdgeBps: prev.minEdgeBps, kellyFraction: prev.kellyFraction, thesis: prev.thesis }, sources: briefs }), 700);
  const d = r.ok && r.data ? r.data : null;
  const out: Strategy["sources"] = {};
  for (const s of sources) {
    const pick = d?.sources?.[s.id];
    let mode: "execute" | "paper" | "ignore" = pick?.mode === "execute" || pick?.mode === "paper" || pick?.mode === "ignore" ? pick.mode : s.type === "x_call" ? "paper" : "execute";
    let why = String(pick?.why || (s.type === "x_call" ? "unverified claim: build a paper record first" : "priced with real money: copy when the edge survives costs")).slice(0, 140);
    // Rails outrank the Strategist.
    if (s.promo && mode !== "ignore") { mode = "ignore"; why = "rail: promotional source is never copied"; }
    else if (s.evidence < RAILS.minEvidenceToExecute && mode === "execute") { mode = "paper"; why = `rail: evidence level ${s.evidence} is below ${RAILS.minEvidenceToExecute}, paper only`; }
    out[s.id] = { mode, weight: clamp(Number(pick?.weight ?? 1), 0, 1), why };
  }
  return {
    costUsd: r.costUsd,
    strategy: {
      version: (prev?.version ?? 0) + 1, createdAt: Date.now(), author: r.model,
      minEdgeBps: Math.round(clamp(Number(d?.minEdgeBps ?? 150), RAILS.minEdgeBpsFloor, RAILS.minEdgeBpsCeil)),
      kellyFraction: clamp(Number(d?.kellyFraction ?? 0.2), RAILS.kellyMin, RAILS.kellyMax),
      sources: out,
      thesis: String(d?.thesis || "Follow sources backed by real money, and only when the gap to our market is larger than the full cost of copying. Unverified calls earn a paper record before they earn capital.").slice(0, 400),
    },
  };
}
