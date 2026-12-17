import type { RedisClient } from "../stores/redis";
import type { Market, RuleChange } from "./types";

const K = "miokuri:rules:v1";
const CHANGES = `${K}:changes`, SINCE = `${K}:since`, LAST = `${K}:last`, WATCH = `${K}:watch`, STATE = `${K}:state`, TEXT = `${K}:text`, MISSING = `${K}:missing`, SEEDED = `${K}:seeded`;
const KEEP = 5000;
/** Questions watched at most: enough for every one held on Solana today several times over, and a ceiling for whoever sends made-up wallets. */
export const MAX_QUESTIONS = 3000;
const key = (m: { venue: string; id: string }) => `${m.venue}|${m.id}`;

/** The last reading: when, and how many markets it covered. */
export interface Pass { at: string; perps: number; questions: number }

export interface RuleStore {
  states(venue: string, ids?: string[]): Promise<Map<string, Market>>;
  save(markets: Market[], texts: Market[]): Promise<void>;
  drop(venue: string, ids: string[]): Promise<void>;
  texts(ids: string[]): Promise<Map<string, string>>;
  /** Counts one more reading without this market and returns how many in a row. */
  missed(venue: string, id: string): Promise<number>;
  seen(venue: string, ids: string[]): Promise<void>;
  add(changes: RuleChange[]): Promise<void>;
  changes(limit?: number): Promise<RuleChange[]>;
  watched(): Promise<string[]>;
  watch(ids: string[]): Promise<void>;
  unwatch(ids: string[]): Promise<void>;
  /** Which starting list was last added to the watch, so a longer one is added once. */
  seeded(): Promise<string | null>;
  seed(mark: string): Promise<void>;
  done(pass: Pass): Promise<void>;
  times(): Promise<{ since: string | null; last: Pass | null }>;
}

const read = <T>(raw: unknown): T | null => { try { return raw ? (JSON.parse(String(raw)) as T) : null; } catch { return null; } };

export function ruleStore(r: RedisClient): RuleStore {
  const batch = async <X>(xs: X[], size: number, f: (c: X[]) => Promise<unknown>) => { for (let i = 0; i < xs.length; i += size) await f(xs.slice(i, i + size)); };
  return {
    async states(venue, ids) {
      const out = new Map<string, Market>();
      const put = (m: Market | null) => { if (m) out.set(m.id, m); };
      if (ids) await batch(ids, 200, async (c) => { ((await r.cmd<unknown[]>(["HMGET", `${STATE}:${venue}`, ...c])) ?? []).forEach((x) => put(read<Market>(x))); });
      else ((await r.cmd<unknown[]>(["HVALS", `${STATE}:${venue}`])) ?? []).forEach((x) => put(read<Market>(x)));
      return out;
    },
    async save(markets, texts) {
      await batch(texts, 40, (c) => r.cmd(["HSET", TEXT, ...c.flatMap((m) => [key(m), m.text ?? ""])]));
      const by = Map.groupBy(markets, (m) => m.venue);
      for (const [venue, list] of by) await batch(list, 100, (c) => r.cmd(["HSET", `${STATE}:${venue}`, ...c.flatMap((m) => [m.id, JSON.stringify({ venue: m.venue, id: m.id, name: m.name, terms: m.terms })])]));
    },
    async drop(venue, ids) {
      if (!ids.length) return;
      await r.cmd(["HDEL", `${STATE}:${venue}`, ...ids]);
      await r.cmd(["HDEL", TEXT, ...ids.map((id) => key({ venue, id }))]);
    },
    async texts(ids) {
      const out = new Map<string, string>();
      await batch(ids, 40, async (c) => { ((await r.cmd<(string | null)[]>(["HMGET", TEXT, ...c.map((id) => key({ venue: "jupiter-predict", id }))])) ?? []).forEach((x, i) => { if (x != null) out.set(c[i], x); }); });
      return out;
    },
    missed: async (venue, id) => Number((await r.cmd<number>(["HINCRBY", MISSING, key({ venue, id }), 1])) ?? 0),
    async seen(venue, ids) { await batch(ids, 200, (c) => r.cmd(["HDEL", MISSING, ...c.map((id) => key({ venue, id }))])); },
    async add(changes) { if (changes.length) { await batch(changes, 50, (c) => r.cmd(["LPUSH", CHANGES, ...c.map((x) => JSON.stringify(x))])); await r.cmd(["LTRIM", CHANGES, 0, KEEP - 1]); } },
    changes: async (limit = 500) => ((await r.cmd<unknown[]>(["LRANGE", CHANGES, 0, limit - 1])) ?? []).map((x) => read<RuleChange>(x)).filter((x): x is RuleChange => !!x && typeof x.at === "string" && typeof x.id === "string"),
    watched: async () => (await r.cmd<string[]>(["SMEMBERS", WATCH])) ?? [],
    async watch(ids) { if (ids.length && Number((await r.cmd<number>(["SCARD", WATCH])) ?? 0) < MAX_QUESTIONS) await r.cmd(["SADD", WATCH, ...ids]); },
    seeded: () => r.cmd<string>(["GET", SEEDED]),
    async seed(mark) { await r.cmd(["SET", SEEDED, mark]); },
    async unwatch(ids) { if (ids.length) await r.cmd(["SREM", WATCH, ...ids]); },
    async done(pass) { await r.cmd(["SET", SINCE, pass.at, "NX"]); await r.cmd(["SET", LAST, JSON.stringify(pass)]); },
    async times() { const t = (await r.cmd<(string | null)[]>(["MGET", SINCE, LAST])) ?? []; return { since: t[0] ?? null, last: read<Pass>(t[1]) }; },
  };
}
