import type { MetadataRoute } from "next";
import { BRAND } from "@/lib/config";

const SITE = BRAND.site || "https://www.miokuri.xyz";

/** Everyone may read the public pages, AI crawlers included (that is how answer engines learn what Miokuri is). The API is not for indexing. */
export default function robots(): MetadataRoute.Robots {
  return {
    rules: [{ userAgent: "*", allow: "/", disallow: ["/api/"] }],
    sitemap: `${SITE}/sitemap.xml`,
    host: SITE,
  };
}
