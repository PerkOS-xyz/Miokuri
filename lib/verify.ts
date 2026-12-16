/**
 * Checking a receipt without trusting Miokuri, in the visitor's own browser: hash the receipt's text, then read the
 * Memo transaction from a public Solana node and look for that hash in it. Nothing here asks Miokuri's server about
 * Solana. "Not there" and "couldn't read it" are different answers and are never mixed.
 */
export type ChainCheck =
  | { state: "match"; at: number | null }
  | { state: "mismatch" }
  /** The node didn't answer, or no longer keeps that transaction: says nothing about the receipt. */
  | { state: "unread" };

export async function sha256Hex(text: string): Promise<string> {
  const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

const MEMO = "MemoSq4gqABAXKb96qnH8TysNcWxMyWCqXgDLGmfcHr";
interface Ix { programId?: string; parsed?: unknown }
interface Tx { blockTime?: number | null; meta?: { err: unknown } | null; transaction?: { message?: { instructions?: Ix[] } } }

/** What a parsed transaction says about a root. Pure, so it can be tested. */
export function readMemo(tx: Tx | null | undefined, root: string): ChainCheck {
  const ixs = tx?.transaction?.message?.instructions;
  if (!tx || !ixs) return { state: "unread" };
  const found = !tx.meta?.err && /^[0-9a-f]{64}$/.test(root) && ixs.some((i) => i.programId === MEMO && typeof i.parsed === "string" && i.parsed.includes(root));
  return found ? { state: "match", at: tx.blockTime ? tx.blockTime * 1000 : null } : { state: "mismatch" };
}

export async function checkOnSolana(rpc: string, signature: string, root: string, fetcher: typeof fetch = fetch): Promise<ChainCheck> {
  for (let i = 0; i < 2; i++) {
    try {
      const res = await fetcher(rpc, {
        method: "POST", headers: { "content-type": "application/json" }, signal: AbortSignal.timeout(12_000),
        body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "getTransaction", params: [signature, { encoding: "jsonParsed", commitment: "confirmed", maxSupportedTransactionVersion: 1 }] }),
      });
      const j = (await res.json()) as { result?: Tx | null; error?: unknown };
      if (res.ok && !j.error && j.result) return readMemo(j.result, root);
    } catch { /* ask once more */ }
    if (i === 0) await new Promise((r) => setTimeout(r, 900));
  }
  return { state: "unread" };
}
