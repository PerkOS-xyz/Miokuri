import { parsePolymarketLink } from "../xray-math";
import type { Mention } from "./types";

/**
 * Reading a mention, with patterns only (no model): which product it asks for, the Polymarket link, the side, the
 * amount and what the trader paid. When something isn't there it isn't guessed (side: YES, amount: $100).
 */
export type Intent = "xray" | "check" | null;

const strip = (t: string) => t.replace(/(^|\s)@\w{1,15}/g, " ").replace(/https?:\/\/\S+/g, " ").replace(/\s+/g, " ").trim();

/** "x-ray"/"xray" or a Polymarket link → Copy X-ray; "check"/"cuánto…cuesta" → Tadashi; anything else → no answer. */
export function intentOf(m: Pick<Mention, "text" | "urls">): Intent {
  const t = m.text.toLowerCase();
  if (/\bx-?ray\b/.test(t) || m.urls.some((u) => parsePolymarketLink(u))) return "xray";
  if (/\bcheck\b/.test(t) || /cu[aá]nto\b.*\bcuesta|\bcost(s)?\b.*\$/.test(t)) return "check";
  return null;
}

/** The Polymarket link: in the mention first, then in the post it replies to or quotes. */
export function polymarketLinkOf(m: Pick<Mention, "urls" | "parent">): string | null {
  return m.urls.find((u) => parsePolymarketLink(u)) ?? m.parent?.urls.find((u) => parsePolymarketLink(u)) ?? null;
}

/** "YES"/"NO" written in capitals (so the English word "no" isn't read as a side), mention first. Default YES. */
export function sideOf(m: Pick<Mention, "text" | "parent">): "yes" | "no" {
  const pick = (t: string) => { const x = strip(t).match(/\b(YES|NO)\b/); return x ? (x[1] === "NO" ? "no" : "yes") : null; };
  return pick(m.text) ?? (m.parent ? pick(m.parent.text) : null) ?? "yes";
}

/** "$500", "$1.5k" in the mention itself (not the parent, whose dollars are usually the market's price levels). Default $100. */
export function amountOf(m: Pick<Mention, "text">): number {
  const x = strip(m.text).match(/\$\s?(\d[\d,]*(?:\.\d+)?)\s?(k)?\b/i);
  if (!x) return 100;
  const v = Number(x[1].replace(/,/g, "")) * (x[2] ? 1000 : 1);
  return v >= 1 && v <= 10_000 ? Math.round(v) : 100;
}

/** What the trader paid: "paid 30¢", "at 30c", "@ 30 cents", "bought YES at 0.30". Null when not said. */
export function paidOf(m: Pick<Mention, "text" | "parent">): number | null {
  const read = (t: string) => {
    const s = strip(t);
    const c = s.match(/\b(?:paid|at|@)\s*(\d{1,2}(?:\.\d)?)\s?(?:¢|c\b|cents?\b)/i);
    if (c) return Number(c[1]) / 100;
    const d = s.match(/\b(?:paid|at|@)\s*0?\.(\d{1,3})\b/i);
    if (d) return Number(`0.${d[1]}`);
    return null;
  };
  const p = read(m.text) ?? (m.parent ? read(m.parent.text) : null);
  return p != null && p > 0 && p < 1 ? p : null;
}

/**
 * An event link holds several markets: pick one only when the post names exactly one of them (a price level like
 * "$60,000"/"60k", or the words that set that market apart from the others). Otherwise null, and the bot asks for the market's own link.
 */
export function pickMarket(choices: { slug: string; question: string }[], m: Pick<Mention, "text" | "parent">): string | null {
  const text = strip(`${m.text} ${m.parent?.text ?? ""}`).toLowerCase();
  const levels = [...text.matchAll(/\$?\s?(\d[\d,]*(?:\.\d+)?)\s?(k)?\b/g)].map((x) => Number(x[1].replace(/,/g, "")) * (x[2] ? 1000 : 1)).filter((v) => v >= 1);
  const byLevel = choices.filter((c) => {
    const q = c.question.match(/\$\s?(\d[\d,]*(?:\.\d+)?)\s?(k)?/i);
    const lv = q ? Number(q[1].replace(/,/g, "")) * (q[2] ? 1000 : 1) : null;
    return lv != null && levels.includes(lv);
  });
  if (byLevel.length === 1) return byLevel[0].slug;
  // Words that set a market apart from the others in the same event (words every market shares say nothing).
  const STOP = new Set(["will", "there", "be", "the", "by", "after", "before", "than", "more", "less", "this", "that", "with", "from", "into", "over", "under", "end", "of"]);
  const words = (s: string) => new Set(s.toLowerCase().replace(/[^a-z0-9 ]/g, " ").split(/\s+/).filter((w) => w.length > 2 && !STOP.has(w) && !/^\d{4}$/.test(w)));
  const sets = choices.map((c) => words(c.question));
  const tw = words(text);
  const scored = choices.map((c, i) => {
    const own = [...sets[i]].filter((w) => !sets.every((o) => o.has(w)));
    const hit = own.filter((w) => tw.has(w)).length;
    return { slug: c.slug, hit, share: own.length ? hit / own.length : 0 };
  }).filter((x) => x.hit >= 1 && x.share >= 0.5);
  if (scored.length === 0) return null;
  const best = Math.max(...scored.map((x) => x.share));
  const top = scored.filter((x) => x.share === best);
  return top.length === 1 ? top[0].slug : null;
}
