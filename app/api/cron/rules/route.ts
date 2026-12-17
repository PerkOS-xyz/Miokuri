import { cronAuthorized } from "@/lib/http";
import { runRulesFromEnv } from "@/lib/rules";

export const maxDuration = 60;

/** Once an hour: read the rules of every market and record what changed. Same secret as the turn. */
export async function GET(req: Request) {
  if (!cronAuthorized(req)) return Response.json({ error: "not authorised" }, { status: 401 });
  try {
    return Response.json(await runRulesFromEnv());
  } catch (e) {
    return Response.json({ error: (e as Error).message.slice(0, 160) }, { status: 500 });
  }
}
