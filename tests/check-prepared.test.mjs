import assert from "node:assert/strict";
import { Keypair, PublicKey, SystemProgram } from "@solana/web3.js";
import { AuthorityType, TOKEN_PROGRAM_ID, createApproveInstruction, createAssociatedTokenAccountIdempotentInstruction, createSetAuthorityInstruction, createTransferInstruction, getAssociatedTokenAddressSync } from "@solana/spl-token";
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
  assert.throws(() => checkPrepared(fundTx(), ctx({ action: "grant" })), /moves tokens/);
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

// ---- The real instructions, built by the Swig library from a made-up account, and what an attacker would change ----
const classic = await import("@swig-wallet/classic");
const { getCreateSwigInstruction, getAddAuthorityInstructions, getRemoveAuthorityInstructions, getSignInstructions, createEd25519AuthorityInfo, Actions, fetchSwig } = classic;
const { grantLimits } = await import("../lib/agent-wallets/check.ts");
const { readSwigAccount, rolesFor, DAY_SLOTS } = await import("../lib/agent-wallets/swig-read.ts");
const { roleActions } = await import("../lib/agent-wallets/swig.ts");
const { feeRoles } = await import("../lib/fees.ts");
const program = new PublicKey("GV1FMGHRYBjQLaghE5fnGuYCuCcpdt3GD5xEX3TwN16y"), treasury = Keypair.generate().publicKey, fund = Keypair.generate().publicKey;
const all = Actions.set().all().get();
const wants = (perDay = 10) => ({ perDay, programs: [program.toBase58()], quoteMint: mint.toBase58(), ...feeRoles(perDay, { bps: 100, wallet: treasury.toBase58(), poolShare: 50, poolWallet: fund.toBase58() }) });
const may = roleActions(wants());
/** A Swig account's bytes: one role per [id, key, permissions]. */
const account = (roles) => {
  const { id, config } = swigAddresses(owner.toBase58());
  const [, walletBump] = PublicKey.findProgramAddressSync([Buffer.from("swig-wallet-address"), config.toBuffer()], new PublicKey(SWIG_PROGRAM));
  let end = 0;
  const bodies = roles.map(([rid, key, a]) => {
    const h = Buffer.alloc(16), acts = Buffer.from(a.bytes()); end += 48 + acts.length;
    h.writeUInt16LE(1, 0); h.writeUInt16LE(32, 2); h.writeUInt16LE(a.count, 4); h.writeUInt32LE(rid, 8); h.writeUInt32LE(end, 12);
    return Buffer.concat([h, key.toBuffer(), acts]);
  });
  const head = Buffer.alloc(48); head[0] = 1; head[1] = 255; Buffer.from(id).copy(head, 2); head.writeUInt16LE(roles.length, 34); head.writeUInt32LE(roles.length, 36); head[40] = walletBump;
  return Buffer.concat([head, ...bodies]);
};
const swigOf = (roles) => fetchSwig({ getAccountInfo: async () => ({ data: account(roles), owner: new PublicKey(SWIG_PROGRAM), lamports: 1, executable: false }) }, new PublicKey(own.config));
const mineOnly = await swigOf([[0, owner, all]]);
const add = async (key, actions) => (await getAddAuthorityInstructions(mineOnly, 0, createEd25519AuthorityInfo(key), actions, { payer: owner })).map(plain);
const grant = (held = 0, perDay = 10) => { const { quoteMint, perDay: perDayUsdc, ...w } = wants(perDay); return ctx({ action: "grant", grant: { agent: agent.toBase58(), held, limits: grantLimits({ ...w, perDayUsdc, mint: quoteMint }) } }); };
const create = async (root, actions = all, slot = 0) => plain(await getCreateSwigInstruction({ payer: owner, id: swigAddresses(owner.toBase58(), slot).id, authorityInfo: createEd25519AuthorityInfo(root), actions }));
const edit = (ix, f) => { const d = Buffer.from(ix.data, "base64"); return { ...ix, data: (f(d) ?? d).toString("base64") }; };

// What an attacker in the server's place would ask for.
const evil = {
  addAttacker: await add(attacker, may.buy), addAgent: await add(agent, may.buy),
  createMine: await create(owner), createAttacker: await create(attacker), createOther: await create(owner, all, 7), createWeak: await create(owner, may.buy),
  signStranger: (await getSignInstructions(mineOnly, 0, [createTransferInstruction(getAssociatedTokenAddressSync(mint, wallet, true), getAssociatedTokenAddressSync(mint, attacker, true), wallet, 5n)], false, { payer: owner })).map(plain),
};

