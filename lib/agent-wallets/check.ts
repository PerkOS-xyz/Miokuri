import { Buffer } from "buffer";
import { PublicKey } from "@solana/web3.js";
import { TOKEN_2022_PROGRAM_ID, getAssociatedTokenAddressSync } from "@solana/spl-token";
import { EN, type T } from "../i18n";
import type { PlainIx } from "../ports";

/**
 * The browser's own check of what the desk asks the visitor to sign for the autopilot (grant, fund, revoke, withdraw).
 * The server prepares those instructions; a compromised or buggy server must not be able to slip a transfer to
 * someone else into them. So before the wallet prompt, the page re-derives the visitor's autopilot wallet itself and
 * refuses anything that:
 *  - calls a program other than Swig, the token program, the token-account program or the compute budget;
 *  - writes to any account that is not the visitor's own wallet, their autopilot wallet, or a token account of one
 *    of those two;
 *  - moves tokens directly, except "Add money": exactly the amount asked, from the visitor to their autopilot wallet;
 *  - when granting, creates the autopilot wallet with a root other than the visitor, or adds a role for a key other
 *    than the autopilot's.
 * Browser-safe: no Node APIs (Web Crypto for the hash).
 */
export const SWIG_PROGRAM = "swigypWHEksbC64pWKwah1WTeh9JXwx8H1rJHLdbQMB";
const TOKEN = "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA";
const TOKEN_2022 = TOKEN_2022_PROGRAM_ID.toBase58();
const ATA = "ATokenGPvbdGVxr1b2hvZbsiqW5xWH25efTNsLJA8knL";
const COMPUTE = "ComputeBudget111111111111111111111111111111";
const ID_SEED = "miokuri:autopilot:v1:";

/** Same derivation as the server (lib/agent-wallets/swig.ts), computed independently in the browser. */
export async function autopilotAddresses(owner: string, slot = 0): Promise<{ config: string; wallet: string }> {
  const id = new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(ID_SEED + owner + (slot ? `:${slot}` : ""))));
  const prog = new PublicKey(SWIG_PROGRAM);
  const [config] = PublicKey.findProgramAddressSync([Buffer.from("swig"), id], prog);
  const [wallet] = PublicKey.findProgramAddressSync([Buffer.from("swig-wallet-address"), config.toBuffer()], prog);
  return { config: config.toBase58(), wallet: wallet.toBase58() };
}

const has = (data: Buffer, key: string) => data.includes(new PublicKey(key).toBuffer());

export function checkPrepared(ixs: PlainIx[], c: {
  action: "grant" | "fund" | "revoke" | "withdraw"; owner: string; config: string; wallet: string; quoteMint: string;
  /** The autopilot's public key (grant only). */ agent?: string; /** "Add money": the amount, in token units (6 decimals). */ fundRaw?: bigint;
}, t: T = EN): void {
  const no = (why: string): never => { throw new Error(t("refused to sign: {why}. Nothing was sent.", { why })); };
  const mine = new Set([c.owner, c.wallet]);
  const mints = new Set([c.quoteMint]);
  // Token accounts created here name their mint: only for the visitor or their autopilot wallet, paid by the visitor.
  for (const ix of ixs.filter((x) => x.programId === ATA)) {
    const [payer, , who, mint] = ix.keys.map((k) => k.pubkey);
    if (payer !== c.owner || !mine.has(who)) no(t("it opens a token account for someone else"));
    mints.add(mint);
  }
  const writable = new Set([c.owner, c.wallet, c.config]);
  for (const m of mints) for (const w of mine) for (const prog of [TOKEN, TOKEN_2022]) {
    try { writable.add(getAssociatedTokenAddressSync(new PublicKey(m), new PublicKey(w), true, new PublicKey(prog)).toBase58()); } catch { /* not a valid mint */ }
  }
  let funded = false;
  for (const ix of ixs) {
    if (![SWIG_PROGRAM, TOKEN, TOKEN_2022, ATA, COMPUTE].includes(ix.programId)) no(t("it calls an unexpected program ({program}…)", { program: ix.programId.slice(0, 8) }));
    if (ix.programId === COMPUTE) continue;
    if (ix.keys.some((k) => k.isWritable && !writable.has(k.pubkey))) no(t("it writes to an account that is not yours or your autopilot wallet's"));
    const data = Buffer.from(ix.data, "base64");
    if (ix.programId === TOKEN || ix.programId === TOKEN_2022) {
      // Only "Add money": one plain transfer (3) or checked transfer (12) of exactly the amount, from you, to your autopilot wallet.
      if (c.action !== "fund" || c.fundRaw == null || funded) no(t("it moves tokens"));
      const kind = data[0];
      const [from, , to] = kind === 12 ? [ix.keys[0].pubkey, ix.keys[1].pubkey, ix.keys[2].pubkey] : [ix.keys[0].pubkey, "", ix.keys[1].pubkey];
      const authority = kind === 12 ? ix.keys[3]?.pubkey : ix.keys[2]?.pubkey;
      const amount = data.length >= 9 ? data.readBigUInt64LE(1) : BigInt(-1);
      const toWallet = getAssociatedTokenAddressSync(new PublicKey(c.quoteMint), new PublicKey(c.wallet), true).toBase58();
      const fromMe = getAssociatedTokenAddressSync(new PublicKey(c.quoteMint), new PublicKey(c.owner), true).toBase58();
      if (!(kind === 3 || kind === 12) || from !== fromMe || to !== toWallet || authority !== c.owner || amount !== c.fundRaw) no(t("the transfer is not exactly the amount you asked, to your autopilot wallet"));
      funded = true;
    }
    if (ix.programId === SWIG_PROGRAM) {
      if (!ix.keys.some((k) => k.pubkey === c.config)) no(t("it acts on a different autopilot wallet"));
      if (c.action === "grant" && !(has(data, c.owner) || (c.agent && has(data, c.agent)))) no(t("it gives a role to a key that is neither yours nor the autopilot's"));
    }
  }
  if (c.action === "fund" && !funded) no(t("it does not move the amount you asked"));
}
