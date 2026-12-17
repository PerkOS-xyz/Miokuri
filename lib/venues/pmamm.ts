import { NET } from "../network";
import { Keypair, PublicKey, SystemProgram, Transaction, type TransactionInstruction, sendAndConfirmTransaction, LAMPORTS_PER_SOL } from "@solana/web3.js";
import { AnchorProvider, Wallet } from "@anchor-lang/core";
import { TOKEN_2022_PROGRAM_ID, TOKEN_PROGRAM_ID, createAssociatedTokenAccountIdempotentInstruction, createTransferInstruction, getAssociatedTokenAddressSync, unpackAccount } from "@solana/spl-token";
import nacl from "tweetnacl";
import bs58 from "bs58";
import { PmAmmClient, type MarketAccount, type SwapDirection } from "@pm-amm/sdk";
import { SOLANA } from "../config";
import type { BuyQuote, PlainIx, Venue, VenueMarket } from "../ports";
import type { Side } from "../types";
import { assertNetwork, solWallet } from "../solana/wallet";
import { fetchMarkets, marketState, minOutput, priceAfterBuy, quoteSwap, type SwapQuote } from "../solana/pm-amm-helpers";

/** Venue adapter: Paradigm's pm-AMM program on Solana devnet. Everything pm-AMM-specific stays in this file. */
const g = globalThis as unknown as { __pmamm?: PmAmmClient };
const UNITS = 1e6; // the quote token has 6 decimals
const FAUCET_URL = "https://pm-amm-devnet.vercel.app/api/faucet";

function client(): PmAmmClient {
  if (!g.__pmamm) {
    const { conn, kp } = solWallet();
    g.__pmamm = PmAmmClient.fromProvider(new AnchorProvider(conn, new Wallet(kp), { commitment: "confirmed" }), new PublicKey(SOLANA.programId), new PublicKey(SOLANA.usdcMint));
  }
  return g.__pmamm;
}
export const toPlain = (ix: TransactionInstruction): PlainIx => ({
  programId: ix.programId.toBase58(),
  keys: ix.keys.map((k) => ({ pubkey: k.pubkey.toBase58(), isSigner: k.isSigner, isWritable: k.isWritable })),
  data: Buffer.from(ix.data).toString("base64"),
});
const ata = (mint: PublicKey, owner: PublicKey) => getAssociatedTokenAddressSync(mint, owner, true);
/** A fixed on-curve key nobody uses: only its derived addresses are needed, and they are swapped out. */
const STAND_IN = Keypair.fromSeed(new Uint8Array(32).fill(7)).publicKey;

/**
 * A swap instruction for an owner that is a program address (an agent account). The SDK derives the owner's token
 * accounts without allowing an off-curve owner, so the instruction is built for a stand-in key and the owner's
 * accounts are put in its place. The program itself accepts such an owner (checked on devnet).
 */
export async function swapIxFor(owner: PublicKey, market: PublicKey, acct: MarketAccount, dir: BuyDirection, amountRaw: number, minOut: number) {
  // Never the market's creator: for the creator the SDK leaves out the creator's fee account, and the program then
  // refuses a swapper who isn't the creator. Any other key works, since it is only used to derive addresses.
  const stand = STAND_IN;
  const ix = await client().ix.swap({ signer: stand, market, direction: dir, amountIn: amountRaw, minOutput: minOut });
  const usdc = new PublicKey(SOLANA.usdcMint);
  const swap = new Map([[stand, owner], [ata(usdc, stand), ata(usdc, owner)], [ata(acct.yesMint, stand), ata(acct.yesMint, owner)], [ata(acct.noMint, stand), ata(acct.noMint, owner)]]
    .map(([a, b]) => [a.toBase58(), b] as const));
  ix.keys = ix.keys.map((k) => (swap.has(k.pubkey.toBase58()) ? { ...k, pubkey: swap.get(k.pubkey.toBase58())! } : k));
  return ix;
}
type BuyDirection =Extract<SwapDirection, "usdcToYes" | "usdcToNo">;
const dirOf = (side: Side): BuyDirection => (side === "yes" ? "usdcToYes" : "usdcToNo");
interface RawQuote { q: SwapQuote; dir: BuyDirection; amountRaw: number }

