import type { MetadataRoute } from "next";
import { BRAND } from "@/lib/config";
import { hydrate, load } from "@/lib/store";

const SITE = BRAND.site || "https://www.miokuri.xyz";

/**
 * The home page, every creator page and the latest decision pages. Read from the desk at request time, so new
 * decisions and creators appear without a deploy. If the store can't be read, the home page is still listed.
 */
export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const home: MetadataRoute.Sitemap = [{ url: SITE, changeFrequency: "hourly", priority: 1 }];
  try {
    await hydrate();
    const d = load();
    const creators = Object.entries(d.profiles).map(([wallet, p]) => ({ url: `${SITE}/c/${wallet}`, lastModified: new Date(p.updatedAt), changeFrequency: "daily" as const, priority: 0.6 }));
    const decisions = d.receipts.slice(-150).reverse().map((r) => ({ url: `${SITE}/r/${r.id}`, lastModified: new Date(r.ts), changeFrequency: "monthly" as const, priority: 0.4 }));
    return [...home, ...creators, ...decisions];
  } catch {
    return home;
  }
}
