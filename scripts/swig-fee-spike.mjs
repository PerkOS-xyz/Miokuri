/**
 * Spike: can the autopilot pay Miokuri's fee from the user's Swig wallet in the SAME transaction as the buy, while
 * still being unable to send money anywhere else? DEVNET ONLY. Run: node scripts/swig-fee-spike.mjs [marketPda]
 *
 *  owner = fresh keypair (stands in for Phantom, root "All")
 *  agent = fresh keypair, role: pm-AMM only + mUSDC recurring cap + a recurring limit TO the fee account only
 *  payer = the desk's devnet wallet: pays fees, lends 5 test mUSDC, and owns the fee account
 *
 * Variant A: role without the Token program in its program list.
 * Variant B (only if A cannot pay the fee): the Token program added to the list.
 * Each variant checks: buy + fee together (should pass) and a transfer to a stranger (must be refused).
 * Prints only public addresses and transaction ids.
 */
import fs from "node:fs";
import { Connection, Keypair, PublicKey, Transaction, ComputeBudgetProgram, SystemProgram } from "@solana/web3.js";
import { TOKEN_PROGRAM_ID, createAssociatedTokenAccountIdempotentInstruction, createTransferInstruction, getAssociatedTokenAddressSync, getAccount } from "@solana/spl-token";
import { Actions, createEd25519AuthorityInfo, fetchSwig, findSwigPda, getAddAuthorityInstructions, getCreateSwigInstruction, getSignInstructions, getSwigWalletAddress } from "@swig-wallet/classic";
import { PmAmmClient, deriveYesMint, deriveNoMint } from "@pm-amm/sdk";

const RPC = "https://api.devnet.solana.com";
const GENESIS_DEVNET = "EtWTRABZaYq6iMfeYKouRu166VU2xqa1wcaWoxPkrZBG";
const PROGRAM = new PublicKey("GV1FMGHRYBjQLaghE5fnGuYCuCcpdt3GD5xEX3TwN16y");
const USDC = new PublicKey("3WQ8hCqTNwjrh8WzE2XyoZoUrd1miPcwWfMkmFPUMEWZ");
const MARKET = new PublicKey(process.argv[2] || "9Qbwji8WhArVzw9cqTi42FunbxU8RSmux6sVonBgXbTn");
const DAY_SLOTS = 216_000n;
const tx = (sig) => `https://solscan.io/tx/${sig}?cluster=devnet`;

const conn = new Connection(RPC, "confirmed");
if ((await conn.getGenesisHash()) !== GENESIS_DEVNET) throw new Error("not devnet");
const payer = Keypair.fromSecretKey(Uint8Array.from(JSON.parse(fs.readFileSync(".keys/agent-devnet.json", "utf8"))));
const ata = (mint, o) => getAssociatedTokenAddressSync(mint, o, true);
const feeAta = ata(USDC, payer.publicKey);
const stranger = Keypair.generate().publicKey;
const yes = deriveYesMint(PROGRAM, MARKET), no = deriveNoMint(PROGRAM, MARKET);
const pm = new PmAmmClient({ connection: conn, programId: PROGRAM, collateralMint: USDC });
const STAND = Keypair.fromSeed(new Uint8Array(32).fill(7)).publicKey;
const usdcOf = async (a) => { try { return Number((await getAccount(conn, a)).amount) / 1e6; } catch { return 0; } };

async function send(ixs, keys, label) {
  const t = new Transaction().add(ComputeBudgetProgram.setComputeUnitLimit({ units: 1_200_000 }), ...ixs);
  t.feePayer = payer.publicKey;
  t.recentBlockhash = (await conn.getLatestBlockhash("confirmed")).blockhash;
  const msg = t.compileMessage();
  const need = new Set(msg.accountKeys.slice(0, msg.header.numRequiredSignatures).map((k) => k.toBase58()));
  t.sign(...[payer, ...keys].filter((k) => need.has(k.publicKey.toBase58())));
  try {
    const sig = await conn.sendRawTransaction(t.serialize());
    await conn.confirmTransaction(sig, "confirmed");
    console.log(`  ✓ ${label}: ${tx(sig)}`);
    return { ok: true, sig };
  } catch (e) {
    const logs = e.logs ?? e.transactionLogs ?? [];
    if (process.env.DEBUG) console.log(logs.join("\n"));
    const why = logs.filter((l) => /error|failed|exceed|limit|denied|insufficient|Custom/i.test(l)).slice(-3).join(" | ") || String(e.message).split("\n")[0];
    console.log(`  ✕ ${label}: ${why.slice(0, 300)}`);
    return { ok: false, why };
  }
}

