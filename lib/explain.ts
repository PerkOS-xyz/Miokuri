import { seatPlain } from "./crew";
import { EN, msg, type T } from "./i18n";
import { NET } from "./network";
/**
 * Plain explanations for people who have never traded. Deterministic templates over the receipt's own numbers: no
 * model writes these, so they never invent a figure. Safe to import in the browser. Each takes the page's translator;
 * without one the text is English.
 */

type Side = "yes" | "no";
export interface ExplainReceipt {
  outcome: string;
  signal: { side: Side; pSource: number; sourceType: string; promo?: boolean };
  risk: { pAmm: number; costs: { gapGross: number; totalCost: number; edgeNet: number }; gates: { id: string; pass: boolean }[] };
}

const pc = (p: number) => `${Math.round(p * 100)}%`;
const cents = (p: number) => `${Math.round(p * 100)}¢`;
/** "1.0 pt", "2.3 pts" */
export const points = (x: number, t: T = EN) => { const n = Math.abs(x * 100).toFixed(1); return n === "1.0" ? t("{n} pt||one percentage point, short", { n }) : t("{n} pts||percentage points, short", { n }); };
/** points() with the minus sign kept: it matters when the gap is against you. */
export const signedPoints = (x: number, t: T = EN) => `${x < 0 ? "-" : ""}${points(x, t)}`;
/** "YES" / "NO" in the page's language. */
export const sideWord = (side: string, t: T = EN) => (side === "yes" ? t("YES||side of a market") : t("NO||side of a market"));

/** Who sent the signal, in words. */
export function whoSaid(sourceType: string, sourceName = "Polymarket", t: T = EN): string {
  return sourceType === "market_prob" ? sourceName : sourceType === "wallet" ? t("A wallet Miokuri follows") : t("A post on X");
}

/** Each Risk gate in plain words, passed or not. Names match lib/agents/risk.ts. Show them with t(). */
export const GATE_WORDS: Record<string, { name: string; pass: string; fail: string }> = {
  freshness: { name: msg("Fresh||name of a check: the signal is recent"), pass: msg("The signal is fresh and the market is open"), fail: msg("The signal was too old, or the market is closed") },
  edge: { name: msg("Worth it||name of a check: the gain beats the costs"), pass: msg("What's left after all costs clears the desk's bar"), fail: msg("What's left after costs is under the desk's bar") },
  sizing: { name: msg("Size||name of a check: the amount to buy"), pass: msg("There is a sensible amount to put in"), fail: msg("Too little room to size a trade") },
  exposure: { name: msg("Limits||name of a check: spending limits"), pass: msg("Inside the desk's spending limits"), fail: msg("The desk already hit its limit here") },
  mandate: { name: msg("Allowed||name of a check: the source may trade"), pass: msg("This source is allowed to trade"), fail: msg("This source isn't trusted to trade yet") },
};

/**
 * One sentence on what Miokuri did and why, from the receipt. `chance` is what the outside world gives the side
 * Miokuri looked at; `price` is what that side cost here.
 */
