import type { Field, Market, RuleChange, Value } from "./types";

const DAY_MS = 86_400_000;
/** Open for trading as usual. Anything else (reduce-only, post-only, paused, closed) limits what a person in it can do. */
export const usual = (status: Value) => typeof status === "string" && /^(active|open)$/i.test(status);

/**
 * Can this change hurt someone who is already in? Less leverage, more margin, a higher fee, a market that stops working as
 * usual, a question that pays by other words or on another day. The rest is kept in the record, marked as minor.
 */
export function isMajor(field: Field, from: Value, to: Value): boolean {
  switch (field) {
    case "listed": return to === false;
    case "status": return !usual(to);
    case "maxLeverage": return Number(to) < Number(from);
    case "maintenance": case "takerFee": case "makerFee": case "liquidationFee": return Number(to) > Number(from);
    case "fundingEvery": case "isolatedOnly": case "rules": case "source": return true;
    case "closes": return !(Math.abs(Date.parse(String(to)) - Date.parse(String(from))) < DAY_MS);
    case "dispute": return to === true;
    case "tiers": case "earnings": return false;
  }
}
/** A closing date that moves by minutes is a timetable being tidied, not a change of terms. */
const MOVED_MS = 3_600_000;

const same = (field: Field, a: Value, b: Value) => {
  if (typeof a === "number" && typeof b === "number") return Math.abs(a - b) <= 1e-9 * Math.max(1, Math.abs(a), Math.abs(b));
  if (field === "closes" && typeof a === "string" && typeof b === "string") return Math.abs(Date.parse(a) - Date.parse(b)) < MOVED_MS;
  return a === b;
};

/**
 * What differs between two readings of one market. Only fields present in both are compared: one that a source stopped
 * or started publishing says nothing about the market.
 */
export function diff(prev: Market, next: Market, at: string): RuleChange[] {
  const out: RuleChange[] = [];
  for (const field of Object.keys(next.terms) as Field[]) {
    if (!Object.hasOwn(prev.terms, field)) continue;
    const a = prev.terms[field] ?? null, b = next.terms[field] ?? null;
    if (same(field, a, b)) continue;
    let from = a, to = b;
    if (field === "rules") {
      if (prev.text == null || next.text == null) continue;
      [from, to] = excerpt(prev.text, next.text);
    }
    out.push({ at, venue: next.venue, id: next.id, name: next.name, field, from, to, major: isMajor(field, a, b) });
  }
  return out;
}

/** The text as compared: how it is spaced is not a change. */
export const plain = (s: string) => s.replace(/\s+/g, " ").trim();

/** The part of two texts that differs, with a few words on each side. Whole words, at most `max` characters. */
export function excerpt(a: string, b: string, around = 8, max = 420): [string, string] {
  const x = plain(a).split(" "), y = plain(b).split(" ");
  let i = 0;
  while (i < x.length && i < y.length && x[i] === y[i]) i++;
  let j = 0;
  while (j < x.length - i && j < y.length - i && x[x.length - 1 - j] === y[y.length - 1 - j]) j++;
  const cut = (w: string[]) => {
    const start = Math.max(0, i - around), end = Math.min(w.length, w.length - j + around);
    const s = w.slice(start, end).join(" ");
    return `${start > 0 ? "… " : ""}${s.length > max ? `${s.slice(0, max)}…` : s}${end < w.length && s.length <= max ? " …" : ""}`;
  };
  return [cut(x), cut(y)];
}
