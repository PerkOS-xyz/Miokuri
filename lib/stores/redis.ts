import type { StateStore } from "../ports";

export type RedisArg = string | number;

/** A Redis client over REST (Upstash, or anything with the same command endpoint). No client library. */
export interface RedisClient {
  cmd<T>(command: RedisArg[]): Promise<T | null>;
  /** Runs the commands as one transaction (MULTI/EXEC): all of them apply, or none. */
  multi(commands: RedisArg[][]): Promise<unknown[]>;
}

export function redisClient(url: string, token: string, fetchImpl: typeof fetch = fetch): RedisClient {
  const base = url.replace(/\/+$/, "");
  async function post<T>(path: string, body: unknown): Promise<T> {
    const res = await fetchImpl(base + path, { method: "POST", headers: { authorization: `Bearer ${token}`, "content-type": "application/json" }, body: JSON.stringify(body), cache: "no-store", signal: AbortSignal.timeout(10_000) });
    if (!res.ok) throw new Error(`store ${res.status}`);
    return (await res.json()) as T;
  }
  return {
    async cmd<T>(command: RedisArg[]) {
      const out = await post<{ result?: T | null; error?: string }>("", command);
      if (out.error) throw new Error(`store: ${out.error}`);
      return out.result ?? null;
    },
    async multi(commands) {
      const out = await post<{ result?: unknown; error?: string }[]>("/multi-exec", commands);
      const failed = out.find((r) => r.error);
      if (failed) throw new Error(`store: ${failed.error}`);
      return out.map((r) => r.result ?? null);
    },
  };
}

/** The Redis configured for this deployment (Upstash / Vercel KV variables), or null when there is none. */
export function redisFromEnv(): RedisClient | null {
  const url = process.env.KV_REST_API_URL || process.env.UPSTASH_REDIS_REST_URL || "";
  const token = process.env.KV_REST_API_TOKEN || process.env.UPSTASH_REDIS_REST_TOKEN || "";
  return url && token ? redisClient(url, token) : null;
}

const UNLOCK = "if redis.call('get', KEYS[1]) == ARGV[1] then return redis.call('del', KEYS[1]) else return 0 end";

/** The writer lease, shared by every adapter that keeps its lock in Redis. */
export const redisLock = (r: RedisClient): Pick<StateStore, "lock" | "unlock"> => ({
  async lock(key, ttlSec, owner) { return (await r.cmd<string>(["SET", `${key}:lock`, owner, "NX", "EX", ttlSec])) === "OK"; },
  // Compare and delete in one step: only the holder releases, so an expired writer cannot drop the next writer's lease.
  async unlock(key, owner) { await r.cmd(["EVAL", UNLOCK, 1, `${key}:lock`, owner]); },
});

/** State-store adapter: Redis alone. Use the tiered store (Redis in front of Firestore) when the data must outlive Redis. */
export function redisStore(url: string, token: string): StateStore {
  const r = redisClient(url, token);
  return {
    id: "redis",
    shared: true,
    get: (key) => r.cmd<string>(["GET", key]),
    async set(key, value) { await r.cmd(["SET", key, value]); },
    ...redisLock(r),
  };
}
