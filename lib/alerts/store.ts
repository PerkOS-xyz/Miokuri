import { randomBytes } from "node:crypto";
import { isLang, type Lang } from "../i18n";
import type { RedisClient } from "../stores/redis";

/** One chat that asked to be told about one wallet. Nothing else about the person is kept. */
export interface Sub { id: string; chat: string; wallet: string; lang: Lang; createdAt: string }
/** What was already told, and when each half of the wallet was last read. Kept apart from the subscription, so saving it never brings back one that just ended. */
export interface Memory { sent: Record<string, number>; at: number; predictionsAt: number }

const K = "miokuri:alerts:v1", SUBS = `${K}:subs`, CHATS = `${K}:chats`, MEMORY = `${K}:memory`, HOOK = `${K}:webhook`, PASS = `${K}:pass`;
const link = (token: string) => `${K}:link:${token}`;
const LINK_SECONDS = 86_400;
export const isToken = (x: unknown): x is string => typeof x === "string" && /^[a-f0-9]{24}$/.test(x);
const read = <T>(raw: unknown): T | null => { try { return raw ? (JSON.parse(String(raw)) as T) : null; } catch { return null; } };

export interface AlertStore {
  /** A link that works once, for a day. */
  pending(wallet: string, lang: Lang): Promise<string>;
  /** Links the chat to what the token was made for. One wallet per chat: a new one takes the place of the old. Null: that token is not valid. */
  open(token: string, chat: string): Promise<Sub | null>;
  close(chat: string): Promise<Sub | null>;
  all(): Promise<Sub[]>;
  count(): Promise<number>;
  memory(): Promise<Map<string, Memory>>;
  remember(id: string, m: Memory): Promise<void>;
  webhook(): Promise<string | null>;
  webhookSet(mark: string): Promise<void>;
  /** True for one pass at a time. */
  start(seconds: number): Promise<boolean>;
}

export function alertStore(r: RedisClient): AlertStore {
  const sub = async (id: unknown) => (id ? read<Sub>((await r.cmd<string[]>(["HMGET", SUBS, String(id)]))?.[0]) : null);
  const drop = async (s: Sub) => { await r.cmd(["HDEL", SUBS, s.id]); await r.cmd(["HDEL", MEMORY, s.id]); };
  const ofChat = async (chat: string) => sub((await r.cmd<string[]>(["HMGET", CHATS, chat]))?.[0]);
  return {
    async pending(wallet, lang) {
      const token = randomBytes(12).toString("hex");
      await r.cmd(["SET", link(token), JSON.stringify({ wallet, lang }), "EX", LINK_SECONDS]);
      return token;
    },
    async open(token, chat) {
      const was = await ofChat(chat);
      // Pressed twice, or delivered twice by Telegram.
      if (was?.id === token) return was;
      const p = read<{ wallet: string; lang: string }>(await r.cmd<string>(["GET", link(token)]));
      if (!p) return null;
      const s: Sub = { id: token, chat, wallet: p.wallet, lang: isLang(p.lang) ? p.lang : "en", createdAt: new Date().toISOString() };
      await r.cmd(["HSET", SUBS, s.id, JSON.stringify(s)]);
      await r.cmd(["HSET", CHATS, chat, s.id]);
      await r.cmd(["DEL", link(token)]);
      if (was) await drop(was);
      return s;
    },
    async close(chat) {
      const was = await ofChat(chat);
      if (was) await drop(was);
      await r.cmd(["HDEL", CHATS, chat]);
      return was;
    },
    all: async () => ((await r.cmd<unknown[]>(["HVALS", SUBS])) ?? []).map((x) => read<Sub>(x)).filter((x): x is Sub => !!x?.chat),
    count: async () => Number((await r.cmd<number>(["HLEN", SUBS])) ?? 0),
    async memory() {
      const raw = (await r.cmd<string[]>(["HGETALL", MEMORY])) ?? [], out = new Map<string, Memory>();
      for (let i = 0; i + 1 < raw.length; i += 2) { const m = read<Memory>(raw[i + 1]); if (m?.sent) out.set(raw[i], m); }
      return out;
    },
    async remember(id, m) { await r.cmd(["HSET", MEMORY, id, JSON.stringify(m)]); },
    webhook: () => r.cmd<string>(["GET", HOOK]),
    async webhookSet(mark) { await r.cmd(["SET", HOOK, mark]); },
    start: async (seconds) => (await r.cmd<string>(["SET", PASS, 1, "NX", "EX", seconds])) === "OK",
  };
}
