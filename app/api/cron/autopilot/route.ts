import { runAutopilot } from "@/lib/autopilot-run";
import { handle } from "@/lib/http";

export const maxDuration = 60;

/** The autopilot's heartbeat, a couple of minutes after each desk turn. Same shared secret as the turn. */
export async function GET(req: Request) {
  const secret = process.env.CRON_SECRET || "";
  if (!secret || (req.headers.get("authorization") || "") !== `Bearer ${secret}`) return Response.json({ error: "not authorised" }, { status: 401 });
  return handle(() => runAutopilot(), { write: true });
}
