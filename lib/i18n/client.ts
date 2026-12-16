import type { Dict, Lang } from "./index";

/**
 * The browser's copy of the translations: one file per language, fetched once and cached for good (its name changes
 * with its content), instead of a couple hundred kilobytes inside every page's HTML. English needs none.
 */
const LOAD: Record<Exclude<Lang, "en">, () => Promise<{ default: Dict }>> = {
  es: () => import("./es.json"),
  pt: () => import("./pt.json"),
  ja: () => import("./ja.json"),
};
const kept = new Map<Lang, Promise<Dict | null>>();
/** The same promise every time for a language, as React's use() needs. */
export function clientDict(lang: Lang): Promise<Dict | null> {
  let p = kept.get(lang);
  if (!p) {
    p = lang === "en" ? Promise.resolve(null) : LOAD[lang]().then((m) => m.default, () => { kept.delete(lang); return null; });
    kept.set(lang, p);
  }
  return p;
}