export const pmAmmVenue: Venue = {
  id: "pmamm",
  name: "pm-AMM",
  description: "a prediction-market AMM on Solana",
  network: NET.label,
  unit: NET.unit,
  nativeUnit: "SOL",
  feeBps: 200,
  marketNameMaxBytes: 64,

  assertNetwork: assertNetwork,

  async balances() {
    const { conn, kp } = solWallet();
    const lamports = await conn.getBalance(kp.publicKey);
    let quote = 0;
    try { quote = Number((await conn.getTokenAccountBalance(getAssociatedTokenAddressSync(new PublicKey(SOLANA.usdcMint), kp.publicKey))).value.uiAmount); }
    catch { /* no token account yet */ }
    return { address: kp.publicKey.toBase58(), native: lamports / LAMPORTS_PER_SOL, quote };
  },

  async readMarkets(refs) {
    if (!refs.length) return [];
    const accts = await fetchMarkets(client(), refs.map((p) => new PublicKey(p)));
    return accts.map((a, i): VenueMarket | null => {
      if (!a) return null;
      const st = marketState(a);
      return { ref: refs[i], price: st.price, secondsLeft: st.secondsLeft, resolved: st.resolved, expired: st.expired, raw: a };
    });
  },

  quoteBuy(market, side, amount): BuyQuote {
    const acct = market.raw as MarketAccount;
    const dir = dirOf(side);
    const amountRaw = Math.round(amount * UNITS);
    const q = quoteSwap(acct, dir, amountRaw);
    const sharesOut = q.out / UNITS;
    const raw: RawQuote = { q, dir, amountRaw };
    return { side, amountIn: amount, sharesOut, fee: q.fee / UNITS, avgPrice: sharesOut > 0 ? amount / sharesOut : 1, priceAfter: priceAfterBuy(acct, dir, amountRaw), raw };
  },

  quoteSell(market, side, shares) {
    const acct = market.raw as MarketAccount;
    try { return quoteSwap(acct, side === "yes" ? "yesToUsdc" : "noToUsdc", Math.floor(shares * UNITS)).out / UNITS; }
    catch { return null; }
  },

  async buy(market, quote, slippageBps, minSharesOut = 0) {
    await assertNetwork();
    const { q, dir, amountRaw } = quote.raw as RawQuote;
    // Rounded up: the program must hand over at least this many shares, so the fill cannot cost more per share than the caller allows.
    const floorRaw = Math.ceil(minSharesOut * UNITS - 1e-6);
    if (floorRaw > q.out) throw new Error("the quote is already under the minimum output: order not sent");
    return client().send.swap(new PublicKey(market.ref), dir, amountRaw, Math.max(minOutput(q, slippageBps), floorRaw));
  },

  async buyFrom(acct, market, quote, slippageBps, minSharesOut = 0, fee) {
    await assertNetwork();
    const { q, dir, amountRaw } = quote.raw as RawQuote;
    const floorRaw = Math.ceil(minSharesOut * UNITS - 1e-6);
    if (floorRaw > q.out) throw new Error("the quote is already under the minimum output: order not sent");
    const raw = market.raw as MarketAccount;
    const owner = new PublicKey(acct.address);
    const payer = new PublicKey(acct.payer);
    // The account's outcome-token accounts are opened outside the role (by the payer), so the role only ever calls pm-AMM.
    const setup = [raw.yesMint, raw.noMint].map((mint) => toPlain(createAssociatedTokenAccountIdempotentInstruction(payer, ata(mint, owner), owner, mint)));
    const swap = await swapIxFor(owner, new PublicKey(market.ref), raw, dir, amountRaw, Math.max(minOutput(q, slippageBps), floorRaw));
    return acct.run([toPlain(swap)], setup, fee && (fee.amount > 0 || (fee.pool?.amount ?? 0) > 0)
      ? { mint: SOLANA.usdcMint, amountRaw: Math.floor(fee.amount * UNITS + 1e-6), to: fee.to, ...(fee.pool && fee.pool.amount > 0 ? { pool: { amountRaw: Math.floor(fee.pool.amount * UNITS + 1e-6), to: fee.pool.to } } : {}) }
      : undefined);
  },

  agentScope: () => ({ programs: [SOLANA.programId], quoteMint: SOLANA.usdcMint }),

  async tokensOf(marketRefs) {
    const accts = await fetchMarkets(client(), marketRefs.map((r) => new PublicKey(r)));
    return [SOLANA.usdcMint, ...accts.flatMap((a) => (a ? [a.yesMint.toBase58(), a.noMint.toBase58()] : []))];
  },

  async balancesOf(address) {
    const { conn } = solWallet();
    const owner = new PublicKey(address);
    const quoteAcct = ata(new PublicKey(SOLANA.usdcMint), owner);
    const [lamports, quote] = await Promise.all([
      conn.getBalance(owner),
      conn.getTokenAccountBalance(quoteAcct).then((b) => Number(b.value.uiAmount ?? 0)).catch(() => 0),
    ]);
    return { native: lamports / LAMPORTS_PER_SOL, quote };
  },

  async createMarket({ name, durationSecs, initialPriceBps, deposit }) {
    await assertNetwork();
    const r = (await client().send.createMarket({ name, durationSecs, initialPriceBps, depositUsdc: deposit })) as { marketId: unknown; marketPda: unknown; signature?: string };
    return { ref: String(r.marketPda), marketId: String(r.marketId), tx: r.signature };
  },

  async addLiquidity(ref, amount) {
    await assertNetwork();
    return String(await client().send.depositLiquidity(new PublicKey(ref), amount));
  },

  // The pm-AMM devnet faucet: test mUSDC (and a little SOL) for a wallet, rate-limited by the faucet itself.
  async topUpTestFunds() {
    if (!NET.testMoney) throw new Error("there is no faucet on mainnet");
    await assertNetwork();
    const { conn, kp } = solWallet();
    const res = await fetch(FAUCET_URL, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ wallet: kp.publicKey.toBase58() }), signal: AbortSignal.timeout(15_000) });
    const body = (await res.json().catch(() => ({}))) as { signature?: string; error?: string };
    if (!res.ok || !body.signature) throw new Error(body.error ?? `faucet ${res.status}`);
    await conn.confirmTransaction(body.signature, "confirmed");
    return body.signature;
  },

  async fundVisitor(address, amount) {
    if (!NET.testMoney) throw new Error("the desk does not hand out real SOL");
    await assertNetwork();
    const { conn, kp } = solWallet();
    const dest = new PublicKey(address);
    // A second guard under the route's budget: a wallet that can already pay its fees and the Autopilot setup gets nothing.
    if ((await conn.getBalance(dest)) >= 0.02 * LAMPORTS_PER_SOL) throw new Error("wallet already has fee money");
    const ix = SystemProgram.transfer({ fromPubkey: kp.publicKey, toPubkey: dest, lamports: Math.round(amount * LAMPORTS_PER_SOL) });
    return sendAndConfirmTransaction(conn, new Transaction().add(ix), [kp], { commitment: "confirmed" });
  },

  async positions(owner, marketRefs) {
    if (!marketRefs.length) return [];
    const { conn } = solWallet();
    const who = new PublicKey(owner);
    const accts = await fetchMarkets(client(), marketRefs.map((r) => new PublicKey(r)));
    const atas = accts.flatMap((a) => (a ? [ata(a.yesMint, who), ata(a.noMint, who)] : []));
    const infos = atas.length ? await conn.getMultipleAccountsInfo(atas) : [];
    const shares = (i: number) => { const info = infos[i]; if (!info) return 0; try { return Number(unpackAccount(atas[i], info).amount) / UNITS; } catch { return 0; } };
    let k = 0;
    return marketRefs.map((ref, i) => { if (!accts[i]) return { ref, yes: 0, no: 0 }; const yes = shares(k), no = shares(k + 1); k += 2; return { ref, yes, no }; });
  },

  verifySignedMessage(address, message, signature) {
    let sig: Uint8Array;
    try { sig = Uint8Array.from(Buffer.from(signature, "base64")); if (sig.length !== 64) sig = bs58.decode(signature); }
    catch { return false; }
    if (sig.length !== 64) return false;
    try { return nacl.sign.detached.verify(new TextEncoder().encode(message), sig, new PublicKey(address).toBytes()); } catch { return false; }
  },

  async fundVisitorQuote(address, amount) {
    if (!NET.testMoney) throw new Error("the desk does not hand out real USDC");
    await assertNetwork();
    const { conn, kp } = solWallet();
    const mint = new PublicKey(SOLANA.usdcMint), dest = new PublicKey(address);
    const from = getAssociatedTokenAddressSync(mint, kp.publicKey), to = getAssociatedTokenAddressSync(mint, dest);
    const tx = new Transaction().add(
      createAssociatedTokenAccountIdempotentInstruction(kp.publicKey, to, dest, mint),
      createTransferInstruction(from, to, kp.publicKey, Math.round(amount * UNITS)),
    );
    return sendAndConfirmTransaction(conn, tx, [kp], { commitment: "confirmed" });
  },

  normalizeAddress: (address) => new PublicKey(String(address)).toBase58(),
  isTxId: (text) => /^[1-9A-HJ-NP-Za-km-z]{80,90}$/.test(text),

  async verifyTrade({ tx, wallet, marketRef, feeTo, poolTo }) {
    await assertNetwork(); // also throws when the RPC does not answer
    const { conn } = solWallet();
    let found: Awaited<ReturnType<typeof conn.getTransaction>> = null;
    // A trade reported the instant it confirmed may take a moment to show up on the RPC node we ask.
    for (let i = 0; i < 3 && !found; i++) {
      if (i) await new Promise((r) => setTimeout(r, 1200));
      found = await conn.getTransaction(tx, { commitment: "confirmed", maxSupportedTransactionVersion: 1 });
    }
    if (!found) return { ok: false, reason: "no confirmed devnet transaction has that signature" };
    if (!found.meta || found.meta.err) return { ok: false, reason: "that transaction failed on-chain" };
    const msg = found.transaction.message;
    const statics = msg.staticAccountKeys.map((k) => k.toBase58());
    const loaded = found.meta.loadedAddresses;
    const all = new Set([...statics, ...(loaded?.writable ?? []).map((k) => k.toBase58()), ...(loaded?.readonly ?? []).map((k) => k.toBase58())]);
    if (!statics.slice(0, msg.header.numRequiredSignatures).includes(wallet)) return { ok: false, reason: "that transaction was not signed by this wallet" };
    if (!all.has(SOLANA.programId) || !all.has(marketRef)) return { ok: false, reason: "that transaction is not a trade on this market" };
    // What the wallet's quote-token balance actually lost in it.
    const held = (rows: typeof found.meta.preTokenBalances) => (rows ?? []).filter((b) => b.owner === wallet && b.mint === SOLANA.usdcMint).reduce((a, b) => a + Number(b.uiTokenAmount.amount), 0);
    const spent = (held(found.meta.preTokenBalances) - held(found.meta.postTokenBalances)) / UNITS;
    // What the fee account received in it, when a fee account is named: Miokuri's fee, read from the chain.
    const feeHeld = (rows: typeof found.meta.preTokenBalances) => (rows ?? []).filter((b) => b.owner === feeTo && b.mint === SOLANA.usdcMint).reduce((a, b) => a + Number(b.uiTokenAmount.amount), 0);
    const fee = feeTo ? (feeHeld(found.meta.postTokenBalances) - feeHeld(found.meta.preTokenBalances)) / UNITS : 0;
    // The liquidity fund's part, read from the transfer instructions themselves: the fund is the desk, which as the
    // market's creator also receives part of pm-AMM's own swap fee, so its balance change would count that too.
    const pool = poolTo ? tokenTransfersTo(found, getAssociatedTokenAddressSync(new PublicKey(SOLANA.usdcMint), new PublicKey(poolTo), true).toBase58(), wallet) / UNITS : 0;
    // Which side it bought: the wallet's YES or NO share balance in this market that went up. Read from the chain,
    // never taken from the visitor's report.
    const [acct] = await this.readMarkets([marketRef]).catch(() => [null]);
    const raw = acct?.raw as MarketAccount | undefined;
    const gained = (mint: PublicKey | undefined) => {
      if (!mint) return 0;
      const m = mint.toBase58();
      const amt = (rows: typeof found.meta.preTokenBalances) => (rows ?? []).filter((b) => b.owner === wallet && b.mint === m).reduce((a, b) => a + Number(b.uiTokenAmount.amount), 0);
      return amt(found!.meta!.postTokenBalances) - amt(found!.meta!.preTokenBalances);
    };
    const yes = gained(raw?.yesMint), no = gained(raw?.noMint);
    const side = yes > 0 && yes >= no ? "yes" as const : no > 0 ? "no" as const : undefined;
    return { ok: true, ...(found.blockTime ? { at: found.blockTime * 1000 } : {}), quoteSpent: spent > 0 ? spent : undefined, ...(side ? { side } : {}), ...(fee > 0 ? { feePaid: Number(fee.toFixed(6)) } : {}), ...(pool > 0 ? { poolPaid: Number(pool.toFixed(6)) } : {}) };
  },

  async verifyPayment({ tx, payer, to }) {
    await assertNetwork();
    const { conn } = solWallet();
    let found: Awaited<ReturnType<typeof conn.getTransaction>> = null;
    for (let i = 0; i < 3 && !found; i++) {
      if (i) await new Promise((r) => setTimeout(r, 1200));
      found = await conn.getTransaction(tx, { commitment: "confirmed", maxSupportedTransactionVersion: 1 });
    }
    if (!found) return { ok: false, reason: "no confirmed devnet transaction has that signature", received: {} };
    if (!found.meta || found.meta.err) return { ok: false, reason: "that transaction failed on-chain", received: {} };
    const msg = found.transaction.message;
    if (!msg.staticAccountKeys.slice(0, msg.header.numRequiredSignatures).map((k) => k.toBase58()).includes(payer)) return { ok: false, reason: "that transaction was not signed by this wallet", received: {} };
    const held = (rows: typeof found.meta.preTokenBalances, owner: string) => (rows ?? []).filter((b) => b.owner === owner && b.mint === SOLANA.usdcMint).reduce((a, b) => a + Number(b.uiTokenAmount.amount), 0);
    const received = Object.fromEntries(to.map((o) => [o, Number(((held(found!.meta!.postTokenBalances, o) - held(found!.meta!.preTokenBalances, o)) / UNITS).toFixed(6))]));
    return { ok: true, received };
  },

  txUrl: SOLANA.explorerTx,
  accountUrl: SOLANA.explorerAccount,
  marketUrl: (m) => (SOLANA.referenceApp ? `${SOLANA.referenceApp}/market/${m.marketId}` : NET.account(m.ref)),
};

