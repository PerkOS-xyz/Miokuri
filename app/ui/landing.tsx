"use client";

import { narrate } from "@/lib/explain";
import { type Any, Counter, ago } from "./kit";

const pc = (p: number) => `${Math.round(p * 100)}%`;
const shortQ = (q: string) => q.replace(/^Will (the )?/, "").replace(/ by December 31, 2026\?$| in 2026\?$| of 2026\?$| 2026\?$/, "").replace(/\?$/, "");

/**
 * What a visitor without a wallet sees first: what Miokuri is, its latest real decision in words, how it works,
 * and what it is watching. One primary action: try it with test money.
 */
export function Landing({ s, onTry, onWatch, onOpenMarket }: { s: Any; onTry: () => void; onWatch: () => void; onOpenMarket: (i: number) => void }) {
  const last = s.receipts[0];
  const story = last ? narrate(last, s.source?.name ?? "Polymarket") : null;
  const lastMk = last ? s.markets.find((m: Any) => m.pda === last.signal.marketPda) : null;
  const watching = s.markets.length;

  return (
    <div>
      {/* Hero */}
      <section className="mt-10 grid gap-10 lg:grid-cols-[1.25fr_1fr] lg:items-center">
        <div>
          <h1 className="font-display text-[34px] leading-[1.15] sm:text-[48px]">It tells you when <em className="text-sol not-italic">not</em> to copy a trade, and proves it.</h1>
          <p className="mt-5 max-w-xl text-[16px] leading-relaxed text-mute">
            Miokuri is an AI agent that watches prediction markets. It copies a bet only when the price still leaves room after every cost, and it writes a receipt on Solana for every decision, including every no.
          </p>
          <div className="mt-7 flex flex-wrap items-center gap-x-5 gap-y-3">
            <button onClick={onTry} className="rounded-xl bg-paper px-5 py-3 text-[15px] font-medium text-ink hover:opacity-90">Try it with test money</button>
            <button onClick={onWatch} className="text-[14px] text-mute hover:text-paper">Watch it decide ↓</button>
          </div>
          <p className="mt-3 text-[12.5px] text-dim">Free devnet test money · your wallet signs every trade · no real funds</p>
        </div>

        <div className="flex items-start gap-4">
          <div className="relative shrink-0">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src="/brand/miokuri-avatar-512.webp" alt="Miokuri, the agent" width={112} height={112} className="h-24 w-24 rounded-2xl border border-line object-cover sm:h-28 sm:w-28" />
            <span className="seal absolute -bottom-2 -right-2 grid h-7 w-7 place-items-center font-display text-[14px]">{s.brand.seal}</span>
          </div>
          <div className="min-w-0">
            <p className="flex items-center gap-2 text-[12px] text-mute">
              <span className="live-dot inline-block h-1.5 w-1.5 rounded-full bg-go" />Latest decision {last ? `· ${ago(last.ts)}` : ""}
            </p>
            {story ? (
              <>
                <p className={`mt-1 text-[11px] font-medium uppercase tracking-wider ${story.verdict === "bought" ? "text-go" : story.verdict === "paper" ? "text-hold" : "text-wash"}`}>
                  {story.verdict === "bought" ? "Bought" : story.verdict === "paper" ? "Practice copy" : "Let it go"}{lastMk ? ` · ${shortQ(lastMk.name)}` : ""}
                </p>
                <p className="mt-1.5 text-[15px] leading-relaxed text-paper/90">&ldquo;{story.line}&rdquo;</p>
              </>
            ) : <p className="mt-1.5 text-[15px] text-mute">Waiting for its first decision.</p>}
          </div>
        </div>
      </section>

      {/* Real numbers */}
      <section className="num mt-12 grid grid-cols-2 gap-x-8 gap-y-5 border-y border-line py-6 sm:grid-cols-4" aria-label="Live numbers">
        <Stat v={<><Counter value={s.totals.refused} /> <span className="text-[13px] text-mute">of {s.totals.receipts}</span></>} k="Signals it let go" />
        <Stat v={<Counter value={s.totals.copied} />} k="Copied on-chain" />
        <Stat v={watching} k="Markets watched" />
        <Stat v={<Counter value={s.totals.receipts + (s.perps?.receipts?.length ?? 0)} />} k="Receipts on Solana" />
      </section>

      {/* How it works */}
      <section className="mt-14 grid gap-10 lg:grid-cols-[1fr_1.1fr] lg:items-center" aria-label="How it works">
        <div className="overflow-hidden rounded-2xl bg-[#3e0376]">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/brand/miokuri-crew-1200.webp" alt="The Miokuri crew: Scout, Strategist, Miokuri, Trader, Auditor and Risk" width={1200} height={800} loading="lazy" className="block aspect-[3/2] w-full object-contain" />
        </div>
        <div>
          <h2 className="font-display text-[28px]">How it works</h2>
          <ol className="mt-6 space-y-6">
            <Step n="01" title="It reads the crowd">The odds on Polymarket, the wallets that trade them, and calls posted on X.</Step>
            <Step n="02" title="It checks five gates">Fresh, worth it after costs, a sensible size, inside its limits, an allowed source. One no is enough to let a trade go.</Step>
            <Step n="03" title="You decide">Copy its decision from your own wallet, never above the price it allowed itself, or let it go. Every decision is hashed and written to Solana, so anyone can check it.</Step>
          </ol>
        </div>
      </section>

      {/* What it's watching */}
      {watching > 0 && (
        <section className="mt-14" aria-label="What it is watching">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <h2 className="font-display text-[28px]">What it&apos;s watching now</h2>
            <span className="text-[12.5px] text-dim">the crowd&apos;s chance of YES · a deal means one side is cheap here</span>
          </div>
          <ul className="mt-5 grid gap-x-8 sm:grid-cols-2">
            {s.markets.map((m: Any, i: number) => {
              const gap = m.pSource != null && m.pAmm != null ? Math.abs(m.pSource - m.pAmm) : 0;
              return (
                <li key={m.pda} className="border-t border-line">
                  <button onClick={() => onOpenMarket(i)} className="group flex w-full items-center gap-3 py-3 text-left">
                    <span className="min-w-0 flex-1 truncate text-[14.5px] text-paper/90 group-hover:text-paper">{shortQ(m.name)}</span>
                    {gap >= 0.03 && <span className="shrink-0 rounded-full bg-go/15 px-2 py-0.5 text-[11px] text-go">deal</span>}
                    <span className="num w-12 shrink-0 text-right text-[14px] text-src">{m.pSource != null ? pc(m.pSource) : "—"}</span>
                    <span className="shrink-0 text-dim group-hover:text-paper" aria-hidden>→</span>
                  </button>
                </li>
              );
            })}
          </ul>
        </section>
      )}

      <div className="mt-16 flex items-center gap-4">
        <h2 className="font-display text-[22px]">The desk, live</h2>
        <span className="h-px flex-1 bg-line" />
      </div>
    </div>
  );
}

function Stat({ v, k }: { v: React.ReactNode; k: string }) {
  return <div><div className="text-[28px] leading-none text-paper">{v}</div><div className="mt-2 text-[12px] text-mute">{k}</div></div>;
}

function Step({ n, title, children }: { n: string; title: string; children: React.ReactNode }) {
  return (
    <li className="grid grid-cols-[40px_1fr] gap-3">
      <span className="num pt-1 text-[13px] text-dim">{n}</span>
      <div><p className="text-[17px] text-paper">{title}</p><p className="mt-1 text-[14px] leading-relaxed text-mute">{children}</p></div>
    </li>
  );
}
