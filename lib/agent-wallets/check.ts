import { Buffer } from "buffer";
import { PublicKey } from "@solana/web3.js";
import { TOKEN_2022_PROGRAM_ID, getAssociatedTokenAddressSync } from "@solana/spl-token";
import { EN, type T } from "../i18n";
import type { PlainIx } from "../ports";
import { readSwig, rolesFor, type Limits } from "./swig-read";

/**
 * The browser's own check of what the desk asks the visitor to sign for the autopilot (grant, fund, revoke, withdraw).
 * The server prepares those instructions; a compromised or buggy server must not be able to slip a transfer to
 * someone else into them. So before the wallet prompt, the page re-derives the visitor's autopilot wallet itself and
 * refuses anything that:
 *  - calls a program other than Swig, the token program or the token-account program;
 *  - writes to any account that is not the visitor's own wallet, their autopilot wallet, or a token account of one
 *    of those two;
 *  - moves tokens directly, except "Add money": exactly the amount asked, from the visitor to their autopilot wallet;
 *  - asks for anyone's signature but the visitor's;
 *  - when granting, does anything but create the visitor's own autopilot wallet with the visitor as its only root, or
 *    add the autopilot's key with exactly the permissions the visitor's limits give, each of them once and in order;
 *  - when revoking, does anything but remove roles that aren't the visitor's own;
 *  - when withdrawing, does anything but move tokens from the autopilot wallet to the visitor.
 * Every Swig instruction is read whole (./swig-read), not searched for a key.
 * Browser-safe: no Node APIs (Web Crypto for the hash).
 */
export const SWIG_PROGRAM = "swigypWHEksbC64pWKwah1WTeh9JXwx8H1rJHLdbQMB";
const TOKEN = "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA";
const TOKEN_2022 = TOKEN_2022_PROGRAM_ID.toBase58();
const ATA = "ATokenGPvbdGVxr1b2hvZbsiqW5xWH25efTNsLJA8knL";
const ID_SEED = "miokuri:autopilot:v1:";

/** Same derivation as the server (lib/agent-wallets/swig.ts), computed independently in the browser. */
export async function autopilotAddresses(owner: string, slot = 0): Promise<{ config: string; wallet: string }> {
  const id = new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(ID_SEED + owner + (slot ? `:${slot}` : ""))));
  const prog = new PublicKey(SWIG_PROGRAM);
  const [config] = PublicKey.findProgramAddressSync([Buffer.from("swig"), id], prog);
  const [wallet] = PublicKey.findProgramAddressSync([Buffer.from("swig-wallet-address"), config.toBuffer()], prog);
  return { config: config.toBase58(), wallet: wallet.toBase58() };
}

/** The permissions a visitor's daily limit gives, in token units: the numbers the server's adapter asks for (./swig.ts). */
export function grantLimits(a: { perDayUsdc: number; programs: string[]; mint: string; fee?: { to: string; perDay: number }; pool?: { to: string; perDay: number } }): Limits {
  const account = (who: string) => getAssociatedTokenAddressSync(new PublicKey(a.mint), new PublicKey(who), true).toBase58();
  const daily = (x: { to: string; perDay: number }) => ({ toAccount: account(x.to), perDayRaw: BigInt(Math.ceil(x.perDay * 1e6)) });
  return { mint: a.mint, programs: a.programs, perDayRaw: BigInt(Math.round(a.perDayUsdc * 1e6)), ...(a.fee ? { fee: daily(a.fee) } : {}), ...(a.pool ? { pool: daily(a.pool) } : {}) };
}

export interface GrantCheck {
  /** The autopilot's public key. */ agent: string;
  /** The permissions the visitor's own limits give. */ limits: Limits;
  /** How many of them this wallet already has or was just asked to sign: the next one allowed. */ held: number;
}

