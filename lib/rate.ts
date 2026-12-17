import { createHash } from "node:crypto";
import { msg } from "./i18n";
import { redisFromEnv, type RedisClient } from "./stores/redis";

/**
 * A small per-instance rate limit: a sliding window of request times per (route, client address). On a serverless
 * host each instance counts on its own, so this is a brake on bursts from one client, not a global quota; the CDN
 * cache in front of the public routes carries the real load. Routes that write use allowShared (below), which also
 * counts across instances.
 */
const g = globalThis as unknown as { __rate?: Map<string, number[]> };
type Hits = Map<string, number[]>;
const hits = (): Hits => (g.__rate ??= new Map<string, number[]>());

export function clientKey(req: Request): string {
  const fwd = req.headers.get("x-forwarded-for") ?? "";
  return (fwd.split(",")[0] || req.headers.get("x-real-ip") || "local").trim();
}

/** True if this request is within `limit` per `windowMs` for this route and client; records it either way. */
export function allow(req: Request, route: string, limit: number, windowMs = 60_000, now = Date.now()): boolean {
  const key = `${route}:${clientKey(req)}`;
  const m = hits();
  const recent = (m.get(key) ?? []).filter((t) => now - t < windowMs);
  recent.push(now);
  m.set(key, recent);
  // Keep the map small: forget clients that have gone quiet.
  if (m.size > 5000) for (const [k, v] of m) if (!v.length || now - v[v.length - 1] > windowMs) m.delete(k);
  return recent.length <= limit;
}

export const tooMany = () => Response.json({ error: msg("too many requests: slow down and try again in a minute") }, { status: 429, headers: { "retry-after": "60" } });

// One command per request: count this window's hits and start its expiry on the first one.
const WINDOW = "local n = redis.call('INCR', KEYS[1]) if n == 1 then redis.call('PEXPIRE', KEYS[1], ARGV[1]) end return n";
let sharedRedis: RedisClient | null | undefined;

/**
 * The same limit, counted across every instance in Redis, for the routes that write or ask for signatures. The
 * per-instance brake runs first and is free; Redis is asked only when it passes. Client addresses are stored
 * hashed and only for the window. Redis unreachable or not configured: the per-instance brake still applies.
 */
export async function allowShared(req: Request, route: string, limit: number, windowMs = 60_000, now = Date.now(), redis: RedisClient | null = (sharedRedis ??= redisFromEnv())): Promise<boolean> {
  if (!allow(req, route, limit, windowMs, now)) return false;
  if (!redis) return true;
  const who = visitorKey(req);
  try {
    const n = await redis.cmd<number>(["EVAL", WINDOW, 1, `rate:${route}:${who}:${Math.floor(now / windowMs)}`, windowMs]);
    return Number(n ?? 0) <= limit;
  } catch {
    return true;
  }
}

/**
 * True the first time `key` is seen in `ttlMs`, across every instance: for things that must count once (a sign-in
 * message). Redis not answering: false, because nobody can tell whether another instance already saw it.
 */
export async function firstTime(key: string, ttlMs: number, now = Date.now(), redis: RedisClient | null = (sharedRedis ??= redisFromEnv())): Promise<boolean> {
  const id = `once:${key}`, seen = hits().get(id);
  if (seen && now - seen[0] < ttlMs) return false;
  hits().set(id, [now]);
  if (!redis) return true;
  try { return (await redis.cmd<string>(["SET", id, 1, "NX", "PX", ttlMs])) === "OK"; } catch { hits().delete(id); return false; }
}

/** The same visitor, as a key for withinBudget: a hash, never the address itself. */
export const visitorKey = (req: Request) => createHash("sha256").update(clientKey(req)).digest("base64url").slice(0, 16);

/**
 * A budget by name (a wallet, a whole day), not by address: true while `key` is within `limit` in this window. Redis
 * counts it across instances; without Redis each instance counts on its own.
 */
export async function withinBudget(key: string, limit: number, windowMs: number, now = Date.now(), redis: RedisClient | null = (sharedRedis ??= redisFromEnv())): Promise<boolean> {
  const id = `budget:${key}:${Math.floor(now / windowMs)}`;
  if (redis) {
    try { return Number((await redis.cmd<number>(["EVAL", WINDOW, 1, id, windowMs])) ?? 0) <= limit; } catch { /* count here instead */ }
  }
  const recent = (hits().get(id) ?? []).concat(now);
  hits().set(id, recent);
  return recent.length <= limit;
}

/**
 * The same budget for what costs Miokuri money (test funds, a model's answer, a check kept for months): when Redis is
 * configured but doesn't answer, the answer is no. Otherwise every instance would hand out the whole budget by itself.
 */
export async function withinSpend(key: string, limit: number, windowMs: number, now = Date.now(), redis: RedisClient | null = (sharedRedis ??= redisFromEnv())): Promise<boolean> {
  if (!redis) return withinBudget(key, limit, windowMs, now, null);
  try { return Number((await redis.cmd<number>(["EVAL", WINDOW, 1, `budget:${key}:${Math.floor(now / windowMs)}`, windowMs])) ?? Infinity) <= limit; } catch { return false; }
}
