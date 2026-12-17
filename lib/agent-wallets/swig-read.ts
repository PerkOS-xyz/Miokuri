import { Buffer } from "buffer";
import { PublicKey } from "@solana/web3.js";

/**
 * Reads Swig's bytes in the visitor's page, without the Swig library: what an instruction really does and who controls
 * an autopilot wallet. Everything is matched whole: a byte that isn't expected means "not this", never "probably fine".
 * Layouts checked against @swig-wallet/classic in tests/check-prepared.test.mjs. Browser-safe.
 */
const CREATE = 0, ADD = 1, REMOVE = 2, SIGN = 11;
const ED25519 = 1;
const TOKEN = "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA";
const PROGRAM = 3, TOKEN_PER_WINDOW = 6, ALL = 7, TOKEN_PER_WINDOW_TO = 19;
/** About a day of slots at 400 ms. Swig windows are counted in slots, not hours. */
export const DAY_SLOTS = BigInt(216_000);

const key = (k: string) => new PublicKey(k).toBuffer();
const u64 = (n: bigint) => { const b = Buffer.alloc(8); b.writeBigUInt64LE(n); return b; };
/** Swig's list of permissions: each one a header (what, how long, where the next one starts) and its data. */
function actions(list: [kind: number, data: Buffer][]): Buffer {
  let end = 0;
  return Buffer.concat(list.flatMap(([kind, data]) => {
    const head = Buffer.alloc(8);
    end += 8 + data.length;
    head.writeUInt16LE(kind, 0); head.writeUInt16LE(data.length, 2); head.writeUInt32LE(end, 4);
    return [head, data];
  }));
}

export interface Limits {
  mint: string; programs: string[]; /** Token units a day. */ perDayRaw: bigint;
  /** Token accounts (not their owners) the fee and its pool part may go to. */
  fee?: { toAccount: string; perDayRaw: bigint }; pool?: { toAccount: string; perDayRaw: bigint };
}
/** The permissions the autopilot is ever given, in the order they are added: buy, fee, pool. The exact bytes. */
export function rolesFor(l: Limits): { count: number; bytes: Buffer }[] {
  const to = (x: { toAccount: string; perDayRaw: bigint }) => ({ count: 2, bytes: actions([[PROGRAM, key(TOKEN)], [TOKEN_PER_WINDOW_TO, Buffer.concat([key(l.mint), key(x.toAccount), u64(x.perDayRaw), u64(DAY_SLOTS), u64(BigInt(0)), u64(x.perDayRaw)])]]) });
  return [
    { count: l.programs.length + 1, bytes: actions([...l.programs.map((p): [number, Buffer] => [PROGRAM, key(p)]), [TOKEN_PER_WINDOW, Buffer.concat([key(l.mint), u64(DAY_SLOTS), u64(l.perDayRaw), u64(l.perDayRaw), u64(BigInt(0))])]]) },
    ...(l.fee ? [to(l.fee)] : []), ...(l.pool ? [to(l.pool)] : []),
  ];
}

export type SwigIx =
  | { kind: "create"; id: Buffer; root: string }
  | { kind: "add"; authority: string; count: number; actions: Buffer }
  | { kind: "remove"; role: number }
  | { kind: "sign"; inner: { program: number; accounts: number[]; data: Buffer }[] }
  | { kind: "other" };

/** One Swig instruction as the owner (role 0) would sign it. Anything else, or with bytes to spare, is "other". */
export function readSwig(d: Buffer): SwigIx {
  const other: SwigIx = { kind: "other" };
  if (d.length < 2) return other;
  const what = d.readUInt16LE(0);
  if (what === CREATE) {
    // type, key length, two bumps, the wallet's id, its root key, and that root's permission: everything.
    const all = actions([[ALL, Buffer.alloc(0)]]);
    if (d.length !== 72 + all.length || d.readUInt16LE(2) !== ED25519 || d.readUInt16LE(4) !== 32 || !d.subarray(72).equals(all)) return other;
    return { kind: "create", id: d.subarray(8, 40), root: new PublicKey(d.subarray(40, 72)).toBase58() };
  }
  if (what === ADD) {
    // lengths, type, how many permissions, the role acting, the new key, its permissions, and one byte: who signs.
    if (d.length < 49) return other;
    const n = d.readUInt16LE(4);
    if (d.readUInt16LE(2) !== 32 || d.readUInt16LE(6) !== ED25519 || d.readUInt32LE(12) !== 0 || d.length !== 48 + n + 1) return other;
    return { kind: "add", authority: new PublicKey(d.subarray(16, 48)).toBase58(), count: d[8], actions: d.subarray(48, 48 + n) };
  }
  if (what === REMOVE) {
    if (d.length !== 17 || d.readUInt32LE(8) !== 0) return other;
    return { kind: "remove", role: d.readUInt32LE(12) };
  }
  if (what === SIGN) {
    if (d.length < 9 || d.readUInt32LE(4) !== 0) return other;
    const end = 8 + d.readUInt16LE(2);
    if (d.length !== end + 1) return other;
    const inner: { program: number; accounts: number[]; data: Buffer }[] = [];
    let at = 9;
    for (let i = 0; i < d[8]; i++) {
      if (at + 2 > end) return other;
      const program = d[at], n = d[at + 1];
      if (at + 2 + n + 2 > end) return other;
      const accounts = [...d.subarray(at + 2, at + 2 + n)], len = d.readUInt16LE(at + 2 + n);
      at += 4 + n;
      if (at + len > end) return other;
      inner.push({ program, accounts, data: d.subarray(at, at + len) });
      at += len;
    }
    return at === end ? { kind: "sign", inner } : other;
  }
  return other;
}

/**
 * Who controls an autopilot wallet, from its account on Solana: the root's key (null if it isn't a plain wallet key)
 * and how many roles `agent` already has. Null when the bytes don't read as a Swig wallet.
 */
export function readSwigAccount(d: Uint8Array, agent?: string): { root: string | null; agentRoles: number } | null {
  const b = Buffer.from(d);
  if (b.length < 48 || b[0] !== 1) return null;
  const roles = b.readUInt16LE(34), body = b.subarray(48);
  let at = 0, root: string | null | undefined, agentRoles = 0;
  for (let i = 0; i < roles; i++) {
    if (at + 16 > body.length) return null;
    const type = body.readUInt16LE(at), len = body.readUInt16LE(at + 2), id = body.readUInt32LE(at + 8), next = body.readUInt32LE(at + 12);
    if (next < at + 16 + len || next > body.length) return null;
    const who = type === ED25519 && len === 32 ? new PublicKey(body.subarray(at + 16, at + 48)).toBase58() : null;
    if (id === 0) root = who;
    else if (agent && who === agent) agentRoles++;
    at = next;
  }
  return root === undefined ? null : { root, agentRoles };
}
