import { createHash } from "node:crypto";
import { NextResponse, type NextRequest } from "next/server";
import { createDoor, secondsToTomorrow, type Limits } from "./access/door";
import { readPass } from "./access/pass";
import { bare, href, type Lang } from "./i18n";
import { clientKey } from "./rate";
import { redisFromEnv, type RedisClient } from "./stores/redis";

/**
 * How many pages a visitor reads a day for free, and what happens after. The counting is lib/access/door.ts, the same
 * file Tadashi uses; this one says which of Miokuri's pages count and what each visitor is told.
 *
 *   a person        reads on; past 300 pages a day from one browser, one click and another 300
 *   search engines  2,000 a day per address, then "come back tomorrow"
 *   a program       100 pages a day, then "come back tomorrow"
 *
 * Checking a decision is never counted: /api/receipt answers everyone, and so do the pages that explain the desk. The
 * desk trades test money today, so there is no price to ask a program for; when it has one (lib/access/door.ts knows
 * nothing about money), it goes in `pastTheFreePages`, as in Tadashi.
 */
const env = (name: string, otherwise: number) => { const n = Number(process.env[name]); return Number.isFinite(n) && n > 0 ? Math.floor(n) : otherwise; };
export const limits = (): Limits => ({ program: env("PAGES_PER_DAY_PROGRAM", 100), person: env("PAGES_PER_DAY_PERSON", 300), address: env("PAGES_PER_DAY_ADDRESS", 3000), search: env("PAGES_PER_DAY_SEARCH", 2000) });

export const PASS_COOKIE = "mk_pass";
/** Signs the pass of a person who presses Continue. Without a secret there are no passes, and nobody is counted. */
export const passSecret = () => process.env.SESSION_SECRET || process.env.CRON_SECRET || process.env.ADMIN_TOKEN || "";

/** The pages that count: the desk, a decision, a creator, the copy check and the position check. */
export const counted = (pathname: string) => /^\/(?:x|positions|[cr]\/[^/]+|x\/[^/]+)?\/?$/.test(bare(pathname));

// One command per page: add one, and let the counter forget itself.
const COUNT = "local n = redis.call('INCR', KEYS[1]) if n == 1 then redis.call('EXPIRE', KEYS[1], ARGV[1]) end return n";
let redis: RedisClient | null | undefined;
const store = () => (redis ??= redisFromEnv());
const hash = (s: string) => createHash("sha256").update(`miokuri-door:${passSecret()}:${s}`).digest("base64url").slice(0, 22);
const door = createDoor({ count: async (key, ttl) => Number((await store()!.cmd<number>(["EVAL", COUNT, 1, `door:${key}`, ttl])) ?? 0), hash, limits });

/** Null: the page is served. Otherwise, what this visitor gets in its place. */
export async function pageDoor(request: NextRequest, lang: Lang, later: (work: Promise<unknown>) => void): Promise<NextResponse | null> {
  if (process.env.PAGES_DOOR === "off" || !passSecret() || !store() || (request.method !== "GET" && request.method !== "HEAD") || !counted(request.nextUrl.pathname)) return null;
  // Next gets ready the links on screen with its own requests, and takes their mark off before this code sees them. What
  // is left is what the browser writes: a page a person opens is a "document", a request made by a page is "empty".
  const byThePage = request.headers.get("sec-fetch-dest") === "empty" && request.headers.get("sec-fetch-site") === "same-origin";
  const { over, kind } = await door.ask({ byThePage, address: clientKey(request), userAgent: request.headers.get("user-agent"), pass: readPass(passSecret(), request.cookies.get(PASS_COOKIE)?.value) }, later);
  if (!over) return null;
  const headers = { "retry-after": String(secondsToTomorrow(new Date())), "cache-control": "no-store", vary: "Accept" };
  if (kind === "person" && (request.headers.get("accept") ?? "").includes("text/html")) {
    return new NextResponse(personPage(lang, request.nextUrl.pathname + request.nextUrl.search), { status: 429, headers: { ...headers, "content-type": "text/html; charset=utf-8" } });
  }
  return NextResponse.json({ error: `Miokuri's pages are free up to ${limits()[kind]} a day from one address, and you have read them. They start again at 00:00 UTC. Checking a decision is always open: /api/receipt/<id>` }, { status: 429, headers });
}

const WORDS: Record<Lang, { title: string; body: string; go: string; program: string; docs: string }> = {
  en: { title: "Keep reading", body: "Many pages were opened from your connection today. If you are a person, press Continue and keep going: it is free.", go: "Continue", program: "Are you running a program? Its free pages for today are used, and they start again at 00:00 UTC. Checking a decision is always open.", docs: "How it works" },
  es: { title: "Sigue leyendo", body: "Hoy se abrieron muchas páginas desde tu conexión. Si eres una persona, toca Continuar y sigue: es gratis.", go: "Continuar", program: "¿Usas un programa? Sus páginas gratis de hoy se acabaron y empiezan de nuevo a las 00:00 UTC. Verificar una decisión siempre está abierto.", docs: "Cómo funciona" },
  pt: { title: "Continue lendo", body: "Muitas páginas foram abertas da sua conexão hoje. Se você é uma pessoa, toque em Continuar e siga: é grátis.", go: "Continuar", program: "Usa um programa? As páginas grátis de hoje acabaram e recomeçam às 00:00 UTC. Verificar uma decisão está sempre aberto.", docs: "Como funciona" },
  ja: { title: "続きを読む", body: "本日、お使いの接続から多くのページが開かれました。人が閲覧している場合は「続ける」を押してください。無料です。", go: "続ける", program: "プログラムをお使いですか？本日の無料ページは終了しました。00:00 UTCに再開します。判断の検証はいつでもできます。", docs: "仕組み" },
};
const esc = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

/** What a person sees: one button. No script, so it works in any browser. */
export function personPage(lang: Lang, to: string) {
  const w = WORDS[lang];
  return `<!doctype html><html lang="${lang}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><title>${w.title} · Miokuri</title></head>` +
    `<body style="margin:0;min-height:100vh;display:grid;place-items:center;background:#0B0A12;color:#F2EFF8;font:16px/1.6 system-ui,sans-serif"><main style="max-width:27rem;padding:24px">` +
    `<h1 style="font-size:28px;line-height:1.2;font-weight:600;margin:0 0 12px">${w.title}</h1><p style="margin:0 0 24px;color:#CFCBDD">${w.body}</p>` +
    `<form action="/api/pass"><input type="hidden" name="to" value="${esc(to)}"><button style="font:inherit;font-weight:600;min-height:48px;padding:0 28px;border:0;border-radius:12px;background:#14F195;color:#0B0A12;cursor:pointer">${w.go}</button></form>` +
    `<p style="margin:32px 0 0;padding-top:20px;border-top:1px solid #2a2638;font-size:14px;color:#A7A2B8">${w.program} <a href="${href(lang, "/how")}" style="color:#14F195">${w.docs}</a></p></main></body></html>`;
}
