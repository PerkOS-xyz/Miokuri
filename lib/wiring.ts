/**
 * Composition root: the one place that knows which adapter stands behind each port.
 * To swap a provider, write an adapter for the port (lib/ports.ts), add it to the table below and
 * set the matching variable. Nothing else in the code changes.
 *
 *   VENUE   pmamm (default)              where the desk trades
 *   SOURCE  polymarket (default)         where outside prices, wallets and fills are read
 *   ANCHOR  solana-memo (default)        where receipt roots are written
 *   LLM     openai-compatible (default)  model provider; LLM_BASE_URL picks the endpoint
 *   JUDGE   auto (default) | typesafe | off   typed judgments (TypeSafe Jev when TYPESAFE_API_KEY is set)
 *   REF     jupiter (default) | off      executable reference price on Solana, evidence in receipts
 *   STORE   auto (default) | file | redis | postgres
 *   AGENT_WALLETS auto (default) | swig | off   the visitor-owned account the autopilot may act in, inside on-chain limits
 */
import type { AgentWallets, Anchor, ExecReference, Judge, LlmProvider, MarketSource, StateStore, Venue } from "./ports";
import { noAgentWallets, swigAgentWallets } from "./agent-wallets/swig";
import { jupiterPredictRef } from "./refs/jupiter-predict";
import { noRef } from "./refs/off";
import { pmAmmVenue } from "./venues/pmamm";
import { polymarketSource } from "./sources/polymarket";
import { solanaMemoAnchor } from "./anchors/solana-memo";
import { openAiCompatible } from "./llm/openai-compatible";
import { typeSafeJudge } from "./judges/typesafe";
import { noJudge } from "./judges/off";
import { fileStore } from "./stores/file";
import { redisStore } from "./stores/redis";
import { postgresStore } from "./stores/postgres";

const env = (name: string, fallback: string) => (process.env[name] || fallback).toLowerCase();
function pick<T>(kind: string, table: Record<string, () => T>, id: string): T {
  const make = table[id];
  if (!make) throw new Error(`unknown ${kind} "${id}": available ${Object.keys(table).join(", ")}`);
  return make();
}

const VENUES: Record<string, () => Venue> = { pmamm: () => pmAmmVenue };
const SOURCES: Record<string, () => MarketSource> = { polymarket: () => polymarketSource };
const ANCHORS: Record<string, () => Anchor> = { "solana-memo": () => solanaMemoAnchor };
const LLMS: Record<string, () => LlmProvider> = { "openai-compatible": () => openAiCompatible() };
const JUDGES: Record<string, () => Judge> = {
  typesafe: () => typeSafeJudge(),
  off: () => noJudge,
  auto: () => (process.env.TYPESAFE_API_KEY ? typeSafeJudge() : noJudge),
};

const REFS: Record<string, () => ExecReference> = { jupiter: () => jupiterPredictRef, off: () => noRef };
const AGENT_WALLETS: Record<string, () => AgentWallets> = {
  swig: () => swigAgentWallets,
  off: () => noAgentWallets,
  auto: () => (swigAgentWallets.live() ? swigAgentWallets : noAgentWallets),
};

const REDIS_URL = process.env.KV_REST_API_URL || process.env.UPSTASH_REDIS_REST_URL || "";
const REDIS_TOKEN = process.env.KV_REST_API_TOKEN || process.env.UPSTASH_REDIS_REST_TOKEN || "";
const PG_URL = process.env.DATABASE_URL || process.env.POSTGRES_URL || "";
const STORES: Record<string, () => StateStore> = {
  file: () => fileStore,
  redis: () => { if (!REDIS_URL || !REDIS_TOKEN) throw new Error("STORE=redis needs KV_REST_API_URL and KV_REST_API_TOKEN"); return redisStore(REDIS_URL, REDIS_TOKEN); },
  postgres: () => { if (!PG_URL) throw new Error("STORE=postgres needs DATABASE_URL"); return postgresStore(PG_URL); },
  auto: () => (REDIS_URL && REDIS_TOKEN ? redisStore(REDIS_URL, REDIS_TOKEN) : PG_URL ? postgresStore(PG_URL) : fileStore),
};

const chosen: { venue?: Venue; source?: MarketSource; anchor?: Anchor; llm?: LlmProvider; judge?: Judge; store?: StateStore; ref?: ExecReference; agents?: AgentWallets } = {};
const w = () => chosen;

export const venue = (): Venue => (w().venue ??= pick("VENUE", VENUES, env("VENUE", "pmamm")));
export const source = (): MarketSource => (w().source ??= pick("SOURCE", SOURCES, env("SOURCE", "polymarket")));
/**
 * The adapter a saved mirror was opened with, whatever SOURCE says today: a mirror's market ids only mean
 * something to the source they came from. Throws when this build has no adapter for that id.
 */
export function sourceById(id: string): MarketSource {
  const make = SOURCES[String(id).toLowerCase()];
  if (!make) throw new Error(`no market-source adapter for "${id}" (available: ${Object.keys(SOURCES).join(", ")}): this mirror cannot be read`);
  return make();
}
export const anchor = (): Anchor => (w().anchor ??= pick("ANCHOR", ANCHORS, env("ANCHOR", "solana-memo")));
export const llm = (): LlmProvider => (w().llm ??= pick("LLM", LLMS, env("LLM", "openai-compatible")));
export const judge = (): Judge => (w().judge ??= pick("JUDGE", JUDGES, env("JUDGE", "auto")));
export const execRef = (): ExecReference => (w().ref ??= pick("REF", REFS, env("REF", "jupiter")));
export const stateStore = (): StateStore => (w().store ??= pick("STORE", STORES, env("STORE", "auto")));
export const agentWallets = (): AgentWallets => (w().agents ??= pick("AGENT_WALLETS", AGENT_WALLETS, env("AGENT_WALLETS", "auto")));
