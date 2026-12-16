import type { Metadata } from "next";
import { Track, TrackedLink } from "@/app/ui/track";
import Link from "next/link";
import { headers } from "next/headers";
import { notFound } from "next/navigation";
import { connection } from "next/server";
import { BRAND } from "@/lib/config";
import { sideWord } from "@/lib/explain";
import { alternates, asLang, href } from "@/lib/i18n";
import { getT } from "@/lib/i18n/dict";
import { utcStamp } from "@/lib/receipt-page";
import { getCheck } from "@/lib/xray";
import { Rich } from "@/app/ui/rich";
import { TwoMarketsBlock } from "@/app/ui/two-markets";
import { OnSolana } from "@/app/ui/on-solana";
import { LINK_WORDS, XRAY_LATE, XRAY_LATE_SHARE, XRAY_MAX_COST, XRAY_MAX_SHARE } from "@/lib/xray-math";

export const instant = false;

type Props = { params: Promise<{ lang: string; id: string }>; searchParams?: Promise<{ s?: string | string[] }> };
const c1 = (x: number) => `${(x * 100).toFixed(1)}¢`;
const usd = (x: number) => `$${x.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  await connection();
  const { lang: l, id } = await params, lang = asLang(l), t = getT(lang);
  const x = await getCheck(id);
  if (!x) return { title: `${BRAND.name} · ${t("check not found")}` };
  const w = LINK_WORDS[x.check.verdict];
  const title = `${w.seal ? BRAND.kanji + " " : ""}${t(w.word)} · ${x.check.question.replace(/\?$/, "")}?`;
  const by = t("Copy X-ray by {brand}.", { brand: BRAND.name }), path = `/x/${x.id}`;
  const description = x.check.avg != null ? `${t("{side} costs {price} a share all in for {usd}, against the crowd's {crowd}.", { side: sideWord(x.check.side, t), price: c1(x.check.avg), usd: usd(x.check.usdc), crowd: c1(x.check.mid) })} ${by}` : by;
  return { title, description, alternates: alternates(lang, path), openGraph: { title, description, url: href(lang, path) }, twitter: { card: "summary_large_image", title, description, site: `@${BRAND.x}` } };
}

/** One saved Copy X-ray: the verdict on the cost of copying, the numbers behind it, and its fingerprint. */
export default async function CheckPage({ params, searchParams }: Props) {
  await connection();
  const { lang: l, id } = await params, lang = asLang(l), t = getT(lang);
  const x = await getCheck(id);
  if (!x) notFound();
  const k = x.check, w = LINK_WORDS[k.verdict], S = sideWord(k.side, t);
  const fromAun = (await searchParams)?.s === "xm";
  const h = await headers();
  const host = h.get("x-forwarded-host") ?? h.get("host") ?? "";
  const origin = BRAND.site || (host ? `${host.startsWith("localhost") ? "http" : "https"}://${host}` : "");
  const pct = k.share != null ? (k.share * 100).toFixed(1) : null;
  const text = k.verdict === "low-cost" ? (pct != null ? t("Copying {side} here costs {pct}% of the money up front, all in. Checked before signing:", { side: S, pct }) : t("Copying {side} here costs little up front, all in. Checked before signing:", { side: S }))
    : k.verdict === "too-late" ? t("Too late to copy this one: {late} a share more than they paid, all in.", { late: c1(k.late ?? 0) })
    : k.verdict === "let-go" ? (pct != null ? t("Let it go: getting in costs {pct}% of the money against the crowd's own price.", { pct }) : t("Let it go: getting in costs too much against the crowd's own price.")) : t("Nobody is selling this side right now.");
  const share = `https://x.com/intent/tweet?text=${encodeURIComponent(text)}&url=${encodeURIComponent(`${origin}${href(lang, `/x/${x.id}`)}`)}&via=${BRAND.x}`;
  const partial = k.filledUsdc < k.usdc - 0.01;
  // One cost number in dollars: what is gone on entry against the crowd's price, fee and spread together.
  const costUsd = k.avg != null ? Math.max(0, k.shares * (k.avg - k.mid)) : null;
  const shareOf = k.share ?? (k.avg != null && k.cost != null ? Math.max(0, k.cost) / k.avg : null);
  const spent = k.filledUsdc + k.feeUsdc;
  // The cheapest seller can sit below the crowd's middle price: then getting in costs nothing against it.
  const below = k.cost != null && k.cost < 0;
  const costLine = below ? t("nothing: the cheapest seller is {gap} under the crowd's price||right side of a row: the cost", { gap: c1(-k.cost!) })
    : costUsd != null && shareOf != null ? t("{cost} of your {spent} ({share}%)", { cost: usd(costUsd), spent: usd(spent), share: (shareOf * 100).toFixed(1) }) : "";
  const maxShare = Math.round(XRAY_MAX_SHARE * 100);
  const breakEven = (p: number) => (p < 0.1 ? `${(p * 100).toFixed(1)}%` : `${Math.round(p * 100)}%`);
  const mirrorBuy = k.mirror?.receiptId && (k.mirror.outcome === "COPIED" || k.mirror.outcome === "PAPER");
  return (
    <main className="mx-auto max-w-[760px] px-5 pb-24 pt-10">
      <Track e="check_view" />
      {fromAun && <Track e="check_view_xm" />}
      <Link href={href(lang, "/x")} className="text-[13px] text-mute hover:text-paper">← Copy X-ray · {BRAND.name}</Link>
      <p className="mt-8 text-[12.5px] uppercase tracking-[0.14em] text-sol">Copy X-ray · {utcStamp(k.at, t)}</p>
      <h1 className="mt-2 font-display text-[30px] leading-tight sm:text-[36px]">{k.question.replace(/\?$/, "")}?</h1>
      <p className={`mt-4 text-[26px] font-medium ${w.good ? "text-go" : "text-paper"}`}>{w.seal ? `${BRAND.kanji} ` : ""}{t(w.word)}<span className="text-[16px] font-normal text-mute"> · {t("copying {side} with {usd}", { side: S, usd: usd(k.usdc) })}</span></p>
      <p className="mt-1 text-[15px] text-mute">
        {k.verdict === "low-cost" && (below
          ? t("Getting in costs nothing: the cheapest seller is {gap} under the crowd's price, so it's under the {max}% line.", { gap: c1(-k.cost!), max: maxShare })
          : t("Getting in costs {cost} against the crowd's own price: fee and spread together, under the {max}% line.", { cost: costLine, max: maxShare }))}
        {k.verdict === "let-go" && (k.cost != null && k.cost > XRAY_MAX_COST
          ? t("Getting in costs {cost} against the crowd's own price, more than {max} points before the trade even starts.", { cost: costLine, max: Math.round(XRAY_MAX_COST * 100) })
          : t("Getting in costs {cost} against the crowd's own price, more than {max}% of the money before the trade even starts.", { cost: costLine, max: maxShare }))}
        {k.verdict === "too-late" && k.late != null && !!k.theirPrice && t("You'd pay {late} a share more than they did, {pct}% more ({maxLate}¢ or {maxPct}% more is too late): their trade isn't the one you'd get.", {
          late: c1(k.late), pct: Math.round((k.late / k.theirPrice) * 100), maxLate: Math.round(XRAY_LATE * 100), maxPct: Math.round(XRAY_LATE_SHARE * 100),
        })}
        {k.verdict === "no-book" && t("Nobody is selling {side} on the order book right now.", { side: S })}
      </p>

      <section className="mt-8 rounded-2xl border border-line p-5">
        <p className="text-[12.5px] text-mute">{t("The math, at the moment of the check")}</p>
        <ul className="num mt-3 space-y-2 text-[14px]">
          <li className="flex justify-between gap-4"><span className="font-sans text-mute">{t("The crowd's price for {side} (middle of the book)", { side: S })}</span><span className="text-src">{c1(k.mid)}</span></li>
          {k.best != null && <li className="flex justify-between gap-4"><span className="font-sans text-mute">{t("Cheapest seller")}</span><span className="text-paper">{c1(k.best)}</span></li>}
          {k.avg != null && <li className="flex justify-between gap-4"><span className="font-sans text-mute">{t("What you'd pay a share, all in")}</span><span className="text-paper">{c1(k.avg)}</span></li>}
          <li className="flex justify-between gap-4"><span className="font-sans text-mute">{k.feeRate > 0 ? t("Market fee (rate {rate})", { rate: k.feeRate }) : t("Market fee")}</span><span className="text-paper">{k.feeRate > 0 ? usd(k.feeUsdc) : t("none listed||the market lists no fee")}</span></li>
          {costUsd != null && <li className="flex justify-between gap-4"><span className="font-sans text-mute">{t("Cost, all in, against the crowd's price")}</span><span className="text-paper">{costLine}</span></li>}
          {k.theirPrice != null && <li className="flex justify-between gap-4"><span className="font-sans text-mute">{t("What they paid · you'd pay more by")}</span><span className="text-paper">{c1(k.theirPrice)} · {k.late != null ? c1(k.late) : "—"}</span></li>}
          {k.avg != null && <li className="flex justify-between gap-4"><span className="font-sans text-mute">{t("{side} must happen more often than||left side of a row; the right side says: 43% to break even", { side: S })}</span><span className="text-paper">{t("{chance} to break even||right side of a row; the left side says: YES must happen more often than", { chance: breakEven(k.avg) })}</span></li>}
        </ul>
        {partial && <p className="mt-3 text-[12.5px] text-mute">{t("Only {filled} of the {usd} could be filled from the sellers on the book.", { filled: usd(k.filledUsdc), usd: usd(k.usdc) })}</p>}
      </section>

      {k.perp && <TwoMarketsBlock data={k.perp} side={k.side} />}
      {k.solana && <OnSolana q={k.solana} side={k.side} />}

      <section className="mt-4 rounded-2xl border border-line p-5 text-[14px] leading-relaxed text-mute">
        {k.mirror ? (
          <p>{t("{brand} mirrors this market on Solana.", { brand: BRAND.name })}{" "}
            {k.mirror.receiptId
              ? <Rich text={mirrorBuy ? t("Its latest decision there: <a>it bought {side} (receipt {id})</a>, with a live answer to whether it's still worth copying.", { side: sideWord(k.mirror.side ?? "", t), id: k.mirror.receiptId }) : t("Its latest decision there: <a>it let a trade go (receipt {id})</a>.", { id: k.mirror.receiptId })}
                tags={{ a: (c) => <Link className="link text-paper" href={href(lang, `/r/${k.mirror!.receiptId}`)}>{c}</Link> }} />
              : t("No decision there yet.")}</p>
        ) : (
          <p>{t("Opinion only: {brand} doesn't trade this market. It mirrors a handful of Polymarket questions on Solana and copies only when the edge survives every cost; this check is the same arithmetic, on someone else's market.", { brand: BRAND.name })}</p>
        )}
      </section>

      <section className="mt-4 rounded-2xl border border-line p-5">
        <p className="text-[12.5px] text-mute">{t("Fingerprint")}</p>
        <p className="num mt-2 break-all text-[12px] text-paper">SHA-256 {x.root}</p>
        <p className="mt-2 text-[12px] text-dim">{t("The check is saved as it was and hashed, so this card can't be edited after the fact.")} <a className="link" href={`/api/xray?id=${x.id}`}>{t("The raw check")}</a> · <a className="link" href={k.url} target="_blank" rel="noreferrer">{t("The market on Polymarket ↗")}</a></p>
      </section>

      <div className="mt-6 flex flex-wrap items-center gap-3">
        <TrackedLink e="share_click" external href={share} className="rounded-xl bg-paper px-5 py-2.5 text-[14px] font-medium text-ink hover:opacity-90">{t("Share on X")}</TrackedLink>
        <Link href={href(lang, `/x?url=${encodeURIComponent(k.url)}`)} className="rounded-xl border border-line px-4 py-2.5 text-[13.5px] text-paper hover:border-paper/60">{t("Check it again now")}</Link>
        <Link href={href(lang, "/x")} className="rounded-xl border border-line px-4 py-2.5 text-[13.5px] text-paper hover:border-paper/60">{t("X-ray another link")}</Link>
      </div>
      <footer className="mt-12 border-t border-line pt-5 text-[12px] leading-relaxed text-dim">{t("Public prices from Polymarket at the time shown; they move. {brand} adds up costs; it doesn't predict outcomes or give financial advice.", { brand: BRAND.name })}</footer>
    </main>
  );
}
