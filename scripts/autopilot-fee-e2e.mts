/**
 * End-to-end check of Miokuri's copy fee on the autopilot, with the app's own modules (Swig adapter, pm-AMM venue,
 * fee config), on devnet. A fresh keypair stands in for the visitor's Phantom. Run:
 *   node --import ./tests/reg.mjs --experimental-strip-types --no-warnings scripts/autopilot-fee-e2e.mts [marketPda]
 *
 * Checks: the grant takes four owner-signed transactions (wallet, buy role, fee role, pool role); a buy with the fee
 * splits it between the treasury and the liquidity fund in the same transaction; a wallet granted the old way (no
 * pool role) still pays its whole fee to the treasury; revoke removes every role; a buy after revoke is refused;
 * the owner withdraws everything. Everything the owner signs passes the page's own check first. Prints only public addresses and transaction ids.
 */
import { Keypair, PublicKey, SystemProgram, Transaction, TransactionInstruction, sendAndConfirmTransaction } from "@solana/web3.js";
import { createAssociatedTokenAccountIdempotentInstruction, createTransferInstruction, getAccount, getAssociatedTokenAddressSync } from "@solana/spl-token";
import { swigAgentWallets as ag } from "../lib/agent-wallets/swig.ts";
import { pmAmmVenue as v } from "../lib/venues/pmamm.ts";
import { solWallet, assertDevnetOnly } from "../lib/solana/wallet.ts";
import { feeConfig, feeParts, feeRoles, splitFee } from "../lib/fees.ts";
import { autopilotAddresses, checkPrepared, grantLimits } from "../lib/agent-wallets/check.ts";
import { readSwigAccount } from "../lib/agent-wallets/swig-read.ts";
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
const own = await autopilotAddresses(owner.publicKey.toBase58());
const roles = feeRoles(3, fee);
/** The page's own check, exactly as app/ui/autopilot.tsx runs it before the wallet prompt. */
const pageCheck = async (ixs: PlainIx[], action: "grant" | "fund" | "revoke" | "withdraw") => {
  const acc = await conn.getAccountInfo(new PublicKey(own.config));
  const held = acc ? readSwigAccount(acc.data, ag.agentAddress!()!) : null;
  if (acc && held?.root !== owner.publicKey.toBase58()) throw new Error("the page would refuse: not the owner's wallet");
  checkPrepared(ixs, { action, owner: owner.publicKey.toBase58(), ...own, quoteMint: scope.quoteMint, fundRaw: action === "fund" ? BigInt(5_000_000) : undefined,
    ...(action === "grant" ? { grant: { agent: ag.agentAddress!()!, held: held?.agentRoles ?? 0, limits: grantLimits({ perDayUsdc: 3, programs: scope.programs, mint: scope.quoteMint, ...roles }) } } : {}) });
};
const ownerSends = async (ixs: PlainIx[], label: string, action: "grant" | "fund" | "revoke" | "withdraw") => {
  await pageCheck(ixs, action);
  try { const s = await sendAndConfirmTransaction(conn, new Transaction().add(...ixs.map(real)), [owner], { commitment: "confirmed" }); console.log(`  ✓ ${label}: ${link(s)}`); return true; }
  catch (e) { console.log(`  ✕ ${label}: ${String((e as Error).message).slice(0, 300)}`); return false; }
};
const treasuryHolds = async () => { try { return Number((await getAccount(conn, treasury)).amount) / 1e6; } catch { return 0; } };
// The fund is the desk, which as the market's creator also gets part of pm-AMM's swap fee: count only the Swig wallet's transfers to it.
const fundAta = fee.poolWallet ? getAssociatedTokenAddressSync(usdc, new PublicKey(fee.poolWallet), true).toBase58() : "";
const toFund = async (sig: string, from: string) => {
  const t = await conn.getParsedTransaction(sig, { commitment: "confirmed", maxSupportedTransactionVersion: 0 });
  const ixs = (t?.meta?.innerInstructions ?? []).flatMap((g) => g.instructions) as { parsed?: { type: string; info: { source: string; destination: string; amount?: string } } }[];
  return ixs.filter((ix) => ix.parsed?.type === "transfer" && ix.parsed.info.destination === fundAta && ix.parsed.info.source === from).reduce((a, ix) => a + Number(ix.parsed!.info.amount ?? 0), 0) / 1e6;
};

