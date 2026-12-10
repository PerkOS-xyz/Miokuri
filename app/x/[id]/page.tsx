import type { Metadata } from "next";
import { Track, TrackedLink } from "@/app/ui/track";
import Link from "next/link";
import { headers } from "next/headers";
import { notFound } from "next/navigation";
import { connection } from "next/server";
import { BRAND } from "@/lib/config";
import { getCheck } from "@/lib/xray";
import { TwoMarketsBlock } from "@/app/ui/two-markets";
import { OnSolana } from "@/app/ui/on-solana";
import { LINK_WORDS, XRAY_LATE, XRAY_LATE_SHARE, XRAY_MAX_COST, XRAY_MAX_SHARE } from "@/lib/xray-math";

export const instant = false;

type Props = { params: Promise<{ id: string }>; searchParams?: Promise<{ s?: string | string[] }> };
const c1 = (x: number) => `${(x * 100).toFixed(1)}¢`;
const usd = (x: number) => `$${x.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  await connection();
  const x = await getCheck((await params).id);
  if (!x) return { title: `${BRAND.name} · check not found` };
  const w = LINK_WORDS[x.check.verdict];
  const title = `${w.seal ? BRAND.kanji + " " : ""}${w.word} · ${x.check.question.replace(/\?$/, "")}?`;
  const description = x.check.avg != null ? `${x.check.side.toUpperCase()} costs ${c1(x.check.avg)} a share all in for ${usd(x.check.usdc)}, against the crowd's ${c1(x.check.mid)}. Copy X-ray by ${BRAND.name}.` : `Copy X-ray by ${BRAND.name}.`;
  return { title, description, alternates: { canonical: `/x/${x.id}` }, openGraph: { title, description, url: `/x/${x.id}` }, twitter: { card: "summary_large_image", title, description, site: `@${BRAND.x}` } };
}

