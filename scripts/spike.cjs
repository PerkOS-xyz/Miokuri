// Devnet spike: agent wallet -> faucet -> market -> swap -> memo. DEVNET ONLY.
const fs = require("fs");
const path = require("path");
const { Connection, Keypair, PublicKey, LAMPORTS_PER_SOL, Transaction, TransactionInstruction, sendAndConfirmTransaction } = require("@solana/web3.js");
const { AnchorProvider, Wallet } = require("@anchor-lang/core");
const { getAssociatedTokenAddressSync } = require("@solana/spl-token");
const { PmAmmClient } = require("@pm-amm/sdk");
const { i80f48ToNumber, priceFromReserves, estimateSwapOutput } = require("@pm-amm/sdk/math");

const RPC = "https://api.devnet.solana.com";
const APP = "https://pm-amm-devnet.vercel.app";
const PROGRAM_ID = new PublicKey("GV1FMGHRYBjQLaghE5fnGuYCuCcpdt3GD5xEX3TwN16y");
const USDC_MINT = new PublicKey("3WQ8hCqTNwjrh8WzE2XyoZoUrd1miPcwWfMkmFPUMEWZ");
const MEMO = new PublicKey("MemoSq4gqABAXKb96qnH8TysNcWxMyWCqXgDLGmfcHr");
const WALLET_FILE = path.join(__dirname, "..", ".keys", "agent-devnet.json");

function loadWallet() {
  if (fs.existsSync(WALLET_FILE)) return Keypair.fromSecretKey(Uint8Array.from(JSON.parse(fs.readFileSync(WALLET_FILE, "utf8"))));
  const kp = Keypair.generate();
  fs.writeFileSync(WALLET_FILE, JSON.stringify(Array.from(kp.secretKey)), { mode: 0o600 });
  console.log("created devnet-only keypair");
  return kp;
}
async function usdc(conn, owner) {
  try { return Number((await conn.getTokenAccountBalance(getAssociatedTokenAddressSync(USDC_MINT, owner))).value.uiAmount); } catch { return 0; }
}
function state(m) {
  const now = Math.floor(Date.now() / 1000);
  const endTs = m.endTs.toNumber();
  const lZero = i80f48ToNumber(m.lZero);
  const lEff = lZero * Math.sqrt(Math.max(endTs - now, 1));
  const lLast = lZero * Math.sqrt(Math.max(endTs - m.lastAccrualTs.toNumber(), 1));
  const x = i80f48ToNumber(m.reserveYes) * (lEff / lLast);
  const y = i80f48ToNumber(m.reserveNo) * (lEff / lLast);
  return { x, y, lEff, price: priceFromReserves(x, y, lEff) };
}
(async () => {
  const conn = new Connection(RPC, "confirmed");
  const genesis = await conn.getGenesisHash();
  if (genesis !== "EtWTRABZaYq6iMfeYKouRu166VU2xqa1wcaWoxPkrZBG") throw new Error("not devnet: " + genesis);
  const kp = loadWallet();
  console.log("wallet", kp.publicKey.toBase58());
  if ((await usdc(conn, kp.publicKey)) < 50) {
    const res = await fetch(`${APP}/api/faucet`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ wallet: kp.publicKey.toBase58() }) });
    const body = await res.json();
    console.log("faucet", res.status, JSON.stringify(body).slice(0, 300));
    if (res.ok && body.signature) await conn.confirmTransaction(body.signature, "confirmed");
  }
  let sol = await conn.getBalance(kp.publicKey);
  if (sol < 0.05 * LAMPORTS_PER_SOL) {
    try { const sig = await conn.requestAirdrop(kp.publicKey, LAMPORTS_PER_SOL); await conn.confirmTransaction(sig, "confirmed"); } catch (e) { console.log("airdrop refused:", e.message.split("\n")[0]); }
    sol = await conn.getBalance(kp.publicKey);
  }
  console.log("balance", (sol / LAMPORTS_PER_SOL).toFixed(3), "SOL ·", await usdc(conn, kp.publicKey), "mUSDC");
  if (process.argv[2] !== "trade") return;
  const provider = new AnchorProvider(conn, new Wallet(kp), { commitment: "confirmed" });
  const client = PmAmmClient.fromProvider(provider, PROGRAM_ID, USDC_MINT);
  const { marketId, marketPda } = await client.send.createMarket({ name: "Spike resolve test " + new Date().toISOString().slice(11, 16), durationSecs: 1800, initialPriceBps: 6200, depositUsdc: 20 });
  const market = new PublicKey(marketPda);
  console.log("market", marketId, marketPda);
  let m = await client.fetchMarket(market);
  const s = state(m);
  console.log("YES", (s.price * 100).toFixed(2) + "%");
  const amountIn = 2_000_000;
  const { output } = estimateSwapOutput(s.x, s.y, s.lEff, amountIn * 0.98, "no");
  const sig = await client.send.swap(market, "usdcToNo", amountIn, Math.floor(output * 0.99));
  console.log("swap", sig, "est out", output);
  const memoIx = new TransactionInstruction({ programId: MEMO, keys: [{ pubkey: kp.publicKey, isSigner: true, isWritable: false }], data: Buffer.from("spike:receipt:0000", "utf8") });
  const msig = await sendAndConfirmTransaction(conn, new Transaction().add(memoIx), [kp]);
  console.log("memo", msig);
  m = await client.fetchMarket(market);
  console.log("YES after", (state(m).price * 100).toFixed(2) + "%");
})().catch((e) => { console.error(e); process.exit(1); });
