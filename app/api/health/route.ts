import { anchorAddress } from "@/lib/anchors/solana-memo";
import { anchorCheck, overall, turnCheck, type Check } from "@/lib/health";
import { cronAuthorized } from "@/lib/http";
import { NET } from "@/lib/network";
import { allow, tooMany } from "@/lib/rate";
import { solWallet } from "@/lib/solana/wallet";
import { deskKey, hydrate, isAdmin, load } from "@/lib/store";
import { stateStore } from "@/lib/wiring";

/** The anchor wallet's SOL, read at most once a minute per instance: a monitor must not spend the RPC's quota. */
let seen: { at: number; sol: number } | null = null;
async function anchorSol(): Promise<number | null> {
  if (seen && Date.now() - seen.at < 60_000) return seen.sol;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<null>((r) => { timer = setTimeout(() => r(null), 5_000); });
  try {
    const lamports = await Promise.race([solWallet().conn.getBalance(anchorAddress()), late]);
    if (lamports == null) return null;
    seen = { at: Date.now(), sol: lamports / 1e9 };
    return seen.sol;
  } catch { return null; } finally { clearTimeout(timer); }
}

/**
 * Is Miokuri working? Three checks: the storage, the agents' turns and the wallet that pays for the anchors.
 * Answers 503 when one of them is down, so an uptime monitor can catch it. For the storage, that includes a durable
 * copy that is behind the cache in front of it: a cache layer that is deployed but quietly not persisting is exactly
 * the failure this is here to show. "status" also says "warn" (with a 200) for what will stop if nobody looks.
 * Only codes are public; the owner (or the scheduler) also sees the last storage error.
 */
export async function GET(req: Request) {
  if (!allow(req, "health", 30)) return tooMany();
  const store = stateStore();
  const detail = cronAuthorized(req) || isAdmin(req);
  let ok = true;
  let desk: Record<string, unknown> = { durable: "not layered" };
  try {
    const s = store.status ? await store.status(deskKey()) : null;
    if (s) {
      const durable = !s.version ? "empty" : s.durable === s.version ? "current" : "behind";
      ok = durable !== "behind";
      let err: { at?: number; msg?: string } | null = null;
      try { err = s.error ? JSON.parse(s.error) : null; } catch { err = { msg: s.error ?? "" }; }
      desk = { durable, ...(err ? { lastErrorAt: err.at ? new Date(err.at).toISOString() : null, ...(detail ? { lastError: err.msg } : {}) } : {}) };
    }
  } catch (e) {
    ok = false;
    desk = { durable: "unknown", ...(detail ? { error: (e as Error).message.split("\n")[0].slice(0, 160) } : {}) };
  }
  const turns = await hydrate().then(() => { const d = load(); return turnCheck({ lastTurnAt: d.lastTurnAt, killSwitch: d.killSwitch }); }).catch((): Check => ({ level: "down", code: "unread" }));
  const checks = { storage: { level: ok ? "ok" : "down", code: String(desk.durable) } as Check, turns, anchor: anchorCheck(await anchorSol()) };
  const status = overall(checks);
  ok = status !== "down";
  return Response.json({ ok, status, network: NET.network, store: store.id, desk, checks }, { status: ok ? 200 : 503, headers: { "cache-control": "no-store" } });
}
