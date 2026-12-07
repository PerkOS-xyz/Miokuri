// Brand lives here so the product name is a one-line change.
export const BRAND = {
  name: process.env.NEXT_PUBLIC_AGENT_NAME || "Miokuri",
  kanji: process.env.NEXT_PUBLIC_AGENT_KANJI || "見送り",
  seal: process.env.NEXT_PUBLIC_AGENT_SEAL || "見",
  meaning: process.env.NEXT_PUBLIC_AGENT_MEANING || "miokuri (mi-o-ku-ri): to watch the market and let a trade go by",
  descriptor: "The Solana Trading Agent",
  builtBy: "Built by PerkOS",
  tagline: "Copies an outside signal only when the edge still clears the cost of copying, and keeps a receipt for every decision, including every no.",
  /** The official X account. */
  x: process.env.NEXT_PUBLIC_AGENT_X || "MiokuriMarket",
  /**
   * The canonical site, for link previews. Set NEXT_PUBLIC_SITE_URL=https://miokuri.xyz once that domain serves this
   * app (until then previews keep using the deployment's own URL).
   */
  site: process.env.NEXT_PUBLIC_SITE_URL || "",
};

/** Settings of the Solana adapters (lib/venues/pmamm.ts, lib/anchors/solana-memo.ts). The core never reads these. */
export const SOLANA = {
  rpc: process.env.SOLANA_RPC_URL || "https://api.devnet.solana.com",
  devnetGenesis: "EtWTRABZaYq6iMfeYKouRu166VU2xqa1wcaWoxPkrZBG",
  programId: "GV1FMGHRYBjQLaghE5fnGuYCuCcpdt3GD5xEX3TwN16y",
  usdcMint: "3WQ8hCqTNwjrh8WzE2XyoZoUrd1miPcwWfMkmFPUMEWZ",
  memoProgram: "MemoSq4gqABAXKb96qnH8TysNcWxMyWCqXgDLGmfcHr",
  referenceApp: "https://pm-amm-devnet.vercel.app",
  explorerTx: (sig: string) => `https://solscan.io/tx/${sig}?cluster=devnet`,
  explorerAccount: (a: string) => `https://solscan.io/account/${a}?cluster=devnet`,
};

/** Hard rails. The Strategist can tune inside these bounds; no agent can move them. */
export const RAILS = {
  feeBps: 200, // default venue fee; the venue adapter reports the real one
  minEdgeBpsFloor: 100, // strategy may ask for more edge, never less
  minEdgeBpsCeil: 1500,
  kellyMin: 0.1,
  kellyMax: 0.25,
  maxTradeUsdc: 25,
  maxMarketExposureUsdc: 80,
  maxSourceExposureUsdc: 80,
  maxDailySpendUsdc: 150,
  maxDailyLossUsdc: 60,
  slippageBpsMin: 50,
  slippageBpsMax: 300,
  /** Probability points lost per hour of signal age (latency penalty). */
  latencyPenaltyBpsPerHour: 25,
  maxLatencySec: { market_prob: 300, wallet: 6 * 3600, x_call: 24 * 3600 },
  /** Minimum evidence level a source needs before real execution (below = paper only). */
  minEvidenceToExecute: 3,
  mandateTtlSec: 120,
  mirrorDepositUsdc: 100,
  /**
   * Rotation: when no live mirror has this much room left under the market cap, the desk opens the next one by
   * itself (the outside question that moved most in 24 h), up to `maxLiveMirrors`, keeping `mirrorReserveUsdc`
   * in the wallet after the deposit. On a test network it may refill from the faucet first.
   */
  rotateBelowRoomUsdc: 5,
  maxLiveMirrors: 14,
  mirrorReserveUsdc: 60,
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
  // Uncensored model: the Trader must never refuse to trade inside its mandate.
  trader: process.env.MODEL_TRADER || "cognitivecomputations/dolphin-mistral-24b-venice-edition",
  auditor: process.env.MODEL_AUDITOR || "openai/gpt-6-luna",
};

/** USD per million tokens [input, output]; used when the provider does not return a cost. */
export const PRICE_PER_M: Record<string, [number, number]> = {
  "google/gemini-3.1-flash-lite": [0.25, 1.5],
  "anthropic/claude-sonnet-5.5": [2, 10],
  "cognitivecomputations/dolphin-mistral-24b-venice-edition": [0.2, 0.9],
  "openai/gpt-6-luna": [0.1, 0.5],
};
