import { runAutopilot } from "@/lib/autopilot-run";
import { handle } from "@/lib/http";
import { load } from "@/lib/store";
import { venue } from "@/lib/wiring";

export const maxDuration = 60;

/**
 * "Check now" for one wallet. Anyone may ask, but it can only do what that wallet's own signed rules and delegated
 * permission allow, and at most once a minute per wallet.
 */
export async function POST(req: Request) {
  const { wallet } = (await req.json().catch(() => ({}))) as { wallet?: string };
  return handle(async () => {
    const key = venue().normalizeAddress(String(wallet));
    const d = load();
    if (!d.members[key]?.autopilot?.on) throw new Error("the autopilot is off for this wallet");
    const last = [...d.autopilotLog].reverse().find((n) => n.wallet === key);
    if (last && Date.now() - last.ts < 60_000) throw new Error("it just checked: try again in a minute");
    return runAutopilot({ only: key });
  }, { write: true });
}
