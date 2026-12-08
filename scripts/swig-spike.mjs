/**
 * Spike: can an agent trade on pm-AMM from a user's Swig smart wallet, inside an on-chain cap, and be revoked?
 * DEVNET ONLY. Run: node scripts/swig-spike.mjs [marketPda]
 *
 *  owner  = a fresh keypair standing in for the user's Phantom (root role, "All")
 *  agent  = a fresh keypair: the autopilot's role (pm-AMM only, 3 mUSDC total)
 *  payer  = the desk's devnet agent wallet (.keys/agent-devnet.json): pays fees and lends 5 test mUSDC
 *
 * Steps: create wallet → fund it → add agent role → buy 2 mUSDC (should pass) → buy 2 more (cap: should fail)
 *        → owner removes the role → a buy signed before removal (should fail) → owner withdraws what is left.
 * Prints only public addresses and transaction ids.
 */
import fs from "node:fs";
import { Connection, Keypair, PublicKey, Transaction, ComputeBudgetProgram, LAMPORTS_PER_SOL, SystemProgram } from "@solana/web3.js";
import { createAssociatedTokenAccountIdempotentInstruction, createTransferInstruction, getAssociatedTokenAddressSync, getAccount } from "@solana/spl-token";
import { Actions, createEd25519AuthorityInfo, fetchSwig, findSwigPda, getAddAuthorityInstructions, getCreateSwigInstruction, getRemoveAuthorityInstructions, getSignInstructions, getSwigWalletAddress } from "@swig-wallet/classic";
import { PmAmmClient, deriveYesMint, deriveNoMint } from "@pm-amm/sdk";

const RPC = "https://api.devnet.solana.com";
const GENESIS_DEVNET = "EtWTRABZaYq6iMfeYKouRu166VU2xqa1wcaWoxPkrZBG";
const PROGRAM = new PublicKey("GV1FMGHRYBjQLaghE5fnGuYCuCcpdt3GD5xEX3TwN16y");
const USDC = new PublicKey("3WQ8hCqTNwjrh8WzE2XyoZoUrd1miPcwWfMkmFPUMEWZ");
const MARKET = new PublicKey(process.argv[2] || "BUKzv4K1poZt1Aj89tt8NXxHxn2Lx9vroFuxQQXAmsJN");
const tx = (sig) => `https://solscan.io/tx/${sig}?cluster=devnet`;

const conn = new Connection(RPC, "confirmed");
if ((await conn.getGenesisHash()) !== GENESIS_DEVNET) throw new Error("not devnet");
const payer = Keypair.fromSecretKey(Uint8Array.from(JSON.parse(fs.readFileSync(".keys/agent-devnet.json", "utf8"))));
const owner = Keypair.generate();
const agent = Keypair.generate();
fs.writeFileSync(".keys/swig-spike.json", JSON.stringify({ owner: Array.from(owner.secretKey), agent: Array.from(agent.secretKey) }), { mode: 0o600 });

/** Sign with whichever of `keys` the transaction needs, send, confirm. */
async function send(ixs, keys, label) {
  const t = new Transaction().add(ComputeBudgetProgram.setComputeUnitLimit({ units: 600_000 }), ...ixs);
  t.feePayer = payer.publicKey;
  t.recentBlockhash = (await conn.getLatestBlockhash("confirmed")).blockhash;
  const need = new Set(t.compileMessage().accountKeys.slice(0, t.compileMessage().header.numRequiredSignatures).map((k) => k.toBase58()));
  t.sign(...[payer, ...keys].filter((k) => need.has(k.publicKey.toBase58())));
  try {
    const sig = await conn.sendRawTransaction(t.serialize(), { skipPreflight: false });
    await conn.confirmTransaction(sig, "confirmed");
    console.log(`  ✓ ${label}: ${tx(sig)}`);
    return { ok: true, sig };
  } catch (e) {
    const logs = e.logs ?? e.transactionLogs ?? [];
    const why = logs.filter((l) => /error|failed|exceed|limit|denied|Program log: /i.test(l)).slice(-4).join(" | ") || String(e.message).split("\n")[0];
    console.log(`  ✕ ${label}: ${why.slice(0, 400)}`);
    return { ok: false, why };
  }
}
const usdcOf = async (owner) => { try { return Number((await getAccount(conn, getAssociatedTokenAddressSync(USDC, owner, true))).amount) / 1e6; } catch { return 0; } };

console.log("payer (desk agent):", payer.publicKey.toBase58(), (await conn.getBalance(payer.publicKey)) / LAMPORTS_PER_SOL, "SOL,", await usdcOf(payer.publicKey), "mUSDC");
console.log("owner (stands in for Phantom):", owner.publicKey.toBase58());
console.log("agent role key:", agent.publicKey.toBase58());

