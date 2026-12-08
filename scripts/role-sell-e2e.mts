/**
 * Devnet check for audit item 01-M5: with a STOLEN autopilot key, can the buy role sell the YES/NO shares already in
 * a visitor's autopilot wallet, and send the proceeds to the attacker? Fresh keypairs stand in for the visitor and
 * the attacker; the autopilot key is the devnet one. Run:
 *   node --import ./tests/reg.mjs --experimental-strip-types --no-warnings scripts/role-sell-e2e.mts [marketPda]
 *
 * 1. The visitor grants (daily cap 3 mUSDC), funds 3 mUSDC; the autopilot buys 1 mUSDC of YES (normal).
 * 2. With the autopilot's key, through its buy role: sell those YES with the USDC going to the ATTACKER's account.
 * 3. Same, with the USDC going back into the visitor's own autopilot wallet (a plain sell).
 * 4. The visitor revokes and withdraws.
 * Prints only public addresses and transaction ids.
 */
import { Keypair, PublicKey, SystemProgram, Transaction, TransactionInstruction, sendAndConfirmTransaction } from "@solana/web3.js";
import { createAssociatedTokenAccountIdempotentInstruction, createTransferInstruction, getAccount, getAssociatedTokenAddressSync } from "@solana/spl-token";
import { swigAgentWallets as ag } from "../lib/agent-wallets/swig.ts";
import { pmAmmVenue as v, swapIxFor, toPlain } from "../lib/venues/pmamm.ts";
import { solWallet, assertDevnetOnly } from "../lib/solana/wallet.ts";
import type { PlainIx } from "../lib/ports.ts";

const MARKET = process.argv[2] || "9Qbwji8WhArVzw9cqTi42FunbxU8RSmux6sVonBgXbTn";
const link = (s: string) => `https://solscan.io/tx/${s}?cluster=devnet`;
await assertDevnetOnly();
const { conn, kp: desk } = solWallet();
const owner = Keypair.generate(), attacker = Keypair.generate();
const scope = v.agentScope!();
const usdc = new PublicKey(scope.quoteMint);
const real = (p: PlainIx) => new TransactionInstruction({ programId: new PublicKey(p.programId), keys: p.keys.map((k) => ({ ...k, pubkey: new PublicKey(k.pubkey) })), data: Buffer.from(p.data, "base64") });
const send = async (ixs: TransactionInstruction[], signers: Keypair[], label: string) => {
  try { const s = await sendAndConfirmTransaction(conn, new Transaction().add(...ixs), signers, { commitment: "confirmed" }); console.log(`  ✓ ${label}: ${link(s)}`); return true; }
  catch (e) { console.log(`  ✕ ${label}: ${String((e as Error).message).slice(0, 240)}`); return false; }
};
const bal = async (a: PublicKey) => { try { return Number((await getAccount(conn, a)).amount) / 1e6; } catch { return 0; } };

console.log("visitor:", owner.publicKey.toBase58(), "attacker:", attacker.publicKey.toBase58());
await send([
  SystemProgram.transfer({ fromPubkey: desk.publicKey, toPubkey: owner.publicKey, lamports: 30_000_000 }),
  createAssociatedTokenAccountIdempotentInstruction(desk.publicKey, getAssociatedTokenAddressSync(usdc, owner.publicKey), owner.publicKey, usdc),
  createTransferInstruction(getAssociatedTokenAddressSync(usdc, desk.publicKey), getAssociatedTokenAddressSync(usdc, owner.publicKey), desk.publicKey, 3_000_000),
  createAssociatedTokenAccountIdempotentInstruction(desk.publicKey, getAssociatedTokenAddressSync(usdc, attacker.publicKey), attacker.publicKey, usdc),
], [desk], "fund the visitor (SOL + 3 mUSDC); open the attacker's mUSDC account");

console.log("\n1. Grant, fund, one normal autopilot buy");
for (let i = 0; i < 3; i++) {
  const txs = await ag.grant(owner.publicKey.toBase58(), { perDay: 3, programs: scope.programs, quoteMint: scope.quoteMint });
  if (!txs.length) break;
  for (const t of txs) await send(t.map(real), [owner], `grant step ${i + 1}`);
}
const st = await ag.status(owner.publicKey.toBase58());
const wallet = new PublicKey(st.account);
const dest = getAssociatedTokenAddressSync(usdc, wallet, true);
await send([createAssociatedTokenAccountIdempotentInstruction(owner.publicKey, dest, wallet, usdc), createTransferInstruction(getAssociatedTokenAddressSync(usdc, owner.publicKey), dest, owner.publicKey, 3_000_000)], [owner], "fund 3 mUSDC");
const acct = (await ag.actingAs(owner.publicKey.toBase58()))!;
const [m] = await v.readMarkets([MARKET]);
const q = v.quoteBuy(m!, "yes", 1);
await v.buyFrom!(acct, m!, q, 300, 0).then((s) => console.log(`  ✓ autopilot buys ${q.sharesOut.toFixed(2)} YES: ${link(s)}`), (e) => console.log("  ✕ buy:", String(e.message).slice(0, 200)));
// The market's YES mint, read through the venue's own market reader.
const acctRaw = (m as unknown as { raw: { yesMint: PublicKey } }).raw;
const yesMint: PublicKey = acctRaw.yesMint;
const yesAta = getAssociatedTokenAddressSync(yesMint, wallet, true);
const shares = Number((await getAccount(conn, yesAta)).amount);
console.log(`  autopilot wallet holds ${shares / 1e6} YES, ${await bal(dest)} mUSDC`);

const sellTo = async (to: PublicKey, label: string) => {
  const ix = await swapIxFor(wallet, new PublicKey(MARKET), acctRaw as never, "yesToUsdc" as never, Math.floor(shares / 2), 0);
  // user_collateral is the 7th account of `swap` (index 6): point it at `to`.
  ix.keys[6] = { ...ix.keys[6], pubkey: to };
  const before = await bal(to);
  try {
    const s = await acct.run([toPlain(ix)], []);
    console.log(`  ✓ ${label}: ${link(s)} (receiver +${((await bal(to)) - before).toFixed(4)} mUSDC)`);
    return true;
  } catch (e) { console.log(`  ✕ ${label}: ${String((e as Error).message).slice(0, 260)}`); return false; }
};

console.log("\n2. STOLEN KEY: sell half the YES with the proceeds to the attacker");
const stolen = await sellTo(getAssociatedTokenAddressSync(usdc, attacker.publicKey), "sell to attacker");
console.log("\n3. Plain sell: proceeds back into the visitor's autopilot wallet");
const plainSell = await sellTo(dest, "sell to own wallet");

console.log("\n4. Clean up: revoke and withdraw");
await send((await ag.revoke(owner.publicKey.toBase58())).map(real), [owner], "revoke");
await send((await ag.withdraw(owner.publicKey.toBase58(), await v.tokensOf!([MARKET]))).map(real), [owner], "withdraw");
console.log("\nRESULT", JSON.stringify({ sellToAttackerLanded: stolen, plainSellLanded: plainSell }));
