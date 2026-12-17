import { allow } from "@/lib/rate";
import { countEvent, isFunnelEvent } from "@/lib/funnel";

/** One anonymous funnel step (see lib/funnel.ts). Always answers 204: a counter must never break a page. */
export async function POST(req: Request) {
  if (!allow(req, "event", 120)) return new Response(null, { status: 204 });
  const b = (await req.json().catch(() => ({}))) as { e?: unknown };
  if (isFunnelEvent(b.e) && b.e !== "xray_check" && b.e !== "positions_check") await countEvent(b.e).catch(() => undefined);
  return new Response(null, { status: 204 });
}
