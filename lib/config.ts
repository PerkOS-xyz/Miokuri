import { msg } from "./i18n";
import { NET } from "./network";
// Brand lives here so the product name is a one-line change. Show tagline, meaning and descriptor with t().
export const BRAND = {
  name: process.env.NEXT_PUBLIC_AGENT_NAME || "Miokuri",
  kanji: process.env.NEXT_PUBLIC_AGENT_KANJI || "見送り",
  seal: process.env.NEXT_PUBLIC_AGENT_SEAL || "見",
  meaning: process.env.NEXT_PUBLIC_AGENT_MEANING || msg("miokuri (mi-o-ku-ri): to watch the market and let a trade go by"),
  descriptor: msg("Copy trading for prediction markets & perps"),
  builtBy: msg("Built by PerkOS"),
  tagline: msg("Copy trading for prediction markets on Solana that tells you what copying costs right now, buys only when what's left after costs clears its bar, and writes a receipt for every yes and every no."),
  /** The official X account. */
  x: process.env.NEXT_PUBLIC_AGENT_X || "PerkOS_Miokuri",
  /**
   * The canonical site, for link previews. Set NEXT_PUBLIC_SITE_URL=https://miokuri.xyz once that domain serves this
   * app (until then previews keep using the deployment's own URL).
   */
  site: process.env.NEXT_PUBLIC_SITE_URL || "",
};

/** Settings of the Solana adapters (lib/venues/pmamm.ts, lib/anchors/solana-memo.ts). The core never reads these. */
export const SOLANA = {
  network: NET.network,
  rpc: process.env.SOLANA_RPC_URL || NET.publicRpc,
  /** The configured network's genesis hash: every signing path refuses an RPC on any other network. */
  genesis: NET.genesis,
  programId: "GV1FMGHRYBjQLaghE5fnGuYCuCcpdt3GD5xEX3TwN16y", // same pm-AMM program on devnet and mainnet
  usdcMint: NET.quoteMint,
  memoProgram: "MemoSq4gqABAXKb96qnH8TysNcWxMyWCqXgDLGmfcHr",
  /** pm-AMM's own app links markets on devnet; on mainnet the explorer page of the market account is used. */
  referenceApp: NET.isMainnet ? "" : "https://pm-amm-devnet.vercel.app",
  explorerTx: NET.tx,
  explorerAccount: NET.account,
};

/** A mainnet rail: small by default, raised only on purpose (MAINNET_<NAME>=<USDC>). Devnet keeps its test-money value. */
const mainnet = (name: string, small: number, devnet: number) => {
  if (!NET.isMainnet) return devnet;
  const v = Number(process.env[`MAINNET_${name}`]);
  return Number.isFinite(v) && v > 0 ? v : small;
};

/** Hard rails. The Strategist can tune inside these bounds; no agent can move them. */
export const RAILS = {
  feeBps: 200, // default venue fee; the venue adapter reports the real one
  minEdgeBpsFloor: 100, // strategy may ask for more edge, never less
  minEdgeBpsCeil: 1500,
  kellyMin: 0.1,
  kellyMax: 0.25,
  maxTradeUsdc: mainnet("MAX_TRADE_USDC", 5, 25),
  maxMarketExposureUsdc: mainnet("MAX_MARKET_USDC", 20, 80),
  maxSourceExposureUsdc: mainnet("MAX_SOURCE_USDC", 20, 80),
  maxDailySpendUsdc: mainnet("MAX_DAILY_USDC", 25, 150),
  maxDailyLossUsdc: mainnet("MAX_DAILY_LOSS_USDC", 15, 60),
  slippageBpsMin: 50,
  slippageBpsMax: 300,
  /** Probability points lost per hour of signal age (latency penalty). */
  latencyPenaltyBpsPerHour: 25,
  maxLatencySec: { market_prob: 300, wallet: 6 * 3600, x_call: 24 * 3600 },
  /** Minimum evidence level a source needs before real execution (below = paper only). */
  minEvidenceToExecute: 3,
  mandateTtlSec: 120,
  mirrorDepositUsdc: mainnet("MIRROR_DEPOSIT_USDC", 20, 100),
  /**
   * Rotation: when no live mirror has this much room left under the market cap, the desk opens the next one by
   * itself (the outside question that moved most in 24 h), up to `maxLiveMirrors`, keeping `mirrorReserveUsdc`
   * in the wallet after the deposit. On a test network it may refill from the faucet first.
   */
  rotateBelowRoomUsdc: 5,
  maxLiveMirrors: mainnet("MAX_LIVE_MIRRORS", 3, 14),
  mirrorReserveUsdc: mainnet("MIRROR_RESERVE_USDC", 10, 60),
};

/**
 * How sure the judge must be before a pasted call becomes a signal. Riskier steps need higher probability:
 * a side that may end in a trade needs 0.8; anything at or above 0.5 promotional is treated as promotional.
 */
export const JUDGE_POLICY = { minSideProb: 0.8, minOnTopic: 0.7, promoAt: 0.5 };

export const MODELS = {
  baseUrl: process.env.LLM_BASE_URL || "https://openrouter.ai/api/v1",
  apiKey: process.env.OPENROUTER_API_KEY || process.env.LLM_API_KEY || "",
  scout: process.env.MODEL_SCOUT || "google/gemini-3.1-flash-lite",
  strategist: process.env.MODEL_STRATEGIST || "anthropic/claude-sonnet-5.5",
  // A model that doesn't refuse orders: the Trader must never refuse to trade inside its mandate (its answer is clamped to the mandate anyway).
  // The Trader spends, so by default it runs on a fixed rule, not a model: the mandate scaled by the source's weight.
  // A model can be switched on with TRADER_MODEL=1 (it is still clamped to the mandate before anything is signed).
  trader: process.env.TRADER_MODEL === "1" ? (process.env.MODEL_TRADER || "cognitivecomputations/dolphin-mistral-24b-venice-edition") : "deterministic rule (no model)",
  auditor: process.env.MODEL_AUDITOR || "openai/gpt-6-luna",
  /** Puts Aun's chat answers in words (lib/chat). Never part of a decision. */
  chat: process.env.MODEL_CHAT || "anthropic/claude-haiku-5.5",
};

/** USD per million tokens [input, output]; used when the provider does not return a cost. */
export const PRICE_PER_M: Record<string, [number, number]> = {
  "google/gemini-3.1-flash-lite": [0.25, 1.5],
  "anthropic/claude-sonnet-5.5": [2, 10],
  "cognitivecomputations/dolphin-mistral-24b-venice-edition": [0.2, 0.9],
  "openai/gpt-6-luna": [0.1, 0.5],
  "anthropic/claude-haiku-5.5": [0.1, 0.5],
};
