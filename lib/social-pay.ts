import { PublicKey, type TransactionInstruction } from "@solana/web3.js";
import { createAssociatedTokenAccountIdempotentInstruction, createTransferInstruction, getAssociatedTokenAddressSync } from "@solana/spl-token";
import { splitPayment } from "./social";

/**
 * A paid follow, as the follower signs it: the creator's share and Miokuri's share of the price, in one transaction
 * from the follower's own wallet (their accounts are opened if needed, paid by the follower). Shared by the browser
 * and the devnet check, so the transaction tested is the one users sign.
 */
export function subscribeIxs(a: { payer: PublicKey; creator: PublicKey; treasury: PublicKey; mint: PublicKey; priceUsdc: number }): TransactionInstruction[] {
  const split = splitPayment(a.priceUsdc);
  const ata = (o: PublicKey) => getAssociatedTokenAddressSync(a.mint, o, true);
  return [
    createAssociatedTokenAccountIdempotentInstruction(a.payer, ata(a.creator), a.creator, a.mint),
    createAssociatedTokenAccountIdempotentInstruction(a.payer, ata(a.treasury), a.treasury, a.mint),
    createTransferInstruction(ata(a.payer), ata(a.creator), a.payer, BigInt(Math.round(split.creator * 1e6))),
    createTransferInstruction(ata(a.payer), ata(a.treasury), a.payer, BigInt(Math.round(split.miokuri * 1e6))),
  ];
}
