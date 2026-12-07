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
  edge: { name: "Worth it", pass: "The price leaves room after all costs", fail: "Not enough room left after costs" },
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
    : `The difference (${pts(c.gapGross)}) didn't cover the cost of copying it (${pts(c.totalCost)}).`;
  else if (failed === "exposure") why = "The price was fine, but Miokuri had already put in as much as its limits allow here.";
  else if (failed === "sizing") why = "There was a little room, but not enough for a trade worth making.";
  else if (failed === "mandate") why = "This source isn't trusted to trade yet.";
  else why = "One of its safety checks said no.";
  return { verdict: "let go", chance, price, line: `${lead} ${why} So Miokuri let it go.` };
}

/** What a stake becomes, in words a beginner reads at a glance. Each share pays $1 if its side happens. */
export function payout(stake: number, shares: number) {
  const back = shares;
  return { back, profit: back - stake, lose: stake, breakEven: shares > 0 ? stake / shares : 1 };
}
