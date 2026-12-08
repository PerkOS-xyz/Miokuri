import { sessionWallet, sessionsOn } from "@/lib/session";
import { allowShared, tooMany } from "@/lib/rate";
import { PRO } from "@/lib/fees";
import { load, log, save, withLock } from "@/lib/store";
import { venue } from "@/lib/wiring";
import { handle } from "@/lib/http";

/** The Pro plan's waitlist: one entry per wallet address, nothing else stored. The price is shown before joining. */

export async function POST(req: Request) {
  if (!(await allowShared(req, "waitlist", 10))) return tooMany();
  const b = (await req.json().catch(() => ({}))) as { wallet?: string };
  return handle(async () => {
    const wallet = venue().normalizeAddress(String(b.wallet));
    // Only the wallet itself (signed in) may join: an address someone else typed is not a sign-up.
    if (sessionsOn() && sessionWallet(req) !== wallet) throw new Error("sign in with this wallet first");
    await withLock(async () => {
      const d = load();
      if (d.waitlist.some((w) => w.wallet === wallet)) return;
      if (d.waitlist.length >= PRO.cap) throw new Error("the waitlist is full for now");
      d.waitlist.push({ wallet, ts: Date.now(), plan: "pro" });
      log("desk", `Pro waitlist: ${wallet.slice(0, 4)}…${wallet.slice(-4)} joined (${d.waitlist.length})`); save();
    }, 25_000);
    return { ok: true, count: load().waitlist.length };
  }, { write: true });
}
