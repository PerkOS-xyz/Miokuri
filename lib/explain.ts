import { seatPlain } from "./crew";
import { NET } from "./network";
/**
 * Plain-English explanations for people who have never traded. Deterministic templates over the receipt's own
 * numbers: no model writes these, so they never invent a figure. Safe to import in the browser.
 */

type Side = "yes" | "no";
export interface ExplainReceipt {
  outcome: string;
  signal: { side: Side; pSource: number; sourceType: string; promo?: boolean };
  risk: { pAmm: number; costs: { gapGross: number; totalCost: number; edgeNet: number }; gates: { id: string; pass: boolean }[] };
}

const pc = (p: number) => `${Math.round(p * 100)}%`;
const cents = (p: number) => `${Math.round(p * 100)}¢`;
const pts = (x: number) => `${Math.abs(x * 100).toFixed(1)} pt${Math.abs(x * 100).toFixed(1) === "1.0" ? "" : "s"}`;

/** Who sent the signal, in words. */
export function whoSaid(sourceType: string, sourceName = "Polymarket"): string {
  return sourceType === "market_prob" ? sourceName : sourceType === "wallet" ? "A wallet Miokuri follows" : "A post on X";
}

/** Each Risk gate in plain words, passed or not. Names match lib/agents/risk.ts. */
export const GATE_WORDS: Record<string, { name: string; pass: string; fail: string }> = {
  freshness: { name: "Fresh", pass: "The signal is fresh and the market is open", fail: "The signal was too old, or the market is closed" },
  edge: { name: "Worth it", pass: "What's left after all costs clears the desk's bar", fail: "What's left after costs is under the desk's bar" },
  sizing: { name: "Size", pass: "There is a sensible amount to put in", fail: "Too little room to size a trade" },
  exposure: { name: "Limits", pass: "Inside the desk's spending limits", fail: "The desk already hit its limit here" },
  mandate: { name: "Allowed", pass: "This source is allowed to trade", fail: "This source isn't trusted to trade yet" },
};

/**
 * One sentence on what Miokuri did and why, from the receipt. `chance` is what the outside world gives the side
 * Miokuri looked at; `price` is what that side cost here.
 */
export function narrate(r: ExplainReceipt, sourceName = "Polymarket"): { verdict: "bought" | "paper" | "let go"; line: string; chance: number; price: number } {
  const side = r.signal.side;
  const chance = side === "yes" ? r.signal.pSource : 1 - r.signal.pSource;
  const price = side === "yes" ? r.risk.pAmm : 1 - r.risk.pAmm;
  const S = side.toUpperCase();
  const who = whoSaid(r.signal.sourceType, sourceName);
  const c = r.risk.costs;
  const lead = r.signal.sourceType === "market_prob"
    ? `${who} gives ${S} a ${pc(chance)} chance, and here ${S} costs ${cents(price)}.`
    : `${who} pointed to ${S}, here at ${cents(price)}.`;
  const failed = r.risk.gates.find((g) => !g.pass)?.id;

  if (r.outcome === "COPIED") return { verdict: "bought", chance, price, line: `${lead} After fees, ${pts(c.edgeNet)} were left in its favour, so Miokuri bought ${S}.` };
  if (r.outcome === "PAPER") return { verdict: "paper", chance, price, line: `${lead} The numbers worked, but this source hasn't earned real money yet, so Miokuri only made a practice copy.` };
  let why: string;
  if (r.signal.promo) why = "The source looked like an advert, and Miokuri never copies those.";
  else if (failed === "freshness") why = "The signal was too old, or the market had closed.";
  else if (failed === "edge" || !failed) why = c.gapGross <= 0
    ? `That price is already higher than the chance, so there was nothing to gain.`
    : c.edgeNet <= 0
      ? `The difference (${pts(c.gapGross)}) didn't cover the cost of copying it (${pts(c.totalCost)}).`
      : `The difference (${pts(c.gapGross)}) covered the cost of copying it (${pts(c.totalCost)}), but the ${pts(c.edgeNet)} left was under the bar Miokuri asks for, so it waited.`;
  else if (failed === "exposure") why = "The price was fine, but Miokuri had already put in as much as its limits allow here.";
  else if (failed === "sizing") why = "There was a little room, but not enough for a trade worth making.";
  else if (failed === "mandate") why = "This source isn't trusted to trade yet.";
  else why = "One of its safety checks said no.";
  return { verdict: "let go", chance, price, line: `${lead} ${why} So Miokuri let it go.` };
}

/** One seat's part in a decision, for the crew animation. Same shape as app/ui/agent-graph's CrewStep. */
export interface CrewLine {
  role: "scout" | "strategist" | "risk" | "trader" | "auditor";
  name: string;
  state: "pass" | "fail" | "skip" | "info";
  text: string;
}

const GATE_ORDER = ["freshness", "edge", "sizing", "exposure", "mandate"];

