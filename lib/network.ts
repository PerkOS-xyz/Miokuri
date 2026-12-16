import { msg } from "./i18n";

/**
 * Which Solana network this deployment runs on, and everything that differs between them. One switch:
 *
 *   NEXT_PUBLIC_SOLANA_NETWORK = "devnet" (default) | "mainnet-beta"
 *
 * Public on purpose: the browser builds and signs transactions and must talk to the same network as the server.
 * Every signing path checks the RPC's genesis hash against this network and refuses on a mismatch, so a wrong RPC
 * URL can never send a transaction to the other network.
 *
 * On mainnet the money is real: the test-money features (faucet, the desk topping up visitors, the browser wallet)
 * are off, the copy says USDC, the rails are small unless raised on purpose, and geoblocking defaults to on.
 */
export type Network = "devnet" | "mainnet-beta";

const raw = (process.env.NEXT_PUBLIC_SOLANA_NETWORK || "devnet").trim();
export const NETWORK: Network = raw === "mainnet-beta" || raw === "mainnet" ? "mainnet-beta" : "devnet";
export const IS_MAINNET = NETWORK === "mainnet-beta";

const GENESIS: Record<Network, string> = {
  devnet: "EtWTRABZaYq6iMfeYKouRu166VU2xqa1wcaWoxPkrZBG",
  "mainnet-beta": "5eykt4UsFv8P8NJdTREpY1vzqKqZKvdpKuc147dw2N9d",
};
const PUBLIC_RPC: Record<Network, string> = { devnet: "https://api.devnet.solana.com", "mainnet-beta": "https://api.mainnet-beta.solana.com" };
/** The quote token: test mUSDC from the pm-AMM devnet faucet, or Circle's USDC on mainnet. Both 6 decimals. */
const QUOTE_MINT: Record<Network, string> = {
  devnet: "3WQ8hCqTNwjrh8WzE2XyoZoUrd1miPcwWfMkmFPUMEWZ",
  "mainnet-beta": "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v",
};

export const NET = {
  network: NETWORK,
  isMainnet: IS_MAINNET,
  /** Short label for badges: "devnet" or "mainnet". */
  label: IS_MAINNET ? "mainnet" : "devnet",
  genesis: GENESIS[NETWORK],
  publicRpc: PUBLIC_RPC[NETWORK],
  quoteMint: QUOTE_MINT[NETWORK],
  /** How the quote token is named in the copy. */
  unit: IS_MAINNET ? "USDC" : "mUSDC",
  /** "test money" on devnet, "USDC" on mainnet: for sentences like "Add test money" / "Add USDC". */
  money: IS_MAINNET ? "USDC" : msg("test money"),
  /** One line for footers and fine print: show it with t(). */
  fine: IS_MAINNET
    ? msg("Real USDC on Solana mainnet. Not financial advice and no promise of returns. Only trade what you can afford to lose.")
    : msg("Test money on Solana devnet: test tokens with no value. Not financial advice and no promise of returns."),
  /** Test-money features: the faucet, the desk topping up a visitor, and a throwaway browser wallet. */
  testMoney: !IS_MAINNET,
  explorerSuffix: IS_MAINNET ? "" : "?cluster=devnet",
  tx: (sig: string) => `https://solscan.io/tx/${sig}${IS_MAINNET ? "" : "?cluster=devnet"}`,
  account: (a: string) => `https://solscan.io/account/${a}${IS_MAINNET ? "" : "?cluster=devnet"}`,
};

/** The public node of the network a receipt was written on ("devnet"/"mainnet"): what a visitor's browser checks it against. */
export const publicRpcOf = (label: string | null | undefined) => PUBLIC_RPC[label === "mainnet" ? "mainnet-beta" : label === "devnet" ? "devnet" : NETWORK];

/** True when this genesis hash is the configured network's. Used by every signing path. */
export const isConfiguredNetwork = (genesis: string) => genesis === NET.genesis;
