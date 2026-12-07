import { runAutopilot } from "@/lib/autopilot-run";
import { handle } from "@/lib/http";
import { load } from "@/lib/store";
import { venue } from "@/lib/wiring";

export const maxDuration = 60;

/**
 * "Check now" for one wallet. Anyone may ask, but it can only do what that wallet's own signed rules and delegated
 * permission allow, at most once a minute per wallet, and never while another run is acting for that wallet: the
 * run claims the wallet and reserves each buy under the writer lock, so parallel requests cannot buy twice.
 */
export async function POST(req: Request) {
  const { wallet } = (await req.json().catch(() => ({}))) as { wallet?: string };
  return handle(async () => {
    const key = venue().normalizeAddress(String(wallet));
    if (!load().members[key]?.autopilot?.on) throw new Error("the autopilot is off for this wallet");
    return runAutopilot({ only: key });
  }, { write: true });
}
