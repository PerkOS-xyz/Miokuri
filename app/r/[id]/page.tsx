import { NET } from "@/lib/network";
import { ReceiptSeal } from "@/app/ui/receipt-seal";
import { Track, TrackedLink } from "@/app/ui/track";
import type { Metadata } from "next";
import Link from "next/link";
import { headers } from "next/headers";
import { notFound } from "next/navigation";
import { connection } from "next/server";
import { BRAND } from "@/lib/config";
import { archivedPage, receiptPage, receiptSummary } from "@/lib/receipt-page";
import { Verify } from "@/app/ui/extras";
import { copyNow } from "@/lib/xray";
import { TwoMarketsBlock } from "@/app/ui/two-markets";
import { OnSolana } from "@/app/ui/on-solana";

/** Rendered per request with the desk's live data (what X fetches when the link is shared), so it may block. */
export const instant = false;

type Props = { params: Promise<{ id: string }> };
const shortQ = (q: string) => q.replace(/\?$/, "");
const pts = (x: number) => `${(x * 100).toFixed(1)} pts`;
// One decimal, like the copy card (51.5¢ there must not read as 51¢ here).
const cents = (x: number) => `${(x * 100).toFixed(1)}¢`;
const c1 = (x: number) => `${(x * 100).toFixed(1)}¢`;

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  await connection();
  const p = await receiptPage((await params).id);
  if (!p) {
    const a = await archivedPage((await params).id);
    return a ? { title: `${BRAND.name} · ${a.word} · ${shortQ(a.question)}`, robots: { index: false } } : { title: `${BRAND.name} · decision not found` };
  }
  const title = `${BRAND.name} · ${p.word} · ${shortQ(p.question)}`;
  const description = receiptSummary(p);
  // Its own canonical: without it the decision would inherit the home page's and read as a duplicate of it.
  return { title, description, alternates: { canonical: `/r/${p.id}` }, openGraph: { title, description, url: `/r/${p.id}` }, twitter: { card: "summary_large_image", title, description, site: `@${BRAND.x}` } };
}

/**
 * One decision, shareable: the question, what Miokuri decided and why, the math, how it looks at today's price, and
 * how to check it on Solana without trusting Miokuri.
 */
