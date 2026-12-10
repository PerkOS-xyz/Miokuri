import { redisFromEnv } from "../stores/redis";
import type { AunStore } from "./types";

/** Aun's keys live under aun:* in the desk's Redis. Without Redis (local runs, tests) they live in memory. */
export function memoryStore(): AunStore {
  const kv = new Map<string, { v: string; until: number }>();
  const lists = new Map<string, string[]>();
  const live = (k: string) => { const x = kv.get(k); if (x && x.until && Date.now() > x.until) { kv.delete(k); return undefined; } return x; };
  return {
    async get(k) { return live(k)?.v ?? null; },
    async set(k, v, ttl) { kv.set(k, { v, until: ttl ? Date.now() + ttl * 1000 : 0 }); },
    async setNx(k, v, ttl) { if (live(k)) return false; kv.set(k, { v, until: Date.now() + ttl * 1000 }); return true; },
    async incr(k, ttl) { const n = Number(live(k)?.v ?? 0) + 1; kv.set(k, { v: String(n), until: live(k)?.until || Date.now() + ttl * 1000 }); return n; },
    async del(k) { kv.delete(k); },
    async delIf(k, v) { if (live(k)?.v === v) kv.delete(k); },
    async pushLog(k, v, max) { const l = [v, ...(lists.get(k) ?? [])].slice(0, max); lists.set(k, l); },
    async readLog(k, n) { return (lists.get(k) ?? []).slice(0, n); },
  };
}

const g = globalThis as unknown as { __aunMem?: AunStore };

export function aunStore(): AunStore {
  const r = redisFromEnv();
  if (!r) return (g.__aunMem ??= memoryStore());
  return {
    async get(k) { return (await r.cmd<string>(["GET", k])) ?? null; },
    async set(k, v, ttl) { await r.cmd(ttl ? ["SET", k, v, "EX", ttl] : ["SET", k, v]); },
    async setNx(k, v, ttl) { return (await r.cmd<string>(["SET", k, v, "NX", "EX", ttl])) === "OK"; },
    async incr(k, ttl) { return Number(await r.cmd<number>(["EVAL", "local n = redis.call('INCR', KEYS[1]) if n == 1 then redis.call('EXPIRE', KEYS[1], ARGV[1]) end return n", 1, k, ttl])); },
    async del(k) { await r.cmd(["DEL", k]); },
    async delIf(k, v) { await r.cmd(["EVAL", "if redis.call('GET', KEYS[1]) == ARGV[1] then return redis.call('DEL', KEYS[1]) end return 0", 1, k, v]); },
    async pushLog(k, v, max) { await r.multi([["LPUSH", k, v], ["LTRIM", k, 0, max - 1]]); },
    async readLog(k, n) { return (await r.cmd<string[]>(["LRANGE", k, 0, n - 1])) ?? []; },
  };
}
