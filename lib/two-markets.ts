import { pacificaDaily } from "./perps/pacifica";
import { parseQuestion, realizedVol, twoMarkets, type TwoMarkets } from "./implied";

/**
 * "Two markets, one question", server side: for a price question on a prediction market, read the same asset on a
 * perp venue (price now, volatility of the last 30 days) and put the two chances side by side. Read-only public data,
 * cached for an hour per asset. Null when the question isn't a plain price question or the venue doesn't answer.
 */
const g = globalThis as unknown as { __perpDaily?: Map<string, { at: number; v: { closes: number[]; mark: number } }> };
const memo = () => (g.__perpDaily ??= new Map());

async function daily(asset: string) {
  const hit = memo().get(asset);
  if (hit && Date.now() - hit.at < 3_600_000) return hit.v;
  const v = await pacificaDaily(asset);
  memo().set(asset, { at: Date.now(), v });
  return v;
}

export async function perpView(question: string, endMs: number, crowdYes: number | null): Promise<TwoMarkets | null> {
  const q = parseQuestion(question);
  if (!q || !Number.isFinite(endMs)) return null;
  try {
    const d = await daily(q.asset);
    const vol = realizedVol(d.closes.slice(-31));
    if (vol == null) return null;
    return twoMarkets({ question, endMs, crowdYes, spot: d.mark, vol, venue: "Pacifica" });
  } catch {
    return null;
  }
}