async function variant(name, withTokenProgram) {
  console.log(`\n=== Variant ${name}: Token program ${withTokenProgram ? "IN" : "NOT in"} the role's program list ===`);
  const owner = Keypair.generate(), agent = Keypair.generate();
  const id = crypto.getRandomValues(new Uint8Array(32));
  const config = findSwigPda(id);
  if (!(await send([await getCreateSwigInstruction({ payer: payer.publicKey, id, authorityInfo: createEd25519AuthorityInfo(owner.publicKey), actions: Actions.set().all().get() })], [owner], "create wallet")).ok) return null;
  let swig = await fetchSwig(conn, config, { commitment: "confirmed" });
  const wallet = await getSwigWalletAddress(swig);
  await send([
    createAssociatedTokenAccountIdempotentInstruction(payer.publicKey, ata(USDC, wallet), wallet, USDC),
    createAssociatedTokenAccountIdempotentInstruction(payer.publicKey, ata(yes, wallet), wallet, yes),
    createAssociatedTokenAccountIdempotentInstruction(payer.publicKey, ata(no, wallet), wallet, no),
    createAssociatedTokenAccountIdempotentInstruction(payer.publicKey, ata(USDC, stranger), stranger, USDC),
    createTransferInstruction(ata(USDC, payer.publicKey), ata(USDC, wallet), payer.publicKey, 3_000_000),
    SystemProgram.transfer({ fromPubkey: payer.publicKey, toPubkey: wallet, lamports: 3_000_000 }),
  ], [], "fund 3 mUSDC");

  let actions = Actions.set().programLimit({ programId: PROGRAM });
  if (withTokenProgram) actions = actions.programLimit({ programId: TOKEN_PROGRAM_ID });
  actions = actions.tokenRecurringLimit({ mint: USDC, recurringAmount: 2_000_000n, window: DAY_SLOTS })
    .tokenRecurringDestinationLimit({ mint: USDC, recurringAmount: 100_000n, window: DAY_SLOTS, destination: feeAta });
  await send(await getAddAuthorityInstructions(swig, 0, createEd25519AuthorityInfo(agent.publicKey), actions.get(), { payer: payer.publicKey }), [owner], "add agent role");
  swig = await fetchSwig(conn, config, { commitment: "confirmed" });
  const role = swig.findRolesByEd25519SignerPk(agent.publicKey)[0];

  const swap = async (amount) => {
    const ix = await pm.ix.swap({ signer: STAND, market: MARKET, direction: "usdcToYes", amountIn: amount, minOutput: 1 });
    const map = new Map([[STAND, wallet], [ata(USDC, STAND), ata(USDC, wallet)], [ata(yes, STAND), ata(yes, wallet)], [ata(no, STAND), ata(no, wallet)]].map(([a, b]) => [a.toBase58(), b]));
    ix.keys = ix.keys.map((k) => (map.has(k.pubkey.toBase58()) ? { ...k, pubkey: map.get(k.pubkey.toBase58()) } : k));
    return ix;
  };
  const asAgent = async (inner, label) => {
    swig = await fetchSwig(conn, config, { commitment: "confirmed" });
    return send(await getSignInstructions(swig, role.id, inner, false, { payer: payer.publicKey }), [agent], label);
  };

  const feeBefore = await usdcOf(feeAta);
  const buy = await asAgent([await swap(1_000_000), createTransferInstruction(ata(USDC, wallet), feeAta, wallet, 5_000)], "buy 1 mUSDC + 0.005 fee in one tx");
  const feeGot = Number(((await usdcOf(feeAta)) - feeBefore).toFixed(6));
  const steal = await asAgent([createTransferInstruction(ata(USDC, wallet), ata(USDC, stranger), wallet, 500_000)], "transfer 0.5 to a stranger (must fail)");
  const overFee = await asAgent([createTransferInstruction(ata(USDC, wallet), feeAta, wallet, 200_000)], "0.2 to the fee account, over its 0.1/day limit (must fail)");
  return { buyWithFee: buy.ok, feeReceived: feeGot, strangerRefused: !steal.ok, feeOverLimitRefused: !overFee.ok, wallet: wallet.toBase58() };
}

