import { distance, getJson, need, orNull, type PositionSource } from "./types";

const BASE = process.env.GUM_URL || "https://api.gum.ag/app/v1";
interface Row { symbol: string; side: string; size: string; avgEntryPrice: string; markPrice: string; liquidationPrice: string | null; unrealizedPnl: string }
interface Fee { symbol: string; takerFeeBps: number }
interface Account { exists: boolean; subaccounts: { positions: Row[] }[] }

/** GUM: the order book behind Jupiter's Beta markets, stock perps included. It doesn't say which way its funding figure counts, so funding is left out. */
export const gumPerps: PositionSource = {
  id: "gum",
  name: "Jupiter Beta markets (GUM)",
  async read(wallet) {
    const a = await getJson<Account>(`${BASE}/perps/accounts/${wallet}`), open = (a.subaccounts ?? []).some((s) => s.positions?.length);
    const fees = open ? await getJson<Fee[] | { markets: Fee[] }>(`${BASE}/perps/markets`).catch(() => []) : [], list = Array.isArray(fees) ? fees : fees.markets;
    if (!Array.isArray(a.subaccounts)) throw new Error("unreadable answer");
    return a.subaccounts.flatMap((s) => s.positions ?? []).filter((p) => need(p.size, "size") !== 0).map((p) => {
      const side = /short|sell|ask/i.test(p.side) ? ("short" as const) : ("long" as const);
      const size = Math.abs(need(p.size, "size")), mark = need(p.markPrice, "price"), liq = orNull(p.liquidationPrice);
      const liquidation = liq != null && liq > 0 ? liq : null, sizeUsd = size * mark, fee = orNull(list.find((m) => m.symbol === p.symbol)?.takerFeeBps);
      return {
        kind: "perp" as const, venue: "gum", venueName: "Jupiter Beta markets (GUM)", symbol: String(p.symbol), side, sizeUsd, entry: need(p.avgEntryPrice, "entry"), mark,
        liquidation, toLiquidation: distance(side, mark, liquidation), priceUsd: need(p.unrealizedPnl, "result"), paidUsd: null, openFeeCounted: false, exitUsd: fee == null ? null : (sizeUsd * fee) / 1e4, netUsd: null, openedAt: null, url: "https://jup.ag/perps",
      };
    });
  },
};
