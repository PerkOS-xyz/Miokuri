import assert from "node:assert/strict";
import { Keypair, TransactionInstruction } from "@solana/web3.js";
import { createTransferCheckedInstruction, createTransferInstruction, getAssociatedTokenAddressSync } from "@solana/spl-token";
import bs58 from "bs58";
const { emptyFund, creditPool, reassignClosed, reinvestPlan, recordDeposit, owedTotal } = await import("../lib/liquidity.ts");
const { tokenTransfersTo } = await import("../lib/venues/pmamm.ts");
const { copyWithFeeIxs } = await import("../lib/copy-fee.ts");

let n = 0; const t = async (name, fn) => { await fn(); n++; console.log("ok", name); };

await t("each copy's pool part is owed to the market it was made on", () => {
  const f = emptyFund();
  creditPool(f, "M1", 0.01); creditPool(f, "M1", 0.02); creditPool(f, "M2", 0.5); creditPool(f, "M3", 0); creditPool(f, "M3", -1);
  assert.deepEqual(f.owed, { M1: 0.03, M2: 0.5 });
  assert.equal(f.received, 0.53);
  assert.equal(owedTotal(f), 0.53);
});

await t("what a closed market is owed moves to the newest live market", () => {
  const f = emptyFund();
  creditPool(f, "OLD", 2); creditPool(f, "A", 1); creditPool(f, "B", 0.5);
  reassignClosed(f, ["A", "B"]);
  assert.deepEqual(f.owed, { A: 1, B: 2.5 });
  const g = emptyFund(); creditPool(g, "OLD", 2);
  reassignClosed(g, []);
  assert.deepEqual(g.owed, { OLD: 2 }, "no live market: kept until there is one");
});

await t("deposits: live markets owed at least the minimum, largest first, capped by the wallet and per turn", () => {
  const f = emptyFund();
  for (const [m, x] of [["A", 3], ["B", 0.4], ["C", 1.2], ["D", 5], ["E", 2]]) creditPool(f, m, x);
  const live = new Set(["A", "B", "C", "D"]);
  assert.deepEqual(reinvestPlan(f, live, 100, 1), [{ marketPda: "D", usdc: 5 }, { marketPda: "A", usdc: 3 }, { marketPda: "C", usdc: 1.2 }]);
  assert.deepEqual(reinvestPlan(f, live, 6.5, 1), [{ marketPda: "D", usdc: 5 }, { marketPda: "A", usdc: 1.5 }], "never more than the wallet holds");
  assert.deepEqual(reinvestPlan(f, live, 0.5, 1), [], "under the minimum: nothing");
  assert.deepEqual(reinvestPlan(f, new Set(["B"]), 100, 1), [], "B is owed less than the minimum");
  assert.deepEqual(reinvestPlan(f, new Set(["B"]), 100, 0.1), [{ marketPda: "B", usdc: 0.4 }], "a lower minimum (devnet) deposits it");
});

await t("a deposit that landed is no longer owed, and is kept with its tx", () => {
  const f = emptyFund();
  creditPool(f, "A", 3);
  recordDeposit(f, "A", 1.2, "TX1", 1);
  assert.equal(f.owed.A, 1.8);
  recordDeposit(f, "A", 1.8, "TX2", 2);
  assert.equal(f.owed.A, undefined);
  assert.equal(f.deposited, 3);
  assert.deepEqual(f.deposits.map((x) => x.tx), ["TX1", "TX2"]);
});

// A confirmed transaction as getTransaction returns it, built from instructions.
function found(top, inner = []) {
  const keys = [];
  const idx = (k) => { const s = k.toBase58(); let i = keys.findIndex((x) => x.toBase58() === s); if (i < 0) { keys.push(k); i = keys.length - 1; } return i; };
  const compile = (ix) => ({ programIdIndex: idx(ix.programId), accountKeyIndexes: ix.keys.map((k) => idx(k.pubkey)), data: Uint8Array.from(ix.data) });
  const c = top.map(compile), ci = inner.map(compile);
  return {
    transaction: { message: { staticAccountKeys: keys, compiledInstructions: c } },
    meta: { loadedAddresses: { writable: [], readonly: [] }, innerInstructions: [{ index: 0, instructions: ci.map((x) => ({ programIdIndex: x.programIdIndex, accounts: x.accountKeyIndexes, data: bs58.encode(x.data) })) }] },
  };
}
const mint = Keypair.generate().publicKey, visitor = Keypair.generate().publicKey, desk = Keypair.generate().publicKey, other = Keypair.generate().publicKey;
const ata = (o) => getAssociatedTokenAddressSync(mint, o, true);

await t("the pool part is read from the top-level transfers the visitor signed, not from balance changes", () => {
  const tx = found(
    [createTransferInstruction(ata(visitor), ata(desk), visitor, 7_000n), createTransferInstruction(ata(visitor), ata(other), visitor, 9_000n),
      createTransferCheckedInstruction(ata(visitor), mint, ata(desk), visitor, 3_000n, 6), createTransferInstruction(ata(other), ata(desk), other, 50_000n)],
    // pm-AMM's swap pays the market creator (the desk) its share of the swap fee from the same visitor, as an inner transfer.
    [createTransferInstruction(ata(visitor), ata(desk), visitor, 19_800n)],
  );
  // 7,000 (Transfer) + 3,000 (TransferChecked); not the 50,000 another key sent, nor the creator's 19,800 inside the swap.
  assert.equal(tokenTransfersTo(tx, ata(desk).toBase58(), visitor.toBase58()), 10_000);
  assert.equal(tokenTransfersTo(tx, ata(other).toBase58(), visitor.toBase58()), 9_000);
  assert.equal(tokenTransfersTo(found([new TransactionInstruction({ programId: Keypair.generate().publicKey, keys: [], data: Buffer.alloc(9, 3) })]), ata(desk).toBase58(), visitor.toBase58()), 0, "not the token program");
});

await t("a manual copy pays the treasury and the liquidity fund in the same transaction", async () => {
  const market = Keypair.generate().publicKey, treasury = Keypair.generate().publicKey;
  const acct = { collateralMint: mint, yesMint: Keypair.generate().publicKey, noMint: Keypair.generate().publicKey, authority: desk };
  const client = { ix: { swap: async () => new TransactionInstruction({ programId: Keypair.generate().publicKey, keys: [], data: Buffer.from([1]) }) } };
  const ixs = await copyWithFeeIxs({ client, signer: visitor, market, acct, direction: "usdcToYes", tradeRaw: 1_980_000, minOutput: 1, feeRaw: 10_000, feeWallet: treasury, poolRaw: 10_000, poolWallet: desk });
  const tx = found(ixs);
  assert.equal(tokenTransfersTo(tx, ata(treasury).toBase58(), visitor.toBase58()), 10_000);
  assert.equal(tokenTransfersTo(tx, ata(desk).toBase58(), visitor.toBase58()), 10_000);
  const without = found(await copyWithFeeIxs({ client, signer: visitor, market, acct, direction: "usdcToYes", tradeRaw: 1_980_000, minOutput: 1, feeRaw: 20_000, feeWallet: treasury }));
  assert.equal(tokenTransfersTo(without, ata(desk).toBase58(), visitor.toBase58()), 0, "no pool part: nothing to the fund");
  assert.equal(tokenTransfersTo(without, ata(treasury).toBase58(), visitor.toBase58()), 20_000);
});

console.log(`${n} liquidity fund checks passed`);