console.log("fee:", fee.bps, "bps → treasury", fee.wallet, `· ${fee.poolShare}% to the liquidity fund`, fee.poolWallet);
console.log("owner (stands in for Phantom):", owner.publicKey.toBase58());
await sendAndConfirmTransaction(conn, new Transaction().add(
  SystemProgram.transfer({ fromPubkey: desk.publicKey, toPubkey: owner.publicKey, lamports: 30_000_000 }),
  createAssociatedTokenAccountIdempotentInstruction(desk.publicKey, getAssociatedTokenAddressSync(usdc, owner.publicKey), owner.publicKey, usdc),
  createTransferInstruction(getAssociatedTokenAddressSync(usdc, desk.publicKey), getAssociatedTokenAddressSync(usdc, owner.publicKey), desk.publicKey, 10_000_000),
), [desk], { commitment: "confirmed" });

const feeDay = roles.fee?.perDay ?? 0, poolDay = roles.pool?.perDay ?? 0;
console.log(`\n1. Grant (daily cap 3 mUSDC, fee role up to ${feeDay}/day, pool role up to ${poolDay}/day): the owner signs each step`);
const steps = ["create autopilot wallet", "grant buy role", "grant fee role", "grant pool role"];
let signed = 0;
for (let i = 0; i < 5; i++) {
  const txs = await ag.grant(owner.publicKey.toBase58(), { perDay: 3, programs: scope.programs, quoteMint: scope.quoteMint, ...roles });
  if (!txs.length) break;
  for (const t of txs) { await ownerSends(t, steps[signed] ?? "extra step", "grant"); signed++; }
}
const st = await ag.status(owner.publicKey.toBase58());
console.log("  status:", st, "· owner signatures:", signed);

console.log("\n2. Fund the autopilot wallet with 5 mUSDC (owner signs)");
const dest = getAssociatedTokenAddressSync(usdc, new PublicKey(st.account), true);
await ownerSends([createAssociatedTokenAccountIdempotentInstruction(owner.publicKey, dest, new PublicKey(st.account), usdc), createTransferInstruction(getAssociatedTokenAddressSync(usdc, owner.publicKey), dest, owner.publicKey, 5_000_000)].map(toPlain), "fund 5 mUSDC", "fund");

const buy = async (who: Keypair, amount: number, label: string) => {
  const acct = await ag.actingAs(who.publicKey.toBase58());
  if (!acct) { console.log(`  ✕ ${label}: no active role`); return { ok: false, fee: 0, pool: 0 }; }
  const split = splitFee(amount, acct.feeRole ? fee.bps : 0);
  // As autopilot-run does: the pool part only where the pool role was granted; otherwise all of it to the treasury.
  const parts = acct.poolRole && fee.poolWallet ? feeParts(split.fee, fee.poolShare) : { treasury: split.fee, pool: 0 };
  const [m] = await v.readMarkets([MARKET]);
  const q = v.quoteBuy(m!, "yes", split.trade);
  const before = await treasuryHolds();
  try {
    const s = await v.buyFrom!(acct, m!, q, 150, 0, split.fee > 0 ? { amount: parts.treasury, to: fee.wallet, ...(parts.pool > 0 ? { pool: { amount: parts.pool, to: fee.poolWallet } } : {}) } : undefined);
    const got = Number(((await treasuryHolds()) - before).toFixed(6));
    const pool = fundAta ? await toFund(s, getAssociatedTokenAddressSync(usdc, new PublicKey(acct.address), true).toBase58()) : 0;
    console.log(`  ✓ ${label}: ${q.sharesOut.toFixed(2)} YES for ${split.trade} + fee ${split.fee} (treasury +${got}, liquidity fund +${pool}) · ${link(s)}`);
    return { ok: true, fee: got, pool };
  } catch (e) { console.log(`  ✕ ${label}: ${String((e as Error).message).slice(0, 200)}`); return { ok: false, fee: 0, pool: 0 }; }
};
console.log("\n3. Autopilot copies 2 mUSDC of YES with the fee");
const b1 = await buy(owner, 2, "autopilot buy 2 (fee included)");