await t("the page builds the same permission bytes as the library, for every daily limit offered", () => {
  for (const perDay of [5, 10, 20, 33.33, 50]) {
    const a = roleActions(wants(perDay)), b = rolesFor(grant(0, perDay).grant.limits);
    [a.buy, a.fee, a.pool].forEach((x, i) => { assert.equal(b[i].count, x.count); assert.ok(Buffer.from(x.bytes()).equals(b[i].bytes), `role ${i} at ${perDay}`); });
  }
  const noFee = feeRoles(10, { bps: 0, wallet: "", poolShare: 50, poolWallet: "" });
  assert.deepEqual(noFee, {});
});
await t("the real grant passes: create, buy role, fee role, pool role, in that order", async () => {
  const ata = plain(createAssociatedTokenAccountIdempotentInstruction(owner, getAssociatedTokenAddressSync(mint, wallet, true), wallet, mint));
  assert.deepEqual(checkPrepared([await create(owner), ata], grant()), { added: 0 });
  for (const [held, a] of [may.buy, may.fee, may.pool].entries()) assert.deepEqual(checkPrepared(await add(agent, a), grant(held)), { added: 1 });
  assert.deepEqual(checkPrepared([...(await add(agent, may.buy)), ...(await add(agent, may.fee))], grant()), { added: 2 });
});
await t("a grant to another key is refused, even when your key and the autopilot's are also in it", async () => {
  assert.throws(() => checkPrepared([...(evil.addAttacker)], grant()), /neither yours nor the autopilot/);
  assert.throws(() => checkPrepared([...(evil.addAgent), ...(evil.addAttacker)], grant()), /neither yours/);
  assert.throws(() => checkPrepared([edit(evil.addAttacker[0], (d) => Buffer.concat([d, owner.toBuffer(), agent.toBuffer()]))], grant()), /never asks/);
  assert.throws(() => checkPrepared([evil.createAttacker], grant()), /neither yours/);
});
await t("a wallet at another address, or with a root that isn't full control, is refused", () => {
  assert.throws(() => checkPrepared([evil.createOther], grant()), /refused/);
  assert.throws(() => checkPrepared([{ ...evil.createOther, keys: evil.createMine.keys }], grant()), /different autopilot wallet/);
  assert.throws(() => checkPrepared([evil.createWeak], grant()), /never asks/);
});
await t("any other permission is refused: full control, a higher limit, another program, destination, window or token", async () => {
  const limit = (o = {}) => ({ mint, recurringAmount: 10_000_000n, window: DAY_SLOTS, ...o });
  const buy = (p, l) => Actions.set().programLimit({ programId: p }).tokenRecurringLimit(l).get();
  const pay = (to, amount, p = TOKEN_PROGRAM_ID) => Actions.set().programLimit({ programId: p }).tokenRecurringDestinationLimit({ ...limit({ recurringAmount: amount }), destination: getAssociatedTokenAddressSync(mint, to, true) }).get();
  const bad = [all, Actions.set().manageAuthority().get(), buy(program, limit({ recurringAmount: 10_000_001n })), buy(attacker, limit()), buy(program, limit({ window: 1n })), buy(program, limit({ mint: attacker })),
    Actions.set().programLimit({ programId: program }).get(), Actions.set().programLimit({ programId: program }).tokenRecurringLimit(limit()).manageAuthority().get(), Actions.set().programAll().tokenRecurringLimit(limit()).get()];
  for (const a of bad) { const ixs = await add(agent, a); assert.throws(() => checkPrepared(ixs, grant()), /not the limits you signed/); }
  for (const a of [pay(attacker, 110_000n), pay(treasury, 110_001n), pay(treasury, 110_000n, program), Actions.set().tokenRecurringDestinationLimit({ ...limit({ recurringAmount: 110_000n }), destination: getAssociatedTokenAddressSync(mint, treasury, true) }).get(), may.pool, may.buy]) { const ixs = await add(agent, a); assert.throws(() => checkPrepared(ixs, grant(1)), /not the limits you signed/); }
  const five = await add(agent, may.buy);
  assert.throws(() => checkPrepared(five, grant(0, 5)), /not the limits you signed/, "the limit you signed is 5, not 10");
  assert.throws(() => checkPrepared([...five, ...five], grant()), /not the limits you signed/, "twice the buy role is twice the limit");
  assert.throws(() => checkPrepared(five, grant(3)), /not the limits you signed/, "nothing left to grant");
});
await t("revoke: removes the autopilot's roles, never your own, and adds none", async () => {
  const full = await swigOf([[0, owner, all], [1, agent, may.buy], [2, agent, may.fee]]);
  const remove = (await Promise.all([2, 1].map((r) => getRemoveAuthorityInstructions(full, 0, r, { payer: owner })))).flat().map(plain);
  checkPrepared(remove, ctx({ action: "revoke" }));
  assert.throws(() => checkPrepared([edit(remove[0], (d) => { d.writeUInt32LE(0, 12); })], ctx({ action: "revoke" })), /your own control/);
  const extra = await add(agent, may.buy);
  for (const action of ["revoke", "withdraw", "fund"]) assert.throws(() => checkPrepared([...extra], ctx({ action })), /never asks/);
  assert.throws(() => checkPrepared(remove, grant()), /never asks/);
});
await t("withdraw: only plain transfers from the autopilot wallet to you", async () => {
  const mint2 = Keypair.generate().publicKey, at = (m, w) => getAssociatedTokenAddressSync(m, w, true);
  const open = (w) => [mint, mint2].map((m) => plain(createAssociatedTokenAccountIdempotentInstruction(owner, at(m, w), w, m)));
  const sign = async (...inner) => (await getSignInstructions(mineOnly, 0, inner, false, { payer: owner })).map(plain);
  const back = (m) => createTransferInstruction(at(m, wallet), at(m, owner), wallet, 5n);
  const good = await sign(back(mint), back(mint2)), w = ctx({ action: "withdraw" });
  checkPrepared([...open(owner), ...good], w);
  const readable = (ixs) => ixs.map((ix) => ({ ...ix, keys: ix.keys.map((k) => (k.pubkey === owner.toBase58() || k.pubkey === own.config ? k : { ...k, isWritable: false })) }));
  const bad = [
    createTransferInstruction(at(mint, wallet), at(mint, attacker), wallet, 5n),
    createTransferInstruction(at(mint, owner), at(mint, owner), owner, 5n),
    createTransferInstruction(at(mint, owner), at(mint, wallet), owner, 5n),
    createApproveInstruction(at(mint, wallet), attacker, wallet, 5n),
    createSetAuthorityInstruction(at(mint, wallet), wallet, AuthorityType.AccountOwner, attacker),
    SystemProgram.transfer({ fromPubkey: wallet, toPubkey: owner, lamports: 1 }),
  ];
  for (const ix of bad) { const ixs = readable(await sign(back(mint), ix)); assert.throws(() => checkPrepared([...open(owner), ...ixs], w), /more than move your money back/); }
  assert.throws(() => checkPrepared(evil.signStranger, w), /not yours/);
  assert.throws(() => checkPrepared([...open(owner), edit(good[0], (d) => Buffer.concat([d, Buffer.from([1])]))], w), /never asks/);
});
await t("signatures from anyone else, compute budget, and other token-account instructions are refused", async () => {
  const buy = await add(agent, may.buy);
  assert.throws(() => checkPrepared(buy.map((ix) => ({ ...ix, keys: [...ix.keys, { pubkey: attacker.toBase58(), isSigner: true, isWritable: false }] })), grant()), /never asks/);
  assert.throws(() => checkPrepared([{ programId: "ComputeBudget111111111111111111111111111111", keys: [], data: "AwAAAAAAAAAA" }], grant()), /unexpected program/);
  assert.throws(() => checkPrepared([{ ...fundTx()[0], data: "Ag==" }, fundTx()[1]], ctx()), /never asks/);
});
await t("who controls a wallet is read from Solana: yours, someone else's, or not a wallet", () => {
  const a = agent.toBase58();
  assert.deepEqual(readSwigAccount(account([[0, owner, all]]), a), { root: owner.toBase58(), agentRoles: 0 });
  assert.deepEqual(readSwigAccount(account([[0, owner, all], [1, agent, may.buy], [2, agent, may.fee]]), a), { root: owner.toBase58(), agentRoles: 2 });
  assert.equal(readSwigAccount(account([[0, attacker, all], [1, owner, all]]), a).root, attacker.toBase58());
  const passkey = account([[0, owner, all]]); passkey.writeUInt16LE(5, 48);
  assert.equal(readSwigAccount(passkey, a).root, null);
  for (const x of [Buffer.alloc(0), Buffer.alloc(200), account([[0, owner, all]]).subarray(0, 90)]) assert.equal(readSwigAccount(x, a), null);
});
console.log(`${n} check-prepared tests passed`);
