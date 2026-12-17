import { recorded, rulesFromEnv } from "../rules";
import type { Market, RuleChange } from "../rules/types";
import { flagsOf, type Flag } from "./flags";
import { readWallet } from "./index";
import type { Position, PositionSource, WalletCheck } from "./types";

export interface CheckedPosition { position: Position; flags: Flag[] }
export interface Checked extends Omit<WalletCheck, "positions"> {
  positions: CheckedPosition[];
  /** False when the record of rule changes didn't answer: the positions are there, what changed is not known. */
  rulesRead: boolean;
  /** Since when the rules are being recorded. */
  watchingSince: string | null;
}

const g = globalThis as unknown as { __checks?: Map<string, { at: number; out: Promise<Checked> }> };

/** Reads a wallet's positions, puts next to each one what deserves a look, and from now on watches the questions it holds. */
export function checkWallet(wallet: string, sources?: PositionSource[]): Promise<Checked> {
  // Only some of the markets: not the answer a page is waiting for, so it isn't kept.
  if (sources) return run(wallet, sources);
  const m = (g.__checks ??= new Map()), hit = m.get(wallet);
  if (hit && Date.now() - hit.at < 20_000) return hit.out;
  if (m.size > 500) m.clear();
  const out = run(wallet);
  m.set(wallet, { at: Date.now(), out });
  out.catch(() => m.delete(wallet));
  return out;
}

async function run(wallet: string, sources?: PositionSource[]): Promise<Checked> {
  const now = new Date(), c = await readWallet(wallet, sources, now);
  const questions = c.positions.flatMap((p) => (p.kind === "prediction" ? [p.marketId] : [])), perps = [...new Set(c.positions.flatMap((p) => (p.kind === "perp" ? [p.venue] : [])))];
  let changes: RuleChange[] = [], since: string | null = null, rulesRead = false;
  const state = new Map<string, Market>();
  const store = rulesFromEnv();
  if (store) {
    try {
      const r = await recorded();
      changes = r.changes; since = r.since;
      const put = (m: Map<string, Market>) => m.forEach((x) => state.set(`${x.venue}|${x.id}`, x));
      await Promise.all([
        ...perps.map(async (v) => put(await store.states(v, [...new Set(c.positions.flatMap((p) => (p.kind === "perp" && p.venue === v ? [p.symbol] : [])))]))),
        ...(questions.length ? [store.states("jupiter-predict", questions).then(put)] : []),
      ]);
      rulesRead = since != null;
      await store.watch(c.positions.flatMap((p) => (p.kind === "prediction" && p.open ? [p.marketId] : []))).catch(() => undefined);
    } catch { rulesRead = false; }
  }
  return { ...c, rulesRead, watchingSince: since, positions: c.positions.map((position) => ({ position, flags: flagsOf(position, state.get(`${position.venue}|${position.kind === "perp" ? position.symbol : position.marketId}`) ?? null, changes, now) })) };
}