// 1. Create the wallet with the owner as root.
console.log("\n1. Create the Swig wallet (owner = root, All)");
const id = crypto.getRandomValues(new Uint8Array(32));
const config = findSwigPda(id);
const createIx = await getCreateSwigInstruction({ payer: payer.publicKey, id, authorityInfo: createEd25519AuthorityInfo(owner.publicKey), actions: Actions.set().all().get() });
if (!(await send([createIx], [owner], "create wallet")).ok) process.exit(1);
let swig = await fetchSwig(conn, config, { commitment: "confirmed" });
const wallet = await getSwigWalletAddress(swig);
console.log("  config:", config.toBase58(), " wallet:", wallet.toBase58());

// 2. Fund it: 5 mUSDC from the desk, plus token accounts for USDC/YES/NO owned by the wallet (paid by the desk).
console.log("\n2. Fund the wallet and open its token accounts");
const yes = deriveYesMint(PROGRAM, MARKET);
const no = deriveNoMint(PROGRAM, MARKET);
const ata = (mint, o) => getAssociatedTokenAddressSync(mint, o, true);
await send([
  createAssociatedTokenAccountIdempotentInstruction(payer.publicKey, ata(USDC, wallet), wallet, USDC),
  createAssociatedTokenAccountIdempotentInstruction(payer.publicKey, ata(yes, wallet), wallet, yes),
  createAssociatedTokenAccountIdempotentInstruction(payer.publicKey, ata(no, wallet), wallet, no),
  createTransferInstruction(ata(USDC, payer.publicKey), ata(USDC, wallet), payer.publicKey, 5_000_000),
  SystemProgram.transfer({ fromPubkey: payer.publicKey, toPubkey: wallet, lamports: 5_000_000 }),
], [], "fund 5 mUSDC + 0.005 SOL");
console.log("  wallet mUSDC:", await usdcOf(wallet));

// 3. Agent role: only pm-AMM, at most 3 mUSDC in total.
console.log("\n3. Add the agent's role (program: pm-AMM only · token cap: 3 mUSDC)");
const addIxs = await getAddAuthorityInstructions(swig, 0, createEd25519AuthorityInfo(agent.publicKey),
  Actions.set().programLimit({ programId: PROGRAM }).tokenLimit({ mint: USDC, amount: 3_000_000n }).get(), { payer: payer.publicKey });
await send(addIxs, [owner], "add agent role");
swig = await fetchSwig(conn, config, { commitment: "confirmed" });
const role = swig.findRolesByEd25519SignerPk(agent.publicKey)[0];
console.log("  agent role id:", role?.id);

// pm-AMM swap built with the Swig wallet as the signer/owner.
const pm = new PmAmmClient({ connection: conn, programId: PROGRAM, collateralMint: USDC });
// The SDK derives the user's token accounts without allowing an off-curve owner (a PDA like the Swig wallet), so the
// instruction is built for a stand-in key and its user accounts are swapped for the wallet's own.
const swapIx = async (amount) => {
  const stand = agent.publicKey;
  const ix = await pm.ix.swap({ signer: stand, market: MARKET, direction: "usdcToYes", amountIn: amount, minOutput: 1 });
  const map = new Map([[stand, wallet], [ata(USDC, stand), ata(USDC, wallet)], [ata(yes, stand), ata(yes, wallet)], [ata(no, stand), ata(no, wallet)]].map(([a, b]) => [a.toBase58(), b]));
  ix.keys = ix.keys.map((k) => (map.has(k.pubkey.toBase58()) ? { ...k, pubkey: map.get(k.pubkey.toBase58()) } : k));
  return ix;
};
const agentBuy = async (amount, label, s = swig) => {
  const ixs = await getSignInstructions(s, role.id, [await swapIx(amount)], false, { payer: payer.publicKey });
  return send(ixs, [agent], label);
};

console.log("\n4. Agent buys YES with 2 mUSDC (inside the cap)");
const r1 = await agentBuy(2_000_000, "agent buy 2 mUSDC");
console.log("  wallet mUSDC:", await usdcOf(wallet));

console.log("\n5. Agent tries 2 more (1 left under the cap): should be refused on-chain");
swig = await fetchSwig(conn, config, { commitment: "confirmed" });
const r2 = await agentBuy(2_000_000, "agent buy 2 more");

console.log("\n6. Owner removes the agent's role; a buy prepared before that is sent after");
const stale = await getSignInstructions(swig, role.id, [await swapIx(500_000)], false, { payer: payer.publicKey });
await send(await getRemoveAuthorityInstructions(swig, 0, role.id, { payer: payer.publicKey }), [owner], "owner removes agent role");
const r3 = await send(stale, [agent], "agent buy 0.5 after revoke");

console.log("\n7. Owner withdraws what is left");
swig = await fetchSwig(conn, config, { commitment: "confirmed" });
const left = Math.round((await usdcOf(wallet)) * 1e6);
const w = await send(await getSignInstructions(swig, 0, [createTransferInstruction(ata(USDC, wallet), ata(USDC, payer.publicKey), wallet, left)], false, { payer: payer.publicKey }), [owner], `owner withdraws ${left / 1e6} mUSDC`);

console.log("\nRESULT", JSON.stringify({ buyInsideCap: r1.ok, overCapRefused: !r2.ok, afterRevokeRefused: !r3.ok, ownerWithdrew: w.ok, wallet: wallet.toBase58(), config: config.toBase58() }));
