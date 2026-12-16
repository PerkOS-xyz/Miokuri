import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Shippori_Mincho, Instrument_Sans, IBM_Plex_Mono } from "next/font/google";
import { Aun } from "../ui/aun";
import { SiteFooter } from "../ui/site-footer";
import { LangProvider } from "../ui/i18n";
import { SpotTracker } from "../ui/spot";
import { BRAND } from "@/lib/config";
import { feeConfig } from "@/lib/fees";
import { LANGS, asLang, href, isLang, type T } from "@/lib/i18n";
import { getT } from "@/lib/i18n/dict";
import "../globals.css";

const display = Shippori_Mincho({ variable: "--font-display", weight: ["500", "700"], subsets: ["latin"] });
const sans = Instrument_Sans({ variable: "--font-body", subsets: ["latin"] });
const mono = IBM_Plex_Mono({ variable: "--font-num", weight: ["400", "500"], subsets: ["latin"] });

const SITE = BRAND.site || "https://www.miokuri.xyz";
const OG_LOCALE = { en: "en_US", es: "es_419", pt: "pt_BR", ja: "ja_JP" } as const;
const titleOf = (t: T) => `${BRAND.name} · ${t("AI copy trading for prediction markets & perps on Solana")}`;

/** One set of pages per language; any other first segment is a 404. */
export const generateStaticParams = () => LANGS.map((lang) => ({ lang }));

export async function generateMetadata({ params }: LayoutProps<"/[lang]">): Promise<Metadata> {
  const lang = asLang((await params).lang), t = getT(lang);
  const title = titleOf(t), description = t(BRAND.tagline);
  return {
    metadataBase: new URL(SITE),
    title,
    description,
    applicationName: BRAND.name,
    keywords: ["copy trading", "AI trading bot", "prediction markets", "Polymarket copy trading", "perps", "perpetual futures", "Solana", "pm-AMM", "copy trading bot"],
    // The preview image is ./opengraph-image.tsx (1200×630), attached by Next to every page that doesn't make its own.
    openGraph: { type: "website", siteName: BRAND.name, title, description, url: href(lang, "/"), locale: OG_LOCALE[lang] },
    twitter: { card: "summary_large_image", title, description, site: `@${BRAND.x}`, creator: `@${BRAND.x}` },
  };
}

/**
 * Structured data search engines and AI assistants read on every page: what Miokuri is (a web app) and who makes it.
 * The FAQ's structured data lives with the FAQ itself, on the home page (app/ui/faq.tsx).
 */
const jsonLd = (t: T) => ({
  "@context": "https://schema.org",
  "@graph": [
    { "@type": "Organization", "@id": `${SITE}/#org`, name: "PerkOS", url: SITE, sameAs: [`https://x.com/${BRAND.x}`] },
    {
      "@type": "WebApplication", "@id": `${SITE}/#app`, name: BRAND.name, url: SITE, description: t(BRAND.tagline), inLanguage: t.lang,
      applicationCategory: "FinanceApplication", operatingSystem: "Web", publisher: { "@id": `${SITE}/#org` },
      offers: { "@type": "Offer", price: "0", priceCurrency: "USD", description: t("Free to use; copying a Miokuri decision costs {fee}% of the trade.", { fee: feeConfig().bps / 100 }) },
    },
  ],
});

export default async function RootLayout({ children, params }: LayoutProps<"/[lang]">) {
  const { lang } = await params;
  if (!isLang(lang)) notFound();
  return (
    <html lang={lang} className={`${display.variable} ${sans.variable} ${mono.variable} h-full antialiased`}>
      <body className="min-h-full">
        <SpotTracker />
        <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd(getT(lang))).replace(/</g, "\\u003c") }} />
        <LangProvider lang={lang}>
          {children}
          <SiteFooter />
          <Aun />
        </LangProvider>
      </body>
    </html>
  );
}
