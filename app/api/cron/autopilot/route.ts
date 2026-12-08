import { runAutopilot } from "@/lib/autopilot-run";
import { cronAuthorized, handle } from "@/lib/http";

export const maxDuration = 60;

/** The autopilot's heartbeat, a couple of minutes after each desk turn. Same shared secret as the turn. */
export async function GET(req: Request) {
  if (!cronAuthorized(req)) return Response.json({ error: "not authorised" }, { status: 401 });
  return handle(() => runAutopilot(), { write: true });
}