/** How the crew handled one of Miokuri's own decisions, seat by seat, from the receipt's numbers only. */
export function crewForReceipt(
  r: ExplainReceipt & { id: string; execution?: { mode: string; amountInUsdc: number } | null; minEdgeBps?: number },
  sourceName = "Polymarket",
): CrewLine[] {
  const side = r.signal.side.toUpperCase();
  const chance = r.signal.side === "yes" ? r.signal.pSource : 1 - r.signal.pSource;
  const price = r.signal.side === "yes" ? r.risk.pAmm : 1 - r.risk.pAmm;
  const who = whoSaid(r.signal.sourceType, sourceName);
  const c = r.risk.costs;
  const gates = [...r.risk.gates].sort((a, b) => GATE_ORDER.indexOf(a.id) - GATE_ORDER.indexOf(b.id));
  const failed = gates.find((g) => !g.pass);
  // Risk stops at the first no: count only the checks it passed on the way there.
  const passed = failed ? gates.indexOf(failed) : gates.length;
  const scout: CrewLine = {
    role: "scout", name: seatPlain("scout"), state: "info",
    text: r.signal.sourceType === "market_prob" ? `${who} gives ${side} a ${pc(chance)} chance. Here ${side} costs ${cents(price)}.` : `${who} pointed to ${side}. Here it costs ${cents(price)}.`,
  };
  const strategist: CrewLine = {
    role: "strategist", name: seatPlain("strategist"), state: "info",
    text: c.gapGross > 0 ? `The gap is ${pts(c.gapGross)}. Copying costs ${pts(c.totalCost)} in fees and price impact.` : `${side} already costs more than its chance. No gap to take.`,
  };
  const risk: CrewLine = failed
    ? { role: "risk", name: seatPlain("risk"), state: "fail", text: `${passed} of ${gates.length} checks passed. Stopped at "${GATE_WORDS[failed.id]?.name ?? failed.id}": ${(GATE_WORDS[failed.id]?.fail ?? "a safety check said no").toLowerCase()}.` }
    : r.signal.promo
      ? { role: "risk", name: seatPlain("risk"), state: "fail", text: "The source looked like an advert. Never copied." }
      : { role: "risk", name: seatPlain("risk"), state: "pass", text: `All ${gates.length} checks passed, ${pts(c.edgeNet)} left after costs.` };
  const ex = r.execution;
  const trader: CrewLine = risk.state === "fail"
    ? { role: "trader", name: seatPlain("trader"), state: "skip", text: "Not reached: Risk said no, so no money moved." }
    : r.outcome === "COPIED"
      ? { role: "trader", name: seatPlain("trader"), state: "pass", text: `Bought ${side}${ex ? ` with $${ex.amountInUsdc.toFixed(2)} ${NET.isMainnet ? "USDC" : "test USDC"}` : ""} on Solana ${NET.label}.` }
      : r.outcome === "PAPER"
        ? { role: "trader", name: seatPlain("trader"), state: "info", text: "Practice copy only: this source hasn't earned real money yet." }
        : { role: "trader", name: seatPlain("trader"), state: "fail", text: "The buy didn't go through. Nothing was spent." };
  const auditor: CrewLine = { role: "auditor", name: seatPlain("auditor"), state: "pass", text: `Wrote receipt ${r.id}, hashed it and anchored it on Solana. Anyone can check it.` };
  return [scout, strategist, risk, trader, auditor];
}

/**
 * The same crew checking a move the visitor is about to make, with the same rules Miokuri uses on itself.
 * Nothing here trades: the Trader only says the move is ready for the visitor's own signature.
 */
export function crewForMove(m: {
  side: Side; amount: number; crowd: number; avgPrice: number; minEdgeBps: number;
  balance: number; open: boolean; maxStake: number; sourceName?: string;
}): CrewLine[] {
  const S = m.side.toUpperCase();
  const chance = m.side === "yes" ? m.crowd : 1 - m.crowd;
  const gap = chance - m.avgPrice;
  const need = m.minEdgeBps / 10000;
  const who = m.sourceName ?? "Polymarket";
  const scout: CrewLine = { role: "scout", name: seatPlain("scout"), state: "info", text: `${who} gives ${S} a ${pc(chance)} chance.` };
  const strategist: CrewLine = {
    role: "strategist", name: seatPlain("strategist"), state: "info",
    text: m.amount > 0 ? `$${m.amount.toFixed(2)} buys ${S} at about ${cents(m.avgPrice)} a share, fees included.` : "Pick an amount to see the price you'd pay.",
  };
  let why = "";
  if (!m.open) why = "This market is closed.";
  else if (m.amount <= 0) why = "No amount yet.";
  else if (m.amount > m.balance + 1e-9) why = `You have $${m.balance.toFixed(2)}, less than $${m.amount.toFixed(2)}.`;
  else if (m.amount > m.maxStake + 1e-9) why = `Above your own limit of $${m.maxStake.toFixed(2)} a trade.`;
  else if (gap < need) why = gap <= 0
    ? `You'd pay ${cents(m.avgPrice)} for a ${pc(chance)} chance: no edge. Miokuri would let this go.`
    : `Only ${pts(gap)} of edge; Miokuri wants at least ${pts(need)} before it copies.`;
  const risk: CrewLine = why
    ? { role: "risk", name: seatPlain("risk"), state: "fail", text: why }
    : { role: "risk", name: seatPlain("risk"), state: "pass", text: `${pts(gap)} of edge, inside your limits. Miokuri would take this too.` };
  const blocked = !m.open || m.amount <= 0 || m.amount > m.balance + 1e-9;
  const trader: CrewLine = blocked
    ? { role: "trader", name: seatPlain("trader"), state: "skip", text: "Waiting: nothing to send yet." }
    : { role: "trader", name: seatPlain("trader"), state: risk.state === "pass" ? "pass" : "info", text: risk.state === "pass" ? "Ready. Nothing moves until you sign in your wallet." : "You can still buy, it's your call. Nothing moves until you sign." };
  const auditor: CrewLine = { role: "auditor", name: seatPlain("auditor"), state: "info", text: `Your buy lands on Solana ${NET.label} with its own transaction you can open.` };
  return [scout, strategist, risk, trader, auditor];
}

/** What a stake becomes, in words a beginner reads at a glance. Each share pays $1 if its side happens. */
export function payout(stake: number, shares: number) {
  const back = shares;
  return { back, profit: back - stake, lose: stake, breakEven: shares > 0 ? stake / shares : 1 };
}
