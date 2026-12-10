import { aunLog } from "@/lib/aun";
import { cronAuthorized, handle } from "@/lib/http";

/** Aun's recent log, private (same secret as the cron): what it replied, or would have replied in the dry run. */
export async function GET(req: Request) {
  if (!cronAuthorized(req)) return Response.json({ error: "not authorised" }, { status: 401 });
  const n = Number(new URL(req.url).searchParams.get("n") ?? 50);
  return handle(() => aunLog(Number.isFinite(n) ? n : 50));
}
