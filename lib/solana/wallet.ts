import { NET } from "../network";
import fs from "node:fs";
import path from "node:path";
import { Connection, Keypair } from "@solana/web3.js";
import { SOLANA } from "../config";

/** The agent's Solana connection and keypair, shared by the Solana adapters (venue, anchor). */
const g = globalThis as unknown as { __solWallet?: { conn: Connection; kp: Keypair; devnetOk?: boolean } };

function loadKeypair(): Keypair {
  const env = process.env.AGENT_SECRET_KEY;
  if (env) return Keypair.fromSecretKey(Uint8Array.from(JSON.parse(env)));
  // Each network has its own local key file: a mainnet desk never falls back to the devnet key.
  const file = path.join(process.cwd(), ".keys", NET.isMainnet ? "agent-mainnet.json" : "agent-devnet.json");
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
