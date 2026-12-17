import { getJson, need, orNull, type PositionSource } from "./types";

const BASE = process.env.JUPITER_PREDICT_URL || "https://api.jup.ag/prediction/v1";
interface Row {
  marketId: string; eventId: string; isYes: boolean; contractsDecimal: string; totalCostUsd: string; valueUsd: string | null; sellPriceUsd: string | null; claimable: boolean; claimed: boolean; payoutUsd: string | null; openedAt: number;
  eventMetadata?: { title?: string }; marketMetadata?: { title?: string; status?: string; closeTime?: number };
}

/** Jupiter Prediction: Polymarket's questions, held from a Solana wallet. Amounts come in millionths of a dollar. */
export const jupiterPredictions: PositionSource = {
  id: "jupiter-predict",
  name: "Jupiter Prediction",
  async read(wallet) {
    const { data } = await getJson<{ data: Row[] }>(`${BASE}/positions?ownerPubkey=${wallet}&start=0&end=100`);
    if (!Array.isArray(data)) throw new Error("unreadable answer");
    return data.filter((p) => !p.claimed && need(p.contractsDecimal, "shares") > 0).map((p) => {
      const shares = need(p.contractsDecimal, "shares"), costUsd = need(p.totalCostUsd, "cost") / 1e6, open = p.marketMetadata?.status === "open";
      const sell = orNull(p.sellPriceUsd), sellUsd = open && sell != null && sell > 0 ? (sell / 1e6) * shares : null, claimUsd = p.claimable ? (orNull(p.payoutUsd) ?? 0) / 1e6 : 0;
      return {
        kind: "prediction" as const, venue: "jupiter-predict", venueName: "Jupiter Prediction", marketId: p.marketId, event: p.eventMetadata?.title ?? "", question: p.marketMetadata?.title ?? "",
        side: p.isYes ? ("yes" as const) : ("no" as const), shares, costUsd, valueUsd: (orNull(p.valueUsd) ?? 0) / 1e6, sellUsd, open, closesAt: p.marketMetadata?.closeTime ? new Date(p.marketMetadata.closeTime * 1000).toISOString() : null, claimUsd,
        netUsd: claimUsd ? claimUsd - costUsd : sellUsd == null ? null : sellUsd - costUsd, openedAt: p.openedAt ? new Date(p.openedAt * 1000).toISOString() : null, url: `https://jup.ag/prediction/${p.eventId}`,
      };
    });
  },
};
