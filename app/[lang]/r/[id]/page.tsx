import { NET } from "@/lib/network";
import { ReceiptSeal } from "@/app/ui/receipt-seal";
import { Track, TrackedLink } from "@/app/ui/track";
import type { Metadata } from "next";
import Link from "next/link";
import { headers } from "next/headers";
import { notFound } from "next/navigation";
import { connection } from "next/server";
import { BRAND } from "@/lib/config";
import { points, sideWord } from "@/lib/explain";
import { alternates, asLang, href, msg, type T } from "@/lib/i18n";
import { getT } from "@/lib/i18n/dict";
import { archivedPage, receiptPage, receiptSummary, signedPts as pts, utcStamp } from "@/lib/receipt-page";
import { Verify } from "@/app/ui/extras";
import { Rich } from "@/app/ui/rich";
import { copyNow } from "@/lib/xray";
import { TwoMarketsBlock } from "@/app/ui/two-markets";
import { OnSolana } from "@/app/ui/on-solana";

/** Rendered per request with the desk's live data (what X fetches when the link is shared), so it may block. */
export const instant = false;

type Props = { params: Promise<{ lang: string; id: string }> };
const shortQ = (q: string) => q.replace(/\?$/, "");
// One decimal, like the copy card (51.5¢ there must not read as 51¢ here).
const cents = (x: number) => `${(x * 100).toFixed(1)}¢`;
const c1 = (x: number) => `${(x * 100).toFixed(1)}¢`;

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  await connection();
  const { lang: l, id } = await params, lang = asLang(l), t = getT(lang), path = `/r/${id}`;
  const p = await receiptPage(id, t);
  if (!p) {
    const a = await archivedPage(id, t);
    return a ? { title: `${BRAND.name} · ${a.word} · ${shortQ(a.question)}`, alternates: alternates(lang, path), robots: { index: false } } : { title: `${BRAND.name} · ${t("decision not found")}` };
  }
  const title = `${BRAND.name} · ${p.word} · ${shortQ(p.question)}`;
  const description = receiptSummary(p, t);
  // Its own canonical: without it the decision would inherit the home page's and read as a duplicate of it.
  return { title, description, alternates: alternates(lang, path), openGraph: { title, description, url: href(lang, path) }, twitter: { card: "summary_large_image", title, description, site: `@${BRAND.x}` } };
}

/**
 * One decision, shareable: the question, what Miokuri decided and why, the math, how it looks at today's price, and
 * how to check it on Solana without trusting Miokuri.
 */
