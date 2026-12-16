import type { Metadata } from "next";
import { Track } from "@/app/ui/track";
import Link from "next/link";
import { BRAND } from "@/lib/config";
import { alternates, asLang, href } from "@/lib/i18n";
import { getT } from "@/lib/i18n/dict";
import { XRAY_LATE, XRAY_LATE_SHARE, XRAY_MAX_COST, XRAY_MAX_SHARE } from "@/lib/xray-math";
import { XrayForm } from "./form";

type Props = { params: Promise<{ lang: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const lang = asLang((await params).lang), t = getT(lang);
  const title = `${t("Copy X-ray: what copying costs right now")} · ${BRAND.name}`;
  const description = t("Paste a Polymarket link: see what copying that trade costs right now, all in, before you sign anything.");
  return { title, description, alternates: alternates(lang, "/x"), openGraph: { title, description, url: href(lang, "/x") } };
}

/** Copy X-ray: paste a trade you saw, see what copying it costs now. */
export default async function XrayPage({ params }: Props) {
  const lang = asLang((await params).lang), t = getT(lang);
  return (
    <main className="mx-auto max-w-[760px] px-5 pb-24 pt-10">
      <Link href={href(lang, "/")} className="text-[13px] text-mute hover:text-paper">← {BRAND.name} · {t(BRAND.descriptor)}</Link>
      <p className="mt-8 text-[12.5px] uppercase tracking-[0.14em] text-sol">Copy X-ray</p>
      <h1 className="mt-2 font-display text-[34px] leading-tight sm:text-[42px]">{t("What would copying it cost, right now?")}</h1>
      <p className="mt-4 text-[15px] leading-relaxed text-mute">
        {t("Saw someone's trade on Polymarket or on X? Paste the market. {brand} reads the live order book, adds the market's fee and what your order would move the price, and compares it with the crowd's own price. If getting in costs more than {share}% of your money or {points} points, or you'd pay {late}¢ (or {lateShare}%) more a share than they paid, it says {kanji}: let it go.", {
          brand: BRAND.name, kanji: BRAND.kanji, share: Math.round(XRAY_MAX_SHARE * 100), points: Math.round(XRAY_MAX_COST * 100), late: Math.round(XRAY_LATE * 100), lateShare: Math.round(XRAY_LATE_SHARE * 100),
        })}
      </p>
      <Track e="xray_view" />
      <XrayForm />
      <p className="mt-4 text-[12px] leading-relaxed text-dim">{t("Reads public prices only: nothing is bought, no wallet needed. A cost check, not a prediction, and not financial advice. Each check is saved with a SHA-256 fingerprint so the card you share can't be edited.")}</p>
    </main>
  );
}
