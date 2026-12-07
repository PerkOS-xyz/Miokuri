import { NET } from "../network";
import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { ComputeBudgetProgram, Keypair, PublicKey, Transaction, TransactionInstruction } from "@solana/web3.js";
import { createAssociatedTokenAccountIdempotentInstruction, createTransferInstruction, getAssociatedTokenAddressSync, unpackAccount } from "@solana/spl-token";
import {
  Actions, SWIG_PROGRAM_ADDRESS, createEd25519AuthorityInfo, fetchNullableSwig, findSwigPda, getAddAuthorityInstructions,
  getCreateSwigInstruction, getRemoveAuthorityInstructions, getSignInstructions,
} from "@swig-wallet/classic";
import type { ActingAccount, AgentWallets, PlainIx } from "../ports";
import { assertNetwork, solWallet } from "../solana/wallet";

/**
 * Agent-wallet adapter: Swig smart wallets on Solana (github.com/anagrambuild/swig-protocol-sdk).
 *
 * Each visitor gets one Swig wallet whose root role is their own wallet (Phantom, Solflare, ...). The autopilot gets
 * a second role, signed by the desk's autopilot key, that may only call the venue's program and only spend so much
 * of the quote token per day: the Swig program enforces both on-chain. Revoking removes that role; withdrawing
 * moves the balances back. The visitor signs all three; the desk never holds the visitor's key.
 *
 * Checked on devnet before this was written (scripts/swig-spike.mjs): a buy inside the cap passes, a buy over it is
 * refused on-chain, a buy signed before a revoke is refused after it, and the owner withdraws the rest.
 *
 * Miokuri's fee uses a SECOND role for the same autopilot key, which may only send the quote token to the fee account,
 * up to a small daily amount. It is separate because a token destination limit on the buy role would also bind the
 * buy itself. Checked on devnet (scripts/swig-fee-spike.mjs, variant C): buy + fee in one transaction passes; either
 * role sending to anyone else, the fee role going over its limit, and the fee role trying to buy are all refused.
 * Roles are told apart by order: the buy role is added first, the fee role second.
 */
const ID_SEED = "miokuri:autopilot:v1:";
/** About a day of slots at 400 ms. Swig windows are counted in slots, not hours. */
const DAY_SLOTS = BigInt(216_000);
const UNITS = 1e6;

const g = globalThis as unknown as { __autopilotKey?: Keypair | null };
function agentKey(): Keypair | null {
  if (g.__autopilotKey !== undefined) return g.__autopilotKey;
  const env = process.env.AUTOPILOT_SECRET_KEY;
  const file = path.join(process.cwd(), ".keys", NET.isMainnet ? "autopilot-mainnet.json" : "autopilot-devnet.json");
  try {
    g.__autopilotKey = env ? Keypair.fromSecretKey(Uint8Array.from(JSON.parse(env))) : fs.existsSync(file) ? Keypair.fromSecretKey(Uint8Array.from(JSON.parse(fs.readFileSync(file, "utf8")))) : null;
  } catch { g.__autopilotKey = null; }
  return g.__autopilotKey;
}

/** One Swig wallet per owner, at an address anyone can derive from the owner's address. */
export function swigAddresses(owner: string) {
  const id = createHash("sha256").update(ID_SEED + owner).digest();
  const config = findSwigPda(new Uint8Array(id));
  const [wallet] = PublicKey.findProgramAddressSync([Buffer.from("swig-wallet-address"), config.toBuffer()], new PublicKey(SWIG_PROGRAM_ADDRESS));
  return { id: new Uint8Array(id), config, wallet };
}

const plain = (ix: TransactionInstruction): PlainIx => ({
  programId: ix.programId.toBase58(),
  keys: ix.keys.map((k) => ({ pubkey: k.pubkey.toBase58(), isSigner: k.isSigner, isWritable: k.isWritable })),
  data: Buffer.from(ix.data).toString("base64"),
});
const real = (p: PlainIx) => new TransactionInstruction({
  programId: new PublicKey(p.programId),
  keys: p.keys.map((k) => ({ pubkey: new PublicKey(k.pubkey), isSigner: k.isSigner, isWritable: k.isWritable })),
  data: Buffer.from(p.data, "base64"),
});
const ata = (mint: PublicKey, owner: PublicKey) => getAssociatedTokenAddressSync(mint, owner, true);

async function load(owner: string) {
  const a = swigAddresses(owner);
  const swig = await fetchNullableSwig(solWallet().conn, a.config, { commitment: "confirmed" });
  const key = agentKey();
  const roles = swig && key ? [...swig.findRolesByEd25519SignerPk(key.publicKey)].sort((x, y) => x.id - y.id) : [];
  return { ...a, swig, role: roles[0] ?? null, feeRole: roles[1] ?? null, roles };
}

