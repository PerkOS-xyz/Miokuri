import type { StateStore } from "../ports";
import { pack, unpack, versionOf } from "./codec";
import type { Durable } from "./firestore";
import { redisLock, type RedisClient } from "./redis";

/**
 * State-store adapter: Redis in front, a durable store (Firestore) behind.
 *
 * Reads: each server instance keeps the last document it read. It asks Redis only for the document's short
 * version and downloads the document again only when that changed, so polling costs one tiny command, not a
 * whole download. Redis empty (new database, or flushed): the document is read from the durable store and
 * put back in Redis. Redis down: reads fall back to the durable store, so the site keeps showing real data.
 *
 * Writes (only under the writer lease): Redis first, then the durable store when it does not have this
 * version yet. A durable write that fails does not undo the Redis write; it is recorded under
 * `<key>:durable:error` and retried on the next write, so the durable copy catches up.
 *
 * The writer lease lives in Redis.
 */
export interface TieredStatus { version: string | null; durable: string | null; error: string | null }

export function tieredStore(redis: RedisClient, durable: Durable, log: (msg: string) => void = (m) => console.warn(m)): StateStore & { status(key: string): Promise<TieredStatus> } {
  const seen = new Map<string, { version: string; value: string }>();
  const verKey = (key: string) => `${key}:ver`;
  const durKey = (key: string) => `${key}:durable`;
  const errKey = (key: string) => `${key}:durable:error`;
  const remember = (key: string, value: string, version = versionOf(value)) => { seen.set(key, { version, value }); return value; };

  async function fromRedis(key: string): Promise<string | null> {
    const known = seen.get(key);
    if (known && (await redis.cmd<string>(["GET", verKey(key)])) === known.version) return known.value;
    const [version, stored] = (await redis.cmd<(string | null)[]>(["MGET", verKey(key), key])) ?? [null, null];
    if (stored == null) return null;
    const value = unpack(stored);
    return remember(key, value, version ?? versionOf(value));
  }

  async function toDurable(key: string, value: string, version: string): Promise<void> {
    if ((await redis.cmd<string>(["GET", durKey(key)])) === version) return;
    try {
      await durable.set(key, value);
      await redis.multi([["SET", durKey(key), version], ["DEL", errKey(key)]]);
    } catch (e) {
      const msg = (e as Error).message.split("\n")[0].slice(0, 200);
      log(`[store] durable copy of ${key} is behind: ${msg}`);
      await redis.cmd(["SET", errKey(key), JSON.stringify({ at: Date.now(), version, msg })]).catch(() => {});
    }
  }

  return {
    id: `redis+${durable.id}`,
    shared: true,
    async get(key) {
      let redisUp = true;
      try {
        const value = await fromRedis(key);
        if (value != null) return value;
      } catch (e) {
        redisUp = false;
        log(`[store] redis read failed, reading the durable copy: ${(e as Error).message}`);
      }
      const value = await durable.get(key);
      if (value == null) return null;
      const version = versionOf(value);
      remember(key, value, version);
      // Put it back in Redis, but never over a document a writer stored in the meantime.
      if (redisUp) await redis.cmd(["MSETNX", key, pack(value), verKey(key), version, durKey(key), version]).catch(() => {});
      return value;
    },
    async set(key, value) {
      const version = versionOf(value);
      await redis.multi([["SET", key, pack(value)], ["SET", verKey(key), version]]);
      remember(key, value, version);
      await toDurable(key, value, version);
    },
    ...redisLock(redis),
    /** Whether the durable copy has caught up with Redis, for health checks. */
    async status(key) {
      const [version, dur, err] = (await redis.cmd<(string | null)[]>(["MGET", verKey(key), durKey(key), errKey(key)])) ?? [null, null, null];
      return { version, durable: dur, error: err };
    },
  };
}
