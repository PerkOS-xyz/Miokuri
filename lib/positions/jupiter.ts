import { distance, getJson, need, type PositionSource } from "./types";

const BASE = process.env.JUPITER_PERPS_URL || "https://perps-api.jup.ag";
interface Row { asset: string; side: string; sizeUsd: string; collateralUsd: string; entryPriceUsd: string; markPriceUsd: string; liquidationPriceUsd: string; openFeesUsd: string; closeFeesUsd: string; borrowFeesUsd: string; pnlBeforeFeesUsd: string; pnlAfterFeesUsd: string; createdTime: number }

/** Jupiter Perps, the SOL, ETH and BTC markets that trade against the JLP pool. Amounts come in millionths of a dollar. */
export const jupiterPerps: PositionSource = {
  id: "jupiter",
  name: "Jupiter Perps",
  async read(wallet) {
    const { dataList } = await getJson<{ dataList: Row[] }>(`${BASE}/v2/positions?walletAddress=${wallet}`);
    if (!Array.isArray(dataList)) throw new Error("unreadable answer");
    return dataList.map((p) => {
      const side = p.side === "short" ? ("short" as const) : ("long" as const), usd = (x: string, what: string) => need(x, what) / 1e6;
      const mark = usd(p.markPriceUsd, "price"), liq = usd(p.liquidationPriceUsd, "liquidation price");
      const liquidation = liq > 0 ? liq : null;
      return {
        kind: "perp" as const, venue: "jupiter", venueName: "Jupiter Perps", symbol: String(p.asset), side,
        sizeUsd: usd(p.sizeUsd, "size"), entry: usd(p.entryPriceUsd, "entry"), mark, liquidation, toLiquidation: distance(side, mark, liquidation),
        priceUsd: usd(p.pnlBeforeFeesUsd, "result"), paidUsd: usd(p.openFeesUsd, "fees") + usd(p.borrowFeesUsd, "fees"), openFeeCounted: true, exitUsd: usd(p.closeFeesUsd, "fees"),
        netUsd: usd(p.pnlAfterFeesUsd, "result"), openedAt: p.createdTime ? new Date(p.createdTime * 1000).toISOString() : null, url: "https://jup.ag/perps",
      };
    });
  },
};