export const swigAgentWallets: AgentWallets = {
  id: "swig",
  name: "Swig smart wallet",
  live: () => agentKey() !== null,

  async status(owner) {
    const s = await load(owner);
    return { account: s.wallet.toBase58(), exists: !!s.swig, active: !!s.role, feeRole: !!s.feeRole };
  },

  async grant(owner, a) {
    const key = agentKey();
    if (!key) throw new Error("the autopilot has no key on this deployment");
    const s = await load(owner);
    const who = new PublicKey(owner);
    const mint = new PublicKey(a.quoteMint);
    if (!s.swig) {
      // Step 1: the wallet, with the visitor's own wallet as root, and its quote-token account.
      const create = await getCreateSwigInstruction({ payer: who, id: s.id, authorityInfo: createEd25519AuthorityInfo(who), actions: Actions.set().all().get() });
      return [[plain(create), plain(createAssociatedTokenAccountIdempotentInstruction(who, ata(mint, s.wallet), s.wallet, mint))]];
    }
    // The fee role: only to the fee account's token account, at most `fee.perDay` per ~day.
    const feeAdd = async () => a.fee && a.fee.perDay > 0
      ? (await getAddAuthorityInstructions(s.swig!, 0, createEd25519AuthorityInfo(key.publicKey),
        Actions.set().tokenRecurringDestinationLimit({ mint, recurringAmount: BigInt(Math.ceil(a.fee.perDay * UNITS)), window: DAY_SLOTS, destination: ata(mint, new PublicKey(a.fee.to)) }).get(), { payer: who })).map(plain)
      : [];
    if (s.role) return s.feeRole || !a.fee ? [] : [await feeAdd()].filter((t) => t.length);
    // Step 2: the autopilot's buy role. Only the venue's programs; at most `perDay` of the quote token per ~day.
    let actions = Actions.set();
    for (const p of a.programs) actions = actions.programLimit({ programId: new PublicKey(p) });
    actions = actions.tokenRecurringLimit({ mint, recurringAmount: BigInt(Math.round(a.perDay * UNITS)), window: DAY_SLOTS });
    const add = await getAddAuthorityInstructions(s.swig, 0, createEd25519AuthorityInfo(key.publicKey), actions.get(), { payer: who });
    // Step 3 (the fee role) comes on the next round, once the buy role exists and the order is settled.
    return [add.map(plain)];
  },

  async revoke(owner) {
    const s = await load(owner);
    if (!s.swig || !s.roles.length) return [];
    // Every role of the autopilot's key (buy and fee), newest first.
    const out: PlainIx[] = [];
    for (const r of [...s.roles].reverse()) out.push(...(await getRemoveAuthorityInstructions(s.swig, 0, r.id, { payer: new PublicKey(owner) })).map(plain));
    return out;
  },

  async withdraw(owner, mints) {
    const s = await load(owner);
    if (!s.swig) return [];
    const who = new PublicKey(owner);
    const { conn } = solWallet();
    const from = mints.map((m) => ata(new PublicKey(m), s.wallet));
    const infos = await conn.getMultipleAccountsInfo(from);
    const held = mints.map((m, i) => {
      const info = infos[i];
      if (!info) return null;
      try { const amt = unpackAccount(from[i], info).amount; return amt > BigInt(0) ? { mint: new PublicKey(m), from: from[i], amt } : null; } catch { return null; }
    }).filter((x): x is NonNullable<typeof x> => !!x).slice(0, 6); // a few per transaction: run it again for more
    if (!held.length) return [];
    const opens = held.map((h) => createAssociatedTokenAccountIdempotentInstruction(who, ata(h.mint, who), who, h.mint));
    const moves = held.map((h) => createTransferInstruction(h.from, ata(h.mint, who), s.wallet, h.amt));
    const signed = await getSignInstructions(s.swig, 0, moves, false, { payer: who });
    return [...opens, ...signed].map(plain);
  },

  async actingAs(owner): Promise<ActingAccount | null> {
    const key = agentKey();
    const s = await load(owner);
    if (!key || !s.swig || !s.role) return null;
    const swig = s.swig, roleId = s.role.id, feeRoleId = s.feeRole?.id ?? null, wallet = s.wallet;
    return {
      address: s.wallet.toBase58(),
      payer: key.publicKey.toBase58(),
      feeRole: feeRoleId != null,
      async run(ixs, setup, fee) {
        await assertNetwork();
        const { conn } = solWallet();
        const inner = await getSignInstructions(swig, roleId, ixs.map(real), false, { payer: key.publicKey });
        if (fee && fee.amountRaw > 0 && feeRoleId != null) {
          const mint = new PublicKey(fee.mint), to = new PublicKey(fee.to);
          setup = [...setup, plain(createAssociatedTokenAccountIdempotentInstruction(key.publicKey, ata(mint, to), to, mint))];
          inner.push(...await getSignInstructions(swig, feeRoleId, [createTransferInstruction(ata(mint, wallet), ata(mint, to), wallet, BigInt(fee.amountRaw))], false, { payer: key.publicKey }));
        }
        const { blockhash, lastValidBlockHeight } = await conn.getLatestBlockhash("confirmed");
        const tx = new Transaction({ feePayer: key.publicKey, blockhash, lastValidBlockHeight })
          .add(ComputeBudgetProgram.setComputeUnitLimit({ units: 1_200_000 }), ...setup.map(real), ...inner);
        tx.sign(key);
        let sig: string;
        try { sig = await conn.sendRawTransaction(tx.serialize()); }
        catch (e) {
          // Keep the program's own words: Swig's custom error (e.g. 3011, over the cap) is how a refusal is recognised.
          const logs = ((e as { logs?: string[] }).logs ?? []).filter((l) => /failed|error|Error/i.test(l)).slice(-3).join(" | ");
          throw new Error(`${(e as Error).message.split("\n")[0]} ${logs}`.trim());
        }
        const res = await conn.confirmTransaction({ signature: sig, blockhash, lastValidBlockHeight }, "confirmed");
        if (res.value.err) throw new Error(`refused on-chain: ${JSON.stringify(res.value.err)}`);
        return sig;
      },
    };
  },
};

/** No autopilot: every trade needs the visitor's own signature. */
export const noAgentWallets: AgentWallets = {
  id: "off", name: "None", live: () => false,
  status: async (owner) => ({ account: owner, exists: false, active: false, feeRole: false }),
  grant: async () => { throw new Error("the autopilot is not available on this deployment"); },
  revoke: async () => [], withdraw: async () => [], actingAs: async () => null,
};
