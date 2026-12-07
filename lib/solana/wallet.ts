import fs from "node:fs";
import path from "node:path";
import { Connection, Keypair } from "@solana/web3.js";
import { SOLANA } from "../config";

/** The agent's Solana connection and keypair, shared by the Solana adapters (venue, anchor). */
const g = globalThis as unknown as { __solWallet?: { conn: Connection; kp: Keypair; devnetOk?: boolean } };

function loadKeypair(): Keypair {
  const env = process.env.AGENT_SECRET_KEY;
  if (env) return Keypair.fromSecretKey(Uint8Array.from(JSON.parse(env)));
  const file = path.join(process.cwd(), ".keys", "agent-devnet.json");
  return Keypair.fromSecretKey(Uint8Array.from(JSON.parse(fs.readFileSync(file, "utf8"))));
}

export function solWallet() {
  if (!g.__solWallet) g.__solWallet = { conn: new Connection(SOLANA.rpc, "confirmed"), kp: loadKeypair() };
  return g.__solWallet;
}

/** Program ids are the same on mainnet. Refuse to sign anything unless the RPC is devnet. */
export async function assertDevnet(): Promise<void> {
  const s = solWallet();
  if (s.devnetOk) return;
  const genesis = await s.conn.getGenesisHash();
  if (genesis !== SOLANA.devnetGenesis) throw new Error("RPC is not devnet: refusing to sign");
  s.devnetOk = true;
}
