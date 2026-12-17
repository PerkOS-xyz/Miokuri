import { archiveDropped } from "./archive";
import { msg } from "./i18n";
import { NET } from "./network";
import { randomUUID, timingSafeEqual } from "node:crypto";
import type { DeskData, DeskEvent, LedgerEntry, MirrorMarket, Receipt, Role } from "./types";
import { stateStore } from "./wiring";
import { SEED } from "@/data/seed";

/**
 * The desk's state: one JSON document, kept in whichever store lib/wiring.ts selects.
 * This file only knows the StateStore port; it never talks to a database or a host directly.
 *
 * Writing rules, on a shared store:
 *  - the whole document is only written while this instance holds the writer lease (withLock);
 *  - a writer starts from a read of the store that succeeded, never from its own cached copy;
 *  - a write that fails is not retried later from outside the lease: the copy is dropped and re-read.
 */
// The desk's data is kept apart per network, whatever DESK_KEY says: on mainnet the key always carries ":mainnet:",
// so a mainnet desk can never read or overwrite devnet history (local, preview or production).
// The production desk's data lives under the default key. A developer's machine sets DESK_KEY (.env.development.local)
// to its own namespace. Do not infer "deployed" from host env vars here: they are not set in every runtime (the proxy
// and some functions run without VERCEL), and a wrong guess splits production's data across two keys.
const BASE_KEY = process.env.DESK_KEY || "perkos-agent:desk:v1";
const KEY = NET.isMainnet && !BASE_KEY.includes(":mainnet:") ? `${BASE_KEY.replace(/:v1$/, "")}:mainnet:v1` : BASE_KEY;
/**
 * Writer lease. It is not renewed: every route that writes sets `maxDuration = 60`, so the lease (90 s)
 * outlives the longest request a host will let run. A writer that still runs past it stops signing and
 * stops writing (writerOk / flush), and can only release a lease that is still its own (owner token).
 */
const LOCK_TTL_SEC = 90;
const LEASE_MARGIN_MS = 5_000;
/** The ledger is never cut inside this window; older entries only go once the hard cap is reached. */
const LEDGER_KEEP_MS = 30 * 86_400_000;
const LEDGER_MAX = 5_000;

/** True when the store is shared by every server instance. */
export const remote = () => stateStore().shared;
/** The key the desk's state document is stored under (devnet and mainnet desks have their own). */
export const deskKey = () => KEY;

/** Hosts where each request may land on a fresh, short-lived instance with a throwaway disk. Override with DESK_EPHEMERAL=1|0. */
function ephemeralHost(): boolean {
  const flag = (process.env.DESK_EPHEMERAL || "").toLowerCase();
  if (flag === "1" || flag === "true") return true;
  if (flag === "0" || flag === "false") return false;
  return Boolean(process.env.VERCEL || process.env.AWS_LAMBDA_FUNCTION_NAME || process.env.NETLIFY || process.env.K_SERVICE);
}
/** On such a host without a shared store, instances would each keep their own copy: the desk only shows its recorded history. */
export const readOnly = () => ephemeralHost() && !remote();

const empty = (): DeskData => ({
  turn: 0,
  killSwitch: false,
  markets: [],
  sources: [],
  signalsSeen: [],
  pendingCalls: [],
  strategy: null,
  receipts: [],
  receiptSeq: 0,
  ledger: [],
  events: [],
  fleet: {
    scout: { lastAction: "idle", lastAt: 0 },
    strategist: { lastAction: "idle", lastAt: 0 },
    risk: { lastAction: "idle", lastAt: 0 },
    trader: { lastAction: "idle", lastAt: 0 },
    auditor: { lastAction: "idle", lastAt: 0 },
  },
  inferenceUsdTotal: 0,
  lastCheck: {},
  gasSent: [],
  gasToday: { day: "", n: 0 },
  gasGiven: {},
  stakeSent: [],
  members: {},
  execQuotes: {},
  perps: null,
  perpReceipts: [],
  perpSeq: 0,
  stakeToday: { day: "", n: 0 },
  visitorTrades: [],
  autopilotLog: [],
  autoSpend: {},
  usedPayments: [],
  usedTrades: {},
  liquidityFund: { owed: {}, deposits: [], received: 0, deposited: 0 },
  archive: [],
  history: [],
  capRepeats: {},
  waitlist: [],
  profiles: {},
  strategies: {},
  follows: [],
  strategySeq: 0,
  lastTurnAt: 0,
  callsToday: { day: "", n: 0 },
  lessons: [],
  lessonSeq: 0,
  learned: {},
});

