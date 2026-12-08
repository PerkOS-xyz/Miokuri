import { NET } from "@/lib/network";
import type { Metadata } from "next";
import Link from "next/link";
import { headers } from "next/headers";
import { notFound } from "next/navigation";
import { connection } from "next/server";
import { BRAND } from "@/lib/config";
import { receiptPage, receiptSummary } from "@/lib/receipt-page";
import { Verify } from "@/app/ui/extras";

/** Rendered per request with the desk's live data (what X fetches when the link is shared), so it may block. */
export const instant = false;

type Props = { params: Promise<{ id: string }> };
const shortQ = (q: string) => q.replace(/\?$/, "");
const pts = (x: number) => `${(x * 100).toFixed(1)} pts`;
const cents = (x: number) => `${Math.round(x * 100)}¢`;

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  await connection();
  const p = await receiptPage((await params).id);
  if (!p) return { title: `${BRAND.name} · decision not found` };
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
  const p = await receiptPage((await params).id);
  if (!p) notFound();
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
  const canCopy = (p.verdict === "Bought" || p.verdict === "Practice") && p.limit != null;
  return (
    <main className="mx-auto max-w-[760px] px-5 pb-24 pt-10">
      <Link href="/" className="text-[13px] text-mute hover:text-paper">← {BRAND.name} · {BRAND.descriptor}</Link>
      <p className="mt-8 text-[12.5px] uppercase tracking-[0.14em] text-sol">Decision {p.id} · {new Date(p.ts).toUTCString().replace(/:\d\d GMT/, " UTC")}</p>
      <h1 className="mt-2 font-display text-[34px] leading-tight sm:text-[40px]">{shortQ(p.question)}?</h1>
      <p className={`mt-4 text-[22px] font-medium ${tone}`}>{p.verdict === "Said no" ? `${BRAND.kanji} ` : ""}{p.word}<span className="text-[16px] font-normal text-mute"> · {p.action}{p.usdc != null ? ` · $${p.usdc.toFixed(2)}${NET.isMainnet ? " USDC" : " of test money"}` : ""}</span></p>
      {p.why && <p className="mt-1 text-[15px] text-mute">Because {p.why}.</p>}

      <section className="mt-8 rounded-2xl border border-line p-5">
        <p className="text-[12.5px] text-mute">The math</p>
        <ul className="num mt-3 space-y-2 text-[14px]">
          <li className="flex justify-between gap-4"><span className="text-mute font-sans">{p.sourceLine}{p.sourceLine.endsWith("paid") ? ` for ${p.side.toUpperCase()}` : ""}</span><span className="text-src">{cents(p.crowd)}</span></li>
          {p.quote != null && <li className="flex justify-between gap-4"><span className="text-mute font-sans">One {p.side.toUpperCase()} share here{p.verdict === "Bought" || p.verdict === "Practice" ? ", before costs" : ""}</span><span className="text-paper">{cents(p.quote)}</span></li>}
          <li className="flex justify-between gap-4"><span className="text-mute font-sans">Gap − cost of copying</span><span className="text-paper">{pts(m.gap)} − {pts(m.cost)} = {pts(m.net)} net</span></li>
          {Number.isFinite(m.bar) && <li className="flex justify-between gap-4"><span className="text-mute font-sans">The bar it had to clear</span><span className="text-paper">{pts(m.bar)}</span></li>}
        </ul>
      </section>

      {(p.result || p.then != null) && (
        <section className="mt-4 rounded-2xl border border-line p-5">
          <p className="text-[12.5px] text-mute">At today&apos;s price</p>
          {p.result ? <p className={`mt-2 text-[17px] ${p.result.good ? "text-go" : "text-hold"}`}>{p.result.text}.</p> : <p className="mt-2 text-[14px] text-mute">Judged once it&apos;s 10 minutes old.</p>}
          {p.then != null && p.now != null && <p className="num mt-1 text-[13px] text-dim">{p.verdict === "Said no" ? "Would have cost" : "Paid"} {cents(p.then)} a share, costs included · now {cents(p.now)}. Markets haven&apos;t resolved: this moves with the price.</p>}
        </section>
      )}

      <section className="mt-4 rounded-2xl border border-line p-5">
        <p className="text-[12.5px] text-mute">Check it yourself</p>
        <p className="num mt-2 break-all text-[12px] text-paper">SHA-256 {p.root}</p>
        <div className="mt-3 text-[13px]"><Verify id={p.id} root={p.root} anchorUrl={p.anchorUrl ?? null} /></div>
        <p className="mt-2 text-[12px] text-dim">Your browser downloads this receipt, hashes it with SHA-256 and compares the result with the hash written on Solana. Nothing to trust but the math.</p>
        <p className="mt-3 flex flex-wrap gap-x-4 gap-y-1 text-[13px]">
          {p.anchorUrl && <a className="link text-mute" href={p.anchorUrl} target="_blank" rel="noreferrer">The same hash on Solana ↗</a>}
          <a className="link text-mute" href={`/api/receipt/${p.id}?raw=1`} download>Download the receipt (run shasum -a 256)</a>
          {p.txUrl && <a className="link text-mute" href={p.txUrl} target="_blank" rel="noreferrer">The trade on Solana ↗</a>}
        </p>
      </section>

      <div className="mt-6 flex flex-wrap items-center gap-3">
        {canCopy && <a href={`/?copy=${p.id}`} className="rounded-xl bg-go px-5 py-2.5 text-[14px] font-medium text-ink hover:opacity-90">Copy this trade</a>}
        <a href={share} target="_blank" rel="noreferrer" className={`rounded-xl px-5 py-2.5 text-[14px] font-medium ${canCopy ? "border border-line text-paper hover:border-paper/60" : "bg-paper text-ink hover:opacity-90"}`}>Share on X</a>
        <Link href="/#track-record" className="rounded-xl border border-line px-4 py-2.5 text-[13.5px] text-paper hover:border-paper/60">See the whole record</Link>
      </div>
      {canCopy && <p className="mt-2 text-[12.5px] text-dim">Copying uses your own wallet and the same price limit Miokuri set ({cents(p.limit!)} a share). If the price has moved past it, nothing is bought.</p>}
      <footer className="mt-12 border-t border-line pt-5 text-[12px] leading-relaxed text-dim">{NET.isMainnet ? "Real USDC on Solana mainnet." : "Test money on Solana devnet."} {BRAND.name} explains what it does; it doesn&apos;t give financial advice, and past decisions don&apos;t predict future ones.</footer>
    </main>
  );
}