export default async function DecisionPage({ params }: Props) {
  await connection();
  const { lang: l, id } = await params, lang = asLang(l), t = getT(lang);
  const p = await receiptPage(id, t);
  if (!p) {
    const a = await archivedPage(id, t);
    if (!a) notFound();
    return (
      <main className="mx-auto max-w-[760px] px-5 pb-24 pt-10">
        <Link href={href(lang, "/")} className="text-[13px] text-mute hover:text-paper">← {BRAND.name} · {t(BRAND.descriptor)}</Link>
        <p className="mt-8 text-[12.5px] uppercase tracking-[0.14em] text-sol">{t("Decision {id}", { id: a.id })} · {utcStamp(a.ts, t)}</p>
        <h1 className="mt-2 font-display text-[34px] leading-tight sm:text-[40px]">{shortQ(a.question)}?</h1>
        <p className="mt-4 text-[22px] font-medium text-paper">{a.word} · {sideWord(a.side, t)}{a.net != null ? <span className="text-[16px] font-normal text-mute"> · {t("{net} net edge at the time", { net: pts(a.net, t) })}</span> : null}</p>
        <p className="mt-4 text-[14px] leading-relaxed text-mute">{t("This is one of the desk's early decisions. Its full receipt was written before Miokuri kept every receipt past its latest 150, so only this summary is left here; its fingerprint is still on Solana. Every decision since then keeps its full, checkable receipt.")}</p>
        <Link href={href(lang, "/#track-record")} className="mt-6 inline-block rounded-xl border border-line px-4 py-2.5 text-[13.5px] text-paper hover:border-paper/60">{t("See the whole record")}</Link>
      </main>
    );
  }
  const h = await headers();
  const host = h.get("x-forwarded-host") ?? h.get("host") ?? "";
  const origin = BRAND.site || (host ? `${host.startsWith("localhost") ? "http" : "https"}://${host}` : "");
  const text = {
    "Said no": t("{brand} let this trade go, and wrote down why. Every no is on Solana.", { brand: BRAND.name }),
    Bought: t("{brand} copied this trade: it beat its costs. The math and the receipt are on Solana.", { brand: BRAND.name }),
    Practice: t("{brand} practice-copied this trade: it beat its costs. The math and the receipt are on Solana.", { brand: BRAND.name }),
    Failed: t("{brand} tried this trade and it didn't go through. The receipt is on Solana.", { brand: BRAND.name }),
  }[p.verdict];
  const share = `https://x.com/intent/tweet?text=${encodeURIComponent(text)}&url=${encodeURIComponent(`${origin}${href(lang, `/r/${p.id}`)}`)}&via=${BRAND.x}`;
  const tone = p.verdict === "Bought" ? "text-go" : p.verdict === "Said no" ? "text-paper" : p.verdict === "Practice" ? "text-hold" : "text-wash";
  const m = p.math, side = sideWord(p.side, t);
  // Copy X-ray: the same trade, priced at this moment against the limit a copy must respect.
  const xr = await copyNow(p.id).catch(() => null);
  const canCopy = (p.verdict === "Bought" || p.verdict === "Practice") && p.limit != null && xr?.verdict === "worth";
  return (
    <main className="mx-auto max-w-[760px] px-5 pb-24 pt-10">
      <Track e="receipt_view" />
      <Link href={href(lang, "/")} className="text-[13px] text-mute hover:text-paper">← {BRAND.name} · {t(BRAND.descriptor)}</Link>
      <p className="mt-8 text-[12.5px] uppercase tracking-[0.14em] text-sol">{t("Decision {id}", { id: p.id })} · {utcStamp(p.ts, t)}</p>
      <h1 className="mt-2 font-display text-[34px] leading-tight sm:text-[40px]">{shortQ(p.question)}?</h1>
      <p className={`mt-4 text-[22px] font-medium ${tone}`}>{p.verdict === "Said no" ? `${BRAND.kanji} ` : ""}{p.word}<span className="text-[16px] font-normal text-mute"> · {p.action}{p.usdc != null ? ` · ${NET.isMainnet ? `$${p.usdc.toFixed(2)} USDC` : t("${usd} of test money", { usd: p.usdc.toFixed(2) })}` : ""}</span></p>
      {p.why && <p className="mt-1 text-[15px] text-mute">{t("Because {why}.", { why: p.why })}</p>}

      {xr && <CopyNowPanel t={t} id={p.id} x={xr} copiedBy={p.copiedBy} />}
      {xr?.perp && <TwoMarketsBlock data={xr.perp} side={p.side} then={p.perp ? { crowd: p.crowd, perp: p.perp.chance } : undefined} />}
      {xr?.solana && <OnSolana q={xr.solana} side={p.side} />}

      <section className="mt-8 rounded-2xl border border-line p-5">
        <p className="text-[12.5px] text-mute">{t("The math")}</p>
        <ul className="num mt-3 space-y-2 text-[14px]">
          <li className="flex justify-between gap-4"><span className="text-mute font-sans">{p.sourceLine}</span><span className="text-src">{c1(p.crowd)}</span></li>
          {p.perp && (
            <li className="flex justify-between gap-4"><span className="text-mute font-sans">{t("The {asset} perp implied {side} at||a price follows", { asset: p.perp.asset, side })}</span><span className="text-paper">{c1(p.perp.chance)}</span></li>
          )}
          {p.perp && p.perp.chance < p.crowd && (
            <li className="flex justify-between gap-4"><span className="text-mute font-sans">{t("Fair price used: the lower of the two")}</span><span className="text-paper">{c1(p.fair)}</span></li>
          )}
          {p.quote != null && <li className="flex justify-between gap-4"><span className="text-mute font-sans">{p.verdict === "Bought" || p.verdict === "Practice" ? t("One {side} share here, before costs", { side }) : t("One {side} share here", { side })}</span><span className="text-paper">{c1(p.quote)}</span></li>}
          <li className="flex justify-between gap-4"><span className="text-mute font-sans">{t("Gap − cost of copying")}</span><span className="text-paper">{t("{gap} − {cost} = {net} net", { gap: pts(m.gap, t), cost: pts(m.cost, t), net: pts(m.net, t) })}</span></li>
          {Number.isFinite(m.bar) && <li className="flex justify-between gap-4"><span className="text-mute font-sans">{t("The bar it had to clear")}</span><span className="text-paper">{pts(m.bar, t)}</span></li>}
        </ul>
      </section>

      {(p.result || p.then != null) && (
        <section className="mt-4 rounded-2xl border border-line p-5">
          <p className="text-[12.5px] text-mute">{t("At today's price")}</p>
          {p.result ? <p className={`mt-2 text-[17px] ${p.result.good ? "text-go" : "text-hold"}`}>{p.result.text}</p> : <p className="mt-2 text-[14px] text-mute">{t("Judged once it's 10 minutes old.")}</p>}
          {p.then != null && p.now != null && <p className="num mt-1 text-[13px] text-dim">{p.verdict === "Said no" ? t("The crowd gave {side} {then} then · {now} now.", { side, then: cents(p.then), now: cents(p.now) }) : t("Paid {then} a share, costs included · selling would pay {now} now.", { then: cents(p.then), now: cents(p.now) })} {t("Markets haven't resolved: this moves with the price.")}</p>}
        </section>
      )}

      <section className="mt-4 rounded-2xl border border-line p-5">
        <p className="text-[12.5px] text-mute">{t("Check it yourself")}</p>
        <div className="mt-2"><ReceiptSeal root={p.root} anchored={!!p.anchorUrl} kanji={BRAND.kanji.slice(0, 1)} /></div>
        <div className="mt-3 text-[13px]"><Verify id={p.id} root={p.root} anchorUrl={p.anchorUrl ?? null} /></div>
        <p className="mt-2 text-[12px] text-dim">{t("Your browser downloads this receipt, hashes it with SHA-256 and compares the result with the hash written on Solana. Nothing to trust but the math.")}</p>
        <p className="mt-3 flex flex-wrap gap-x-4 gap-y-1 text-[13px]">
          {p.anchorUrl && <a className="link text-mute" href={p.anchorUrl} target="_blank" rel="noreferrer">{t("The same hash on Solana ↗")}</a>}
          <a className="link text-mute" href={`/api/receipt/${p.id}?raw=1`} download>{t("Download the receipt (run shasum -a 256)")}</a>
          {p.txUrl && <a className="link text-mute" href={p.txUrl} target="_blank" rel="noreferrer">{t("The trade on Solana ↗")}</a>}
        </p>
        {lang !== "en" && <p className="mt-2 text-[12px] text-dim">{t("The receipt's own text stays in English: it is exactly what was hashed and written on Solana.")}</p>}
      </section>

      <div className="mt-6 flex flex-wrap items-center gap-3">
        <TrackedLink e="share_click" external href={share} className={`rounded-xl px-5 py-2.5 text-[14px] font-medium ${canCopy ? "border border-line text-paper hover:border-paper/60" : "bg-paper text-ink hover:opacity-90"}`}>{t("Share on X")}</TrackedLink>
        <Link href={href(lang, "/#track-record")} className="rounded-xl border border-line px-4 py-2.5 text-[13.5px] text-paper hover:border-paper/60">{t("See the whole record")}</Link>
      </div>
      <p className="mt-4 text-[13px] text-mute"><Rich text={t("Saw a trade somewhere else? <a>X-ray any Polymarket link</a> to see what copying it costs now.")} tags={{ a: (c) => <Link href={href(lang, "/x")} className="link text-paper">{c}</Link> }} /></p>
      <footer className="mt-12 border-t border-line pt-5 text-[12px] leading-relaxed text-dim">{NET.isMainnet ? t("Real USDC on Solana mainnet.") : t("Test money on Solana devnet.")} {t("{brand} explains what it does; it doesn't give financial advice, and past decisions don't predict future ones.", { brand: BRAND.name })}</footer>
    </main>
  );
}

