/** Run: node --import ./tests/reg.mjs --experimental-strip-types --no-warnings scripts/multiuser-e2e.mts [wallets] */
// Multi-user check against PRODUCTION (devnet): N fresh wallets copy the same desk decision at the same time,
// each pays the 1% fee split in its own transaction, and each reports to /api/visit concurrently.
// Then the public state must show every trade once, and the liquidity fund must have grown by exactly the pool parts.
// Prints only public addresses and transaction ids.
import { Keypair, PublicKey, SystemProgram, Transaction, sendAndConfirmTransaction } from "@solana/web3.js";
import { createAssociatedTokenAccountIdempotentInstruction, createTransferInstruction, getAssociatedTokenAddressSync } from "@solana/spl-token";
import { createBurnerClient } from "../lib/burner/burner.ts";
import { fetchMarkets, minOutput, quoteSwap } from "../lib/solana/pm-amm-helpers.ts";
import { copyWithFeeIxs } from "../lib/copy-fee.ts";
import { feeConfig, feeParts, splitFee } from "../lib/fees.ts";
import { pmAmmVenue as v } from "../lib/venues/pmamm.ts";
import { solWallet, assertDevnetOnly } from "../lib/solana/wallet.ts";

const N = Number(process.argv[2] || 5), SITE = "https://www.miokuri.xyz";
await assertDevnetOnly();
const { conn, kp: desk } = solWallet();
const usdc = new PublicKey(v.agentScope!().quoteMint);
const fee = feeConfig();
const state = async () => (await (await fetch(`${SITE}/api/state?v=${Date.now()}`, { cache: "no-store" })).json());

const s0 = await state();
const r = s0.receipts.find((x: { outcome: string }) => x.outcome === "COPIED");
const MARKET = new PublicKey(r.signal.marketPda), side: "yes" | "no" = r.signal.side;
console.log(`copying ${r.id} (${side.toUpperCase()}) with ${N} wallets at once · before: visitorTrades ${s0.totals.visitorTrades}, copies ${s0.economics.copies}, fund received ${s0.economics.liquidityFund.received}`);

// Fund N wallets in one transaction from the desk (test money).
const users = Array.from({ length: N }, () => Keypair.generate());
// Four wallets per funding transaction: more would not fit in one.
for (let at = 0; at < users.length; at += 4) {
  const fundTx = new Transaction();
  for (const u of users.slice(at, at + 4)) fundTx.add(
    SystemProgram.transfer({ fromPubkey: desk.publicKey, toPubkey: u.publicKey, lamports: 20_000_000 }),
    createAssociatedTokenAccountIdempotentInstruction(desk.publicKey, getAssociatedTokenAddressSync(usdc, u.publicKey), u.publicKey, usdc),
    createTransferInstruction(getAssociatedTokenAddressSync(usdc, desk.publicKey), getAssociatedTokenAddressSync(usdc, u.publicKey), desk.publicKey, 3_000_000),
  );
  console.log("funded:", await sendAndConfirmTransaction(conn, fundTx, [desk], { commitment: "confirmed" }));
}

const stake = 2, split = splitFee(stake, fee.bps), parts = feeParts(split.fee, fee.poolShare);
// All at once: each builds, signs and sends its own copy, then reports it.
const results = await Promise.all(users.map(async (u, i) => {
  try {
    const client = createBurnerClient(conn, u);
    const [acct] = await fetchMarkets(client, [MARKET]);
    const dir = side === "yes" ? "usdcToYes" : "usdcToNo";
    const q = quoteSwap(acct!, dir, split.trade * 1e6);
    const ixs = await copyWithFeeIxs({ client, signer: u.publicKey, market: MARKET, acct: acct!, direction: dir, tradeRaw: Math.round(split.trade * 1e6), minOutput: minOutput(q, 300),
      feeRaw: Math.round(parts.treasury * 1e6), feeWallet: new PublicKey(fee.wallet), ...(parts.pool > 0 ? { poolRaw: Math.round(parts.pool * 1e6), poolWallet: new PublicKey(fee.poolWallet) } : {}) });
    const tx = await client.sendIxs(ixs);
    const res = await fetch(`${SITE}/api/visit`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ wallet: u.publicKey.toBase58(), tx, side, usdc: stake, marketPda: MARKET.toBase58(), copyOf: r.id }) });
    const body = await res.json().catch(() => ({}));
    return { i, wallet: u.publicKey.toBase58(), tx, recorded: res.ok && !body.error, error: body.error };
  } catch (e) { return { i, wallet: u.publicKey.toBase58(), tx: "", recorded: false, error: (e as Error).message.slice(0, 160) }; }
}));
for (const x of results) console.log(`  ${x.recorded ? "✓" : "✕"} wallet ${x.i + 1} ${x.wallet.slice(0, 6)}… ${x.tx ? `https://solscan.io/tx/${x.tx}?cluster=devnet` : ""} ${x.error ?? ""}`);

await new Promise((r) => setTimeout(r, 6000)); // past the 4 s CDN/memory cache
const s1 = await state();
const ok = results.filter((x) => x.recorded).length;
const d = { visitorTrades: s1.totals.visitorTrades - s0.totals.visitorTrades, copies: s1.economics.copies - s0.economics.copies,
  fund: Number((s1.economics.liquidityFund.received - s0.economics.liquidityFund.received).toFixed(6)), fees: Number((s1.economics.feesCollected - s0.economics.feesCollected).toFixed(6)) };
console.log("\nRESULT", JSON.stringify({ wallets: N, sentAndRecorded: ok, delta: d, expected: { trades: ok, fundPerCopy: parts.pool, feePerCopy: parts.treasury, fund: Number((ok * parts.pool).toFixed(6)) },
  noLostWrites: d.visitorTrades === ok && d.copies === ok, fundExact: Math.abs(d.fund - ok * parts.pool) < 1e-6 }));
