import assert from "node:assert/strict";
import { test } from "node:test";
const { txErrorText, onlyBlockhashMissing } = await import("../lib/tx-error.ts");

test("a failed simulation says why, not just 'Simulation failed'", () => {
  const e = Object.assign(new Error("Simulation failed. \nMessage: Transaction simulation failed: Blockhash not found. \nLogs: \n[]."), { logs: [] });
  assert.match(txErrorText(e), /network moved on/);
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
