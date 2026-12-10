import type { Metadata } from "next";
import { SpotTracker } from "./ui/spot";
import { Shippori_Mincho, Instrument_Sans, IBM_Plex_Mono } from "next/font/google";
import { BRAND } from "@/lib/config";
import "./globals.css";

const display = Shippori_Mincho({ variable: "--font-display", weight: ["500", "700"], subsets: ["latin"] });
const sans = Instrument_Sans({ variable: "--font-body", subsets: ["latin"] });
const mono = IBM_Plex_Mono({ variable: "--font-num", weight: ["400", "500"], subsets: ["latin"] });

const SITE = BRAND.site || "https://www.miokuri.xyz";
const TITLE = `${BRAND.name} · AI copy trading for prediction markets & perps on Solana`;

export const metadata: Metadata = {
  metadataBase: new URL(SITE),
  // Only the home page's canonical; decision (/r) and creator (/c) pages set their own.
  alternates: { canonical: "/" },
  title: TITLE,
  description: BRAND.tagline,
  applicationName: BRAND.name,
  keywords: ["copy trading", "AI trading bot", "prediction markets", "Polymarket copy trading", "perps", "perpetual futures", "Solana", "pm-AMM", "copy trading bot"],
  // The preview image is ./opengraph-image.tsx (1200×630), attached by Next to every page that doesn't make its own.
  openGraph: { type: "website", siteName: BRAND.name, title: TITLE, description: BRAND.tagline, url: SITE },
  twitter: { card: "summary_large_image", title: TITLE, description: BRAND.tagline, site: `@${BRAND.x}`, creator: `@${BRAND.x}` },
};

/**
 * Structured data search engines and AI assistants read on every page: what Miokuri is (a web app) and who makes it.
 * The FAQ's structured data lives with the FAQ itself, on the home page (app/ui/faq.tsx).
 */
const JSON_LD = {
  "@context": "https://schema.org",
  "@graph": [
    { "@type": "Organization", "@id": `${SITE}/#org`, name: "PerkOS", url: SITE, sameAs: [`https://x.com/${BRAND.x}`] },
    {
      "@type": "WebApplication", "@id": `${SITE}/#app`, name: BRAND.name, url: SITE, description: BRAND.tagline,
      applicationCategory: "FinanceApplication", operatingSystem: "Web", publisher: { "@id": `${SITE}/#org` },
      offers: { "@type": "Offer", price: "0", priceCurrency: "USD", description: "Free to use; copying a Miokuri decision costs 1% of the trade, half of which goes back into the market's pool." },
    },
  ],
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en" className={`${display.variable} ${sans.variable} ${mono.variable} h-full antialiased`}>
      <body className="min-h-full">
        <SpotTracker />
        <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(JSON_LD).replace(/</g, "\\u003c") }} />
        {children}
      </body>
    </html>
  );
}
