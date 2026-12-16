import { Keypair, PublicKey, Transaction, TransactionInstruction, sendAndConfirmTransaction } from "@solana/web3.js";
import bs58 from "bs58";
import { SOLANA } from "../config";
import { NET } from "../network";
import type { Anchor } from "../ports";
import { assertNetwork, solWallet } from "../solana/wallet";

/** A Solana secret key as a JSON array of bytes, or in base58 as wallets export it. Errors never repeat the value. */
export function parseSecretKey(raw: string): Keypair {
  const s = raw.trim();
  try { return Keypair.fromSecretKey(s.startsWith("[") ? Uint8Array.from(JSON.parse(s) as number[]) : bs58.decode(s)); }
  catch { throw new Error("ANCHOR_SECRET_KEY is not a Solana secret key (JSON array or base58)"); }
}

/**
 * The wallet that signs the memos. ANCHOR_SECRET_KEY names one that only ever holds cents of SOL for network fees, so
 * a leaked server key could not reach anything else; without it the desk's own wallet signs, as on devnet.
 */
let own: Keypair | null = null;
const signer = (): Keypair => {
  const raw = process.env.ANCHOR_SECRET_KEY;
  return raw ? (own ??= parseSecretKey(raw)) : solWallet().kp;
};
export const anchorAddress = (): PublicKey => signer().publicKey;

/** Anchor adapter: one Memo-program transaction per receipt root. Works for refusals too: a provable "no action". */
export const solanaMemoAnchor: Anchor = {
  id: "solana-memo",
  name: "Solana Memo",
  network: NET.label,
  async anchor(text) {
    await assertNetwork();
    const { conn } = solWallet();
    const kp = signer();
    const ix = new TransactionInstruction({
      programId: new PublicKey(SOLANA.memoProgram),
      keys: [{ pubkey: kp.publicKey, isSigner: true, isWritable: false }],
      data: Buffer.from(text, "utf8"),
    });
    return sendAndConfirmTransaction(conn, new Transaction().add(ix), [kp], { commitment: "confirmed" });
  },
  url: SOLANA.explorerTx,
};
