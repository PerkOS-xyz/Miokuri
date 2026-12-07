import assert from "node:assert/strict";
import { Keypair, PublicKey } from "@solana/web3.js";
import { createAssociatedTokenAccountIdempotentInstruction, createTransferInstruction, getAssociatedTokenAddressSync } from "@solana/spl-token";
const { autopilotAddresses, checkPrepared, SWIG_PROGRAM } = await import("../lib/agent-wallets/check.ts");
const { swigAddresses } = await import("../lib/agent-wallets/swig.ts");

let n = 0; const t = async (name, fn) => { await fn(); n++; console.log("ok", name); };
const plain = (ix) => ({ programId: ix.programId.toBase58(), keys: ix.keys.map((k) => ({ pubkey: k.pubkey.toBase58(), isSigner: k.isSigner, isWritable: k.isWritable })), data: Buffer.from(ix.data).toString("base64") });
const owner = Keypair.generate().publicKey, attacker = Keypair.generate().publicKey, agent = Keypair.generate().publicKey;
const mint = new PublicKey("3WQ8hCqTNwjrh8WzE2XyoZoUrd1miPcwWfMkmFPUMEWZ");

await t("the browser derives the same autopilot address as the server, for every slot", async () => {
  for (const slot of [0, 1, 5]) {
    const b = await autopilotAddresses(owner.toBase58(), slot), s = swigAddresses(owner.toBase58(), slot);
    assert.equal(b.config, s.config.toBase58()); assert.equal(b.wallet, s.wallet.toBase58());
  }
  assert.notEqual((await autopilotAddresses(owner.toBase58(), 1)).wallet, (await autopilotAddresses(owner.toBase58(), 0)).wallet);
});

const own = await autopilotAddresses(owner.toBase58(), 0);
const ctx = (o = {}) => ({ action: "fund", owner: owner.toBase58(), config: own.config, wallet: own.wallet, quoteMint: mint.toBase58(), fundRaw: 10_000_000n, ...o });
const wallet = new PublicKey(own.wallet);
const fundTx = (to = wallet, amount = 10_000_000n) => [
  plain(createAssociatedTokenAccountIdempotentInstruction(owner, getAssociatedTokenAddressSync(mint, to, true), to, mint)),
  plain(createTransferInstruction(getAssociatedTokenAddressSync(mint, owner), getAssociatedTokenAddressSync(mint, to, true), owner, amount)),
];

await t("Add money: exactly the amount, to your own autopilot wallet, passes", () => { checkPrepared(fundTx(), ctx()); });
await t("Add money to someone else's wallet is refused before the wallet prompt", () => {
  assert.throws(() => checkPrepared(fundTx(attacker), ctx()), /refused to sign/);
});
await t("a different amount is refused", () => { assert.throws(() => checkPrepared(fundTx(wallet, 50_000_000n), ctx()), /exactly the amount/); });
await t("a token transfer slipped into revoke or grant is refused", () => {
  assert.throws(() => checkPrepared(fundTx(), ctx({ action: "revoke" })), /moves tokens/);
  assert.throws(() => checkPrepared(fundTx(), ctx({ action: "grant", agent: agent.toBase58() })), /moves tokens/);
});
await t("an unknown program is refused", () => {
  const ix = { programId: "11111111111111111111111111111111", keys: [], data: "" };
  assert.throws(() => checkPrepared([ix], ctx({ action: "revoke" })), /unexpected program/);
});
await t("a Swig instruction on another wallet, or writing to a stranger's account, is refused", () => {
  const other = { programId: SWIG_PROGRAM, keys: [{ pubkey: attacker.toBase58(), isSigner: false, isWritable: true }], data: "" };
  assert.throws(() => checkPrepared([other], ctx({ action: "revoke" })), /refused/);
  const mineButWrites = { programId: SWIG_PROGRAM, keys: [{ pubkey: own.config, isSigner: false, isWritable: true }, { pubkey: attacker.toBase58(), isSigner: false, isWritable: true }], data: "" };
  assert.throws(() => checkPrepared([mineButWrites], ctx({ action: "revoke" })), /not yours/);
});
await t("a grant must name you or the autopilot's key", () => {
  const add = (key) => ({ programId: SWIG_PROGRAM, keys: [{ pubkey: own.config, isSigner: false, isWritable: true }, { pubkey: owner.toBase58(), isSigner: true, isWritable: true }], data: Buffer.concat([Buffer.from([1, 2, 3]), key.toBuffer()]).toString("base64") });
  checkPrepared([add(agent)], ctx({ action: "grant", agent: agent.toBase58() }));
  assert.throws(() => checkPrepared([add(attacker)], ctx({ action: "grant", agent: agent.toBase58() })), /neither yours nor the autopilot/);
});
console.log(`${n} check-prepared tests passed`);
