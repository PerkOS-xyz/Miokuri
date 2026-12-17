import { distance, getJson, need, orNull, type PositionSource } from "./types";

const BASE = process.env.PACIFICA_URL || "https://api.pacifica.fi/api/v1";
interface Answer<T> { success: boolean; data: T | null }
interface Row { symbol: string; side: string; amount: string; entry_price: string; funding: string; liquidation_price: string | null; created_at: number }
const data = async <T>(path: string) => { const a = await getJson<Answer<T>>(`${BASE}${path}`); if (!a.success || a.data == null) throw new Error("unreadable answer"); return a.data; };

/** Pacifica perps. "funding" is added to the result, so it is negative when the position pays it. */
export const pacificaPerps: PositionSource = {
  id: "pacifica",
  name: "Pacifica",
  async read(wallet) {
    const rows = await data<Row[]>(`/positions?account=${wallet}`);
    if (!rows.length) return [];
    const [prices, account] = await Promise.all([data<{ symbol: string; mark: string }[]>("/info/prices"), data<{ taker_fee: string }>(`/account?account=${wallet}`)]);
    return rows.map((p) => {
      const side = p.side === "ask" ? ("short" as const) : ("long" as const), size = need(p.amount, "size"), entry = need(p.entry_price, "entry");
      const mark = need(prices.find((x) => x.symbol === p.symbol)?.mark, "price"), liq = orNull(p.liquidation_price), liquidation = liq != null && liq > 0 ? liq : null;
      const sizeUsd = size * mark, priceUsd = (mark - entry) * size * (side === "long" ? 1 : -1), paidUsd = -need(p.funding, "funding"), exitUsd = sizeUsd * need(account.taker_fee, "fee");
      return { kind: "perp" as const, venue: "pacifica", venueName: "Pacifica", symbol: p.symbol, side, sizeUsd, entry, mark, liquidation, toLiquidation: distance(side, mark, liquidation), priceUsd, paidUsd, openFeeCounted: false, exitUsd, netUsd: priceUsd - paidUsd - exitUsd, openedAt: new Date(p.created_at).toISOString(), url: "https://app.pacifica.fi/" };
    });
  },
};