console.log("\n3b. A wallet granted the old way (buy + fee role, no pool role) still copies, paying all of its fee to the treasury");
const legacy = Keypair.generate();
await sendAndConfirmTransaction(conn, new Transaction().add(
  SystemProgram.transfer({ fromPubkey: desk.publicKey, toPubkey: legacy.publicKey, lamports: 30_000_000 }),
  createAssociatedTokenAccountIdempotentInstruction(desk.publicKey, getAssociatedTokenAddressSync(usdc, legacy.publicKey), legacy.publicKey, usdc),
  createTransferInstruction(getAssociatedTokenAddressSync(usdc, desk.publicKey), getAssociatedTokenAddressSync(usdc, legacy.publicKey), desk.publicKey, 3_000_000),
), [desk], { commitment: "confirmed" });
const legacySends = async (ixs: PlainIx[], label: string) => { const s = await sendAndConfirmTransaction(conn, new Transaction().add(...ixs.map(real)), [legacy], { commitment: "confirmed" }); console.log(`  ✓ ${label}: ${link(s)}`); };
for (let i = 0; i < 4; i++) {
  const txs = await ag.grant(legacy.publicKey.toBase58(), { perDay: 3, programs: scope.programs, quoteMint: scope.quoteMint, fee: { to: fee.wallet, perDay: feeDay } });
  if (!txs.length) break;
  for (const t of txs) await legacySends(t, "legacy grant step");
}
const lst = await ag.status(legacy.publicKey.toBase58());
const ldest = getAssociatedTokenAddressSync(usdc, new PublicKey(lst.account), true);
await legacySends([createAssociatedTokenAccountIdempotentInstruction(legacy.publicKey, ldest, new PublicKey(lst.account), usdc), createTransferInstruction(getAssociatedTokenAddressSync(usdc, legacy.publicKey), ldest, legacy.publicKey, 2_000_000)].map(toPlain), "legacy fund 2");
const bl = await buy(legacy, 1, "legacy autopilot buy 1");
await legacySends(await ag.revoke(legacy.publicKey.toBase58()), "legacy revoke");
await legacySends(await ag.withdraw(legacy.publicKey.toBase58(), await v.tokensOf!([MARKET])), "legacy withdraw");

console.log("\n4. Owner revokes (every role), then the autopilot tries again");
await ownerSends(await ag.revoke(owner.publicKey.toBase58()), "revoke", "revoke");
const after = await ag.status(owner.publicKey.toBase58());
console.log("  status after revoke:", after);
const b2 = await buy(owner, 0.5, "autopilot buy after revoke");

console.log("\n5. Owner withdraws everything back to their wallet");
const w = await ownerSends(await ag.withdraw(owner.publicKey.toBase58(), await v.tokensOf!([MARKET])), "withdraw", "withdraw");

console.log("\nRESULT", JSON.stringify({ signatures: signed, active: st.active, feeRole: st.feeRole, poolRole: st.poolRole, buyWithFee: b1.ok, feeToTreasury: b1.fee, feeToFund: b1.pool,
  legacy: { poolRole: lst.poolRole, bought: bl.ok, feeToTreasury: bl.fee, feeToFund: bl.pool },
  revokedAll: !after.active && !after.feeRole && !after.poolRole, afterRevokeRefused: !b2.ok, withdrew: w }));
