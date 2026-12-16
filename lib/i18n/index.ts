/**
 * Languages. The English text lives in the code, inside t("…"); each other language is one JSON file that maps that
 * English text to its translation (lib/i18n/<lang>.json). tests/i18n.test.mjs reads every t("…") in the code and fails
 * when a language lacks one, when a {value} or a <tag> got lost, or when a translation has no text left in the code.
 *
 *   t("Copy this trade")                                   plain text
 *   t("{n} of {total} left", { n: 2, total: 5 })           values
 *   t.n(n, "{n} wallet copied it", "{n} wallets copied it") one or many ({n} is filled in)
 *   t("Close||market state")                               what follows || is a note for translators, never shown
 *   msg("Copied")                                          marks text kept in a table; show it later with t(row.name)
 *   <Rich text={t("Read <b>this</b>")} tags={{ b: … }} />  markup inside a sentence (app/ui/i18n.tsx)
 *
 * What stays in English everywhere: market questions (Polymarket's own words), a receipt's hashed text, crew names.
 * English pages keep their old addresses (/r/…, /x/…); the others carry the language first (/es/r/…).
 */
export const LANGS = ["en", "es", "pt", "ja"] as const;
export type Lang = (typeof LANGS)[number];
export const isLang = (x: unknown): x is Lang => typeof x === "string" && (LANGS as readonly string[]).includes(x);
export const asLang = (x: unknown): Lang => (isLang(x) ? x : "en");
export const LOCALE: Record<Lang, string> = { en: "en-US", es: "es-419", pt: "pt-BR", ja: "ja-JP" };
export const LANG_NAME: Record<Lang, string> = { en: "English", es: "Español", pt: "Português", ja: "日本語" };

export type Dict = Record<string, string>;
export type Vars = Record<string, string | number>;
export interface T {
  (text: string, vars?: Vars): string;
  /** One or many: picks the text by `n` and fills {n} in. */
  n(n: number, one: string, many: string, vars?: Vars): string;
  lang: Lang;
}

/** Marks a text for the translators without translating it here. */
export const msg = (text: string) => text;

export function makeT(lang: Lang, dict?: Dict | null): T {
  const t = ((text: string, vars?: Vars) => {
    const own = dict && Object.hasOwn(dict, text) ? dict[text] : null;
    const s = own ?? text.replace(/\|\|[^|]*$/, "");
    return vars ? s.replace(/\{(\w+)\}/g, (all, k: string) => (Object.hasOwn(vars, k) ? String(vars[k]) : all)) : s;
  }) as T;
  t.n = (n, one, many, vars) => t(n === 1 ? one : many, { n, ...vars });
  t.lang = lang;
  return t;
}
/** English, for code that runs without a page (tests, receipts, the X bot). */
export const EN = makeT("en");

const PREFIX = /^\/(en|es|pt|ja)(?=\/|$)/;
/** A path without its language: "/es/x" → "/x". */
export const bare = (path: string) => path.replace(PREFIX, "") || "/";
/** The address of a page in a language: English has no prefix. Keeps the query and the #anchor. */
export function href(lang: Lang, path: string): string {
  if (!path.startsWith("/")) return path;
  const p = path.replace(PREFIX, "") || "/";
  const full = p.startsWith("/") ? p : `/${p}`; // "/es?x=1" leaves "?x=1"
  return lang === "en" ? full : `/${lang}${full === "/" ? "" : full.replace(/^\/(?=[?#])/, "")}`;
}
/** The same page in every language, for search engines. */
export const alternates = (lang: Lang, path: string) => ({
  canonical: href(lang, path),
  languages: { ...Object.fromEntries(LANGS.map((l) => [l, href(l, path)])), "x-default": href("en", path) },
});