export function checkPrepared(ixs: PlainIx[], c: {
  action: "grant" | "fund" | "revoke" | "withdraw"; owner: string; config: string; wallet: string; quoteMint: string;
  /** What may be granted ("grant" only). */ grant?: GrantCheck; /** "Add money": the amount, in token units (6 decimals). */ fundRaw?: bigint;
}, t: T = EN): { added: number } {
  const no = (why: string): never => { throw new Error(t("refused to sign: {why}. Nothing was sent.", { why })); };
  const mine = new Set([c.owner, c.wallet]);
  const mints = new Set([c.quoteMint]);
  // Token accounts created here name their mint: only for the visitor or their autopilot wallet, paid by the visitor.
  for (const ix of ixs.filter((x) => x.programId === ATA)) {
    const [payer, , who, mint] = ix.keys.map((k) => k.pubkey);
    // 0 and 1 open an account; the program's other instruction moves what a nested account holds.
    if (!["", "AA==", "AQ=="].includes(ix.data)) no(t("it asks for something Miokuri never asks"));
    if (payer !== c.owner || !mine.has(who)) no(t("it opens a token account for someone else"));
    mints.add(mint);
  }
  const accountsOf = (who: string) => {
    const out = new Set<string>();
    for (const m of mints) for (const prog of [TOKEN, TOKEN_2022]) try { out.add(getAssociatedTokenAddressSync(new PublicKey(m), new PublicKey(who), true, new PublicKey(prog)).toBase58()); } catch { /* not a valid mint */ }
    return out;
  };
  const ownerAccounts = accountsOf(c.owner), walletAccounts = accountsOf(c.wallet);
  const writable = new Set([c.owner, c.wallet, c.config, ...ownerAccounts, ...walletAccounts]);
  const roles = c.grant ? rolesFor(c.grant.limits) : [];
  let funded = false, added = 0;
  for (const ix of ixs) {
    if (![SWIG_PROGRAM, TOKEN, TOKEN_2022, ATA].includes(ix.programId)) no(t("it calls an unexpected program ({program}…)", { program: ix.programId.slice(0, 8) }));
    if (ix.keys.some((k) => k.isSigner && k.pubkey !== c.owner)) no(t("it asks for something Miokuri never asks"));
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
      if (ix.keys[0]?.pubkey !== c.config) no(t("it acts on a different autopilot wallet"));
      const s = readSwig(data);
      if (c.action === "grant" && s.kind === "create") {
        if (s.root !== c.owner) no(t("it gives a role to a key that is neither yours nor the autopilot's"));
        const [config] = PublicKey.findProgramAddressSync([Buffer.from("swig"), s.id], new PublicKey(SWIG_PROGRAM));
        if (config.toBase58() !== c.config) no(t("it acts on a different autopilot wallet"));
      } else if (c.action === "grant" && s.kind === "add" && c.grant) {
        if (s.authority !== c.grant.agent) no(t("it gives a role to a key that is neither yours nor the autopilot's"));
        const want = roles[c.grant.held + added];
        if (!want || s.count !== want.count || !s.actions.equals(want.bytes)) no(t("the permission is not the limits you signed"));
        added++;
      } else if (c.action === "revoke" && s.kind === "remove") {
        if (s.role === 0) no(t("it removes your own control of the autopilot wallet"));
      } else if (c.action === "withdraw" && s.kind === "sign") {
        for (const x of s.inner) {
          const at = (i: number) => ix.keys[x.accounts[i]]?.pubkey ?? "";
          const transfer = [TOKEN, TOKEN_2022].includes(ix.keys[x.program]?.pubkey ?? "") && x.data.length === 9 && x.data[0] === 3 && x.accounts.length === 3;
          if (!transfer || !walletAccounts.has(at(0)) || !ownerAccounts.has(at(1)) || at(2) !== c.wallet) no(t("it does more than move your money back to you"));
        }
      } else no(t("it asks for something Miokuri never asks"));
    }
  }
  if (c.action === "fund" && !funded) no(t("it does not move the amount you asked"));
  return { added };
}
