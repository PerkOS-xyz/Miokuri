/**
 * End-to-end check of the autopilot with the app's own modules (Swig adapter + pm-AMM venue), on devnet.
 * A fresh keypair stands in for the visitor's Phantom. Run:
 *   node --import ./tests/reg.mjs --experimental-strip-types --no-warnings scripts/autopilot-e2e.mts [marketPda]
 * Prints only public addresses and transaction ids.
 */
import fs from "node:fs";
import { Keypair, PublicKey, SystemProgram, Transaction, TransactionInstruction, sendAndConfirmTransaction } from "@solana/web3.js";
import { createAssociatedTokenAccountIdempotentInstruction, createTransferInstruction, getAssociatedTokenAddressSync } from "@solana/spl-token";
import { swigAgentWallets as ag } from "../lib/agent-wallets/swig.ts";
import { pmAmmVenue as v } from "../lib/venues/pmamm.ts";
import { solWallet, assertDevnetOnly } from "../lib/solana/wallet.ts";
import type { PlainIx } from "../lib/ports.ts";

const MARKET = process.argv[2] || "BUKzv4K1poZt1Aj89tt8NXxHxn2Lx9vroFuxQQXAmsJN";
const link = (s: string) => `https://solscan.io/tx/${s}?cluster=devnet`;
await assertDevnetOnly();
const { conn, kp: desk } = solWallet();
const owner = Keypair.generate();
fs.writeFileSync(".keys/autopilot-e2e-owner.json", JSON.stringify(Array.from(owner.secretKey)), { mode: 0o600 });
const real = (p: PlainIx) => new TransactionInstruction({ programId: new PublicKey(p.programId), keys: p.keys.map((k) => ({ ...k, pubkey: new PublicKey(k.pubkey) })), data: Buffer.from(p.data, "base64") });
/** What the browser does: the owner signs and pays. */
const ownerSends = async (ixs: PlainIx[], label: string) => {
  try { const s = await sendAndConfirmTransaction(conn, new Transaction().add(...ixs.map(real)), [owner], { commitment: "confirmed" }); console.log(`  ✓ ${label}: ${link(s)}`); return true; }
  catch (e) { console.log(`  ✕ ${label}: ${String((e as Error).message).slice(0, 300)}`); return false; }
};
const scope = v.agentScope!();
const usdc = new PublicKey(scope.quoteMint);

console.log("owner (stands in for Phantom):", owner.publicKey.toBase58());
console.log("\n0. Give the owner 0.03 SOL and 10 mUSDC (what the faucet does for a visitor)");
await sendAndConfirmTransaction(conn, new Transaction().add(
  SystemProgram.transfer({ fromPubkey: desk.publicKey, toPubkey: owner.publicKey, lamports: 30_000_000 }),
  createAssociatedTokenAccountIdempotentInstruction(desk.publicKey, getAssociatedTokenAddressSync(usdc, owner.publicKey), owner.publicKey, usdc),
  createTransferInstruction(getAssociatedTokenAddressSync(usdc, desk.publicKey), getAssociatedTokenAddressSync(usdc, owner.publicKey), desk.publicKey, 10_000_000),
), [desk], { commitment: "confirmed" });

console.log("\n1. Grant (daily cap 3 mUSDC): the owner signs each step");
for (let i = 0; i < 3; i++) {
  const txs = await ag.grant(owner.publicKey.toBase58(), { perDay: 3, programs: scope.programs, quoteMint: scope.quoteMint });
  if (!txs.length) break;
  for (const t of txs) await ownerSends(t, i === 0 ? "create autopilot wallet" : "grant role");
}
const st = await ag.status(owner.publicKey.toBase58());
console.log("  status:", st);

console.log("\n2. Fund the autopilot wallet with 5 mUSDC (owner signs)");
const dest = getAssociatedTokenAddressSync(usdc, new PublicKey(st.account), true);
await ownerSends([
  { programId: "", keys: [], data: "" },
].slice(1).concat([createAssociatedTokenAccountIdempotentInstruction(owner.publicKey, dest, new PublicKey(st.account), usdc), createTransferInstruction(getAssociatedTokenAddressSync(usdc, owner.publicKey), dest, owner.publicKey, 5_000_000)].map((ix) => ({
  programId: ix.programId.toBase58(), keys: ix.keys.map((k) => ({ pubkey: k.pubkey.toBase58(), isSigner: k.isSigner, isWritable: k.isWritable })), data: Buffer.from(ix.data).toString("base64"),
}))), "fund 5 mUSDC");

const buy = async (amount: number, label: string) => {
  const acct = await ag.actingAs(owner.publicKey.toBase58());
  if (!acct) { console.log(`  ✕ ${label}: no active role`); return false; }
  const [m] = await v.readMarkets([MARKET]);
  const q = v.quoteBuy(m!, "yes", amount);
  try { const s = await v.buyFrom!(acct, m!, q, 150); console.log(`  ✓ ${label}: ${q.sharesOut.toFixed(2)} YES · ${link(s)}`); return true; }
  catch (e) { console.log(`  ✕ ${label}: ${String((e as Error).message).slice(0, 200)}`); return false; }
};
console.log("\n3. Autopilot buys 2 mUSDC of YES (inside the cap)");
const b1 = await buy(2, "autopilot buy 2");
console.log("\n4. Autopilot tries 2 more (cap 3/day): refused on-chain");
const b2 = await buy(2, "autopilot buy 2 more");
const pos = await v.positions!(st.account, [MARKET]);
console.log("  positions in the autopilot wallet:", pos[0]);

console.log("\n5. Owner revokes, then the autopilot tries again");
await ownerSends(await ag.revoke(owner.publicKey.toBase58()), "revoke");
const b3 = await buy(0.5, "autopilot buy after revoke");

console.log("\n6. Owner withdraws everything back to their wallet");
const mints = await v.tokensOf!([MARKET]);
const w = await ownerSends(await ag.withdraw(owner.publicKey.toBase58(), mints), "withdraw");
const back = await v.positions!(owner.publicKey.toBase58(), [MARKET]);
console.log("  owner now holds:", back[0], "mUSDC:", (await v.balancesOf!(owner.publicKey.toBase58())).quote);

console.log("\nRESULT", JSON.stringify({ granted: st.active, buyInsideCap: b1, overCapRefused: !b2, afterRevokeRefused: !b3, withdrew: w }));
