import { BRAND } from "../config";
import type { LinkCheck } from "../xray";
import { amountOf, intentOf, paidOf, pickMarket, polymarketLinkOf, sideOf } from "./parse";
import type { Checker, Mention } from "./types";

/**
 * The two things Aun can check. Each one only reads public prices and returns a line; neither buys or signs.
 *  - miokuri-xray: Copy X-ray of a Polymarket market, in this process (lib/xray.ts checkLink: saved and hashed at /x/<id>).
 *  - tadashi-check: Tadashi's check of a stock token, over HTTP; Tadashi reads the text itself and seals a receipt.
 */
export const MIOKURI_END = "Cost check, not a prediction. NFA.";
export const TADASHI_END = "Info only, NFA. In-app buying not available to US persons.";

const c1 = (x: number) => `${(x * 100).toFixed(1)}¢`;
const pct = (x: number) => `${(x * 100).toFixed(1)}%`;
const SIDE = (s: "yes" | "no") => s.toUpperCase();

/** The lines for one Copy X-ray, longest first (the formatter keeps the first that fits). */
export function xrayLines(k: LinkCheck): string[] {
  const S = SIDE(k.side);
  const usd = `$${k.usdc.toLocaleString("en-US")}`;
  const share = k.share ?? (k.avg != null && k.cost != null ? Math.max(0, k.cost) / k.avg : null);
  const perpSide = k.perp ? (k.side === "yes" ? k.perp.perpYes : 1 - k.perp.perpYes) : null;
  const perp = k.perp && perpSide != null ? ` The ${k.perp.asset} perp implies ~${Math.round(perpSide * 100)}%.` : "";
  if (k.verdict === "no-book" || k.avg == null) return [`No sellers on ${S} right now.`];
  const base = `${S} costs ${c1(k.avg)} all in for ${usd}`;
  const gone = ` Gone on entry ${pct(share ?? 0)}.`;
  if (k.verdict === "too-late") {
    const head = `${BRAND.kanji} Too late. ${base}; they paid ${c1(k.theirPrice ?? 0)}.`;
    return [`${head}${gone}${perp}`, `${head}${gone}`, head];
  }
  if (k.verdict === "let-go") {
    const head = `${BRAND.kanji} Let go. ${base} vs the crowd's ${c1(k.mid)}.`;
    return [`${head}${gone}${perp}`, `${head}${gone}`, head];
  }
  const head = `Low cost to copy. ${base} vs the crowd's ${c1(k.mid)}.`;
  return [`${head}${perp}`, head];
}

export const miokuriXray = (site = BRAND.site || "https://www.miokuri.xyz"): Checker => ({
  id: "miokuri-xray",
  wants: (m) => intentOf(m) === "xray",
  async run(m) {
    const url = polymarketLinkOf(m);
    if (!url) return { product: "miokuri", lines: ["Reply with a Polymarket link and I'll X-ray it."], url: `${site}/x?s=xm`, disclaimer: MIOKURI_END };
    // Loaded here, not at the top: the X-ray module pulls in the desk's store, which Aun's parser and tests don't need.
    const { checkLink } = await import("../xray");
    const side = sideOf(m);
    const usdc = amountOf(m);
    const theirPrice = paidOf(m);
    let out = await checkLink({ url, side, usdc, theirPrice });
    if ("choose" in out) {
      // An event link: answer only when the post names exactly one of its markets; otherwise ask for that market's link.
      const slug = pickMarket(out.choose, m);
      if (!slug) return { product: "miokuri", lines: [`That event has ${out.total} markets. Reply with the market's own link and I'll X-ray it.`], url: `${site}/x?s=xm`, disclaimer: MIOKURI_END };
      out = await checkLink({ url, side, usdc, theirPrice, market: slug });
      if ("choose" in out) return { silent: "event still ambiguous" };
    }
    return { product: "miokuri", lines: xrayLines(out.check), url: `${site}/x/${out.id}?s=xm`, disclaimer: MIOKURI_END };
  },
});

/** Tadashi's answer (the agreed contract): a ready short line, a shorter one, and the receipt's link. */
interface TadashiAnswer {
  summary?: { url?: string; shortLine?: string; shortLineAlt?: string };
  replayed?: boolean;
  error?: string;
  hint?: string;
}

export const tadashiCheck = (a: { base?: string; key?: string; fetcher?: typeof fetch } = {}): Checker => ({
  id: "tadashi-check",
  wants: (m) => intentOf(m) === "check",
  async run(m: Mention) {
    const base = a.base ?? process.env.AUN_TADASHI_URL ?? "https://www.tadashi.app";
    const key = a.key ?? process.env.TADASHI_PARTNER_KEY ?? "";
    const text = m.text.replace(/(^|\s)@\w{1,15}/g, " ").replace(/\s+/g, " ").trim();
    const headers: Record<string, string> = { "content-type": "application/json" };
    if (key) headers["x-tadashi-key"] = key;
    const res = await (a.fetcher ?? fetch)(`${base}/api/receipts`, {
      method: "POST",
      headers,
      body: JSON.stringify({ text, idempotencyKey: `x:${m.id}`, source: "aun", requestedBy: { platform: "x", userId: m.authorId, handle: m.authorHandle, postId: m.id } }),
      signal: AbortSignal.timeout(15_000),
    });
    // 409: Tadashi is still sealing this one. 429 partner-rate: over its per-minute limit. Both: try again next run.
    if (res.status === 409) return { retry: true as const };
    if (res.status === 429) {
      const e = ((await res.clone().json().catch(() => ({}))) as TadashiAnswer).error;
      if (e === "partner-daily-cap") return { silent: "tadashi daily cap" };
      return { retry: true as const };
    }
    const j = (await res.json().catch(() => ({}))) as TadashiAnswer;
    if (res.status === 422) {
      // Tadashi couldn't read a stock or an amount: one line with its hint, so the person can ask again.
      return { product: "tadashi" as const, lines: [j.hint || "Try: check NVDA $500."], url: `${base}?s=aun`, disclaimer: TADASHI_END };
    }
    if (!res.ok || !j.summary?.url || !j.summary.shortLine) return { silent: `tadashi ${res.status} ${j.error ?? ""}`.trim() };
    // Tadashi's url already carries ?s=aun when the partner key is set; add it only when missing.
    const u = new URL(j.summary.url);
    // This link is published: only Tadashi's own pages.
    const site = (host: string) => host.replace(/^www\./, "");
    if (u.protocol !== "https:" || site(u.host) !== site(new URL(base).host)) return { silent: "tadashi link to another site" };
    if (!u.searchParams.has("s")) u.searchParams.set("s", "aun");
    const link = u.toString();
    return { product: "tadashi" as const, lines: [j.summary.shortLine, j.summary.shortLineAlt ?? ""].filter(Boolean), url: link, disclaimer: TADASHI_END };
  },
});

export const defaultCheckers = (): Checker[] => [miokuriXray(), tadashiCheck()];
