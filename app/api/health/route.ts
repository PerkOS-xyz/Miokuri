import { cronAuthorized } from "@/lib/http";
import { NET } from "@/lib/network";
import { allow, tooMany } from "@/lib/rate";
import { deskKey, isAdmin } from "@/lib/store";
import { stateStore } from "@/lib/wiring";

/**
 * Is the desk's storage healthy, and has the durable copy caught up with the cache in front of it?
 * Answers 503 when the durable copy is behind or the store does not answer, so an uptime monitor can catch it:
 * a cache layer that is deployed but quietly not persisting is exactly the failure this is here to show.
 * The owner (or the scheduler) also sees the last error message.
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
  return Response.json({ ok, network: NET.network, store: store.id, desk }, { status: ok ? 200 : 503, headers: { "cache-control": "no-store" } });
}