export function narrate(r: ExplainReceipt, sourceName = "Polymarket", t: T = EN): { verdict: "bought" | "paper" | "let go"; line: string; chance: number; price: number } {
  const chance = r.signal.side === "yes" ? r.signal.pSource : 1 - r.signal.pSource;
  const price = r.signal.side === "yes" ? r.risk.pAmm : 1 - r.risk.pAmm;
  const side = sideWord(r.signal.side, t);
  const who = whoSaid(r.signal.sourceType, sourceName, t);
  const c = r.risk.costs;
  const lead = r.signal.sourceType === "market_prob"
    ? t("{who} gives {side} a {chance} chance, and here {side} costs {price}.", { who, side, chance: pc(chance), price: cents(price) })
    : t("{who} pointed to {side}, here at {price}.", { who, side, price: cents(price) });
  const failed = r.risk.gates.find((g) => !g.pass)?.id;
  const gap = points(c.gapGross, t), cost = points(c.totalCost, t), left = points(c.edgeNet, t);

  if (r.outcome === "COPIED") return { verdict: "bought", chance, price, line: `${lead} ${t("After fees, {left} were left in its favour, so Miokuri bought {side}.", { left, side })}` };
  if (r.outcome === "PAPER") return { verdict: "paper", chance, price, line: `${lead} ${t("The numbers worked, but this source hasn't earned real money yet, so Miokuri only made a practice copy.")}` };
  let why: string;
  if (r.signal.promo) why = t("The source looked like an advert, and Miokuri never copies those.");
  else if (failed === "freshness") why = t("The signal was too old, or the market had closed.");
  else if (failed === "edge" || !failed) why = c.gapGross <= 0
    ? t("That price is already higher than the chance, so there was nothing to gain.")
    : c.edgeNet <= 0
      ? t("The difference ({gap}) didn't cover the cost of copying it ({cost}).", { gap, cost })
      : t("The difference ({gap}) covered the cost of copying it ({cost}), but the {left} left was under the bar Miokuri asks for, so it waited.", { gap, cost, left });
  else if (failed === "exposure") why = t("The price was fine, but Miokuri had already put in as much as its limits allow here.");
  else if (failed === "sizing") why = t("There was a little room, but not enough for a trade worth making.");
  else if (failed === "mandate") why = t("This source isn't trusted to trade yet.");
  else why = t("One of its safety checks said no.");
  return { verdict: "let go", chance, price, line: `${lead} ${why} ${t("So Miokuri let it go.")}` };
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
  sourceName = "Polymarket", t: T = EN,
): CrewLine[] {
  const side = sideWord(r.signal.side, t);
  const chance = pc(r.signal.side === "yes" ? r.signal.pSource : 1 - r.signal.pSource);
  const price = cents(r.signal.side === "yes" ? r.risk.pAmm : 1 - r.risk.pAmm);
  const who = whoSaid(r.signal.sourceType, sourceName, t);
  const c = r.risk.costs;
  const gates = [...r.risk.gates].sort((a, b) => GATE_ORDER.indexOf(a.id) - GATE_ORDER.indexOf(b.id));
  const failed = gates.find((g) => !g.pass);
  // Risk stops at the first no: count only the checks it passed on the way there.
  const passed = failed ? gates.indexOf(failed) : gates.length;
  const scout: CrewLine = {
    role: "scout", name: seatPlain("scout", t), state: "info",
    text: r.signal.sourceType === "market_prob" ? t("{who} gives {side} a {chance} chance. Here {side} costs {price}.", { who, side, chance, price }) : t("{who} pointed to {side}. Here it costs {price}.", { who, side, price }),
  };
  const strategist: CrewLine = {
    role: "strategist", name: seatPlain("strategist", t), state: "info",
    text: c.gapGross > 0 ? t("The gap is {gap}. Copying costs {cost} in fees and price impact.", { gap: points(c.gapGross, t), cost: points(c.totalCost, t) }) : t("{side} already costs more than its chance. No gap to take.", { side }),
  };
  const words = failed ? GATE_WORDS[failed.id] : null;
  const risk: CrewLine = failed
    ? { role: "risk", name: seatPlain("risk", t), state: "fail", text: t("{passed} of {total} checks passed. Stopped at “{check}”: {why}.", { passed, total: gates.length, check: words ? t(words.name) : failed.id, why: lowerFirst(words ? t(words.fail) : t("A safety check said no")) }) }
    : r.signal.promo
      ? { role: "risk", name: seatPlain("risk", t), state: "fail", text: t("The source looked like an advert. Never copied.") }
      : { role: "risk", name: seatPlain("risk", t), state: "pass", text: t("All {total} checks passed, {left} left after costs.", { total: gates.length, left: points(c.edgeNet, t) }) };
  const ex = r.execution;
  const trader: CrewLine = risk.state === "fail"
    ? { role: "trader", name: seatPlain("trader", t), state: "skip", text: t("Not reached: Risk said no, so no money moved.") }
    : r.outcome === "COPIED"
      ? { role: "trader", name: seatPlain("trader", t), state: "pass", text: ex
        ? t("Bought {side} with ${usd} {unit} on Solana {net}.", { side, usd: ex.amountInUsdc.toFixed(2), unit: NET.isMainnet ? "USDC" : t("test USDC"), net: NET.label })
        : t("Bought {side} on Solana {net}.", { side, net: NET.label }) }
      : r.outcome === "PAPER"
        ? { role: "trader", name: seatPlain("trader", t), state: "info", text: t("Practice copy only: this source hasn't earned real money yet.") }
        : { role: "trader", name: seatPlain("trader", t), state: "fail", text: t("The buy didn't go through. Nothing was spent.") };
  const auditor: CrewLine = { role: "auditor", name: seatPlain("auditor", t), state: "pass", text: t("Wrote receipt {id}, hashed it and anchored it on Solana. Anyone can check it.", { id: r.id }) };
  return [scout, strategist, risk, trader, auditor];
}
const lowerFirst = (s: string) => s.slice(0, 1).toLowerCase() + s.slice(1);

