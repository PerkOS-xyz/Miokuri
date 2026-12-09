import { handle } from "@/lib/http";
import { allow, tooMany } from "@/lib/rate";
import { funnelDays } from "@/lib/funnel";
import { load } from "@/lib/store";

/**
 * The campaign funnel, public: anonymous step counts per day, plus the copies and trades visitors actually made
 * (from the desk's verified record) on the same days. GET /api/funnel?days=14
 */
export async function GET(req: Request) {
  if (!allow(req, "funnel", 30)) return tooMany();
  const days = Math.min(Math.max(Number(new URL(req.url).searchParams.get("days")) || 14, 1), 120);
  return handle(async () => {
    const rows = await funnelDays(days);
    const d = load();
    const dayOf = (ts: number) => new Date(ts).toISOString().slice(0, 10);
    return {
      days: rows.map((r) => {
        const trades = d.visitorTrades.filter((t) => dayOf(t.ts) === r.day);
        return { ...r, verified: { copies: trades.filter((t) => t.copyOf).length, trades: trades.length, wallets: new Set(trades.map((t) => t.wallet)).size } };
      }),
      note: "Anonymous counts per day; no cookies, wallets or IPs are stored. Copies are counted only once their transaction is verified on chain.",
    };
  });
}
