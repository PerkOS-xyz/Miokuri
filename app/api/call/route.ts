import { addCall } from "@/lib/desk";
import { handle } from "@/lib/http";

export const maxDuration = 60;

export async function POST(req: Request) {
  const { url, text, marketPda } = (await req.json().catch(() => ({}))) as { url?: string; text?: string; marketPda?: string };
  return handle(() => {
    if (!text || text.trim().length < 8 || !marketPda) throw new Error("paste the text of the call and pick a market");
    let safeUrl = "";
    try { const u = new URL(String(url)); if (u.protocol === "https:") safeUrl = u.toString().slice(0, 300); } catch { /* optional */ }
    addCall(safeUrl, text.slice(0, 1500), marketPda);
  }, { write: true, lock: true });
}
