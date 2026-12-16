import { allowShared, tooMany } from "@/lib/rate";
import { runAutopilot } from "@/lib/autopilot-run";
import { msg } from "@/lib/i18n";
import { handle } from "@/lib/http";
import { load } from "@/lib/store";
import { sessionWallet } from "@/lib/session";
import { venue } from "@/lib/wiring";

export const maxDuration = 60;

/**
 * "Check now" for one wallet: only a browser signed in as that wallet may ask (lib/session.ts), so nobody else can
 * choose when someone's autopilot trades. It still only does what the wallet's own signed rules and delegated
 * permission allow, at most once a minute, and never while another run acts for that wallet: the run claims the
 * wallet and reserves each buy under the writer lock, so parallel requests cannot buy twice.
 */
export async function POST(req: Request) {
  if (!(await allowShared(req, "check-now", 10))) return tooMany();
  const { wallet } = (await req.json().catch(() => ({}))) as { wallet?: string };
  return handle(async () => {
    const key = venue().normalizeAddress(String(wallet));
    if (sessionWallet(req) !== key) throw new Error(msg("sign in with this wallet first: only you can ask your autopilot to check now"));
    if (!load().members[key]?.autopilot?.on) throw new Error(msg("the autopilot is off for this wallet"));
    return runAutopilot({ only: key });
  }, { write: true });
}
