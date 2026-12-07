import { PublicKey, Transaction, TransactionInstruction, sendAndConfirmTransaction } from "@solana/web3.js";
import { SOLANA } from "../config";
import type { Anchor } from "../ports";
import { assertNetwork, solWallet } from "../solana/wallet";

/** Anchor adapter: one Memo-program transaction per receipt root. Works for refusals too: a provable "no action". */
export const solanaMemoAnchor: Anchor = {
  id: "solana-memo",
  name: "Solana Memo",
  network: "devnet",
  async anchor(text) {
    await assertNetwork();
    const { conn, kp } = solWallet();
    const ix = new TransactionInstruction({
      programId: new PublicKey(SOLANA.memoProgram),
      keys: [{ pubkey: kp.publicKey, isSigner: true, isWritable: false }],
      data: Buffer.from(text, "utf8"),
    });
    return sendAndConfirmTransaction(conn, new Transaction().add(ix), [kp], { commitment: "confirmed" });
  },
  url: SOLANA.explorerTx,
};
