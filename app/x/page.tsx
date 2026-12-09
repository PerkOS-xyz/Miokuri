import type { Metadata } from "next";
import { Track } from "@/app/ui/track";
import Link from "next/link";
import { BRAND } from "@/lib/config";
import { XRAY_LATE, XRAY_LATE_SHARE, XRAY_MAX_COST, XRAY_MAX_SHARE } from "@/lib/xray-math";
import { XrayForm } from "./form";

export const metadata: Metadata = {
  title: `Copy X-ray: what copying costs right now · ${BRAND.name}`,
  description: "Paste a Polymarket link: see what copying that trade costs right now, all in, before you sign anything.",
  alternates: { canonical: "/x" },
};

/** Copy X-ray: paste a trade you saw, see what copying it costs now. */
export default function XrayPage() {
  return (
    <main className="mx-auto max-w-[760px] px-5 pb-24 pt-10">
      <Link href="/" className="text-[13px] text-mute hover:text-paper">← {BRAND.name} · {BRAND.descriptor}</Link>
      <p className="mt-8 text-[12.5px] uppercase tracking-[0.14em] text-sol">Copy X-ray</p>
      <h1 className="mt-2 font-display text-[34px] leading-tight sm:text-[42px]">What would copying it cost, right now?</h1>
      <p className="mt-4 text-[15px] leading-relaxed text-mute">
        Saw someone&apos;s trade on Polymarket or on X? Paste the market. {BRAND.name} reads the live order book, adds the market&apos;s fee and
        what your order would move the price, and compares it with the crowd&apos;s own price. If getting in costs more
        than {Math.round(XRAY_MAX_SHARE * 100)}% of your money or {Math.round(XRAY_MAX_COST * 100)} points, or you&apos;d pay {Math.round(XRAY_LATE * 100)}¢ (or {Math.round(XRAY_LATE_SHARE * 100)}%) more a share than they paid, it says {BRAND.kanji}: let it go.
      </p>
      <Track e="xray_view" />
      <XrayForm />
      <p className="mt-4 text-[12px] leading-relaxed text-dim">Reads public prices only: nothing is bought, no wallet needed. A cost check, not a prediction, and not financial advice. Each check is saved with a SHA-256 fingerprint so the card you share can&apos;t be edited.</p>
    </main>
  );
}