/** The headline per answer; `seal` puts the kanji before it. Show `text` with t(). */
const HEAD = {
  worth: { text: msg("Still worth copying"), seal: false }, late: { text: msg("Too late to copy"), seal: true },
  "still-no": { text: msg("Still a no"), seal: true }, "clears-now": { text: msg("The gap clears the bar now"), seal: false },
  "gap-gone": { text: msg("Not worth copying now"), seal: true }, "no-reference": { text: msg("Can't check it right now"), seal: false },
  closed: { text: msg("This market has closed"), seal: false },
};

/** "Copy now?": the live answer. A green button only while the price is inside Miokuri's own limit; never a plain buy. */
function CopyNowPanel({ t, id, x, copiedBy }: { t: T; id: string; x: NonNullable<Awaited<ReturnType<typeof copyNow>>>; copiedBy: number }) {
  const box = x.verdict === "worth" ? "beam border-go/50 bg-go/5" : "border-line";
  const head = HEAD[x.verdict];
  return (
    <section className={`mt-6 rounded-2xl border p-5 ${box}`} aria-label={t("Copy now")}>
      <p className="text-[12.5px] uppercase tracking-[0.14em] text-sol">{t("Copy X-ray · right now")}</p>
      <p className={`mt-1 text-[20px] font-medium ${x.verdict === "worth" ? "text-go" : "text-paper"}`}>{head.seal ? `${BRAND.kanji} ` : ""}{t(head.text)}</p>
      <p className="mt-2 text-[14px] leading-relaxed text-mute"><Rich text={copyNowText(x, t)} tags={{ b: (c) => <b className="text-paper">{c}</b> }} /></p>
      {x.verdict === "worth" && (
        <div className="mt-4 flex flex-wrap items-center gap-3">
          <TrackedLink e="copy_open" href={href(t.lang, `/?copy=${id}`)} className="rounded-xl bg-go px-5 py-2.5 text-[14px] font-medium text-ink hover:opacity-90">{NET.isMainnet ? t("Copy this trade · ${usd}", { usd: x.stake }) : t("Copy this trade · ${usd} of test money", { usd: x.stake })}</TrackedLink>
          <span className="text-[12px] text-dim">{t("Your wallet signs. If the price passes {limit} before you do, nothing is bought.", { limit: x.copyLimit != null ? cents(x.copyLimit) : "" })}</span>
        </div>
      )}
      {copiedBy > 0 && <p className="num mt-3 text-[13px] text-paper">{t.n(copiedBy, "{n} wallet has copied this one with its own signature, each checked on Solana.", "{n} wallets have copied this one with their own signature, each checked on Solana.")}</p>}
      <p className="mt-3 text-[11.5px] text-dim">{t("Priced {time} UTC on the live market. Not financial advice.", { time: new Date(x.at).toUTCString().slice(17, 22) })}</p>
    </section>
  );
}

