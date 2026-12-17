import type { MarketSource, SourceHolder, SourceMarketRef, SourceQuote, SourceTrade } from "../ports";

/** How far ahead a question may close and still be mirrored (pm-AMM has no limit of its own; this keeps markets short). */
const MIRROR_MAX_DAYS = 120;

/** Market-source adapter: Polymarket's public, key-less APIs. Everything Polymarket-specific stays in this file. */
const GAMMA = "https://gamma-api.polymarket.com";
const DATA = "https://data-api.polymarket.com/v2";
const CLOB = "https://clob.polymarket.com";

async function get<T>(url: string): Promise<T> {
  const res = await fetch(url, { cache: "no-store", signal: AbortSignal.timeout(15_000) });
  if (!res.ok) throw new Error(`${res.status} ${url.split("?")[0]}`);
  return (await res.json()) as T;
}

type Raw = Record<string, unknown>;
const list = (v: unknown): string[] => {
  try { const a: unknown = Array.isArray(v) ? v : JSON.parse(String(v ?? "[]")); return Array.isArray(a) ? a.map(String) : []; } catch { return []; }
};
/** Position of the YES outcome, or -1 when the market is not a plain two-outcome YES/NO question. */
function yesIndex(m: Raw): number {
  const names = list(m.outcomes).map((o) => o.trim().toLowerCase());
  return names.length === 2 && names.includes("yes") && names.includes("no") ? names.indexOf("yes") : -1;
}
/** Throws unless the market is binary YES/NO. Price and token are read by outcome name, never by position. */
function toQuote(m: Raw): SourceQuote {
  const yes = yesIndex(m);
  if (yes < 0) throw new Error(`Polymarket market ${String(m.id ?? "?")} is not a binary YES/NO market: it cannot be mirrored`);
  const prices = list(m.outcomePrices);
  const tokens = list(m.clobTokenIds);
  if (!tokens[yes]) throw new Error(`Polymarket market ${String(m.id ?? "?")} has no YES token`);
  // bestBid / bestAsk quote the first listed outcome: flip them when YES is listed second.
  const b0 = Number(m.bestBid ?? 0), a0 = Number(m.bestAsk ?? 0);
  const bid = yes === 0 ? b0 : a0 > 0 ? 1 - a0 : 0;
  const ask = yes === 0 ? a0 : b0 > 0 ? 1 - b0 : 0;
  const listed = Number(prices[yes]);
  const mid = bid > 0 && ask > 0 ? (bid + ask) / 2 : Number.isFinite(listed) && prices[yes] !== undefined ? listed : 0.5;
  const events = (m.events as Raw[] | undefined) ?? [];
  return {
    id: String(m.id), question: String(m.question), slug: String(m.slug),
    eventSlug: String(events[0]?.slug ?? ""), conditionId: String(m.conditionId),
    yesTokenId: tokens[yes], endDate: String(m.endDate), pYes: mid, bestBid: bid, bestAsk: ask,
    volume24h: Number(m.volume24hr ?? 0), rule: String(m.description ?? "").slice(0, 400),
  };
}
const outcomeOf = (o: unknown): SourceTrade["outcome"] => (o === "Yes" ? "yes" : o === "No" ? "no" : "other");
/**
 * A week of prices, one an hour (seconds, oldest first). Polymarket moved this from the order-book API to its data API in
 * December 2026; the new one answers every 5 minutes whatever is asked, so the first price of each hour is kept, and the last.
 */
export async function weekOfPrices(yesTokenId: string): Promise<{ t: number; p: number }[]> {
  const { data } = await get<{ data: { timestamp: number; price: number }[] }>(`${DATA}/prices-history?token_id=${yesTokenId}&interval=1w`);
  const all = (data ?? []).map((h) => ({ t: Number(h.timestamp), p: Number(h.price) })).filter((h) => h.t > 0 && Number.isFinite(h.p)).sort((a, b) => a.t - b.t);
  return all.filter((h, i) => i === all.length - 1 || i === 0 || Math.floor(h.t / 3600) !== Math.floor(all[i - 1].t / 3600));
}