/**
 * The same crew checking a move the visitor is about to make, with the same rules Miokuri uses on itself.
 * Nothing here trades: the Trader only says the move is ready for the visitor's own signature.
 */
export function crewForMove(m: {
  side: Side; amount: number; crowd: number; avgPrice: number; minEdgeBps: number;
  balance: number; open: boolean; maxStake: number; sourceName?: string;
}, t: T = EN): CrewLine[] {
  const side = sideWord(m.side, t);
  const chance = m.side === "yes" ? m.crowd : 1 - m.crowd;
  const gap = chance - m.avgPrice;
  const need = m.minEdgeBps / 10000;
  const who = m.sourceName ?? "Polymarket";
  const usd = m.amount.toFixed(2), price = cents(m.avgPrice);
  const scout: CrewLine = { role: "scout", name: seatPlain("scout", t), state: "info", text: t("{who} gives {side} a {chance} chance.", { who, side, chance: pc(chance) }) };
  const strategist: CrewLine = {
    role: "strategist", name: seatPlain("strategist", t), state: "info",
    text: m.amount > 0 ? t("${usd} buys {side} at about {price} a share, fees included.", { usd, side, price }) : t("Pick an amount to see the price you'd pay."),
  };
  let why = "";
  if (!m.open) why = t("This market is closed.");
  else if (m.amount <= 0) why = t("No amount yet.");
  else if (m.amount > m.balance + 1e-9) why = t("You have ${have}, less than ${usd}.", { have: m.balance.toFixed(2), usd });
  else if (m.amount > m.maxStake + 1e-9) why = t("Above your own limit of ${max} a trade.", { max: m.maxStake.toFixed(2) });
  else if (gap < need) why = gap <= 0
    ? t("You'd pay {price} for a {chance} chance: no edge. Miokuri would let this go.", { price, chance: pc(chance) })
    : t("Only {gap} of edge; Miokuri wants at least {need} before it copies.", { gap: points(gap, t), need: points(need, t) });
  const risk: CrewLine = why
    ? { role: "risk", name: seatPlain("risk", t), state: "fail", text: why }
    : { role: "risk", name: seatPlain("risk", t), state: "pass", text: t("{gap} of edge, inside your limits. Miokuri would take this too.", { gap: points(gap, t) }) };
  const blocked = !m.open || m.amount <= 0 || m.amount > m.balance + 1e-9;
  const trader: CrewLine = blocked
    ? { role: "trader", name: seatPlain("trader", t), state: "skip", text: t("Waiting: nothing to send yet.") }
    : { role: "trader", name: seatPlain("trader", t), state: risk.state === "pass" ? "pass" : "info", text: risk.state === "pass" ? t("Ready. Nothing moves until you sign in your wallet.") : t("You can still buy, it's your call. Nothing moves until you sign.") };
  const auditor: CrewLine = { role: "auditor", name: seatPlain("auditor", t), state: "info", text: t("Your buy lands on Solana {net} with its own transaction you can open.", { net: NET.label }) };
  return [scout, strategist, risk, trader, auditor];
}

/** What a stake becomes, in words a beginner reads at a glance. Each share pays $1 if its side happens. */
export function payout(stake: number, shares: number) {
  const back = shares;
  return { back, profit: back - stake, lose: stake, breakEven: shares > 0 ? stake / shares : 1 };
}
