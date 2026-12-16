import { EN, type T } from "./i18n";

/**
 * A wallet or RPC error as one line a visitor can act on. A failed send's first line is often only
 * "Simulation failed." and the reason sits in the lines and logs after it; this finds it.
 */
export function txErrorText(e: unknown, t: T = EN): string {
  const raw = e instanceof Error ? e.message : String(e);
  const extra = e as { logs?: string[]; transactionLogs?: string[] } | null;
  const all = [raw, ...(extra?.logs ?? extra?.transactionLogs ?? [])].join("\n");
  if (/user rejected|rejected the request|declined/i.test(all)) return t("you declined it in your wallet: nothing was sent");
  if (/signing took too long/i.test(all)) return t("the wallet took over a minute to sign, so Solana let the transaction expire: nothing was sent or spent. Press it again and sign right away");
  if (/blockhash not found|block height exceeded|has expired/i.test(all)) return t("the transaction expired before it landed (Solana drops it about a minute after it's made): nothing was sent. Try again");
  if (/SlippageExceeded|slippage tolerance/i.test(all)) return t("the price moved while you were signing: nothing was sent. Try again at the new price");
  if (/insufficient (funds|lamports)|custom program error: 0x1\b/i.test(all)) return t("not enough balance for this trade and its network fee: nothing was sent");
  const first = raw.split("\n")[0].trim().replace(/\.$/, "");
  const reason = all.match(/Error Message: ([^\n]+?)\.?(\n|$)/)?.[1] ?? all.match(/custom program error: 0x[0-9a-f]+/i)?.[0] ?? all.match(/Message: ([^\n]+?)\.?(\n|$)/)?.[1];
  return reason && !first.includes(reason) ? `${first}: ${reason}` : first;
}

/** Only the RPC node's pre-check could not find the blockhash (a node a little behind): the chain may still take it. */
export const onlyBlockhashMissing = (e: unknown) => /blockhash not found/i.test(e instanceof Error ? e.message : String(e));
