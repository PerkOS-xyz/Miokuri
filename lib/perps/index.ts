import { bulletQuotes } from "./bullet";
import { fundingGate, type PerpQuote, type PerpVerdict } from "./gate";
import { pacificaQuotes } from "./pacifica";

/** Perp markets the paper desk watches, per venue. PERPS=off turns the whole thing off. */
export const PERP_SYMBOLS = ["SOL", "BTC", "ETH", "NVDA", "TSLA"];
export const perpsOn = () => (process.env.PERPS || "on").toLowerCase() !== "off";

/** Read every venue in parallel; a venue that fails is skipped and named. */
export async function readPerps(): Promise<{ rows: { quote: PerpQuote; verdict: PerpVerdict }[]; failed: string[] }> {
  const venues: [string, () => Promise<PerpQuote[]>][] = [["Pacifica", () => pacificaQuotes(PERP_SYMBOLS)], ["Bullet", () => bulletQuotes(PERP_SYMBOLS)]];
  const got = await Promise.allSettled(venues.map(([, f]) => f()));
  const rows: { quote: PerpQuote; verdict: PerpVerdict }[] = [], failed: string[] = [];
  got.forEach((g, i) => { if (g.status === "fulfilled") for (const quote of g.value) rows.push({ quote, verdict: fundingGate(quote) }); else failed.push(venues[i][0]); });
  return { rows, failed };
}
