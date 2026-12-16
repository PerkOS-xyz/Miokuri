import { addCall } from "@/lib/desk";
import { handle } from "@/lib/http";
import { msg } from "@/lib/i18n";
import { NET } from "@/lib/network";
import { allowShared, tooMany } from "@/lib/rate";

export const maxDuration = 60;

/**
 * A pasted X call becomes a signal for the next turn. With real money (mainnet) only the owner may add one: the text
 * of a call sets the price the desk thinks is fair, so a stranger's call must never steer a real buy.
 */
export async function POST(req: Request) {
  const { url, text, marketPda } = (await req.json().catch(() => ({}))) as { url?: string; text?: string; marketPda?: string };
  // Each pasted call costs a model's reading on the next turn: a handful an hour per visitor.
  if (!(await allowShared(req, "call", 6, 3_600_000))) return tooMany();
  return handle(() => {
    if (!text || text.trim().length < 8 || !marketPda) throw new Error(msg("paste the text of the call and pick a market"));
    let safeUrl = "";
    try { const u = new URL(String(url)); if (u.protocol === "https:") safeUrl = u.toString().slice(0, 300); } catch { /* optional */ }
    addCall(safeUrl, text.slice(0, 1500), marketPda);
  }, { req, write: true, lock: true, admin: NET.isMainnet });
}
