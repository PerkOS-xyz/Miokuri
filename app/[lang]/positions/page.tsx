import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { Track } from "@/app/ui/track";
import { BRAND } from "@/lib/config";
import { alternates, asLang, href } from "@/lib/i18n";
import { getT } from "@/lib/i18n/dict";
import { freeCalls } from "@/lib/x402/gate";
import { PRICE_USD } from "@/lib/x402/price";
import { PositionsForm } from "./form";
import { RuleLog } from "./rule-log";

type Props = { params: Promise<{ lang: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const lang = asLang((await params).lang), t = getT(lang);
  const title = `${t("Position check: your open perps and predictions on Solana")} · ${BRAND.name}`;
  const description = t("Paste a Solana wallet: see its open perps and predictions together, how far each is from liquidation, what closing costs now, and whether the market's rules changed.");
  return { title, description, alternates: alternates(lang, "/positions"), openGraph: { title, description, url: href(lang, "/positions") } };
}

/** The position check: what a wallet holds open on Solana mainnet, in both markets, and what deserves a look in it. */
export default async function PositionsPage({ params }: Props) {
  const lang = asLang((await params).lang), t = getT(lang), free = freeCalls();
  return (
    <main className="mx-auto max-w-[760px] px-5 pb-24 pt-10">
      <Link href={href(lang, "/")} className="text-[13px] text-mute hover:text-paper">← {BRAND.name} · {t(BRAND.descriptor)}</Link>
      <p className="mt-8 text-[12.5px] uppercase tracking-[0.14em] text-sol">{t("Position check")} · Solana mainnet</p>
      <h1 className="mt-2 font-display text-[34px] leading-tight sm:text-[42px]">{t("Is what you have open still what you signed up for?")}</h1>
      <p className="mt-4 text-[15px] leading-relaxed text-mute">
        {t("Before you copy a trade, {brand} works out what it really costs. This does the same for what you already hold: paste a Solana wallet and see its open perps and predictions together, how close each one is to being closed by force, what getting out costs now, and whether the market changed its rules.", { brand: BRAND.name })}
      </p>
      <Track e="positions_view" />
      <PositionsForm />
      <p className="mt-4 text-[12px] leading-relaxed text-dim">{t("Real positions, read from public data: you don't connect a wallet, nothing is signed and nothing is bought or sold. It states facts; what to do is your call. Not financial advice.")}</p>
      <Suspense fallback={<p className="mt-14 text-[13px] text-dim">{t("Reading the record of rule changes…")}</p>}><RuleLog lang={lang} /></Suspense>
      <section className="mt-14 border-t border-line pt-8" id="api">
        <h2 className="font-display text-[24px] text-paper">{t("For programs and agents")}</h2>
        <p className="mt-3 text-[14px] leading-relaxed text-mute">{t("The same answers as data. {free} calls a day are free, without an account or a key. Past that, each call costs ${price} in USDC on Solana, paid by the program itself with x402.", { free: free.program, price: PRICE_USD })}</p>
        <pre className="mt-4 overflow-x-auto rounded-xl border border-line bg-ink-2/60 p-4 text-[12.5px] leading-relaxed text-paper">{`GET ${BRAND.site || "https://www.miokuri.xyz"}/api/positions?wallet=<address>&lang=${lang}\nGET ${BRAND.site || "https://www.miokuri.xyz"}/api/rules?since=2026-12-17&venue=phoenix`}</pre>
      </section>
    </main>
  );
}
