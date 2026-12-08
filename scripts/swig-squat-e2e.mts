/**
 * Devnet check of the Swig "squatting" attack and its fix, with the app's own Swig adapter. Fresh keypairs stand in
 * for the victim and the attacker. Run:
 *   node --import ./tests/reg.mjs --experimental-strip-types --no-warnings scripts/swig-squat-e2e.mts
 *
 * 1. The attacker creates the victim's autopilot wallet first (slot 0), with the ATTACKER as root, and adds the
 *    autopilot's public key as a role, signed only by the attacker. (Does Swig allow both? That is the attack.)
 * 2. The adapter must not treat it as the victim's: status points at slot 1, not granted, "taken" 1; actingAs is null.
 * 3. The victim grants normally: it lands at slot 1 with the victim as root, and works.
 * Prints only public addresses and transaction ids.
 */
import { Keypair, PublicKey, SystemProgram, Transaction, TransactionInstruction, sendAndConfirmTransaction } from "@solana/web3.js";
import { Actions, createEd25519AuthorityInfo, fetchSwig, getAddAuthorityInstructions, getCreateSwigInstruction } from "@swig-wallet/classic";
import { swigAddresses, swigAgentWallets as ag } from "../lib/agent-wallets/swig.ts";
import { pmAmmVenue as v } from "../lib/venues/pmamm.ts";
import { solWallet, assertDevnetOnly } from "../lib/solana/wallet.ts";
import type { PlainIx } from "../lib/ports.ts";

const link = (s: string) => `https://solscan.io/tx/${s}?cluster=devnet`;
await assertDevnetOnly();
const { conn, kp: desk } = solWallet();
const victim = Keypair.generate(), attacker = Keypair.generate();
const agentPk = new PublicKey(ag.agentAddress!()!);
const scope = v.agentScope!();
const real = (p: PlainIx) => new TransactionInstruction({ programId: new PublicKey(p.programId), keys: p.keys.map((k) => ({ ...k, pubkey: new PublicKey(k.pubkey) })), data: Buffer.from(p.data, "base64") });
const send = async (ixs: TransactionInstruction[], signers: Keypair[], label: string) => {
  try { const s = await sendAndConfirmTransaction(conn, new Transaction().add(...ixs), signers, { commitment: "confirmed" }); console.log(`  ✓ ${label}: ${link(s)}`); return true; }
  catch (e) { console.log(`  ✕ ${label}: ${String((e as Error).message).slice(0, 240)}`); return false; }
};
let fails = 0;
const expect = (ok: boolean, what: string) => { console.log(`  ${ok ? "PASS" : "FAIL"} ${what}`); if (!ok) fails++; };

console.log("victim:", victim.publicKey.toBase58(), "attacker:", attacker.publicKey.toBase58(), "autopilot key:", agentPk.toBase58());
await send([
  SystemProgram.transfer({ fromPubkey: desk.publicKey, toPubkey: attacker.publicKey, lamports: 30_000_000 }),
  SystemProgram.transfer({ fromPubkey: desk.publicKey, toPubkey: victim.publicKey, lamports: 30_000_000 }),
], [desk], "fund both test keypairs with devnet SOL");

console.log("\n1. Attack: create the victim's slot-0 autopilot wallet with the attacker as root");
const slot0 = swigAddresses(victim.publicKey.toBase58(), 0);
const created = await send([await getCreateSwigInstruction({ payer: attacker.publicKey, id: slot0.id, authorityInfo: createEd25519AuthorityInfo(attacker.publicKey), actions: Actions.set().all().get() })], [attacker], "attacker creates it");
expect(created, "Swig lets anyone create a wallet at someone else's derivable id (the attack is real)");
const swig = await fetchSwig(conn, slot0.config, { commitment: "confirmed" });
const add = await getAddAuthorityInstructions(swig, 0, createEd25519AuthorityInfo(agentPk), Actions.set().programLimit({ programId: new PublicKey(scope.programs[0]) }).get(), { payer: attacker.publicKey });
const added = await send(add, [attacker], "attacker adds the autopilot's key as a role, without the autopilot's signature");
expect(added, "a role for the autopilot's key can be added without its signature (the old UI would show 'granted')");

console.log("\n2. The fixed adapter ignores the squatted wallet");
const st = await ag.status(victim.publicKey.toBase58());
console.log("  status:", st);
const slot1 = swigAddresses(victim.publicKey.toBase58(), 1).wallet.toBase58();
expect(st.account === slot1 && st.slot === 1, "status points at slot 1, the victim's own address");
expect(st.taken === 1 && !st.active && !st.exists, "slot 0 is reported taken, nothing granted, nothing to fund there");
expect((await ag.actingAs(victim.publicKey.toBase58())) === null, "the autopilot will not trade from the squatted wallet");

console.log("\n3. The victim grants normally: lands at slot 1, with the victim as root");
for (let i = 0; i < 3; i++) {
  const txs = await ag.grant(victim.publicKey.toBase58(), { perDay: 2, programs: scope.programs, quoteMint: scope.quoteMint });
  if (!txs.length) break;
  for (const t of txs) await send(t.map(real), [victim], `victim signs grant step ${i + 1}`);
}
const st2 = await ag.status(victim.publicKey.toBase58());
console.log("  status:", st2);
expect(st2.account === slot1 && st2.exists && st2.active, "the victim's own wallet at slot 1 is created and granted");
expect((await ag.actingAs(victim.publicKey.toBase58()))?.address === slot1, "the autopilot acts only from the victim-owned wallet");

console.log(`\n${fails ? `${fails} check(s) FAILED` : "all checks passed"}`);
process.exit(fails ? 1 : 0);
