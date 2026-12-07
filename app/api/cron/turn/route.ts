import { recordHistory, runTurn } from "@/lib/desk";
import { handle } from "@/lib/http";

export const maxDuration = 60;

/**
 * The heartbeat: one turn per call. Any scheduler can drive it (the host's cron, a CI job, a crontab line with curl);
 * nothing here depends on which one. It needs the shared secret and fails closed when none is configured,
 * so strangers cannot set the desk's pace.
 */
export async function GET(req: Request) {
  const auth = req.headers.get("authorization") || "";
  const secret = process.env.CRON_SECRET || "";
  if (!secret || auth !== `Bearer ${secret}`) return Response.json({ error: "not authorised" }, { status: 401 });
  return handle(async () => {
    // The hourly history point is independent of the turn: a turn that fails (or has nothing to do) must not skip it.
    const turn = await runTurn().catch((e: Error) => ({ error: e.message.split("\n")[0].slice(0, 160) }));
    const history = await recordHistory().catch((e: Error) => ({ recorded: false, error: e.message.split("\n")[0].slice(0, 160) }));
    return { turn, history };
  }, { write: true });
}
