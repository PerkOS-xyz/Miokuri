import type { Metadata } from "next";
import { Shippori_Mincho, Instrument_Sans, IBM_Plex_Mono } from "next/font/google";
import { BRAND } from "@/lib/config";
import "./globals.css";

const display = Shippori_Mincho({ variable: "--font-display", weight: ["500", "700"], subsets: ["latin"] });
const sans = Instrument_Sans({ variable: "--font-body", subsets: ["latin"] });
const mono = IBM_Plex_Mono({ variable: "--font-num", weight: ["400", "500"], subsets: ["latin"] });

export const metadata: Metadata = {
  ...(BRAND.site ? { metadataBase: new URL(BRAND.site), alternates: { canonical: "/" } } : {}),
  title: `${BRAND.name} · ${BRAND.descriptor}`,
  description: BRAND.tagline,
  openGraph: { title: `${BRAND.name} · ${BRAND.descriptor}`, description: BRAND.tagline, images: [{ url: "/brand/miokuri-avatar-512.webp", width: 512, height: 512 }], ...(BRAND.site ? { url: BRAND.site } : {}) },
  twitter: { card: "summary", images: ["/brand/miokuri-avatar-512.webp"], site: `@${BRAND.x}`, creator: `@${BRAND.x}` },
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en" className={`${display.variable} ${sans.variable} ${mono.variable} h-full antialiased`}>
      <body className="min-h-full">{children}</body>
    </html>
  );
}
