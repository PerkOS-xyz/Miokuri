/**
 * A paid follow on devnet, built by the same function the browser uses (lib/social-pay.ts), then checked the way
 * /api/social checks it (venue.verifyPayment): the creator got 80%, Miokuri's fee account the rest, signed by the
 * follower. A fresh keypair stands in for each wallet. Run:
 *   node --import ./tests/reg.mjs --experimental-strip-types --no-warnings scripts/subscribe-e2e.mts
 * Prints only public addresses and transaction ids.
 */
import { Keypair, PublicKey, SystemProgram, Transaction, sendAndConfirmTransaction } from "@solana/web3.js";
import { createAssociatedTokenAccountIdempotentInstruction, createTransferInstruction, getAssociatedTokenAddressSync } from "@solana/spl-token";
import { subscribeIxs } from "../lib/social-pay.ts";
import { splitPayment } from "../lib/social.ts";
import { feeConfig } from "../lib/fees.ts";
import { pmAmmVenue as v } from "../lib/venues/pmamm.ts";
import { solWallet, assertDevnetOnly } from "../lib/solana/wallet.ts";

await assertDevnetOnly();
const { conn, kp: desk } = solWallet();
const follower = Keypair.generate(), creator = Keypair.generate().publicKey;
const usdc = new PublicKey(v.agentScope!().quoteMint), treasury = new PublicKey(feeConfig().wallet);
const price = 5;
console.log("follower:", follower.publicKey.toBase58(), "· creator:", creator.toBase58(), "· treasury:", treasury.toBase58());
await sendAndConfirmTransaction(conn, new Transaction().add(
  SystemProgram.transfer({ fromPubkey: desk.publicKey, toPubkey: follower.publicKey, lamports: 20_000_000 }),
  createAssociatedTokenAccountIdempotentInstruction(desk.publicKey, getAssociatedTokenAddressSync(usdc, follower.publicKey), follower.publicKey, usdc),
  createTransferInstruction(getAssociatedTokenAddressSync(usdc, desk.publicKey), getAssociatedTokenAddressSync(usdc, follower.publicKey), desk.publicKey, 6_000_000),
), [desk], { commitment: "confirmed" });

const tx = await sendAndConfirmTransaction(conn, new Transaction().add(...subscribeIxs({ payer: follower.publicKey, creator, treasury, mint: usdc, priceUsdc: price })), [follower], { commitment: "confirmed" });
console.log(`  ✓ subscribe $${price}: https://solscan.io/tx/${tx}?cluster=devnet`);
const want = splitPayment(price);
const paid = await v.verifyPayment!({ tx, payer: follower.publicKey.toBase58(), to: [creator.toBase58(), treasury.toBase58()] });
const wrongPayer = await v.verifyPayment!({ tx, payer: creator.toBase58(), to: [creator.toBase58()] });
console.log("\nRESULT", JSON.stringify({ verified: paid.ok, creatorGot: paid.received[creator.toBase58()], miokuriGot: paid.received[treasury.toBase58()], expected: want, otherSignerRefused: !wrongPayer.ok }));