/** The answer in words. With a perp second opinion, the edge is measured against the lower of the two chances, as Risk does. */
function copyNowText(x: NonNullable<Awaited<ReturnType<typeof copyNow>>>, t: T): string {
  const side = sideWord(x.side, t), allIn = cents(x.allIn);
  const edge = pts(x.edge ?? 0, t), bar = pts(x.bar ?? 0.05, t);
  const crowd = x.crowd != null ? ` ${t("The crowd gives it {chance}.", { chance: `${Math.round(x.crowd * 100)}%` })}` : "";
  switch (x.verdict) {
    case "worth": {
      const left = x.perp
        ? t("That leaves {edge} under the fair price (the lower of the crowd's and the perp's chance), above the {bar} bar Miokuri asked of itself.", { edge, bar })
        : t("That leaves {edge} under the crowd's chance, above the {bar} bar Miokuri asked of itself.", { edge, bar });
      return `${t("${stake} of {side} costs <b>{allIn} a share, all in</b>: the market price {spot} plus {cost} of costs (Miokuri's copy fee, the market's fee and the price moving as you buy).", { stake: x.stake, side, allIn, spot: cents(x.spot), cost: pts(x.cost, t) })} ${left}${crowd}`;
    }
    case "late": {
      const now = x.limit != null ? t("{side} costs {allIn} a share all in now, past the {limit} limit Miokuri set.", { side, allIn, limit: cents(x.limit) }) : t("{side} costs {allIn} a share all in now.", { side, allIn });
      return `${now} ${t("Copying now would pay more than the trade was worth to the desk, so there is no copy button.")}${crowd}`;
    }
    case "gap-gone": {
      const now = x.edge != null && x.edge < 0 ? t("{side} costs {allIn} a share all in now, {over} over its fair price.", { side, allIn, over: points(x.edge, t) }) : x.perp
        ? t("{side} costs {allIn} a share all in now, which leaves {edge} under the fair price (the lower of the crowd's and the perp's chance): under the {bar} bar Miokuri asked of itself.", { side, allIn, edge, bar })
        : t("{side} costs {allIn} a share all in now, which leaves {edge} under the crowd's chance: under the {bar} bar Miokuri asked of itself.", { side, allIn, edge, bar });
      return `${now} ${t("So there is no copy button.")}${crowd}`;
    }
    case "no-reference":
      return t("{side} costs {allIn} a share all in now, but the crowd's price can't be read right now, so there's nothing to check the copy against. No copy button until it can.", { side, allIn });
    case "still-no": {
      const v = { side, allIn, edge, bar };
      const today = x.edge == null
        ? x.bar == null ? t("Today {side} would cost {allIn} a share all in.", v) : t("Today {side} would cost {allIn} a share all in, under the {bar} bar.", v)
        : x.edge < 0 ? t("Today {side} would cost {allIn} a share all in, {over} over its fair price.", { side, allIn, over: points(x.edge, t) })
        : x.perp
          ? x.bar == null ? t("Today {side} would cost {allIn} a share all in, {edge} under the fair price (the lower of the crowd's and the perp's chance).", v) : t("Today {side} would cost {allIn} a share all in, {edge} under the fair price (the lower of the crowd's and the perp's chance), under the {bar} bar.", v)
          : x.bar == null ? t("Today {side} would cost {allIn} a share all in, {edge} under the crowd's chance.", v) : t("Today {side} would cost {allIn} a share all in, {edge} under the crowd's chance, under the {bar} bar.", v);
      return `${today} ${x.edge != null && x.edge > 0 ? t("It beats its costs, but not by enough to clear the bar.") : t("The costs still eat the gap.")}`;
    }
    case "clears-now": {
      const v = { side, allIn, edge, bar };
      const today = x.perp
        ? t("Today {side} would cost {allIn} a share all in, {edge} under the fair price (the lower of the crowd's and the perp's chance), above the {bar} bar.", v)
        : t("Today {side} would cost {allIn} a share all in, {edge} under the crowd's chance, above the {bar} bar.", v);
      return `${today} ${t("Miokuri re-checks on its next turn and only buys after its own checks.")}`;
    }
    case "closed": return t("Nothing can be bought here any more.");
  }
}
