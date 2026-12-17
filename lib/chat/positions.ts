import { getT } from "../i18n/dict";
import type { Checked } from "../positions/check";
import { flagWord, usdWord } from "../rules/words";
import type { Fact } from "./answer";

const EN = getT("en");

/** Is the question about what a wallet holds on Solana mainnet, or about the rules of those markets? Reading it asks five markets, so only then. */
const ABOUT_POSITIONS = /posi[ctç]|ポジション|perp|パープ|liquid|清算|funding|apalanc|alavanc|leverage|レバレッジ|jupiter|phoenix|pacifica|abiert|abert|\bopen\b|保有|wallet|carteira|ウォレット|cobrar|collect|receber/i;
const ABOUT_RULES = /\brules?\b|reglas?|regras?|ルール|condicion|condiç|\bterms\b|disput|異議/i;
/** Only about rules, not about what somebody holds. */
export const onlyRules = (text: string) => ABOUT_RULES.test(text) && !ABOUT_POSITIONS.test(text);
export const asksPositions = (text: string, page: string) => page === "/positions" || ABOUT_POSITIONS.test(text) || ABOUT_RULES.test(text);

/** A wallet's real positions, in the same numbers the page shows. */
export function positionsFact(c: Checked, mine: boolean): Fact {
  const unread = c.sources.filter((s) => !s.ok).map((s) => s.name), money = (n: number) => usdWord(n, EN);
  const lines = c.positions.slice(0, 15).map(({ position: p, flags }) => {
    const look = flags.length ? ` To look at: ${flags.map((f) => flagWord(f, EN)).join("; ")}.` : "";
    return p.kind === "perp"
      ? `${p.symbol} ${p.side} on ${p.venueName}: size ${money(p.sizeUsd)}; ${p.liquidation == null ? "no price would close it by force with what the account holds today" : `it would be closed by force at ${Number(p.liquidation.toPrecision(6))}, ${Math.round((p.toLiquidation ?? 0) * 1000) / 10}% away`}; ${p.netUsd == null ? `result from the price ${money(p.priceUsd)}` : `result if closed now ${money(p.netUsd)}${p.openFeeCounted ? "" : " (without the fee paid to open it)"}`}.${look}`
      : `"${p.event}${p.question ? ` · ${p.question}` : ""}" ${p.side.toUpperCase()} on ${p.venueName}: paid ${money(p.costUsd)}; ${p.claimUsd ? `${money(p.claimUsd)} to collect` : p.sellUsd == null ? "nobody is buying it now" : `selling now pays ${money(p.sellUsd)}`}.${look}`;
  });
  return {
    title: mine ? "The person's real open positions on Solana mainnet (the page /positions; apart from Miokuri's own desk)" : `Real open positions of the wallet ${c.wallet.slice(0, 4)}…${c.wallet.slice(-4)} on Solana mainnet`,
    body: [
      `${c.positions.length} open.`, ...lines, c.positions.length > 15 ? `And ${c.positions.length - 15} more on the page.` : "",
      unread.length ? `These markets didn't answer, so a position there is not listed: ${unread.join(", ")}.` : "",
      c.rulesRead ? "" : "The record of rule changes didn't answer.",
      "Closed by force (a liquidation): when the price reaches that level, the market closes the position and its margin is lost, all or most of it.",
    ].filter(Boolean).join("\n"),
  };
}
