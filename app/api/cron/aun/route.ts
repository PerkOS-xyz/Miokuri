import { runAunFromEnv } from "@/lib/aun";
import { cronAuthorized, handle } from "@/lib/http";

export const maxDuration = 60;

/** Aun's heartbeat on X: read new mentions and answer (or, in the dry run, log the answer). Same secret as the turn. */
export async function GET(req: Request) {
  if (!cronAuthorized(req)) return Response.json({ error: "not authorised" }, { status: 401 });
  return handle(() => runAunFromEnv(), { write: true });
}
