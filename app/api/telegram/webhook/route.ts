import { alertsFromEnv } from "@/lib/alerts";
import { MAX_SUBS } from "@/lib/alerts/run";
import { isToken } from "@/lib/alerts/store";
import { fromTelegram, telegram } from "@/lib/alerts/telegram";
import { botWords } from "@/lib/alerts/words";
import { asLang } from "@/lib/i18n";
import { getT } from "@/lib/i18n/dict";

interface Update { message?: { chat?: { id?: number; type?: string }; text?: string; from?: { language_code?: string } } }

/** What people write to the bot, delivered by Telegram. "/start <token>" links the chat; "/stop" ends the alerts. Private chats only. */
export async function POST(req: Request) {
  const store = alertsFromEnv();
  if (!store || !fromTelegram(req)) return new Response("forbidden", { status: 403 });
  const m = ((await req.json().catch(() => null)) as Update | null)?.message, id = m?.chat?.id;
  if (typeof id !== "number" || m?.chat?.type !== "private") return Response.json({ ok: true });
  const chat = String(id), text = (m.text ?? "").trim(), t = getT(asLang(m.from?.language_code?.slice(0, 2)));
  try {
    const token = /^\/start(?:@\w+)?\s+(\S+)$/.exec(text)?.[1];
    if (isToken(token)) {
      // A chat that already has one only changes its wallet: it takes no new place.
      const has = (await store.all()).some((s) => s.chat === chat);
      if (!has && (await store.count()) >= MAX_SUBS) { await telegram.send(chat, botWords.full(t)); return Response.json({ ok: true }); }
      const sub = await store.open(token, chat);
      await telegram.send(chat, sub ? botWords.linked(getT(sub.lang), sub.wallet) : botWords.help(t));
    } else if (/^\/stop\b/.test(text)) {
      const was = await store.close(chat);
      await telegram.send(chat, botWords.stopped(was ? getT(was.lang) : t));
    } else await telegram.send(chat, botWords.help(t));
  } catch {
    // Telegram delivers it again: a /stop is never lost because the store was down for a moment.
    return new Response("try again", { status: 503 });
  }
  return Response.json({ ok: true });
}
