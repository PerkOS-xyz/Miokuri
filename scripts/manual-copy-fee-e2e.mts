/**
 * The visitor's hand-signed copy with Miokuri's fee, built by the same function the browser uses
 * (lib/copy-fee.ts) and sent by the same burner client, on devnet. Then the server-side check (/api/visit's
 * verifyTrade) reads the fee back from the chain. Run:
 *   node --import ./tests/reg.mjs --experimental-strip-types --no-warnings scripts/manual-copy-fee-e2e.mts [marketPda]
 * Prints only public addresses and transaction ids.
 */
import { Keypair, PublicKey, SystemProgram, Transaction, sendAndConfirmTransaction } from "@solana/web3.js";
import { createAssociatedTokenAccountIdempotentInstruction, createTransferInstruction, getAssociatedTokenAddressSync } from "@solana/spl-token";
import { createBurnerClient } from "../lib/burner/burner.ts";
import { fetchMarkets, minOutput, quoteSwap } from "../lib/solana/pm-amm-helpers.ts";
import { copyWithFeeIxs } from "../lib/copy-fee.ts";
import { feeConfig, feeParts, splitFee } from "../lib/fees.ts";
import { pmAmmVenue as v } from "../lib/venues/pmamm.ts";
import { solWallet, assertDevnetOnly } from "../lib/solana/wallet.ts";

const MARKET = new PublicKey(process.argv[2] || "9Qbwji8WhArVzw9cqTi42FunbxU8RSmux6sVonBgXbTn");
await assertDevnetOnly();
const { conn, kp: desk } = solWallet();
const visitor = Keypair.generate();
const fee = feeConfig();
const usdc = new PublicKey(v.agentScope!().quoteMint);
console.log("visitor (stands in for Phantom):", visitor.publicKey.toBase58(), "· fee", fee.bps, "bps →", fee.wallet, `(${fee.poolShare}% to the liquidity fund ${fee.poolWallet || "-"})`);
await sendAndConfirmTransaction(conn, new Transaction().add(
  SystemProgram.transfer({ fromPubkey: desk.publicKey, toPubkey: visitor.publicKey, lamports: 30_000_000 }),
  createAssociatedTokenAccountIdempotentInstruction(desk.publicKey, getAssociatedTokenAddressSync(usdc, visitor.publicKey), visitor.publicKey, usdc),
  createTransferInstruction(getAssociatedTokenAddressSync(usdc, desk.publicKey), getAssociatedTokenAddressSync(usdc, visitor.publicKey), desk.publicKey, 3_000_000),
), [desk], { commitment: "confirmed" });

const client = createBurnerClient(conn, visitor);
const [acct] = await fetchMarkets(client, [MARKET]);
const stake = 2, split = splitFee(stake, fee.bps);
const q = quoteSwap(acct!, "usdcToYes", split.trade * 1e6);
const parts = feeParts(split.fee, fee.poolShare);
const ixs = await copyWithFeeIxs({ client, signer: visitor.publicKey, market: MARKET, acct: acct!, direction: "usdcToYes",
  tradeRaw: Math.round(split.trade * 1e6), minOutput: minOutput(q, 150), feeRaw: Math.round(parts.treasury * 1e6), feeWallet: new PublicKey(fee.wallet),
  ...(parts.pool > 0 ? { poolRaw: Math.round(parts.pool * 1e6), poolWallet: new PublicKey(fee.poolWallet) } : {}) });
const tx = await client.sendIxs(ixs);
console.log(`  ✓ copy ${stake} (trade ${split.trade} + fee ${split.fee}: treasury ${parts.treasury}, pool ${parts.pool}): https://solscan.io/tx/${tx}?cluster=devnet`);
const checked = await v.verifyTrade({ tx, wallet: visitor.publicKey.toBase58(), marketRef: MARKET.toBase58(), feeTo: fee.wallet, ...(fee.poolWallet ? { poolTo: fee.poolWallet } : {}) });
console.log("\nRESULT", JSON.stringify({ sent: true, verified: checked.ok, quoteSpent: checked.quoteSpent, feePaid: checked.feePaid, poolPaid: checked.poolPaid, expected: parts }));
