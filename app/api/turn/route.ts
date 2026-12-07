import { runTurn } from "@/lib/desk";
import { handle } from "@/lib/http";
import { NET } from "@/lib/network";

export const maxDuration = 60;

/**
 * A desk turn on demand. With real money (mainnet) only the owner may ask: a stranger choosing when the desk trades
 * could front-run it, and every turn spends models, SOL and the writer lock. The scheduled turn is /api/cron/turn.
 */
export const POST = (req: Request) => handle(runTurn, { req, write: true, admin: NET.isMainnet });
