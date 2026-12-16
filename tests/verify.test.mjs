import assert from "node:assert/strict";
import { test } from "node:test";
const { checkOnSolana, readMemo, sha256Hex } = await import("../lib/verify.ts");
const { sha256 } = await import("../lib/receipt.ts");

const root = "a".repeat(64), memo = "MemoSq4gqABAXKb96qnH8TysNcWxMyWCqXgDLGmfcHr";
const tx = (parsed, programId = memo, err = null) => ({ blockTime: 1_800_000_000, meta: { err }, transaction: { message: { instructions: [{ programId, parsed }] } } });

test("the browser's hash is the desk's hash", async () => assert.equal(await sha256Hex("見送り {\"a\":1}"), sha256("見送り {\"a\":1}")));
test("a memo with the root matches; another root, another program or a failed transaction doesn't", () => {
  assert.deepEqual(readMemo(tx(`miokuri r1-2 ${root}`), root), { state: "match", at: 1_800_000_000_000 });
  assert.equal(readMemo(tx(`miokuri r1-2 ${"b".repeat(64)}`), root).state, "mismatch");
  assert.equal(readMemo(tx(root, "Other111"), root).state, "mismatch");
  assert.equal(readMemo(tx(root, memo, { InstructionError: [] }), root).state, "mismatch");
  assert.equal(readMemo(tx("anything"), "").state, "mismatch");
});
test("no answer is 'couldn't read it', never 'not there'", async () => {
  const reply = (body, ok = true) => async () => ({ ok, json: async () => body });
  assert.equal((await checkOnSolana("x", "s", root, reply({ result: null }))).state, "unread");
  assert.equal((await checkOnSolana("x", "s", root, reply({ error: { code: 429 } }, false))).state, "unread");
  assert.equal((await checkOnSolana("x", "s", root, async () => { throw new Error("offline"); })).state, "unread");
  assert.equal((await checkOnSolana("x", "s", root, reply({ result: tx(root) }))).state, "match");
});
