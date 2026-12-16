import { NextResponse, type NextFetchEvent, type NextRequest } from "next/server";
import { pageDoor } from "@/lib/door";
import { bare, href, isLang, type Lang } from "@/lib/i18n";

/**
 * Languages, the day's free pages and real 404s, before a page renders.
 *
 * English pages have no prefix (/x, /r/…), so every link shared before there were other languages still works; they are
 * served from app/[lang] with lang = "en". The others carry it (/es/x). A person whose saved choice, or whose browser,
 * asks for another language is sent to it; crawlers send no Accept-Language and get the address they asked for.
 *
 * Decision and creator pages stream (Next 16 cache components), so the status is sent before the page can call
 * notFound(); checking here first keeps search engines and link previews from treating an unknown id as a live page.
 */
export async function proxy(request: NextRequest, event: NextFetchEvent) {
  const { pathname } = request.nextUrl;
  const first = pathname.split("/")[1];
  const path = bare(pathname);
  const image = path.includes("opengraph-image");
  if (!isLang(first) && !image && request.method === "GET") {
    const want = wanted(request);
    if (want !== "en") {
      const to = request.nextUrl.clone();
      to.pathname = href(want, path);
      const res = NextResponse.redirect(to);
      // The answer depends on the visitor, so no shared cache may keep it.
      res.headers.set("cache-control", "private, no-store");
      return res;
    }
  }
  const lang: Lang = isLang(first) ? first : "en";
  // Past the day's free pages: one click for a person, "tomorrow" for a program (lib/door.ts).
  const instead = await pageDoor(request, lang, (work) => event.waitUntil(work));
  if (instead) return instead;
  const [, kind, id, more] = path.split("/");
  if ((kind === "c" || kind === "r") && id && !more && !(await exists(kind, id))) return gone(lang, kind);
  if (isLang(first)) return NextResponse.next();
  const inner = request.nextUrl.clone();
  inner.pathname = `/en${path === "/" ? "" : path}`;
  return NextResponse.rewrite(inner);
}

/** The visitor's language: what they picked here before, or the first of their browser's that Miokuri speaks. */
function wanted(request: NextRequest): Lang {
  const saved = request.cookies.get("lang")?.value;
  if (isLang(saved)) return saved;
  const asked = (request.headers.get("accept-language") ?? "").toLowerCase().split(",").map((p) => p.trim().slice(0, 2));
  return asked.find(isLang) ?? "en";
}

async function exists(kind: "c" | "r", id: string): Promise<boolean> {
  try {
    const { findReceipt, hydrate, load } = await import("@/lib/store");
    await hydrate();
    const d = load();
    if (kind === "c") {
      const { PublicKey } = await import("@solana/web3.js");
      try { return !!d.profiles[new PublicKey(id).toBase58()]; } catch { return false; }
    }
    // In the window, kept whole under its own key after leaving it, or (early decisions) only in the compact archive.
    return /^r\d{1,7}-\d{1,9}$/.test(id) && (d.receipts.some((r) => r.id === id) || (d.archive ?? []).some((a) => a.id === id) || !!(await findReceipt(id)));
  } catch {
    // The store didn't answer: let the page render and decide.
    return true;
  }
}

const GONE: Record<Lang, { title: string; r: string; c: string; back: string }> = {
  en: { title: "Not found", r: "No decision here", c: "No creator here", back: "Back to Miokuri" },
  es: { title: "No encontrado", r: "Aquí no hay ninguna decisión", c: "Aquí no hay ningún creador", back: "Volver a Miokuri" },
  pt: { title: "Não encontrado", r: "Não há nenhuma decisão aqui", c: "Não há nenhum criador aqui", back: "Voltar ao Miokuri" },
  ja: { title: "見つかりません", r: "この判断は見つかりません", c: "このクリエイターは見つかりません", back: "Miokuriに戻る" },
};
function gone(lang: Lang, kind: "c" | "r") {
  const w = GONE[lang];
  return new NextResponse(
    `<!doctype html><html lang="${lang}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><title>${w.title} · Miokuri</title></head>` +
    `<body style="margin:0;min-height:100vh;display:grid;place-items:center;background:#0B0A12;color:#F2EFF8;font-family:system-ui,sans-serif">` +
    `<div style="text-align:center"><p style="font-size:14px;color:#A7A2B8">404</p><h1 style="font-weight:500">${w[kind]}</h1>` +
    `<p><a href="${href(lang, "/")}" style="color:#14F195">${w.back}</a></p></div></body></html>`,
    { status: 404, headers: { "content-type": "text/html; charset=utf-8" } },
  );
}

// Every page: not Next's own files, the API, or a file with an extension.
export const config = { matcher: ["/((?!_next|api|.*\\..*).*)"] };
