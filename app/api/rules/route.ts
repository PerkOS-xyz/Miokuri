import { asLang } from "@/lib/i18n";
import { getT } from "@/lib/i18n/dict";
import { allow, tooMany } from "@/lib/rate";
import { pick, recorded } from "@/lib/rules";
import { changeWord, VENUES } from "@/lib/rules/words";
import { apiError, gate } from "@/lib/x402/gate";

export const maxDuration = 30;

/** GET ?since=2026-12-17&venue=phoenix&market=NVDA&lang=en: what changed in the rules of the markets, newest first. */
export async function GET(req: Request) {
  if (!allow(req, "rules", 60)) return tooMany();
  const q = new URL(req.url).searchParams, t = getT(asLang(q.get("lang"))), venue = q.get("venue"), raw = q.get("since");
  const since = raw ? new Date(raw) : new Date(Date.now() - 30 * 86_400_000);
  if (Number.isNaN(since.getTime())) return apiError("invalid-since", "since must be an ISO date, e.g. 2026-12-17.", 400);
  if (venue && !Object.hasOwn(VENUES, venue)) return apiError("invalid-venue", `venue must be one of ${Object.keys(VENUES).join(", ")}.`, 400);
  return gate(req, async () => {
    const r = await recorded(), changes = pick(r.changes, { since, venue, market: q.get("market")?.slice(0, 60), limit: 200 });
    return { body: { watchingSince: r.since, lastRead: r.last?.at ?? null, since: since.toISOString(), count: changes.length, changes: changes.map(({ id, ...c }) => ({ ...c, market: id, text: changeWord({ id, ...c }, t) })), disclaimer: "Facts read from public data. Not financial advice." } };
  });
}
