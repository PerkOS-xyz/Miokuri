import { runTurn } from "@/lib/desk";
import { handle } from "@/lib/http";

export const maxDuration = 60;
export const POST = () => handle(runTurn, { write: true });
