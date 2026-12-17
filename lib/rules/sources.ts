import { createHash } from "node:crypto";
import { PHOENIX } from "../positions/phoenix";
import { getJson, num } from "../positions/types";
import { plain } from "./diff";
import type { Market } from "./types";

/** Where the terms are read. Each one throws when it can't be read in full: half a list would look like markets disappearing. */
export interface RuleSource { venue: string; name: string; read(): Promise<Market[]> }

interface PhoenixMarket {
  symbol: string; marketStatus: string; takerFee: number; makerFee: number; isolatedOnly: boolean; fundingIntervalSeconds: number;
  leverageTiers: { maxLeverage: number; maxSizeBaseLots: number }[]; riskFactors: { maintenance: number }; metadata: { name?: string; earningsDatesV2?: { date: string; time?: string }[] };
}
const known = (o: Market["terms"]): Market["terms"] => Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined && !(typeof v === "number" && Number.isNaN(v))));

export const phoenixRules: RuleSource = {
  venue: "phoenix", name: "Phoenix",
  async read() {
    const rows = await getJson<PhoenixMarket[]>(`${PHOENIX}/v1/view/exchange/markets`, 15_000);
    return rows.map((m) => ({
      venue: "phoenix", id: m.symbol, name: m.metadata?.name ?? m.symbol,
      terms: known({
        status: m.marketStatus, maxLeverage: num(m.leverageTiers?.[0]?.maxLeverage), tiers: (m.leverageTiers ?? []).filter((t) => t.maxLeverage > 1).map((t) => `${t.maxLeverage}x≤${t.maxSizeBaseLots}`).join(" "),
        // What must stay in the account, as a share of the margin asked to open.
        maintenance: num(m.riskFactors?.maintenance), takerFee: num(m.takerFee), makerFee: num(m.makerFee), isolatedOnly: !!m.isolatedOnly, fundingEvery: num(m.fundingIntervalSeconds),
        earnings: m.metadata?.earningsDatesV2?.[0]?.date ?? null,
      }),
    }));
  },
};

interface GumMarket { symbol: string; maxLeverage: number; makerFeeBps: number; takerFeeBps: number; liquidationFeeBps: number; riskTiers: { maxLeverage: number; notionalCapUsd: string; maintenanceMarginRatioBps: number }[] }
export const gumRules: RuleSource = {
  venue: "gum", name: "Jupiter Beta markets (GUM)",
  async read() {
    const a = await getJson<GumMarket[] | { markets: GumMarket[] }>(`${process.env.GUM_URL || "https://api.gum.ag/app/v1"}/perps/markets`, 15_000);
    return (Array.isArray(a) ? a : a.markets).map((m) => ({
      venue: "gum", id: m.symbol, name: m.symbol,
      terms: known({ maxLeverage: num(m.maxLeverage), takerFee: num(m.takerFeeBps) / 1e4, makerFee: num(m.makerFeeBps) / 1e4, liquidationFee: num(m.liquidationFeeBps) / 1e4, maintenance: num(m.riskTiers?.[0]?.maintenanceMarginRatioBps) / 100, tiers: (m.riskTiers ?? []).map((t) => `${t.maxLeverage}x≤$${t.notionalCapUsd}`).join(" ") }),
    }));
  },
};

interface PacificaMarket { symbol: string; max_leverage: number; isolated_only: boolean }
export const pacificaRules: RuleSource = {
  venue: "pacifica", name: "Pacifica",
  async read() {
    const a = await getJson<{ success: boolean; data: PacificaMarket[] }>(`${process.env.PACIFICA_URL || "https://api.pacifica.fi/api/v1"}/info`, 15_000);
    if (!a.success) throw new Error("unreadable answer");
    return a.data.map((m) => ({ venue: "pacifica", id: m.symbol, name: m.symbol, terms: known({ maxLeverage: num(m.max_leverage), isolatedOnly: !!m.isolated_only }) }));
  },
};

const MINTS: [string, string][] = [["SOL", "So11111111111111111111111111111111111111112"], ["ETH", "7vfCXTUXx5WJV5JADk17DUJ4ksgau7utNKj4b963voxs"], ["BTC", "3NZ9JMVBmGAqocybic2c7LQCJScmgsAZ6vQqTDzcqmJh"]];
export const jupiterRules: RuleSource = {
  venue: "jupiter", name: "Jupiter Perps",
  read: () => Promise.all(MINTS.map(async ([id, mint]) => {
    const p = await getJson<{ openFeePercent: string }>(`${process.env.JUPITER_PERPS_URL || "https://perps-api.jup.ag"}/v1/pool-info?mint=${mint}`);
    return { venue: "jupiter", id, name: id, terms: known({ takerFee: num(p.openFeePercent) / 100 }) };
  })),
};

export const PERP_RULES: RuleSource[] = [phoenixRules, gumRules, pacificaRules, jupiterRules];

interface GammaMarket { id: string; question: string; description?: string; resolutionSource?: string; endDate?: string; umaResolutionStatuses?: string; closed?: boolean; events?: { title?: string }[] }
const GAMMA = process.env.POLYMARKET_GAMMA_URL || "https://gamma-api.polymarket.com";
const CHUNK = 40;

/** A dispute counts while it is the last word: "disputed" and then "resolved" is over. */
export function disputed(statuses: string | undefined): boolean {
  try { const l = JSON.parse(statuses || "[]") as string[]; return l.at(-1) === "disputed"; } catch { return false; }
}
export function questionOf(m: GammaMarket): Market {
  const text = plain(m.description ?? "");
  return {
    venue: "jupiter-predict", id: `POLY-${m.id}`, name: m.question, text,
    terms: { rules: createHash("sha256").update(text).digest("hex").slice(0, 24), source: plain(m.resolutionSource ?? ""), closes: m.endDate ?? null, dispute: disputed(m.umaResolutionStatuses) },
  };
}

/** The questions people hold on Solana, read at Polymarket, where their payout is decided. Ended ones come back in `ended`. */
export async function readQuestions(ids: string[]): Promise<{ markets: Market[]; ended: string[]; unread: number }> {
  const want = ids.map((i) => i.match(/^POLY-(\d+)$/)?.[1]).filter((x): x is string => !!x), chunks: string[][] = [];
  for (let i = 0; i < want.length; i += CHUNK) chunks.push(want.slice(i, i + CHUNK));
  const markets: Market[] = [], ended: string[] = [];
  let unread = 0;
  const one = async (c: string[]) => {
    const q = c.map((i) => `id=${i}`).join("&");
    const open = await getJson<GammaMarket[]>(`${GAMMA}/markets?${q}&limit=${CHUNK}&closed=false`, 15_000).catch(() => null);
    if (!open) { unread += c.length; return; }
    markets.push(...open.map(questionOf));
    const rest = c.filter((i) => !open.some((m) => String(m.id) === i));
    if (!rest.length) return;
    // Not among the open ones: ended, if Polymarket says so. Otherwise it wasn't read.
    const done = await getJson<GammaMarket[]>(`${GAMMA}/markets?${rest.map((i) => `id=${i}`).join("&")}&limit=${CHUNK}&closed=true`, 15_000).catch(() => []);
    ended.push(...done.map((m) => `POLY-${m.id}`));
    unread += rest.length - done.length;
  };
  for (let i = 0; i < chunks.length; i += 4) await Promise.all(chunks.slice(i, i + 4).map(one));
  return { markets, ended, unread };
}
