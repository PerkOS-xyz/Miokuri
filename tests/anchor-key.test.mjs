import assert from "node:assert/strict";
import { test } from "node:test";
import bs58 from "bs58";
import { Keypair } from "@solana/web3.js";
const { parseSecretKey } = await import("../lib/anchors/solana-memo.ts");

test("the anchor key is read as a JSON array or as base58", () => {
  const kp = Keypair.generate();
  assert.equal(parseSecretKey(JSON.stringify([...kp.secretKey])).publicKey.toBase58(), kp.publicKey.toBase58());
  assert.equal(parseSecretKey(` ${bs58.encode(kp.secretKey)}\n`).publicKey.toBase58(), kp.publicKey.toBase58());
});
test("a bad key fails without repeating it", () => {
  assert.throws(() => parseSecretKey("not-a-key-123"), (e) => /ANCHOR_SECRET_KEY/.test(e.message) && !e.message.includes("not-a-key-123"));
});
