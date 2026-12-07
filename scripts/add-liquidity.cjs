// Deepen a mirror market's pool from the agent wallet. DEVNET ONLY.  node scripts/add-liquidity.cjs <marketPda> <usdc>
const fs = require("fs"); const path = require("path");
const { Connection, Keypair, PublicKey } = require("@solana/web3.js");
const { AnchorProvider, Wallet } = require("@anchor-lang/core");
const { PmAmmClient } = require("@pm-amm/sdk");
(async () => {
  const conn = new Connection("https://api.devnet.solana.com", "confirmed");
  if ((await conn.getGenesisHash()) !== "EtWTRABZaYq6iMfeYKouRu166VU2xqa1wcaWoxPkrZBG") throw new Error("not devnet");
  const kp = Keypair.fromSecretKey(Uint8Array.from(JSON.parse(fs.readFileSync(path.join(__dirname, "..", ".keys", "agent-devnet.json"), "utf8"))));
  const client = PmAmmClient.fromProvider(new AnchorProvider(conn, new Wallet(kp), { commitment: "confirmed" }), new PublicKey("GV1FMGHRYBjQLaghE5fnGuYCuCcpdt3GD5xEX3TwN16y"), new PublicKey("3WQ8hCqTNwjrh8WzE2XyoZoUrd1miPcwWfMkmFPUMEWZ"));
  console.log("deposit tx", await client.send.depositLiquidity(new PublicKey(process.argv[2]), Number(process.argv[3])));
})().catch((e) => { console.error(e.message || e); process.exit(1); });
