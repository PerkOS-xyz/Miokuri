import { redisFromEnv, type RedisClient } from "./stores/redis";

/**
 * The campaign funnel, counted anonymously: how many times each step happened per day. No cookie, no wallet, no IP
 * is stored, only a number per event per day (kept 120 days). Copies are not counted here: those come from the
 * desk's own verified record (a copy is recorded only once its transaction is checked on chain).
 */
export const FUNNEL_EVENTS = [
  "home_view",      // the home page was opened
  "receipt_view",   // a decision page /r/<id>
  "xray_view",      // the Copy X-ray page /x
  "xray_check",     // a link was checked (counted by the server when the check is saved)
  "positions_view", // the position check page /positions
  "positions_check", // a wallet was checked there or over the API (counted by the server)
  "check_view",     // a saved check /x/<id>
  "check_view_xm",  // a saved check opened from one of Aun's replies on X (?s=xm); also counted in check_view
  "xray_mention",   // Aun replied on X to a mention with a Copy X-ray (real replies only, not the dry run)
  "copy_open",      // a "Copy this trade" button was pressed (the copy card opened)
  "copy_sign",      // the visitor pressed the button that asks the wallet to sign a copy
  "share_click",    // a "Share on X" button was pressed
  "connect",        // a wallet connected
] as const;
export type FunnelEvent = (typeof FUNNEL_EVENTS)[number];
export const isFunnelEvent = (x: unknown): x is FunnelEvent => typeof x === "string" && (FUNNEL_EVENTS as readonly string[]).includes(x);

const KEEP_SECS = 120 * 86_400;
const day = (ts = Date.now()) => new Date(ts).toISOString().slice(0, 10);
const g = globalThis as unknown as { __funnel?: Map<string, number> };
let redis: RedisClient | null | undefined;
const store = () => (redis === undefined ? (redis = redisFromEnv()) : redis);

export async function countEvent(e: FunnelEvent, now = Date.now()): Promise<void> {
  const key = `funnel:${day(now)}:${e}`;
  const r = store();
  if (r) { await r.cmd(["EVAL", "local n = redis.call('INCR', KEYS[1]) if n == 1 then redis.call('EXPIRE', KEYS[1], ARGV[1]) end return n", 1, key, KEEP_SECS]).catch(() => null); return; }
  const m = (g.__funnel ??= new Map());
  m.set(key, (m.get(key) ?? 0) + 1);
}

/** Counts per day for the last `days` days, oldest first: { day, events: { name: n } }. */
export async function funnelDays(days = 14, now = Date.now()): Promise<{ day: string; events: Record<FunnelEvent, number> }[]> {
  const ds = Array.from({ length: Math.min(Math.max(days, 1), 120) }, (_, i) => day(now - (days - 1 - i) * 86_400_000));
  const keys = ds.flatMap((d) => FUNNEL_EVENTS.map((e) => `funnel:${d}:${e}`));
  const r = store();
  let vals: (string | number | null)[] = [];
  if (r) vals = (await r.cmd<(string | null)[]>(["MGET", ...keys]).catch(() => null)) ?? [];
  else vals = keys.map((k) => g.__funnel?.get(k) ?? 0);
  return ds.map((d, i) => ({ day: d, events: Object.fromEntries(FUNNEL_EVENTS.map((e, j) => [e, Number(vals[i * FUNNEL_EVENTS.length + j] ?? 0) || 0])) as Record<FunnelEvent, number> }));
}