export default async function DecisionPage({ params }: Props) {
  await connection();
  const id = (await params).id;
  const p = await receiptPage(id);
  if (!p) {
    const a = await archivedPage(id);
    if (!a) notFound();
    return (
      <main className="mx-auto max-w-[760px] px-5 pb-24 pt-10">
        <Link href="/" className="text-[13px] text-mute hover:text-paper">← {BRAND.name} · {BRAND.descriptor}</Link>
        <p className="mt-8 text-[12.5px] uppercase tracking-[0.14em] text-sol">Decision {a.id} · {new Date(a.ts).toUTCString().replace(/:\d\d GMT/, " UTC")}</p>
        <h1 className="mt-2 font-display text-[34px] leading-tight sm:text-[40px]">{shortQ(a.question)}?</h1>
        <p className="mt-4 text-[22px] font-medium text-paper">{a.word} · {a.side.toUpperCase()}{a.net != null ? <span className="text-[16px] font-normal text-mute"> · {pts(a.net)} net edge at the time</span> : null}</p>
        <p className="mt-4 text-[14px] leading-relaxed text-mute">This is one of the desk&apos;s early decisions. Its full receipt was written before Miokuri kept every receipt past its latest 150, so only this summary is left here; its fingerprint is still on Solana. Every decision since then keeps its full, checkable receipt.</p>
        <Link href="/#track-record" className="mt-6 inline-block rounded-xl border border-line px-4 py-2.5 text-[13.5px] text-paper hover:border-paper/60">See the whole record</Link>
      </main>
    );
  }
  const h = await headers();
  const host = h.get("x-forwarded-host") ?? h.get("host") ?? "";
  const origin = BRAND.site || (host ? `${host.startsWith("localhost") ? "http" : "https"}://${host}` : "");
  const text = {
    "Said no": `${BRAND.name} let this trade go, and wrote down why. Every no is on Solana.`,
    Bought: `${BRAND.name} copied this trade: it beat its costs. The math and the receipt are on Solana.`,
    Practice: `${BRAND.name} practice-copied this trade: it beat its costs. The math and the receipt are on Solana.`,
    Failed: `${BRAND.name} tried this trade and it didn't go through. The receipt is on Solana.`,
  }[p.verdict];
  const share = `https://x.com/intent/tweet?text=${encodeURIComponent(text)}&url=${encodeURIComponent(`${origin}/r/${p.id}`)}&via=${BRAND.x}`;
  const tone = p.verdict === "Bought" ? "text-go" : p.verdict === "Said no" ? "text-paper" : p.verdict === "Practice" ? "text-hold" : "text-wash";
  const m = p.math;
  // Copy X-ray: the same trade, priced at this moment against the limit a copy must respect.
  const xr = await copyNow(p.id).catch(() => null);
  const canCopy = (p.verdict === "Bought" || p.verdict === "Practice") && p.limit != null && xr?.verdict === "worth";
  return (
    <main className="mx-auto max-w-[760px] px-5 pb-24 pt-10">
      <Track e="receipt_view" />
      <Link href="/" className="text-[13px] text-mute hover:text-paper">← {BRAND.name} · {BRAND.descriptor}</Link>
      <p className="mt-8 text-[12.5px] uppercase tracking-[0.14em] text-sol">Decision {p.id} · {new Date(p.ts).toUTCString().replace(/:\d\d GMT/, " UTC")}</p>
      <h1 className="mt-2 font-display text-[34px] leading-tight sm:text-[40px]">{shortQ(p.question)}?</h1>
      <p className={`mt-4 text-[22px] font-medium ${tone}`}>{p.verdict === "Said no" ? `${BRAND.kanji} ` : ""}{p.word}<span className="text-[16px] font-normal text-mute"> · {p.action}{p.usdc != null ? ` · $${p.usdc.toFixed(2)}${NET.isMainnet ? " USDC" : " of test money"}` : ""}</span></p>
      {p.why && <p className="mt-1 text-[15px] text-mute">Because {p.why}.</p>}

      {xr && <CopyNowPanel id={p.id} x={xr} copiedBy={p.copiedBy} />}
      {xr?.perp && <TwoMarketsBlock t={xr.perp} side={p.side} then={p.perp ? { crowd: p.crowd, perp: p.perp.chance } : undefined} />}
      {xr?.solana && <OnSolana q={xr.solana} side={p.side} />}

      <section className="mt-8 rounded-2xl border border-line p-5">
        <p className="text-[12.5px] text-mute">The math</p>
        <ul className="num mt-3 space-y-2 text-[14px]">
          <li className="flex justify-between gap-4"><span className="text-mute font-sans">{p.sourceLine}{p.sourceLine.endsWith("paid") ? ` for ${p.side.toUpperCase()}` : ""}</span><span className="text-src">{c1(p.crowd)}</span></li>
          {p.perp && (
            <li className="flex justify-between gap-4"><span className="text-mute font-sans">The {p.perp.asset} perp implied {p.side.toUpperCase()} at</span><span className="text-paper">{c1(p.perp.chance)}</span></li>
          )}
          {p.perp && p.perp.chance < p.crowd && (
            <li className="flex justify-between gap-4"><span className="text-mute font-sans">Fair price used: the lower of the two</span><span className="text-paper">{c1(p.fair)}</span></li>
          )}
          {p.quote != null && <li className="flex justify-between gap-4"><span className="text-mute font-sans">One {p.side.toUpperCase()} share here{p.verdict === "Bought" || p.verdict === "Practice" ? ", before costs" : ""}</span><span className="text-paper">{c1(p.quote)}</span></li>}
          <li className="flex justify-between gap-4"><span className="text-mute font-sans">Gap − cost of copying</span><span className="text-paper">{pts(m.gap)} − {pts(m.cost)} = {pts(m.net)} net</span></li>
          {Number.isFinite(m.bar) && <li className="flex justify-between gap-4"><span className="text-mute font-sans">The bar it had to clear</span><span className="text-paper">{pts(m.bar)}</span></li>}
        </ul>
      </section>

      {(p.result || p.then != null) && (
        <section className="mt-4 rounded-2xl border border-line p-5">
          <p className="text-[12.5px] text-mute">At today&apos;s price</p>
          {p.result ? <p className={`mt-2 text-[17px] ${p.result.good ? "text-go" : "text-hold"}`}>{p.result.text}.</p> : <p className="mt-2 text-[14px] text-mute">Judged once it&apos;s 10 minutes old.</p>}
          {p.then != null && p.now != null && <p className="num mt-1 text-[13px] text-dim">{p.verdict === "Said no" ? <>The crowd gave {p.side.toUpperCase()} {cents(p.then)} then · {cents(p.now)} now</> : <>Paid {cents(p.then)} a share, costs included · selling would pay {cents(p.now)} now</>}. Markets haven&apos;t resolved: this moves with the price.</p>}
        </section>
      )}

      <section className="mt-4 rounded-2xl border border-line p-5">
        <p className="text-[12.5px] text-mute">Check it yourself</p>
        <div className="mt-2"><ReceiptSeal root={p.root} anchored={!!p.anchorUrl} kanji={BRAND.kanji.slice(0, 1)} /></div>
        <div className="mt-3 text-[13px]"><Verify id={p.id} root={p.root} anchorUrl={p.anchorUrl ?? null} /></div>
        <p className="mt-2 text-[12px] text-dim">Your browser downloads this receipt, hashes it with SHA-256 and compares the result with the hash written on Solana. Nothing to trust but the math.</p>
        <p className="mt-3 flex flex-wrap gap-x-4 gap-y-1 text-[13px]">
          {p.anchorUrl && <a className="link text-mute" href={p.anchorUrl} target="_blank" rel="noreferrer">The same hash on Solana ↗</a>}
          <a className="link text-mute" href={`/api/receipt/${p.id}?raw=1`} download>Download the receipt (run shasum -a 256)</a>
          {p.txUrl && <a className="link text-mute" href={p.txUrl} target="_blank" rel="noreferrer">The trade on Solana ↗</a>}
        </p>
      </section>

      <div className="mt-6 flex flex-wrap items-center gap-3">
        <TrackedLink e="share_click" external href={share} className={`rounded-xl px-5 py-2.5 text-[14px] font-medium ${canCopy ? "border border-line text-paper hover:border-paper/60" : "bg-paper text-ink hover:opacity-90"}`}>Share on X</TrackedLink>
        <Link href="/#track-record" className="rounded-xl border border-line px-4 py-2.5 text-[13.5px] text-paper hover:border-paper/60">See the whole record</Link>
      </div>
      <p className="mt-4 text-[13px] text-mute">Saw a trade somewhere else? <Link href="/x" className="link text-paper">X-ray any Polymarket link</Link> to see what copying it costs now.</p>
      <footer className="mt-12 border-t border-line pt-5 text-[12px] leading-relaxed text-dim">{NET.isMainnet ? "Real USDC on Solana mainnet." : "Test money on Solana devnet."} {BRAND.name} explains what it does; it doesn&apos;t give financial advice, and past decisions don&apos;t predict future ones.</footer>
    </main>
  );
}