const TOKEN_PROGRAMS = new Set([TOKEN_PROGRAM_ID, TOKEN_2022_PROGRAM_ID].map((p) => p.toBase58()));
type FoundTx = { transaction: { message: { staticAccountKeys: PublicKey[]; compiledInstructions: { programIdIndex: number; accountKeyIndexes: number[]; data: Uint8Array }[] } };
  meta: { loadedAddresses?: { writable: PublicKey[]; readonly: PublicKey[] } | null } | null };

/**
 * Raw token units moved INTO `dest` by top-level SPL token transfers (Transfer or TransferChecked) that `authority`
 * signed. Read from the instructions, so other credits to the same account don't count: in particular pm-AMM's own
 * swap moves the creator's share of its fee from the same visitor to the same desk account, as an INNER transfer.
 */
export function tokenTransfersTo(found: FoundTx, dest: string, authority: string): number {
  const msg = found.transaction.message, loaded = found.meta?.loadedAddresses;
  const keys = [...msg.staticAccountKeys, ...(loaded?.writable ?? []), ...(loaded?.readonly ?? [])].map((k) => k.toBase58());
  const all = msg.compiledInstructions.map((ix) => ({ program: ix.programIdIndex, accounts: ix.accountKeyIndexes, data: Buffer.from(ix.data) }));
  let sum = 0;
  for (const ix of all) {
    if (!TOKEN_PROGRAMS.has(keys[ix.program] ?? "") || ix.data.length < 9) continue;
    // Transfer: [source, destination, authority]. TransferChecked: [source, mint, destination, authority].
    const kind = ix.data[0];
    const at = kind === 3 ? { to: 1, by: 2 } : kind === 12 ? { to: 2, by: 3 } : null;
    if (!at || keys[ix.accounts[at.to]] !== dest || keys[ix.accounts[at.by]] !== authority) continue;
    sum += Number(ix.data.readBigUInt64LE(1));
  }
  return sum;
}
