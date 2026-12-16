import { timingSafeEqual } from "node:crypto";
import { msg } from "./i18n";
import { adminOpen, hydrate, isAdmin, readOnly, withLock } from "./store";

type Opts = {
  req?: Request;
  /** Owner-only action. */
  admin?: boolean;
  /** Changes the desk: refused while the deployment has no shared store. */
  write?: boolean;
  /** Short change made outside a turn: wait for the writer lock so it cannot overwrite, or be overwritten by, a running turn. */
  lock?: boolean;
};

/**
 * Every route: pull shared state, run, answer JSON. State is pushed to the shared store by the writer lock
 * (withLock), while its lease is held, and nowhere else: a route never writes the whole document from outside it.
 */
export async function handle(fn: () => Promise<unknown> | unknown, opts: Opts = {}): Promise<Response> {
  if (opts.admin && opts.req && !isAdmin(opts.req)) {
    const closed = !process.env.ADMIN_TOKEN && !adminOpen();
    return Response.json({ error: closed ? msg("owner actions are closed: this deployment has no ADMIN_TOKEN configured") : msg("this action is reserved for the desk owner") }, { status: 403 });
  }
  if (opts.write && readOnly()) return Response.json({ error: msg("this deployment is showing the desk's recorded history: live actions open once its shared store is connected") }, { status: 503 });
  try {
    await hydrate();
    const out = opts.lock ? await withLock(async () => fn(), 25_000) : await fn();
    return Response.json(out ?? { ok: true });
  } catch (e) {
    return Response.json({ error: (e as Error).message.split("\n")[0].slice(0, 200) }, { status: 400 });
  }
}

/** The scheduler's shared secret, compared in constant time. Closed when no CRON_SECRET is configured. */
export function cronAuthorized(req: Request): boolean {
  const secret = process.env.CRON_SECRET || "";
  if (!secret) return false;
  const given = Buffer.from(req.headers.get("authorization") ?? ""), want = Buffer.from(`Bearer ${secret}`);
  return given.length === want.length && timingSafeEqual(given, want);
}
