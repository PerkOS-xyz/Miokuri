import { alertsFromEnv } from "@/lib/alerts";
import { MAX_SUBS } from "@/lib/alerts/run";
import { telegram } from "@/lib/alerts/telegram";
import { asLang, msg } from "@/lib/i18n";
import { isWallet } from "@/lib/positions";
import { allowShared, tooMany, withinSpend } from "@/lib/rate";

const json = (body: unknown, status = 200) => Response.json(body, { status, headers: { "cache-control": "no-store" } });

/** GET: are the alerts on? POST { wallet, lang }: a link, good for a day, that opens the bot and links the chat to that wallet. */
export async function GET() { return json({ telegram: alertsFromEnv() !== null }); }

export async function POST(req: Request) {
  const store = alertsFromEnv();
  if (!store) return json({ error: msg("Alerts aren't available right now.") }, 503);
  if (!(await allowShared(req, "alerts", 5))) return tooMany();
  const b = (await req.json().catch(() => null)) as { wallet?: unknown; lang?: unknown } | null;
  if (!isWallet(b?.wallet)) return json({ error: msg("That doesn't look like a Solana wallet address.") }, 400);
  try {
    if (!(await withinSpend("alert-links", 1000, 86_400_000)) || (await store.count()) >= MAX_SUBS) return json({ error: msg("Alerts are full right now. Try again tomorrow.") }, 503);
    const link = await telegram.link(await store.pending(b.wallet, asLang(b.lang)));
    if (link) return json({ link });
  } catch { /* the store didn't answer */ }
  return json({ error: msg("Alerts aren't available right now.") }, 503);
}