/** "Copy now?": the live answer. A green button only while the price is inside Miokuri's own limit; never a plain buy. */
function CopyNowPanel({ id, x, copiedBy }: { id: string; x: NonNullable<Awaited<ReturnType<typeof copyNow>>>; copiedBy: number }) {
  const S = x.side.toUpperCase();
  const crowd = x.crowd != null ? ` The crowd gives it ${Math.round(x.crowd * 100)}%.` : "";
  // With a perp second opinion, the edge is measured against the lower of the two chances, as Risk does.
  const ref = x.perp ? "the fair price (the lower of the crowd's and the perp's chance)" : "the crowd's chance";
  const box = x.verdict === "worth" ? "beam border-go/50 bg-go/5" : "border-line";
  const head = { worth: "Still worth copying", late: `${BRAND.kanji} Too late to copy`, "still-no": `${BRAND.kanji} Still a no`, "clears-now": "The gap clears the bar now", "gap-gone": `${BRAND.kanji} Not worth copying now`, "no-reference": "Can't check it right now", closed: "This market has closed" }[x.verdict];
  return (
    <section className={`mt-6 rounded-2xl border p-5 ${box}`} aria-label="Copy now">
      <p className="text-[12.5px] uppercase tracking-[0.14em] text-sol">Copy X-ray · right now</p>
      <p className={`mt-1 text-[20px] font-medium ${x.verdict === "worth" ? "text-go" : "text-paper"}`}>{head}</p>
      <p className="mt-2 text-[14px] leading-relaxed text-mute">
        {x.verdict === "worth" && <>${x.stake} of {S} costs <b className="text-paper">{cents(x.allIn)} a share, all in</b>: the market price {cents(x.spot)} plus {pts(x.cost)} of costs (Miokuri&apos;s copy fee, the market&apos;s fee and the price moving as you buy). That leaves {x.edge != null ? pts(x.edge) : ""} under {ref}, above the {pts(x.bar ?? 0.05)} bar Miokuri asked of itself.{crowd}</>}
        {x.verdict === "late" && <>{S} costs {cents(x.allIn)} a share all in now{x.limit != null ? `, past the ${cents(x.limit)} limit Miokuri set` : ""}. Copying now would pay more than the trade was worth to the desk, so there is no copy button.{crowd}</>}
        {x.verdict === "gap-gone" && <>{S} costs {cents(x.allIn)} a share all in now, which leaves {x.edge != null ? pts(x.edge) : "too little"} under {ref}: under the {pts(x.bar ?? 0.05)} bar Miokuri asked of itself. So there is no copy button.{crowd}</>}
        {x.verdict === "no-reference" && <>{S} costs {cents(x.allIn)} a share all in now, but the crowd&apos;s price can&apos;t be read right now, so there&apos;s nothing to check the copy against. No copy button until it can.</>}
        {x.verdict === "still-no" && <>Today {S} would cost {cents(x.allIn)} a share all in{x.edge != null ? `, ${pts(x.edge)} under ${ref}` : ""}{x.bar != null ? `, under the ${pts(x.bar)} bar` : ""}. {x.edge != null && x.edge > 0 ? "It beats its costs, but not by enough to clear the bar." : "The costs still eat the gap."}</>}
        {x.verdict === "clears-now" && <>Today {S} would cost {cents(x.allIn)} a share all in, {x.edge != null ? pts(x.edge) : ""} under {ref}, above the {x.bar != null ? pts(x.bar) : ""} bar. Miokuri re-checks on its next turn and only buys after its own checks.</>}
        {x.verdict === "closed" && <>Nothing can be bought here any more.</>}
      </p>
      {x.verdict === "worth" && (
        <div className="mt-4 flex flex-wrap items-center gap-3">
          <TrackedLink e="copy_open" href={`/?copy=${id}`} className="rounded-xl bg-go px-5 py-2.5 text-[14px] font-medium text-ink hover:opacity-90">Copy this trade · ${x.stake}{NET.isMainnet ? "" : " of test money"}</TrackedLink>
          <span className="text-[12px] text-dim">Your wallet signs. If the price passes {x.copyLimit != null ? cents(x.copyLimit) : ""} before you do, nothing is bought.</span>
        </div>
      )}
      {copiedBy > 0 && <p className="num mt-3 text-[13px] text-paper">{copiedBy} {copiedBy === 1 ? "wallet has" : "wallets have"} copied this one with {copiedBy === 1 ? "its" : "their"} own signature, each checked on Solana.</p>}
      <p className="mt-3 text-[11.5px] text-dim">Priced {new Date(x.at).toUTCString().slice(17, 22)} UTC on the live market. Not financial advice.</p>
    </section>
  );
}
