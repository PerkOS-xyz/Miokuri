/**
 * The marketplace through the app's own HTTP API (a local dev server), from a second wallet: a free follow of a paid
 * strategy is refused, an unpaid practice of it is refused, a paid follow is recorded only after the payment is on
 * devnet, and then the rules and the practice open up. Run against a dev server with a published paid strategy:
 *   node --import ./tests/reg.mjs --experimental-strip-types --no-warnings scripts/market-api-e2e.mts http://localhost:3210 s1
 * CHAIN only. Prints only public addresses and transaction ids.
 */
import nacl from "tweetnacl";
import { Keypair, PublicKey, SystemProgram, Transaction, sendAndConfirmTransaction } from "@solana/web3.js";
import { createAssociatedTokenAccountIdempotentInstruction, createTransferInstruction, getAssociatedTokenAddressSync } from "@solana/spl-token";
import { subscribeIxs } from "../lib/social-pay.ts";
import { socialMessage } from "../lib/social.ts";
import { memberMessage } from "../lib/member.ts";
import { feeConfig } from "../lib/fees.ts";
import { pmAmmVenue as v } from "../lib/venues/pmamm.ts";
import { solWallet, assertDevnetOnly } from "../lib/solana/wallet.ts";

const BASE = process.argv[2] || "http://localhost:3210", ID = process.argv[3] || "s1";
// It pays a real (test-money) subscription: only against a local desk unless E2E_REMOTE=1 is set on purpose.
if (!/^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(BASE) && process.env.E2E_REMOTE !== "1") throw new Error("market-api-e2e runs against a local desk only (set E2E_REMOTE=1 to override)");
await assertDevnetOnly();
const { conn, kp: desk } = solWallet();
const fan = Keypair.generate(), addr = fan.publicKey.toBase58();
const sign = (m: string) => Buffer.from(nacl.sign.detached(new TextEncoder().encode(m), fan.secretKey)).toString("base64");
const post = async (path: string, body: unknown) => { const r = await fetch(BASE + path, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) }); return { ok: r.ok, j: await r.json().catch(() => ({})) }; };
const signedAct = (action: string, payload: Record<string, unknown>) => { const ts = Date.now(); return post("/api/social", { wallet: addr, ts, action, payload, signature: sign(socialMessage(addr, ts, action, payload)) }); };
const practice = (template: string) => { const ts = Date.now(); const payload = { favorites: [], strategy: null, practice: { template, stakeUsdc: 5 } }; return post("/api/me", { wallet: addr, ts, payload, signature: sign(memberMessage(addr, ts, payload)) }); };

const card = (await (await fetch(`${BASE}/api/state`)).json()).market.strategies.find((c: { id: string }) => c.id === ID);
if (!card || !card.priceUsdc) throw new Error(`no published paid strategy ${ID}`);
console.log(`fan: ${addr} · strategy ${ID} "${card.name}" $${card.priceUsdc} by ${card.owner}`);

const freeFollow = await signedAct("follow", { id: ID });
console.log("  free follow of a paid strategy:", freeFollow.ok ? "accepted (BAD)" : `refused (${freeFollow.j.error})`);
const unpaid = await practice(`strategy:${ID}`);
console.log("  practice before paying:", unpaid.ok ? "accepted (BAD)" : `refused (${unpaid.j.error})`);

const usdc = new PublicKey(v.agentScope!().quoteMint);
await sendAndConfirmTransaction(conn, new Transaction().add(
  SystemProgram.transfer({ fromPubkey: desk.publicKey, toPubkey: fan.publicKey, lamports: 20_000_000 }),
  createAssociatedTokenAccountIdempotentInstruction(desk.publicKey, getAssociatedTokenAddressSync(usdc, fan.publicKey), fan.publicKey, usdc),
  createTransferInstruction(getAssociatedTokenAddressSync(usdc, desk.publicKey), getAssociatedTokenAddressSync(usdc, fan.publicKey), desk.publicKey, 12_000_000),
), [desk], { commitment: "confirmed" });
const tx = await sendAndConfirmTransaction(conn, new Transaction().add(...subscribeIxs({ payer: fan.publicKey, creator: new PublicKey(card.owner), treasury: new PublicKey(feeConfig().wallet), mint: usdc, priceUsdc: card.priceUsdc })), [fan], { commitment: "confirmed" });
console.log(`  paid $${card.priceUsdc}: https://solscan.io/tx/${tx}?cluster=devnet`);
const sub = await post("/api/social", { wallet: addr, action: "subscribe", payload: { id: ID }, tx });
console.log("  subscribe:", sub.ok ? `recorded until ${new Date(sub.j.paidUntil).toISOString()}` : `refused (${sub.j.error})`);
const replay = await post("/api/social", { wallet: addr, action: "subscribe", payload: { id: ID }, tx });
console.log("  same payment again:", replay.ok ? "accepted (BAD)" : `refused (${replay.j.error})`);
const paidPractice = await practice(`strategy:${ID}`);
console.log("  practice after paying:", paidPractice.ok ? "accepted" : `refused (${paidPractice.j.error})`);
const me = await (await fetch(`${BASE}/api/me?wallet=${addr}`)).json();
const f = me.social.following.find((x: { id: string }) => x.id === ID);
console.log("\nRESULT", JSON.stringify({ freeFollowRefused: !freeFollow.ok, unpaidPracticeRefused: !unpaid.ok, subscribed: sub.ok, replayRefused: !replay.ok, practiceAfterPaying: paidPractice.ok, rulesVisibleToSubscriber: !!f?.rules, active: f?.active, practicing: me.practice?.name }));