/** Variant C: two roles for the same agent key. Buy role: pm-AMM only + mUSDC daily cap. Fee role: may only pay the fee account. */
async function variantC() {
  console.log("\n=== Variant C: separate buy role and fee role, both signing in one transaction ===");
  const owner = Keypair.generate(), agent = Keypair.generate();
  const id = crypto.getRandomValues(new Uint8Array(32));
  const config = findSwigPda(id);
  if (!(await send([await getCreateSwigInstruction({ payer: payer.publicKey, id, authorityInfo: createEd25519AuthorityInfo(owner.publicKey), actions: Actions.set().all().get() })], [owner], "create wallet")).ok) return null;
  let swig = await fetchSwig(conn, config, { commitment: "confirmed" });
  const wallet = await getSwigWalletAddress(swig);
  await send([
    createAssociatedTokenAccountIdempotentInstruction(payer.publicKey, ata(USDC, wallet), wallet, USDC),
    createAssociatedTokenAccountIdempotentInstruction(payer.publicKey, ata(yes, wallet), wallet, yes),
    createAssociatedTokenAccountIdempotentInstruction(payer.publicKey, ata(no, wallet), wallet, no),
    createAssociatedTokenAccountIdempotentInstruction(payer.publicKey, ata(USDC, stranger), stranger, USDC),
    createTransferInstruction(ata(USDC, payer.publicKey), ata(USDC, wallet), payer.publicKey, 3_000_000),
    SystemProgram.transfer({ fromPubkey: payer.publicKey, toPubkey: wallet, lamports: 3_000_000 }),
  ], [], "fund 3 mUSDC");
  await send(await getAddAuthorityInstructions(swig, 0, createEd25519AuthorityInfo(agent.publicKey),
    Actions.set().programLimit({ programId: PROGRAM }).tokenRecurringLimit({ mint: USDC, recurringAmount: 2_000_000n, window: DAY_SLOTS }).get(), { payer: payer.publicKey }), [owner], "add buy role");
  swig = await fetchSwig(conn, config, { commitment: "confirmed" });
  await send(await getAddAuthorityInstructions(swig, 0, createEd25519AuthorityInfo(agent.publicKey),
    Actions.set().tokenRecurringDestinationLimit({ mint: USDC, recurringAmount: 100_000n, window: DAY_SLOTS, destination: feeAta }).get(), { payer: payer.publicKey }), [owner], "add fee role");
  swig = await fetchSwig(conn, config, { commitment: "confirmed" });
  const roles = swig.findRolesByEd25519SignerPk(agent.publicKey).map((r) => r.id).sort((a, b) => a - b);
  console.log("  agent roles:", roles);
  const [buyRole, feeRole] = roles;
  const swap = async (amount) => {
    const ix = await pm.ix.swap({ signer: STAND, market: MARKET, direction: "usdcToYes", amountIn: amount, minOutput: 1 });
    const map = new Map([[STAND, wallet], [ata(USDC, STAND), ata(USDC, wallet)], [ata(yes, STAND), ata(yes, wallet)], [ata(no, STAND), ata(no, wallet)]].map(([a, b]) => [a.toBase58(), b]));
    ix.keys = ix.keys.map((k) => (map.has(k.pubkey.toBase58()) ? { ...k, pubkey: map.get(k.pubkey.toBase58()) } : k));
    return ix;
  };
  const sign = async (roleId, inner) => { swig = await fetchSwig(conn, config, { commitment: "confirmed" }); return getSignInstructions(swig, roleId, inner, false, { payer: payer.publicKey }); };
  const feeBefore = await usdcOf(feeAta);
  const both = [...await sign(buyRole, [await swap(1_000_000)]), ...await sign(feeRole, [createTransferInstruction(ata(USDC, wallet), feeAta, wallet, 5_000)])];
  const buy = await send(both, [agent], "buy 1 mUSDC (buy role) + 0.005 fee (fee role) in one tx");
  const feeGot = Number(((await usdcOf(feeAta)) - feeBefore).toFixed(6));
  const s1 = await send(await sign(buyRole, [createTransferInstruction(ata(USDC, wallet), ata(USDC, stranger), wallet, 500_000)]), [agent], "buy role → stranger (must fail)");
  const s2 = await send(await sign(feeRole, [createTransferInstruction(ata(USDC, wallet), ata(USDC, stranger), wallet, 500_000)]), [agent], "fee role → stranger (must fail)");
  const s3 = await send(await sign(feeRole, [createTransferInstruction(ata(USDC, wallet), feeAta, wallet, 200_000)]), [agent], "fee role over its daily limit (must fail)");
  const s4 = await send(await sign(feeRole, [await swap(500_000)]), [agent], "fee role tries to buy (must fail)");
  return { buyWithFee: buy.ok, feeReceived: feeGot, buyRoleToStrangerRefused: !s1.ok, feeRoleToStrangerRefused: !s2.ok, feeOverLimitRefused: !s3.ok, feeRoleCannotBuy: !s4.ok, wallet: wallet.toBase58() };
}
if (process.env.ONLY === "C") { console.log("\nRESULT C", JSON.stringify(await variantC())); process.exit(0); }
if (process.env.ONLY === "B") { console.log("\nRESULT B", JSON.stringify(await variant("B", true))); process.exit(0); }
const a = await variant("A", false);
console.log("\nRESULT A", JSON.stringify(a));
if (a && !a.buyWithFee) {
  const b = await variant("B", true);
  console.log("\nRESULT B", JSON.stringify(b));
}
