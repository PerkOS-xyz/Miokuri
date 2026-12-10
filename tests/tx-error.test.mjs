import assert from "node:assert/strict";
import { test } from "node:test";
const { txErrorText, onlyBlockhashMissing } = await import("../lib/tx-error.ts");

test("a failed simulation says why, not just 'Simulation failed'", () => {
  const e = Object.assign(new Error("Simulation failed. \nMessage: Transaction simulation failed: Blockhash not found. \nLogs: \n[]."), { logs: [] });
  assert.match(txErrorText(e), /expired before it landed.*nothing was sent/);
  assert.equal(onlyBlockhashMissing(e), true);
});

test("pm-AMM slippage reads as a price move", () => {
  const e = Object.assign(new Error("Simulation failed. \nMessage: Transaction simulation failed: Error processing Instruction 6: custom program error: 0x1777."),
    { logs: ["Program log: AnchorError occurred. Error Code: SlippageExceeded. Error Number: 6007. Error Message: Slippage tolerance exceeded."] });
  assert.match(txErrorText(e), /price moved/);
  assert.equal(onlyBlockhashMissing(e), false);
});

test("an unknown program error keeps its reason", () => {
  const e = new Error("Simulation failed. \nMessage: Transaction simulation failed: Error processing Instruction 3: custom program error: 0x1771.");
  assert.equal(txErrorText(e), "Simulation failed: custom program error: 0x1771");
});

test("declining in the wallet and a plain error", () => {
  assert.match(txErrorText(new Error("User rejected the request.")), /declined/);
  assert.equal(txErrorText(new Error("market not loaded yet")), "market not loaded yet");
});

test("a wallet that signs after the blockhash expired says so, and that nothing was spent", async () => {
  assert.match(txErrorText(new Error("signing took too long: the transaction expired before it was sent")), /took over a minute to sign.*nothing was sent or spent/);
  const { sendInstructionsWith } = await import("../lib/burner/burner.ts").catch(() => ({}));
  if (!sendInstructionsWith) return;
  let sent = false;
  const conn = { rpcEndpoint: "https://api.devnet.solana.com", getGenesisHash: async () => "EtWTRABZaYq6iMfeYKouRu166VU2xqa1wcaWoxPkrZBG",
    getLatestBlockhash: async () => ({ blockhash: "11111111111111111111111111111111", lastValidBlockHeight: 100 }),
    getBlockHeight: async () => 151, sendRawTransaction: async () => { sent = true; return "sig"; } };
  const { PublicKey, SystemProgram } = await import("@solana/web3.js");
  const payer = new PublicKey("11111111111111111111111111111112");
  const ix = SystemProgram.transfer({ fromPubkey: payer, toPubkey: payer, lamports: 1 });
  await assert.rejects(sendInstructionsWith(conn, payer, [ix], async (tx) => tx), /signing took too long/);
  assert.equal(sent, false, "an expired transaction is never sent");
});
