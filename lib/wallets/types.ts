import type { PublicKey, TransactionInstruction } from "@solana/web3.js";
import type { PmAmmClient } from "@pm-amm/sdk";
import type { Balances } from "../burner/burner";

/**
 * Port: the wallet a visitor trades from, in the browser. The visitor panel only talks to this shape, so the way
 * a wallet is obtained is an adapter: a key kept in this browser (`useBrowserWallet`) or the visitor's own wallet
 * connected through Dynamic (`useDynamicWallet`). Every adapter signs on devnet only.
 */
export interface VisitorWallet {
  kind: "browser" | "dynamic";
  /** What to call it in the UI: "Browser wallet", "Phantom", "Email wallet"... Show it with t(). */
  label: string;
  /** "idle" means not connected yet (the visitor still has to choose or sign in). */
  status: "idle" | "loading" | "funding" | "ready" | "error";
  error: string | null;
  publicKey: PublicKey | null;
  /** A pm-AMM client that signs with this wallet, once connected. */
  client: PmAmmClient | null;
  balances: Balances | null;
  refresh(): Promise<void>;
  /** Ask the devnet faucet for test funds. */
  fund(): Promise<void>;
  /** Signs a text message (no transaction, no funds); resolves with the signature, base64 or base58. */
  signMessage(text: string): Promise<string>;
  /** Signs and sends one devnet transaction made of these instructions, paid by this wallet; resolves with its id once confirmed. */
  sendInstructions(ixs: TransactionInstruction[]): Promise<string>;
  connect?(): void;
  disconnect?(): void;
}