type Lease = { owner: string; until: number; failed: boolean };
const g = globalThis as unknown as {
  __desk?: DeskData; __deskLock?: Promise<unknown>; __hydratedAt?: number; __dirty?: boolean; __busy?: number;
  /** Bumped whenever a writer starts or ends on this instance, so a slow read cannot replace a newer copy. */
  __gen?: number;
  __lease?: Lease | null;
  /** Confirmed buys this instance has not yet seen land in the shared store. Re-applied to whatever it reads next as a writer. */
  __unsaved?: LedgerEntry[];
  /** Full receipts that left the 150-receipt window and still have to be kept under their own key. */
  __leaving?: Receipt[];
};

/** State saved before the ledger existed: every receipt that carries a buy transaction is a confirmed buy. */
function ledgerFromReceipts(receipts: Receipt[]): LedgerEntry[] {
  return receipts
    .filter((r) => r.execution?.mode === "onchain" && !!r.execution.tx)
    .map((r) => ({ ts: r.ts, marketPda: r.signal.marketPda, sourceId: r.signal.sourceId, side: r.signal.side, usdc: r.execution!.amountInUsdc, shares: r.execution!.sharesOut, tx: r.execution!.tx!, signalId: r.signal.id, receiptId: r.id }))
    .sort((a, b) => a.ts - b.ts);
}

/** Bring older saved state up to the current shape. Receipts are never touched: their hashes cover their exact content. */
function migrate(d: DeskData): DeskData {
  const raw = d as unknown as Record<string, unknown>;
  const receipts = (raw.receipts as Receipt[] | undefined) ?? [];
  // Receipt ids end in a running number: continue after the highest one ever used.
  if (raw.receiptSeq === undefined) d.receiptSeq = receipts.reduce((a, r) => Math.max(a, Number(/-(\d+)$/.exec(r.id)?.[1] ?? 0)), receipts.length);
  if (raw.ledger === undefined) d.ledger = ledgerFromReceipts(receipts);
  // Autopilot spend kept per wallet: start from the autopilot buys still in the shared trade list.
  if (raw.autoSpend === undefined) {
    const spend: DeskData["autoSpend"] = {};
    for (const t of ((raw.visitorTrades as DeskData["visitorTrades"] | undefined) ?? []).filter((x) => x.auto)) {
      const w = (spend[t.wallet] ??= { total: 0, recent: [] });
      w.total += t.usdc;
      if (Date.now() - t.ts < 2 * 86_400_000) w.recent.push({ id: t.copyOf ?? t.tx, ts: t.ts, usdc: t.usdc, marketPda: t.marketPda, side: t.side, via: t.via, tx: t.tx });
    }
    d.autoSpend = spend;
  }
  // Payments that already bought a subscription stay used even after an unfollow.
  if (raw.usedPayments === undefined) d.usedPayments = ((raw.follows as { tx?: string }[] | undefined) ?? []).map((f) => f.tx).filter((x): x is string => !!x);
  for (const [k, v] of Object.entries(empty())) if (raw[k] === undefined) raw[k] = v;
  for (const m of d.markets as (MirrorMarket & { polymarket?: MirrorMarket["source"] })[]) {
    // Mirrors opened before sources were pluggable kept their outside market under a provider-named field.
    if (!m.source && m.polymarket) m.source = m.polymarket;
    if (!m.sourceId) m.sourceId = "polymarket";
  }
  return d;
}
const parse = (text: string): DeskData => migrate(JSON.parse(text) as DeskData);

export function load(): DeskData {
  if (g.__desk) return migrate(g.__desk); // fields added after this object was created (dev hot reload)
  const local = stateStore().getSync?.(KEY);
  // The bundled seed is the devnet desk's recorded history. A mainnet desk starts empty: no devnet market or receipt
  // may ever show up as if it were real.
  const seed = NET.isMainnet ? JSON.stringify(empty()) : SEED;
  try { g.__desk = parse(local ?? seed); } catch { g.__desk = parse(seed); }
  return g.__desk!;
}

/** Instances share nothing in memory: pull the shared state before answering a read. Writers use withLock, which reads again and insists. */
export async function hydrate(): Promise<DeskData> {
  if (!remote()) return load();
  const fresh = g.__hydratedAt && Date.now() - g.__hydratedAt < 2500;
  if (g.__desk && (fresh || (g.__busy ?? 0) > 0)) return load();
  const gen = g.__gen ?? 0;
  try {
    const raw = await stateStore().get(KEY);
    // A writer may have started or finished on this instance while this read was in flight: its copy is the newer one.
    if ((g.__gen ?? 0) === gen && (g.__busy ?? 0) === 0) {
      if (raw) g.__desk = parse(raw);
      g.__hydratedAt = Date.now();
    }
  } catch (e) {
    // Store unreachable. An instance that has read the real desk before keeps showing that copy; one that never has
    // would only have the bundled seed, and must not present it as the live desk: say the store is down instead.
    if (!g.__hydratedAt) throw new Error(`the desk's data store isn't answering right now (${(e as Error).message.split("\n")[0].slice(0, 80)})`);
  }
  return load();
}

