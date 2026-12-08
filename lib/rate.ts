/**
 * A small per-instance rate limit: a sliding window of request times per (route, client address). On a serverless
 * host each instance counts on its own, so this is a brake on bursts from one client, not a global quota; the CDN
 * cache in front of the public routes carries the real load.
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

export const tooMany = () => Response.json({ error: "too many requests: slow down and try again in a minute" }, { status: 429, headers: { "retry-after": "30" } });
