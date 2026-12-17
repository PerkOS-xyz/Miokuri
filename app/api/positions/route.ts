import { countEvent } from "@/lib/funnel";
import { asLang } from "@/lib/i18n";
import { getT } from "@/lib/i18n/dict";
import { checkWallet } from "@/lib/positions/check";
import { isWallet } from "@/lib/positions";
import { allow, tooMany } from "@/lib/rate";
import { flagWord } from "@/lib/rules/words";
import { apiError, gate } from "@/lib/x402/gate";

export const maxDuration = 30;

/** GET ?wallet=<address>&lang=en: the open perps and predictions of a Solana wallet, and what deserves a look in each. Reads only. */
export async function GET(req: Request) {
  if (!allow(req, "positions", 20)) return tooMany();
  const q = new URL(req.url).searchParams, wallet = (q.get("wallet") ?? "").trim(), t = getT(asLang(q.get("lang")));
  if (!isWallet(wallet)) return apiError("invalid-wallet", "Send ?wallet= with a Solana wallet address.", 400);
  return gate(req, async () => {
    const c = await checkWallet(wallet);
    // No market answered: there is nothing to say, and nothing to charge for.
    if (c.sources.every((s) => !s.ok)) return apiError("unavailable", "None of the markets answered right now. Try again in a minute.", 503, { "retry-after": "30" });
    await countEvent("positions_check").catch(() => undefined);
    return { body: { wallet: c.wallet, at: c.at, count: c.positions.length, sources: c.sources, rules: { read: c.rulesRead, watchingSince: c.watchingSince }, positions: c.positions.map(({ position, flags }) => ({ ...position, notes: flags.map((f) => ({ ...f, text: flagWord(f, t) })) })), disclaimer: "Facts read from public data. Not financial advice." } };
  });
}