/** The read a writer starts from, taken after the lease. Throws when the store does not answer: the caller then does nothing. */
async function authoritative(): Promise<void> {
  let raw: string | null;
  try { raw = await stateStore().get(KEY); }
  catch (e) { throw new Error(`the desk could not read its shared state, so nothing was done (${(e as Error).message.split("\n")[0].slice(0, 80)})`); }
  if (raw) { g.__desk = parse(raw); g.__dirty = false; }
  else {
    // An empty answer from a shared store is only a first run when someone says so: otherwise it may be a wrong key,
    // a wrong database or a store that answered badly, and writing the seed there would bury the real desk.
    if (process.env.DESK_INIT !== "1") throw new Error("the desk's shared state is empty under its key, so nothing was written (set DESK_INIT=1 once to start a new desk)");
    load(); g.__dirty = true;
  }
  g.__hydratedAt = Date.now();
  const d = load();
  const missing = (g.__unsaved ?? []).filter((e) => !d.ledger.some((x) => x.tx === e.tx));
  if (missing.length) {
    // Buys this instance confirmed but could not save: they count against the caps from now on.
    d.ledger.push(...missing);
    d.ledger.sort((a, b) => a.ts - b.ts);
    for (const e of missing) if (!d.signalsSeen.includes(e.signalId)) d.signalsSeen.push(e.signalId);
    g.__dirty = true;
  }
}

export function save(): void {
  const d = load();
  if (d.events.length > 200) d.events = d.events.slice(-200);
  if (d.signalsSeen.length > 1500) d.signalsSeen = d.signalsSeen.slice(-1500);
  // Receipts leaving the window are archived compactly first, so no practice record loses a trade.
  if (d.receipts.length > 150) {
    const dropped = d.receipts.slice(0, d.receipts.length - 150);
    archiveDropped(d, dropped);
    // The full receipt (body, hash, anchor) is kept under its own key, so a shared /r/<id> link keeps working.
    if (remote()) (g.__leaving ??= []).push(...dropped);
    d.receipts = d.receipts.slice(-150);
  }
  if (d.ledger.length > LEDGER_MAX) {
    const cut = Date.now() - LEDGER_KEEP_MS;
    const recent = d.ledger.filter((e) => e.ts >= cut);
    const older = d.ledger.filter((e) => e.ts < cut);
    d.ledger = [...older.slice(older.length - Math.max(LEDGER_MAX - recent.length, 0)), ...recent];
  }
  g.__dirty = true;
  if (!remote()) stateStore().setSync?.(KEY, JSON.stringify(d));
}

/**
 * Push the state to the shared store. Only does so while this instance holds a live writer lease; anywhere else
 * it is a no-op, so a stale copy can never be written over another writer's. Throws when the write fails.
 */
export async function flush(): Promise<void> {
  if (!remote() || !g.__dirty) return;
  const lease = g.__lease;
  if (!lease) return;
  if (Date.now() > lease.until) { lease.failed = true; throw new Error("the writer lease ran out before the state was saved"); }
  await keepLeaving();
  const body = JSON.stringify(load());
  g.__dirty = false;
  try { await stateStore().set(KEY, body); }
  catch (e) { g.__dirty = true; lease.failed = true; throw e; }
  lease.failed = false;
  g.__hydratedAt = Date.now();
  g.__unsaved = [];
}

const receiptKey = (id: string) => `${KEY}:receipt:${id}`;

/** Write the receipts that left the window under their own keys. A failure keeps them for the next save. */
async function keepLeaving(): Promise<void> {
  const leaving = g.__leaving ?? [];
  if (!leaving.length) return;
  const left: Receipt[] = [];
  for (const r of leaving) {
    try { await stateStore().set(receiptKey(r.id), JSON.stringify(r)); }
    catch (e) { left.push(r); console.warn(`[store] could not keep receipt ${r.id}: ${(e as Error).message.slice(0, 80)}`); }
  }
  g.__leaving = left;
}

/** One full receipt: from the window, or from its own key once it has left the window. Null when it was never kept. */
export async function findReceipt(id: string): Promise<Receipt | null> {
  const d = load();
  const r = d.receipts.find((x) => x.id === id);
  if (r) return r;
  if (!remote()) return null;
  try { const raw = await stateStore().get(receiptKey(id)); return raw ? (JSON.parse(raw) as Receipt) : null; } catch { return null; }
}