/** One saved Copy X-ray: the verdict on the cost of copying, the numbers behind it, and its fingerprint. */
export default async function CheckPage({ params, searchParams }: Props) {
  await connection();
  const x = await getCheck((await params).id);
  if (!x) notFound();
  const k = x.check, w = LINK_WORDS[k.verdict], S = k.side.toUpperCase();
  const fromAun = (await searchParams)?.s === "xm";
  const h = await headers();
  const host = h.get("x-forwarded-host") ?? h.get("host") ?? "";
  const origin = BRAND.site || (host ? `${host.startsWith("localhost") ? "http" : "https"}://${host}` : "");
  const text = k.verdict === "low-cost" ? `Copying ${S} here costs ${k.share != null ? `${(k.share * 100).toFixed(1)}% of the money` : "little"} up front, all in. Checked before signing:`
    : k.verdict === "too-late" ? `Too late to copy this one: ${k.late != null ? c1(k.late) : ""} a share more than they paid, all in.`
    : k.verdict === "let-go" ? `Let it go: getting in costs ${k.share != null ? `${(k.share * 100).toFixed(1)}% of the money` : "too much"} against the crowd's own price.` : "Nobody is selling this side right now.";
  const share = `https://x.com/intent/tweet?text=${encodeURIComponent(text)}&url=${encodeURIComponent(`${origin}/x/${x.id}`)}&via=${BRAND.x}`;
  const partial = k.filledUsdc < k.usdc - 0.01;
  // One cost number in dollars: what is gone on entry against the crowd's price, fee and spread together.
  const costUsd = k.avg != null ? Math.max(0, k.shares * (k.avg - k.mid)) : null;
  const shareOf = k.share ?? (k.avg != null && k.cost != null ? Math.max(0, k.cost) / k.avg : null);
  const spent = k.filledUsdc + k.feeUsdc;
  // The cheapest seller can sit below the crowd's middle price: then getting in costs nothing against it.
  const below = k.cost != null && k.cost < 0;
  const costLine = below ? `nothing: the cheapest seller is ${c1(-k.cost!)} under the crowd's price` : costUsd != null ? `${usd(costUsd)} of your ${usd(spent)}${shareOf != null ? ` (${(shareOf * 100).toFixed(1)}%)` : ""}` : "";
  const breakEven = (p: number) => (p < 0.1 ? `${(p * 100).toFixed(1)}%` : `${Math.round(p * 100)}%`);
  const mirrorBuy = k.mirror?.receiptId && (k.mirror.outcome === "COPIED" || k.mirror.outcome === "PAPER");
  return (
    <main className="mx-auto max-w-[760px] px-5 pb-24 pt-10">
      <Track e="check_view" />
      {fromAun && <Track e="check_view_xm" />}
      <Link href="/x" className="text-[13px] text-mute hover:text-paper">← Copy X-ray · {BRAND.name}</Link>
      <p className="mt-8 text-[12.5px] uppercase tracking-[0.14em] text-sol">Copy X-ray · {new Date(k.at).toUTCString().replace(/:\d\d GMT/, " UTC")}</p>
      <h1 className="mt-2 font-display text-[30px] leading-tight sm:text-[36px]">{k.question.replace(/\?$/, "")}?</h1>
      <p className={`mt-4 text-[26px] font-medium ${w.good ? "text-go" : "text-paper"}`}>{w.seal ? `${BRAND.kanji} ` : ""}{w.word}<span className="text-[16px] font-normal text-mute"> · copying {S} with {usd(k.usdc)}</span></p>
      <p className="mt-1 text-[15px] text-mute">
        {k.verdict === "low-cost" && (below ? <>Getting in costs {costLine}, so it&apos;s under the {Math.round(XRAY_MAX_SHARE * 100)}% line.</> : <>Getting in costs {costLine} against the crowd&apos;s own price: fee and spread together, under the {Math.round(XRAY_MAX_SHARE * 100)}% line.</>)}
        {k.verdict === "let-go" && <>Getting in costs {costLine} against the crowd&apos;s own price{k.cost != null && k.cost > XRAY_MAX_COST ? `, more than ${Math.round(XRAY_MAX_COST * 100)} points` : `, more than ${Math.round(XRAY_MAX_SHARE * 100)}% of the money`} before the trade even starts.</>}
        {k.verdict === "too-late" && <>You&apos;d pay {k.late != null ? c1(k.late) : ""} a share more than they did{k.late != null && k.theirPrice ? `, ${Math.round((k.late / k.theirPrice) * 100)}% more` : ""} ({Math.round(XRAY_LATE * 100)}¢ or {Math.round(XRAY_LATE_SHARE * 100)}% more is too late): their trade isn&apos;t the one you&apos;d get.</>}
        {k.verdict === "no-book" && <>Nobody is selling {S} on the order book right now.</>}
      </p>

      <section className="mt-8 rounded-2xl border border-line p-5">
        <p className="text-[12.5px] text-mute">The math, at the moment of the check</p>
        <ul className="num mt-3 space-y-2 text-[14px]">
          <li className="flex justify-between gap-4"><span className="font-sans text-mute">The crowd&apos;s price for {S} (middle of the book)</span><span className="text-src">{c1(k.mid)}</span></li>
          {k.best != null && <li className="flex justify-between gap-4"><span className="font-sans text-mute">Cheapest seller</span><span className="text-paper">{c1(k.best)}</span></li>}
          {k.avg != null && <li className="flex justify-between gap-4"><span className="font-sans text-mute">What you&apos;d pay a share, all in</span><span className="text-paper">{c1(k.avg)}</span></li>}
          <li className="flex justify-between gap-4"><span className="font-sans text-mute">Market fee{k.feeRate > 0 ? ` (rate ${k.feeRate})` : ""}</span><span className="text-paper">{k.feeRate > 0 ? usd(k.feeUsdc) : "none listed"}</span></li>
          {costUsd != null && <li className="flex justify-between gap-4"><span className="font-sans text-mute">Cost, all in, against the crowd&apos;s price</span><span className="text-paper">{costLine}</span></li>}
          {k.theirPrice != null && <li className="flex justify-between gap-4"><span className="font-sans text-mute">What they paid · you&apos;d pay more by</span><span className="text-paper">{c1(k.theirPrice)} · {k.late != null ? c1(k.late) : "—"}</span></li>}
          {k.avg != null && <li className="flex justify-between gap-4"><span className="font-sans text-mute">{S} must happen more often than</span><span className="text-paper">{breakEven(k.avg)} to break even</span></li>}
        </ul>
        {partial && <p className="mt-3 text-[12.5px] text-mute">Only {usd(k.filledUsdc)} of the {usd(k.usdc)} could be filled from the sellers on the book.</p>}
      </section>

      {k.perp && <TwoMarketsBlock t={k.perp} side={k.side} />}
      {k.solana && <OnSolana q={k.solana} side={k.side} />}

      <section className="mt-4 rounded-2xl border border-line p-5 text-[14px] leading-relaxed text-mute">
        {k.mirror ? (
          <p>{BRAND.name} mirrors this market on Solana.{" "}
            {k.mirror.receiptId ? <>Its latest decision there: <Link className="link text-paper" href={`/r/${k.mirror.receiptId}`}>{mirrorBuy ? `it bought ${k.mirror.side?.toUpperCase()}` : "it let a trade go"} (receipt {k.mirror.receiptId})</Link>{mirrorBuy ? ", with a live answer to whether it's still worth copying." : "."}</> : "No decision there yet."}</p>
        ) : (
          <p>Opinion only: {BRAND.name} doesn&apos;t trade this market. It mirrors a handful of Polymarket questions on Solana and copies only when the edge survives every cost; this check is the same arithmetic, on someone else&apos;s market.</p>
        )}
      </section>

      <section className="mt-4 rounded-2xl border border-line p-5">
        <p className="text-[12.5px] text-mute">Fingerprint</p>
        <p className="num mt-2 break-all text-[12px] text-paper">SHA-256 {x.root}</p>
        <p className="mt-2 text-[12px] text-dim">The check is saved as it was and hashed, so this card can&apos;t be edited after the fact. <a className="link" href={`/api/xray?id=${x.id}`}>The raw check</a> · <a className="link" href={k.url} target="_blank" rel="noreferrer">The market on Polymarket ↗</a></p>
      </section>

      <div className="mt-6 flex flex-wrap items-center gap-3">
        <TrackedLink e="share_click" external href={share} className="rounded-xl bg-paper px-5 py-2.5 text-[14px] font-medium text-ink hover:opacity-90">Share on X</TrackedLink>
        <Link href={`/x?url=${encodeURIComponent(k.url)}`} className="rounded-xl border border-line px-4 py-2.5 text-[13.5px] text-paper hover:border-paper/60">Check it again now</Link>
        <Link href="/x" className="rounded-xl border border-line px-4 py-2.5 text-[13.5px] text-paper hover:border-paper/60">X-ray another link</Link>
      </div>
      <footer className="mt-12 border-t border-line pt-5 text-[12px] leading-relaxed text-dim">Public prices from Polymarket at the time shown; they move. {BRAND.name} adds up costs; it doesn&apos;t predict outcomes or give financial advice.</footer>
    </main>
  );
}
