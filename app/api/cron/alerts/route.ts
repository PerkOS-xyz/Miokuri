import { runAlertsFromEnv } from "@/lib/alerts";
import { cronAuthorized } from "@/lib/http";

export const maxDuration = 60;

/** Every 15 minutes: read the wallets people asked to follow and tell them what is new. Same secret as the turn. */
export async function GET(req: Request) {
  if (!cronAuthorized(req)) return Response.json({ error: "not authorised" }, { status: 401 });
  try {
    return Response.json(await runAlertsFromEnv());
  } catch (e) {
    return Response.json({ error: (e as Error).message.slice(0, 160) }, { status: 500 });
  }
}
