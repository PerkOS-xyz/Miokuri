import { aunLog } from "@/lib/aun";
import { aunLogAuthorized } from "@/lib/aun/auth";
import { cronAuthorized, handle } from "@/lib/http";

/**
 * Aun's recent log, private: what it replied, or would have replied in the dry run. Read with the scheduler's secret
 * or with AUN_LOG_TOKEN (read-only, accepted here and nowhere else).
 */
export async function GET(req: Request) {
  if (!cronAuthorized(req) && !aunLogAuthorized(req)) return Response.json({ error: "not authorised" }, { status: 401 });
  const n = Number(new URL(req.url).searchParams.get("n") ?? 50);
  return handle(() => aunLog(Number.isFinite(n) ? n : 50));
}