/** False once this writer can no longer be sure its state reaches the store (failed save, or lease about to run out): stop spending. */
export const writerOk = (): boolean => !remote() || (!!g.__lease && !g.__lease.failed && Date.now() < g.__lease.until);

/**
 * A confirmed buy. It goes into the ledger, its signal is marked as seen, and both are pushed to the store
 * right away, before the Auditor or the anchor get a chance to be slow. Throws when the push fails; the entry
 * stays on this instance and is re-applied the next time it becomes the writer.
 */
export async function recordFill(e: LedgerEntry): Promise<void> {
  const d = load();
  d.ledger.push(e);
  if (!d.signalsSeen.includes(e.signalId)) d.signalsSeen.push(e.signalId);
  if (remote()) (g.__unsaved ??= []).push(e);
  save();
  await flush();
}

export function log(role: Role | "desk", text: string): void {
  const d = load();
  const e: DeskEvent = { ts: Date.now(), role, text };
  d.events.push(e);
  if (role !== "desk") d.fleet[role] = { lastAction: text, lastAt: e.ts };
}

/** One writer at a time: inside this instance, and across instances through a short lease in the shared store. */
export async function withLock<T>(fn: () => Promise<T>, waitMs = 0): Promise<T> {
  const prev = g.__deskLock ?? Promise.resolve();
  let release!: () => void;
  g.__deskLock = new Promise<void>((r) => (release = r));
  await prev.catch(() => undefined);
  const owner = randomUUID();
  let held = false;
  let entered = false;
  try {
    if (remote()) {
      const until = Date.now() + waitMs;
      for (;;) {
        held = await stateStore().lock(KEY, LOCK_TTL_SEC, owner);
        if (held || Date.now() >= until) break;
        await new Promise((r) => setTimeout(r, 700));
      }
      if (!held) throw new Error(msg("the desk is busy with another turn: try again in a moment"));
    }
    g.__busy = (g.__busy ?? 0) + 1;
    g.__gen = (g.__gen ?? 0) + 1;
    entered = true;

    let out: T | undefined;
    let failure: { e: unknown } | null = null;
    let synced = !held;
    try {
      if (held) {
        g.__lease = { owner, until: Date.now() + LOCK_TTL_SEC * 1000 - LEASE_MARGIN_MS, failed: false };
        await authoritative();
        synced = true;
      }
      out = await fn();
    } catch (e) { failure = { e }; }

    let saveError: Error | null = null;
    if (held && synced) {
      try { await flush(); }
      catch (e) {
        // Not retried outside the lease. Drop the claim that this copy is current: the next request reads the store again.
        saveError = e as Error;
        g.__dirty = false;
        g.__hydratedAt = 0;
      }
    }
    if (failure) throw failure.e;
    if (saveError) throw new Error(`the desk could not save its state (${saveError.message.split("\n")[0].slice(0, 80)}): what it shows may be ahead of what is stored`);
    return out as T;
  } finally {
    if (entered) { g.__busy = Math.max((g.__busy ?? 1) - 1, 0); g.__gen = (g.__gen ?? 0) + 1; }
    if (held) { g.__lease = null; await stateStore().unlock(KEY, owner).catch(() => undefined); }
    release();
  }
}

/**
 * Owner actions (spending the agent's funds, changing who it follows, the kill switch) are open without a key
 * only on a developer's own machine. Anywhere deployed (a production build, or a serverless host) a missing
 * ADMIN_TOKEN closes them: nobody is the owner until one is configured.
 */
export const adminOpen = (): boolean => !process.env.ADMIN_TOKEN && process.env.NODE_ENV !== "production" && !ephemeralHost() && !NET.isMainnet;
/** The request came to this machine's own address (a developer's browser), not through a public host name. */
const localRequest = (req: Request): boolean => {
  const host = (req.headers.get("host") ?? "").replace(/:\d+$/, "").toLowerCase();
  return host === "localhost" || host === "127.0.0.1" || host === "[::1]" || host.endsWith(".localhost");
};

export function isAdmin(req: Request): boolean {
  const token = process.env.ADMIN_TOKEN || "";
  // Without a key, owner actions are open only on a developer's own machine, never with real money, and only to a
  // browser on that machine: a dev server reachable from the network does not hand out the owner's powers.
  if (!token) return adminOpen() && localRequest(req);
  const given = Buffer.from(req.headers.get("x-admin-token") ?? "");
  const want = Buffer.from(token);
  return given.length === want.length && timingSafeEqual(given, want);
}
