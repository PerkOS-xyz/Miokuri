import { NET } from "../network";
import fs from "node:fs";
import { KEYS_DIR, keyFile } from "../keys";
import { Connection, Keypair } from "@solana/web3.js";
import { SOLANA } from "../config";

/** The agent's Solana connection and keypair, shared by the Solana adapters (venue, anchor). */
const g = globalThis as unknown as { __solWallet?: { conn: Connection; kp: Keypair; devnetOk?: boolean } };

function loadKeypair(): Keypair {
  const env = process.env.AGENT_SECRET_KEY;
  if (env) return Keypair.fromSecretKey(Uint8Array.from(JSON.parse(env)));
  // Each network has its own local key file: a mainnet desk never falls back to the devnet key, and a mainnet key is
  // only read from outside the repository (lib/keys.ts).
  const name = NET.isMainnet ? "agent-mainnet.json" : "agent-devnet.json";
  const file = keyFile(name);
  if (!file) throw new Error(`no agent key: set AGENT_SECRET_KEY or put ${name} in ${KEYS_DIR}`);
  return Keypair.fromSecretKey(Uint8Array.from(JSON.parse(fs.readFileSync(file, "utf8"))));
}

export function solWallet() {
  if (!g.__solWallet) g.__solWallet = { conn: new Connection(SOLANA.rpc, "confirmed"), kp: loadKeypair() };
  return g.__solWallet;
}

/** Program ids are the same on every network. Refuse to sign anything unless the RPC is the configured network. */
export async function assertNetwork(): Promise<void> {
  const s = solWallet();
  if (s.devnetOk) return;
  const genesis = await s.conn.getGenesisHash();
  if (genesis !== SOLANA.genesis) throw new Error(`RPC is not ${SOLANA.network}: refusing to sign`);
  s.devnetOk = true;
}

const DEVNET_GENESIS = "EtWTRABZaYq6iMfeYKouRu166VU2xqa1wcaWoxPkrZBG";
/**
 * For test scripts only: refuse unless BOTH the configuration and the RPC are devnet. A script that hands out the
 * desk's tokens to throwaway wallets must never run against mainnet, whatever NEXT_PUBLIC_SOLANA_NETWORK says.
 */
export async function assertDevnetOnly(): Promise<void> {
  if (NET.isMainnet) throw new Error("test scripts run on devnet only: NEXT_PUBLIC_SOLANA_NETWORK is mainnet");
  const genesis = await solWallet().conn.getGenesisHash();
  if (genesis !== DEVNET_GENESIS) throw new Error("test scripts run on devnet only: this RPC is not devnet");
  await assertNetwork();
}
