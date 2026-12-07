import type { StateStore } from "../ports";

/** State-store adapter: Redis over REST (Upstash, Vercel KV, or anything with the same command endpoint). No client library. */
export function redisStore(url: string, token: string): StateStore {
  async function cmd<T>(command: (string | number)[]): Promise<T | null> {
    const res = await fetch(url, { method: "POST", headers: { authorization: `Bearer ${token}`, "content-type": "application/json" }, body: JSON.stringify(command), cache: "no-store", signal: AbortSignal.timeout(10_000) });
    if (!res.ok) throw new Error(`store ${res.status}`);
    return ((await res.json()) as { result: T | null }).result;
  }
  return {
    id: "redis",
    shared: true,
    get: (key) => cmd<string>(["GET", key]),
    async set(key, value) { await cmd(["SET", key, value]); },
    async lock(key, ttlSec, owner) { return (await cmd<string>(["SET", `${key}:lock`, owner, "NX", "EX", ttlSec])) === "OK"; },
    // Compare and delete in one step: only the holder releases, so an expired writer cannot drop the next writer's lease.
    async unlock(key, owner) { await cmd(["EVAL", "if redis.call('get', KEYS[1]) == ARGV[1] then return redis.call('del', KEYS[1]) else return 0 end", 1, `${key}:lock`, owner]); },
  };
}
