import type { ExecQuote, ExecReference } from "../ports";
import { redisFromEnv, type RedisClient } from "../stores/redis";

/**
 * Executable-reference adapter: Jupiter Predict, which fills Polymarket questions on Solana. Its public market
 * endpoint needs no key but allows about 0.5 requests a second, so calls are spaced and cached. Everything
 * Jupiter-specific stays in this file. Read-only: nothing here trades.
 *
 * The cache and the spacing are shared through Redis when there is one: each server instance keeping its own would let
 * the number of instances multiply the calls. Memory is asked first, so a warm instance costs no Redis commands, and
 * when Redis does not answer each instance falls back to its own spacing.
 *
 * "Not offered there" (404, closed, no price) is an answer and is cached. "We couldn't read it" (429, 5xx, a timeout)
 * is not: nothing is saved, so the next request asks again.
 */
const BASE = process.env.JUPITER_PREDICT_URL || "https://api.jup.ag/prediction/v1";
const TTL_MS = 120_000;
const GAP_MS = 2_100;
/** How long a request waits for its turn across instances before giving up (the X-ray itself waits 4 s at most). */
const SLOT_WAIT_MS = 3_500;
type Hit = { at: number; q: ExecQuote | null };
const g = globalThis as unknown as { __jupRef?: { cache: Map<string, Hit>; next: number } };
const st = () => (g.__jupRef ??= { cache: new Map(), next: 0 });
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const fresh = (h: Hit | null | undefined): h is Hit => !!h && Date.now() - h.at < TTL_MS;
const keyOf = (id: string) => `miokuri:jup-predict:v1:${id}`;

/** Polymarket market ids map one to one: Jupiter names them "POLY-<id>". */
const jupId = (sourceId: string, id: string) => (sourceId === "polymarket" ? `POLY-${id}` : null);

async function shared(redis: RedisClient, id: string): Promise<Hit | null> {
  const raw = await redis.cmd<string>(["GET", keyOf(id)]);
  if (!raw) return null;
  try { const h = JSON.parse(raw) as Hit; return fresh(h) ? h : null; } catch { return null; }
}

/** Waits for this instance's turn, then (with Redis) for the turn of all instances. False: no turn came in time. */
async function turn(redis: RedisClient | null): Promise<boolean> {
  const s = st();
  const wait = Math.max(s.next - Date.now(), 0);
  s.next = Date.now() + wait + GAP_MS;
  if (wait) await sleep(wait);
  if (!redis) return true;
  const until = Date.now() + SLOT_WAIT_MS;
  try {
    while ((await redis.cmd<string>(["SET", "miokuri:jup-predict:slot", "1", "NX", "PX", GAP_MS])) !== "OK") {
      if (Date.now() > until) return false;
      await sleep(500);
    }
  } catch { /* Redis down: this instance's own spacing still holds */ }
  return true;
}

/** The answer for one market, or undefined when it could not be read. */
async function read(id: string): Promise<ExecQuote | null | undefined> {
  const res = await fetch(`${BASE}/markets/${id}`, { cache: "no-store", signal: AbortSignal.timeout(8_000) });
  if (res.status === 404) return null;
  if (!res.ok) return undefined;
  const m = (await res.json()) as { status?: string; eventId?: string; pricing?: Record<string, number> };
  const p = m.pricing ?? {};
  const u = (k: string) => (typeof p[k] === "number" && p[k] > 0 ? p[k] / 1e6 : NaN);
  const vals = { buyYes: u("buyYesPriceUsd"), sellYes: u("sellYesPriceUsd"), buyNo: u("buyNoPriceUsd"), sellNo: u("sellNoPriceUsd") };
  if (m.status !== "open" || !Object.values(vals).every((x) => x > 0 && x < 1)) return null;
  // Jupiter's pages are per event ("POLY-<event id>"); a market id alone opens a 404.
  const page = typeof m.eventId === "string" && /^[A-Za-z]+-\d+$/.test(m.eventId) ? m.eventId : null;
  return { venue: "Jupiter Predict", ...vals, at: Date.now(), url: page ? `https://jup.ag/prediction/${page}` : "https://jup.ag/prediction" };
}

export const jupiterPredictRef: ExecReference = {
  id: "jupiter-predict",
  name: "Jupiter Predict",
  async quote(sourceId, sourceMarketId) {
    const id = jupId(sourceId, sourceMarketId);
    if (!id) return null;
    const s = st(), redis = redisFromEnv();
    const known = async () => {
      const mine = s.cache.get(id);
      if (fresh(mine)) return mine;
      const theirs = redis ? await shared(redis, id).catch(() => null) : null;
      if (theirs) s.cache.set(id, theirs);
      return theirs;
    };
    const hit = await known();
    if (hit) return hit.q;
    if (!(await turn(redis))) return null;
    // Someone may have read it while this request waited.
    const late = await known();
    if (late) return late.q;
    let q: ExecQuote | null | undefined;
    try { q = await read(id); } catch { /* evidence only: a miss leaves the receipt without it */ }
    if (q === undefined) return null;
    const now: Hit = { at: Date.now(), q };
    s.cache.set(id, now);
    if (redis) await redis.cmd(["SET", keyOf(id), JSON.stringify(now), "PX", TTL_MS]).catch(() => null);
    return q;
  },
};
