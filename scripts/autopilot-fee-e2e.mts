/**
 * End-to-end check of Miokuri's copy fee on the autopilot, with the app's own modules (Swig adapter, pm-AMM venue,
 * fee config), on devnet. A fresh keypair stands in for the visitor's Phantom. Run:
 *   node --import ./tests/reg.mjs --experimental-strip-types --no-warnings scripts/autopilot-fee-e2e.mts [marketPda]
 *
 * Checks: the grant takes three owner-signed transactions (wallet, buy role, fee role); a buy with the fee lands the
 * fee in the treasury in the same transaction; revoke removes both roles; a buy after revoke is refused; the owner
 * withdraws everything. Prints only public addresses and transaction ids.
 */
import { Keypair, PublicKey, SystemProgram, Transaction, TransactionInstruction, sendAndConfirmTransaction } from "@solana/web3.js";
import { createAssociatedTokenAccountIdempotentInstruction, createTransferInstruction, getAccount, getAssociatedTokenAddressSync } from "@solana/spl-token";
import { swigAgentWallets as ag } from "../lib/agent-wallets/swig.ts";
import { pmAmmVenue as v } from "../lib/venues/pmamm.ts";
import { solWallet, assertDevnetOnly } from "../lib/solana/wallet.ts";
import { feeConfig, splitFee } from "../lib/fees.ts";
import type { PlainIx } from "../lib/ports.ts";

const MARKET = process.argv[2] || "9Qbwji8WhArVzw9cqTi42FunbxU8RSmux6sVonBgXbTn";
const link = (s: string) => `https://solscan.io/tx/${s}?cluster=devnet`;
await assertDevnetOnly();
const { conn, kp: desk } = solWallet();
const owner = Keypair.generate();
const fee = feeConfig();
const scope = v.agentScope!();
const usdc = new PublicKey(scope.quoteMint);
const treasury = getAssociatedTokenAddressSync(usdc, new PublicKey(fee.wallet), true);
const real = (p: PlainIx) => new TransactionInstruction({ programId: new PublicKey(p.programId), keys: p.keys.map((k) => ({ ...k, pubkey: new PublicKey(k.pubkey) })), data: Buffer.from(p.data, "base64") });
const toPlain = (ix: TransactionInstruction): PlainIx => ({ programId: ix.programId.toBase58(), keys: ix.keys.map((k) => ({ pubkey: k.pubkey.toBase58(), isSigner: k.isSigner, isWritable: k.isWritable })), data: Buffer.from(ix.data).toString("base64") });
const ownerSends = async (ixs: PlainIx[], label: string) => {
  try { const s = await sendAndConfirmTransaction(conn, new Transaction().add(...ixs.map(real)), [owner], { commitment: "confirmed" }); console.log(`  ✓ ${label}: ${link(s)}`); return true; }
  catch (e) { console.log(`  ✕ ${label}: ${String((e as Error).message).slice(0, 300)}`); return false; }
};
const treasuryHolds = async () => { try { return Number((await getAccount(conn, treasury)).amount) / 1e6; } catch { return 0; } };

console.log("fee:", fee.bps, "bps → treasury", fee.wallet);
console.log("owner (stands in for Phantom):", owner.publicKey.toBase58());
await sendAndConfirmTransaction(conn, new Transaction().add(
  SystemProgram.transfer({ fromPubkey: desk.publicKey, toPubkey: owner.publicKey, lamports: 30_000_000 }),
  createAssociatedTokenAccountIdempotentInstruction(desk.publicKey, getAssociatedTokenAddressSync(usdc, owner.publicKey), owner.publicKey, usdc),
  createTransferInstruction(getAssociatedTokenAddressSync(usdc, desk.publicKey), getAssociatedTokenAddressSync(usdc, owner.publicKey), desk.publicKey, 10_000_000),
), [desk], { commitment: "confirmed" });

console.log("\n1. Grant (daily cap 3 mUSDC, fee role up to 0.03/day): the owner signs each step");
const steps = ["create autopilot wallet", "grant buy role", "grant fee role"];
let signed = 0;
for (let i = 0; i < 4; i++) {
  const txs = await ag.grant(owner.publicKey.toBase58(), { perDay: 3, programs: scope.programs, quoteMint: scope.quoteMint, fee: { to: fee.wallet, perDay: Math.ceil(3 * fee.bps / 100) / 100 + 0.01 } });
  if (!txs.length) break;
  for (const t of txs) { await ownerSends(t, steps[signed] ?? "extra step"); signed++; }
}
const st = await ag.status(owner.publicKey.toBase58());
console.log("  status:", st, "· owner signatures:", signed);

console.log("\n2. Fund the autopilot wallet with 5 mUSDC (owner signs)");
const dest = getAssociatedTokenAddressSync(usdc, new PublicKey(st.account), true);
await ownerSends([createAssociatedTokenAccountIdempotentInstruction(owner.publicKey, dest, new PublicKey(st.account), usdc), createTransferInstruction(getAssociatedTokenAddressSync(usdc, owner.publicKey), dest, owner.publicKey, 5_000_000)].map(toPlain), "fund 5 mUSDC");

const buy = async (amount: number, label: string) => {
  const acct = await ag.actingAs(owner.publicKey.toBase58());
  if (!acct) { console.log(`  ✕ ${label}: no active role`); return { ok: false, fee: 0 }; }
  const split = splitFee(amount, acct.feeRole ? fee.bps : 0);
  const [m] = await v.readMarkets([MARKET]);
  const q = v.quoteBuy(m!, "yes", split.trade);
  const before = await treasuryHolds();
  try {
    const s = await v.buyFrom!(acct, m!, q, 150, 0, split.fee > 0 ? { amount: split.fee, to: fee.wallet } : undefined);
    const got = Number(((await treasuryHolds()) - before).toFixed(6));
    console.log(`  ✓ ${label}: ${q.sharesOut.toFixed(2)} YES for ${split.trade} + fee ${split.fee} (treasury +${got}) · ${link(s)}`);
    return { ok: true, fee: got };
  } catch (e) { console.log(`  ✕ ${label}: ${String((e as Error).message).slice(0, 200)}`); return { ok: false, fee: 0 }; }
};
console.log("\n3. Autopilot copies 2 mUSDC of YES with the fee");
const b1 = await buy(2, "autopilot buy 2 (fee included)");

console.log("\n4. Owner revokes (both roles), then the autopilot tries again");
await ownerSends(await ag.revoke(owner.publicKey.toBase58()), "revoke");
const after = await ag.status(owner.publicKey.toBase58());
console.log("  status after revoke:", after);
const b2 = await buy(0.5, "autopilot buy after revoke");

console.log("\n5. Owner withdraws everything back to their wallet");
const w = await ownerSends(await ag.withdraw(owner.publicKey.toBase58(), await v.tokensOf!([MARKET])), "withdraw");

console.log("\nRESULT", JSON.stringify({ signatures: signed, active: st.active, feeRole: st.feeRole, buyWithFee: b1.ok, feeToTreasury: b1.fee, revokedBoth: !after.active && !after.feeRole, afterRevokeRefused: !b2.ok, withdrew: w }));
