import type { MetadataRoute } from "next";
import { BRAND } from "@/lib/config";
import { LANGS, href } from "@/lib/i18n";
import { hydrate, load } from "@/lib/store";

const SITE = BRAND.site || "https://www.miokuri.xyz";

/** The absolute address of a page, and the same page in each language. */
const at = (path: string) => ({ url: path === "/" ? SITE : `${SITE}${path}`, alternates: { languages: Object.fromEntries(LANGS.map((l) => [l, l === "en" && path === "/" ? SITE : `${SITE}${href(l, path)}`])) } });

/**
 * The home page, the fixed pages, every creator page and the latest decision pages. Read from the desk at request time, so new
 * decisions and creators appear without a deploy. If the store can't be read, the fixed ones are still listed.
 */
export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const fixed: MetadataRoute.Sitemap = [
    { ...at("/"), changeFrequency: "hourly", priority: 1 },
    { ...at("/x"), changeFrequency: "monthly", priority: 0.8 },
    { ...at("/positions"), changeFrequency: "hourly", priority: 0.8 },
    ...["/how", "/contact", "/terms"].map((path) => ({ ...at(path), changeFrequency: "monthly" as const, priority: 0.5 })),
  ];
  try {
    await hydrate();
    const d = load();
    const creators = Object.entries(d.profiles).map(([wallet, p]) => ({ ...at(`/c/${wallet}`), lastModified: new Date(p.updatedAt), changeFrequency: "daily" as const, priority: 0.6 }));
    const decisions = d.receipts.slice(-150).reverse().map((r) => ({ ...at(`/r/${r.id}`), lastModified: new Date(r.ts), changeFrequency: "monthly" as const, priority: 0.4 }));
    return [...fixed, ...creators, ...decisions];
  } catch {
    return fixed;
  }
}
