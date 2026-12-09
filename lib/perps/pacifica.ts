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

/** Daily closes for one perp (oldest first) from Pacifica's public candles, and its mark now. No key, nothing signed. */
export async function pacificaDaily(symbol: string, days = 31): Promise<{ closes: number[]; mark: number }> {
  const end = Date.now(), start = end - (days + 1) * 86_400_000;
  const res = await fetch(`${BASE}/kline?symbol=${encodeURIComponent(symbol)}&interval=1d&start_time=${start}&end_time=${end}`, { cache: "no-store", signal: AbortSignal.timeout(8_000) });
  if (!res.ok) throw new Error(`Pacifica ${res.status}`);
  const body = (await res.json()) as { data?: { t: number; c: string }[] };
  const rows = (body.data ?? []).filter((r) => Number(r.c) > 0).sort((a, b) => a.t - b.t);
  const closes = rows.map((r) => Number(r.c));
  if (!closes.length) throw new Error(`Pacifica has no candles for ${symbol}`);
  return { closes, mark: closes[closes.length - 1] };
}

/** Hourly candles (open time and open price, oldest first) from `startMs` to now. Public, no key. */
export async function pacificaHourly(symbol: string, startMs: number): Promise<{ t: number; o: number }[]> {
  const res = await fetch(`${BASE}/kline?symbol=${encodeURIComponent(symbol)}&interval=1h&start_time=${Math.floor(startMs)}&end_time=${Date.now()}`, { cache: "no-store", signal: AbortSignal.timeout(8_000) });
  if (!res.ok) throw new Error(`Pacifica ${res.status}`);
  const body = (await res.json()) as { data?: { t: number; o: string }[] };
  return (body.data ?? []).map((r) => ({ t: Number(r.t), o: Number(r.o) })).filter((r) => r.o > 0).sort((a, b) => a.t - b.t);
}
