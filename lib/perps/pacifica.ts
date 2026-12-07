import type { PerpQuote } from "./gate";

/** Read-only perp prices and funding from Pacifica's public API. No key, nothing signed. */
const BASE = process.env.PACIFICA_API_URL || "https://api.pacifica.fi/api/v1";
const TAKER_BPS = 4; // published taker fee (per side); check the venue's docs before relying on it

export async function pacificaQuotes(symbols: string[]): Promise<PerpQuote[]> {
  const res = await fetch(`${BASE}/info/prices`, { cache: "no-store", signal: AbortSignal.timeout(8_000) });
  if (!res.ok) throw new Error(`Pacifica ${res.status}`);
  const body = (await res.json()) as { data?: Record<string, string>[] } | Record<string, string>[];
  const rows = Array.isArray(body) ? body : body.data ?? [];
  return rows.filter((r) => symbols.includes(String(r.symbol))).map((r) => ({
    venue: "Pacifica", symbol: String(r.symbol), mark: Number(r.mark), prev24h: Number(r.yesterday_price),
    fundingHourly: Number(r.funding), nextFundingHourly: r.next_funding != null ? Number(r.next_funding) : null,
    takerBps: TAKER_BPS, url: `https://app.pacifica.fi/trade/${r.symbol}`, at: Number(r.timestamp) || Date.now(),
  })).filter((q) => q.mark > 0 && q.prev24h > 0 && Number.isFinite(q.fundingHourly));
}
