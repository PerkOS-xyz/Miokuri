import { handle } from "@/lib/http";
import { msg } from "@/lib/i18n";
import { countEvent } from "@/lib/funnel";
import { allowShared, tooMany, withinBudget } from "@/lib/rate";
import { checkLink, copyNow, getCheck } from "@/lib/xray";

export const maxDuration = 30;

/**
 * Copy X-ray. POST { url, side, usdc, theirPrice?, market? }: price a pasted Polymarket market for a copier and save
 * the check (it reads public prices only, moves nothing). GET ?id=<check> reads a saved check; GET ?receipt=<id>
 * re-prices one of Miokuri's receipts now.
 */
export async function POST(req: Request) {
  if (!(await allowShared(req, "xray", 8))) return tooMany();
  // Every check is kept for 90 days and reads outside services: a ceiling for everybody together, far above real use.
  if (!(await withinBudget("xray-checks", 2000, 86_400_000))) return tooMany();
  const b = (await req.json().catch(() => ({}))) as { url?: string; side?: string; usdc?: number; theirPrice?: number | null; market?: string };
  return handle(async () => {
    const side = b.side === "no" ? "no" : "yes";
    const usdc = Number(b.usdc);
    if (!(usdc >= 1 && usdc <= 10_000)) throw new Error(msg("pick an amount between $1 and $10,000"));
    const tp = b.theirPrice == null || (b.theirPrice as unknown) === "" ? null : Number(b.theirPrice);
    if (tp != null && !(tp > 0 && tp < 1)) throw new Error(msg("what they paid must be between 1¢ and 99¢"));
    const market = typeof b.market === "string" && /^[a-z0-9-]{3,200}$/i.test(b.market) ? b.market : undefined;
    const out = await checkLink({ url: String(b.url ?? "").slice(0, 400), side, usdc, theirPrice: tp, market });
    if ("id" in out) await countEvent("xray_check").catch(() => undefined);
    return out;
  });
}

export async function GET(req: Request) {
  if (!(await allowShared(req, "xray-read", 60))) return tooMany();
  const q = new URL(req.url).searchParams;
  return handle(async () => {
    const id = q.get("id"), receipt = q.get("receipt");
    const out = id ? await getCheck(id) : receipt ? await copyNow(receipt) : null;
    if (!out) throw new Error("not found");
    return out;
  });
}
