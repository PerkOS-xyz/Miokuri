import { distance, getJson, need, orNull, type PositionSource } from "./types";

export const PHOENIX = process.env.PHOENIX_URL || "https://perp-api.phoenix.trade";
interface Market { symbol: string; baseLotsDecimals: number; takerFee: number }
interface Ui { ui: string }
interface Sub {
  positions: { symbol: string; basePositionLots: string; entryPriceUsd: string; unsettledFundingQuoteLots: string; accumulatedFundingQuoteLots: string }[];
  margin?: { positions?: Record<string, { positionValue: Ui; liquidationPrice: Ui }> };
}
interface State { snapshot: { takerFeeOverrideMultiplier?: number; subaccounts?: Sub[] } }

const g = globalThis as unknown as { __phxMarkets?: { at: number; by: Map<string, Market> } };
async function markets(): Promise<Map<string, Market>> {
  if (g.__phxMarkets && Date.now() - g.__phxMarkets.at < 600_000) return g.__phxMarkets.by;
  const by = new Map((await getJson<Market[]>(`${PHOENIX}/v1/view/exchange/markets`)).map((m) => [m.symbol, m]));
  g.__phxMarkets = { at: Date.now(), by };
  return by;
}

/** Phoenix perps. Sizes come in lots; funding is negative when the position pays it. */
export const phoenixPerps: PositionSource = {
  id: "phoenix",
  name: "Phoenix",
  async read(wallet) {
    const [{ snapshot }, by] = await Promise.all([getJson<State>(`${PHOENIX}/v1/trader/state/${wallet}`), markets()]);
    if (!snapshot) throw new Error("unreadable answer");
    return (snapshot.subaccounts ?? []).flatMap((s) => (s.positions ?? []).filter((p) => need(p.basePositionLots, "size") !== 0).map((p) => {
      const m = by.get(p.symbol), risk = s.margin?.positions?.[p.symbol];
      if (!m || !risk) throw new Error(`unreadable market ${p.symbol}`);
      const lots = need(p.basePositionLots, "size"), size = Math.abs(lots) / 10 ** m.baseLotsDecimals, side = lots > 0 ? ("long" as const) : ("short" as const);
      const sizeUsd = Math.abs(need(risk.positionValue.ui, "value")), mark = sizeUsd / size, entry = need(p.entryPriceUsd, "entry");
      const liq = orNull(risk.liquidationPrice.ui), liquidation = liq != null && liq > 0 ? liq : null;
      const priceUsd = (mark - entry) * size * (lots > 0 ? 1 : -1);
      const paidUsd = -(need(p.accumulatedFundingQuoteLots, "funding") + need(p.unsettledFundingQuoteLots, "funding")) / 1e6;
      const exitUsd = sizeUsd * m.takerFee * (snapshot.takerFeeOverrideMultiplier ?? 1);
      return { kind: "perp" as const, venue: "phoenix", venueName: "Phoenix", symbol: p.symbol, side, sizeUsd, entry, mark, liquidation, toLiquidation: distance(side, mark, liquidation), priceUsd, paidUsd, openFeeCounted: false, exitUsd, netUsd: priceUsd - paidUsd - exitUsd, openedAt: null, url: `https://www.phoenix.trade/` };
    }));
  },
};