export const polymarketSource: MarketSource = {
  id: "polymarket",
  name: "Polymarket",

  market: async (id) => toQuote(await get<Raw>(`${GAMMA}/markets/${id}`)),

  /** Open binary markets with a live two-sided price, most traded first. */
  async candidates({ maxQuestionBytes }, limit = 200) {
    const rows = await get<Raw[]>(`${GAMMA}/markets?active=true&closed=false&order=volume24hr&ascending=false&limit=${limit}`);
    const now = Date.now();
    return rows
      .filter((m) => yesIndex(m) >= 0 && list(m.clobTokenIds).length === 2)
      .map(toQuote)
      .filter((m) => {
        const days = (Date.parse(m.endDate) - now) / 86_400_000;
        // Questions longer than the venue allows still qualify: the venue gets a shortened name, the desk keeps the full one.
        void maxQuestionBytes;
        return m.pYes >= 0.1 && m.pYes <= 0.9 && days >= 1.5 && days <= MIRROR_MAX_DAYS;
      });
  },

  async priceAgo(ref, hoursAgo) {
    const history = await weekOfPrices(ref.yesTokenId);
    if (!history.length) return null;
    const target = Date.now() / 1000 - hoursAgo * 3600;
    let best = history[0];
    for (const h of history) if (Math.abs(h.t - target) < Math.abs(best.t - target)) best = h;
    return best;
  },

  async history(ref) {
    return (await weekOfPrices(ref.yesTokenId)).map((h) => ({ t: h.t * 1000, p: Number(h.p) })).filter((h) => h.p >= 0 && h.p <= 1).sort((x, y) => x.t - y.t);
  },

  async topHolders(ref, limit): Promise<SourceHolder[]> {
    const { data } = await get<{ data: { holders: Raw[] }[] }>(`${DATA}/holders?condition=${ref.conditionId}&limit=${limit}`);
    return (data ?? []).flatMap((t) => t.holders ?? []).map((h) => ({ wallet: String(h.proxy_wallet), name: String(h.name || h.pseudonym || "").slice(0, 24), amount: Number(h.amount) }));
  },

  async walletTrades(wallet, ref, limit): Promise<SourceTrade[]> {
    const { data } = await get<{ data: Raw[] }>(`${DATA}/trades?user=${wallet}&condition=${ref.conditionId}&limit=${limit}`);
    return (data ?? []).map((t) => ({
      wallet: String(t.proxy_wallet), side: t.side === "SELL" ? "SELL" : "BUY", outcome: outcomeOf(t.outcome), size: Number(t.size),
      price: Number(t.price), ts: Number(t.timestamp), tx: String(t.transaction_hash), name: String(t.name || t.pseudonym || "").slice(0, 24),
    }));
  },

  /** The wallet that bought the most in this market over the last `hours`: someone actually trading it now. */
  async mostActiveBuyer(ref, hours) {
    const { data } = await get<{ data: Raw[] }>(`${DATA}/trades?condition=${ref.conditionId}&limit=200`);
    const since = Date.now() / 1000 - hours * 3600;
    const by = new Map<string, { wallet: string; name: string; usdc: number }>();
    for (const t of data ?? []) {
      if (t.side !== "BUY" || Number(t.timestamp) < since) continue;
      const w = String(t.proxy_wallet);
      const cur = by.get(w) ?? { wallet: w, name: String(t.name || t.pseudonym || "").slice(0, 24), usdc: 0 };
      cur.usdc += Number(t.size) * Number(t.price);
      by.set(w, cur);
    }
    return [...by.values()].sort((a, b) => b.usdc - a.usdc)[0] ?? null;
  },

  async fromLink({ event, market }) {
    const rows: Raw[] = market
      ? await get<Raw[]>(`${GAMMA}/markets?slug=${encodeURIComponent(market)}`)
      : ((await get<Raw[]>(`${GAMMA}/events?slug=${encodeURIComponent(event ?? "")}`))[0]?.markets as Raw[] | undefined) ?? [];
    return rows.filter((m) => yesIndex(m) >= 0 && list(m.clobTokenIds).length === 2 && m.closed !== true).map(toQuote);
  },

  async book(ref, side) {
    const m = await get<Raw>(`${GAMMA}/markets/${ref.id}`);
    const yes = yesIndex(m);
    if (yes < 0) throw new Error("not a binary YES/NO market");
    const token = list(m.clobTokenIds)[side === "yes" ? yes : 1 - yes];
    const b = await get<{ asks?: { price: string; size: string }[] }>(`${CLOB}/book?token_id=${token}`);
    const sch = m.feeSchedule as { rate?: number; exponent?: number } | undefined;
    const fee = m.feesEnabled === true && sch && Number(sch.rate) > 0 ? { rate: Number(sch.rate), exponent: Number(sch.exponent ?? 1) || 1 } : null;
    return { asks: (b.asks ?? []).map((l) => ({ price: Number(l.price), size: Number(l.size) })), fee };
  },

  marketUrl: (m: SourceMarketRef) => (m.eventSlug ? `https://polymarket.com/event/${m.eventSlug}/${m.slug}` : `https://polymarket.com/market/${m.slug}`),
  walletUrl: (wallet) => `https://polymarket.com/profile/${wallet}`,
  tradeUrl: (tx) => `https://polygonscan.com/tx/${tx}`,
};
