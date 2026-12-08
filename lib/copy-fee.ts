import { ComputeBudgetProgram, PublicKey, type TransactionInstruction } from "@solana/web3.js";
import { PROTOCOL_DAO, type MarketAccount } from "@pm-amm/sdk";
import { createAssociatedTokenAccountIdempotentInstruction, createTransferInstruction, getAssociatedTokenAddressSync } from "@solana/spl-token";

type SwapBuilder = { ix: { swap(p: { signer: PublicKey; market: PublicKey; direction: "usdcToYes" | "usdcToNo"; amountIn: number; minOutput: number; creatorAuthority: PublicKey; collateralMint: PublicKey }): Promise<TransactionInstruction> } };

/**
 * The visitor's copy of a desk decision, signed once in their own wallet: open the token accounts the swap needs,
 * swap `tradeRaw`, then pay Miokuri's fee in up to two parts: `feeRaw` to the treasury and `poolRaw` to the
 * liquidity fund, all in ONE transaction. If any part fails, none of it happens. Same accounts the SDK's own
 * send.swap prepares, plus the fee at the end.
 */
export async function copyWithFeeIxs(a: {
  client: SwapBuilder; signer: PublicKey; market: PublicKey; acct: MarketAccount; direction: "usdcToYes" | "usdcToNo";
  tradeRaw: number; minOutput: number; feeRaw: number; feeWallet: PublicKey; poolRaw?: number; poolWallet?: PublicKey;
}): Promise<TransactionInstruction[]> {
  const { signer, acct } = a, coll = acct.collateralMint;
  const ata = (mint: PublicKey, owner: PublicKey) => getAssociatedTokenAddressSync(mint, owner, true);
  const open = (mint: PublicKey, owner: PublicKey) => createAssociatedTokenAccountIdempotentInstruction(signer, ata(mint, owner), owner, mint);
  const swap = await a.client.ix.swap({ signer, market: a.market, direction: a.direction, amountIn: a.tradeRaw, minOutput: a.minOutput, creatorAuthority: acct.authority, collateralMint: coll });
  return [
    ComputeBudgetProgram.setComputeUnitLimit({ units: 1_000_000 }),
    open(acct.yesMint, signer), open(acct.noMint, signer), open(coll, PROTOCOL_DAO), ...(acct.authority.equals(signer) ? [] : [open(coll, acct.authority)]),
    swap,
    ...(a.feeRaw > 0 ? [open(coll, a.feeWallet), createTransferInstruction(ata(coll, signer), ata(coll, a.feeWallet), signer, BigInt(a.feeRaw))] : []),
    ...(a.poolRaw && a.poolRaw > 0 && a.poolWallet ? [open(coll, a.poolWallet), createTransferInstruction(ata(coll, signer), ata(coll, a.poolWallet), signer, BigInt(a.poolRaw))] : []),
  ];
}
