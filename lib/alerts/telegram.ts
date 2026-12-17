import { createHash, timingSafeEqual } from "node:crypto";

/** Who carries the alerts to a person. Telegram today; another channel implements the same three things. */
export interface Channel {
  id: string;
  on(): boolean;
  /** "gone": the person blocked it or closed the chat, so nothing more should be sent there. */
  send(chat: string, text: string): Promise<"sent" | "gone" | "failed">;
  /** The address that opens it and links the chat to this token. Null when it can't be worked out right now. */
  link(token: string): Promise<string | null>;
}

// One setting: TELEGRAM_BOT_TOKEN, from @BotFather. The bot's name is asked to Telegram, and the secret its messages carry
// is worked out from the token, so there is no second value that can end up different in two places.
const token = () => process.env.TELEGRAM_BOT_TOKEN?.trim() ?? "";
const secret = () => createHash("sha256").update(`miokuri-webhook:${token()}`).digest("hex");

interface Answer<T> { ok: boolean; result?: T; error_code?: number; description?: string }
async function call<T>(method: string, body: object): Promise<Answer<T>> {
  try {
    const res = await fetch(`https://api.telegram.org/bot${token()}/${method}`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body), cache: "no-store", signal: AbortSignal.timeout(8000) });
    return (await res.json()) as Answer<T>;
  } catch {
    // The address of the call holds the token: the error that names it goes no further.
    return { ok: false, description: "no answer" };
  }
}

const g = globalThis as unknown as { __tgName?: string };
async function botName(): Promise<string | null> {
  if (g.__tgName) return g.__tgName;
  const me = await call<{ username?: string }>("getMe", {});
  return me.ok && me.result?.username ? (g.__tgName = me.result.username) : null;
}

export const telegram: Channel = {
  id: "telegram",
  on: () => token() !== "",
  async send(chat, text) {
    const r = await call("sendMessage", { chat_id: chat, text: text.slice(0, 4000), link_preview_options: { is_disabled: true } });
    if (r.ok) return "sent";
    return r.error_code === 403 || (r.error_code === 400 && /chat not found/i.test(r.description ?? "")) ? "gone" : "failed";
  },
  async link(t) { const name = await botName(); return name && `https://t.me/${name}?start=${t}`; },
};

/** Did Telegram send this? Only it knows the secret. */
export function fromTelegram(req: Request): boolean {
  const a = Buffer.from(req.headers.get("x-telegram-bot-api-secret-token") ?? ""), b = Buffer.from(secret());
  return telegram.on() && a.length === b.length && timingSafeEqual(a, b);
}

/** Tells Telegram where to deliver what people write to the bot. Returns what to remember, so it is done once per token and address. */
export const webhookMark = (url: string) => createHash("sha256").update(`${secret()}:${url}`).digest("hex").slice(0, 24);
export async function setWebhook(url: string): Promise<boolean> {
  const r = await call("setWebhook", { url, secret_token: secret(), allowed_updates: ["message"] });
  if (r.ok) await call("setMyCommands", { commands: [{ command: "stop", description: "Stop the alerts" }] });
  return r.ok;
}
