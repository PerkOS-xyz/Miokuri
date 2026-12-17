"use client";

import Link from "next/link";
import { BRAND } from "@/lib/config";
import { NET } from "@/lib/network";
import { useHref, useT } from "./i18n";
import { LangSwitch } from "./lang-switch";

/** On every page: where to read how it works, how to reach us, the terms, and the language. */
export function SiteFooter() {
  const t = useT(), h = useHref();
  const link = "text-mute hover:text-paper";
  return (
    <footer className="border-t border-line">
      <div className="mx-auto flex max-w-[1280px] flex-wrap items-center gap-x-6 gap-y-4 px-5 py-8 text-[13px]">
        <p className="text-dim"><span className="font-display text-paper">{BRAND.kanji} {BRAND.name}</span> · {t(BRAND.builtBy)}</p>
        <nav className="flex flex-wrap gap-x-5 gap-y-2" aria-label={t("Site")}>
          <Link href={h("/x")} className={link}>Copy X-ray</Link>
          <Link href={h("/positions")} className={link}>{t("Position check")}</Link>
          <Link href={h("/how")} className={link}>{t("How it works")}</Link>
          <Link href={h("/contact")} className={link}>{t("Contact")}</Link>
          <Link href={h("/terms")} className={link}>{t("Terms")}</Link>
        </nav>
        <div className="ml-auto"><LangSwitch /></div>
        <p className="w-full text-[11.5px] leading-relaxed text-dim">
          {NET.testMoney ? t("Miokuri runs on Solana devnet with test money that has no value.") : t("Miokuri runs on Solana mainnet with real USDC from your own wallet.")}{" "}
          {t("It calculates costs and keeps a record. It is not financial advice.")}
        </p>
      </div>
    </footer>
  );
}
