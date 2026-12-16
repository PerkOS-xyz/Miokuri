import { runTurn } from "@/lib/desk";
import { handle } from "@/lib/http";

export const maxDuration = 60;

/**
 * A desk turn on demand, for the owner only, on every network: every turn spends models, SOL and the writer lock, and
 * with real money a stranger choosing when the desk trades could front-run it. The scheduled turn is /api/cron/turn.
 */
export const POST = (req: Request) => handle(runTurn, { req, write: true, admin: true });
