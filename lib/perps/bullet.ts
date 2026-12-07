import type { PerpQuote } from "./gate";

/** Read-only perp prices and funding from Bullet's public, Binance-style API. No key, nothing signed. */
const BASE = process.env.BULLET_API_URL || "https://tradingapi.bullet.xyz/fapi/v1";
const TAKER_BPS = 5; // not verified: a conservative assumption, shown as such

export async function bulletQuotes(symbols: string[]): Promise<PerpQuote[]> {
  const get = async <T>(path: string) => {
    const res = await fetch(`${BASE}${path}`, { cache: "no-store", signal: AbortSignal.timeout(8_000) });
    if (!res.ok) throw new Error(`Bullet ${res.status}`);
    return (await res.json()) as T;
  };
  const [prem, tick] = await Promise.all([get<Record<string, string>[]>("/premiumIndex"), get<Record<string, string>[]>("/ticker/24hr")]);
  const byTick = new Map(tick.map((t) => [t.symbol, t]));
  return prem.filter((p) => symbols.includes(String(p.symbol).replace(/-USD$/, ""))).map((p) => {
    const t = byTick.get(p.symbol);
    const sym = String(p.symbol).replace(/-USD$/, "");
    return {
      venue: "Bullet", symbol: sym, mark: Number(p.markPrice), prev24h: t ? Number(t.openPrice) : NaN,
      fundingHourly: Number(p.lastFundingRate), nextFundingHourly: p.estimatedFundingRate != null ? Number(p.estimatedFundingRate) : null,
      takerBps: TAKER_BPS, url: `https://app.bullet.xyz/trade/${p.symbol}`, at: Number(p.time) || Date.now(),
    };
  }).filter((q) => q.mark > 0 && q.prev24h > 0 && Number.isFinite(q.fundingHourly));
}
