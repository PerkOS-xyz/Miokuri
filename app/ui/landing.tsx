"use client";

import { DecisionGraph } from "./decision-graph";
import { NET } from "@/lib/network";

import { useState } from "react";
import { crewForReceipt } from "@/lib/explain";
import { AgentGraph } from "./agent-graph";
import { StrategyLibrary } from "./library";
import { Marketplace } from "./market";
import { TrackRecord } from "./record";
import { type Any, Counter, ago } from "./kit";

const pc = (p: number) => `${Math.round(p * 100)}%`;
const cents = (p: number) => `${Math.round(p * 100)}¢`;
const shortQ = (q: string) => q.replace(/^Will (the )?/, "").replace(/ by December 31, 2026\?$| in 2026\?$| of 2026\?$| 2026\?$/, "").replace(/\?$/, "");
const COMPARE: [string, string, string, string][] = [
  ["When fees eat the gap", "Copies anyway", "Copies anyway", "Says no, and shows the math"],
  ["The price you pay", "Whatever it is when the copy lands", "Today's price, even if it ran up", "Never above the price that was paid"],
  ["Where your money is", "Often a bot's wallet or a shared key", "Your account on the platform", "A smart wallet you own; revoke on Solana any time"],
  ["Spending limits", "Settings in an app", "Settings in an app", "A daily cap Solana enforces; per-trade and total limits the desk checks"],
  ["Proof", "A leaderboard", "A leaderboard", "A receipt on Solana for every yes and every no"],
];
const VERDICT: Record<string, { word: string; tone: string }> = {
  COPIED: { word: "Bought", tone: "text-go" },
  PAPER: { word: "Practice", tone: "text-hold" },
  NOT_COPIED: { word: "Let go", tone: "text-wash" },
  FAILED: { word: "Failed", tone: "text-mute" },
};

/**
 * What a visitor without a wallet sees first, written for someone who has never traded: what a prediction market
 * is (with a live example), what they can do here, the crew replaying its last real decisions seat by seat, and
 * what it is watching. One primary action: try it with test money.
 */
export function Landing({ s, onTry, onWatch, onOpenMarket }: { s: Any; onTry: () => void; onWatch: () => void; onOpenMarket: (i: number) => void }) {
  const recent: Any[] = s.receipts.slice(0, 5);
  const [pick, setPick] = useState(0);
  const r = recent[Math.min(pick, recent.length - 1)];
  const mkOf = (x: Any) => s.markets.find((m: Any) => m.pda === x?.signal.marketPda);
  const watching = s.markets.length;
  const sourceName = s.source?.name ?? "Polymarket";
  // The live example for "what is a prediction market": the market with the biggest gap between the two prices.
  const ex = [...s.markets].filter((m: Any) => m.pSource != null && m.pAmm != null).sort((a: Any, b: Any) => Math.abs(b.pSource - b.pAmm) - Math.abs(a.pSource - a.pAmm))[0];

  return (
    <div>
      {/* Hero */}
      <section className="mt-10 grid gap-10 lg:grid-cols-[1.1fr_1fr] lg:items-start">
        <div className="lg:pt-6">
          <p className="text-[12.5px] uppercase tracking-[0.14em] text-sol">AI copy trading for prediction markets</p>
          <h1 className="mt-3 font-display text-[34px] leading-[1.15] sm:text-[46px]">The copy trader that knows when to say <em className="text-sol not-italic">no</em>.</h1>
          <p className="mt-5 max-w-xl text-[16px] leading-relaxed text-mute">
            Miokuri&apos;s five AI agents watch {sourceName} and copy a trade only when the price gap still clears its bar after fees, never above the price that was paid. Turn on Autopilot and it copies for you, from a wallet you own, inside limits you set, with the daily cap enforced by Solana. Every yes and every no is written on Solana, so you can check the record yourself.
          </p>
          <div className="mt-7 flex flex-wrap items-center gap-x-5 gap-y-3">
            <button onClick={onTry} className="rounded-xl bg-paper px-5 py-3 text-[15px] font-medium text-ink hover:opacity-90">{NET.testMoney ? "Start with free test money" : "Connect your wallet"}</button>
            <button onClick={() => document.getElementById("track-record")?.scrollIntoView({ behavior: "smooth", block: "start" })} className="text-[14px] text-mute hover:text-paper">See its record ↓</button>
            <button onClick={onWatch} className="text-[14px] text-mute hover:text-paper">Watch it work ↓</button>
          </div>
          <p className="mt-3 text-[12.5px] text-dim">{NET.isMainnet ? "Solana mainnet · real USDC from your own wallet · nothing moves without your signature or the limits you sign" : "Solana devnet test money · nothing moves without your signature · no real funds, ever"}</p>
        </div>

        {/* The crew, replaying a real decision */}
        <div className="rounded-2xl border border-line bg-ink-2/60 p-5">
          <div className="flex items-center gap-3">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src="/brand/miokuri-avatar-512.webp" alt="" width={40} height={40} className="h-10 w-10 rounded-xl border border-line object-cover" />
            <div className="min-w-0 flex-1">
              <p className="flex items-center gap-2 text-[12px] text-mute"><span className="live-dot inline-block h-1.5 w-1.5 rounded-full bg-go" />The crew, live{r ? ` · ${ago(r.ts)}` : ""}</p>
              <p className="truncate text-[14px] text-paper">{r && mkOf(r) ? shortQ(mkOf(r).name) : "Waiting for its first decision"}</p>
            </div>
            {r && <span className={`shrink-0 text-[12px] font-medium uppercase tracking-wider ${VERDICT[r.outcome]?.tone}`}>{VERDICT[r.outcome]?.word}</span>}
          </div>
          {r && <div className="mt-5"><AgentGraph steps={crewForReceipt(r, sourceName)} runKey={r.id} compact /></div>}
          {recent.length > 1 && (
            <div className="mt-5 border-t border-line pt-3">
              <p className="text-[11.5px] text-dim">Replay one of its last decisions</p>
              <div className="mt-2 flex flex-wrap gap-1.5">
                {recent.map((x, i) => (
                  <button key={x.id} onClick={() => setPick(i)} aria-pressed={i === pick}
                    className={`rounded-full border px-2.5 py-1 text-[11.5px] ${i === pick ? "border-paper/60 text-paper" : "border-line text-mute hover:text-paper"}`}>
                    <span className={VERDICT[x.outcome]?.tone}>{VERDICT[x.outcome]?.word}</span> · {ago(x.ts)}
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>
      </section>

      {/* Real numbers */}
      <section className="num mt-12 grid grid-cols-2 gap-x-8 gap-y-5 border-y border-line py-6 sm:grid-cols-4" aria-label="Live numbers">
        <Stat v={<><Counter value={s.totals.refused} /> <span className="text-[13px] text-mute">of {s.totals.receipts}</span></>} k="Trades it said no to" />
        <Stat v={<Counter value={s.totals.copied} />} k="Trades it made on-chain" />
        <Stat v={watching} k="Markets it watches" />
        <Stat v={<Counter value={s.totals.receipts + (s.perps?.receipts?.length ?? 0)} />} k="Receipts anyone can check" />
      </section>

      <DecisionGraph s={s} />
      <TrackRecord s={s} />
      <StrategyLibrary s={s} onPractice={onTry} />
      <Marketplace s={s} onConnect={onTry} />

      {/* Why not just copy */}
      <section className="mt-14" aria-label="Why not just copy">
        <h2 className="font-display text-[28px]">Why not just copy the top traders?</h2>
        <p className="mt-3 max-w-2xl text-[15px] leading-relaxed text-mute">Copying sounds easy. But by the time you copy, the price has moved, and fees take another bite. A good trader can still be a bad trade to copy. Here is what changes.</p>
        <div className="mt-6 overflow-x-auto rounded-2xl border border-line">
          <table className="w-full min-w-[620px] text-left text-[13.5px]">
            <thead>
              <tr className="border-b border-line text-[12px] text-dim">
                <th className="px-4 py-3 font-normal"> </th>
                <th className="px-4 py-3 font-normal">A copy bot that mirrors everything</th>
                <th className="px-4 py-3 font-normal">Copying at today&apos;s price</th>
                <th className="px-4 py-3 font-medium text-paper">Miokuri</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {COMPARE.map(([k, a, b, c]) => (
                <tr key={k}>
                  <td className="px-4 py-3 text-mute">{k}</td>
                  <td className="px-4 py-3 text-mute">{a}</td>
                  <td className="px-4 py-3 text-mute">{b}</td>
                  <td className="px-4 py-3 text-paper"><span className="mr-1.5 text-go">✓</span>{c}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      {/* What a prediction market is, with a live example */}
      <section className="mt-14 grid gap-8 lg:grid-cols-[1fr_1fr]" aria-label="What is a prediction market">
        <div>
          <h2 className="font-display text-[28px]">New to this? It&apos;s simpler than it sounds.</h2>
          <p className="mt-4 text-[15px] leading-relaxed text-mute">
            A prediction market asks a yes-or-no question about the future. You buy a share of YES or NO. If your side happens, each share pays <span className="text-paper">$1</span>. If not, it pays nothing. The price is the crowd&apos;s guess of the chance.
          </p>
          <p className="mt-3 text-[15px] leading-relaxed text-mute">
            The same question can cost different amounts in different places. When it&apos;s cheaper here than the crowd thinks it should be, there may be a deal. Miokuri&apos;s job is to tell a real deal from one that fees would eat.
          </p>
        </div>
        {ex && (
          <div className="rounded-2xl border border-line p-5">
            <p className="text-[11.5px] uppercase tracking-wider text-dim">Live example, right now</p>
            <p className="mt-2 text-[16px] text-paper">{shortQ(ex.name)}?</p>
            {(() => {
              const side = ex.pSource > ex.pAmm ? "yes" : "no";
              const crowd = side === "yes" ? ex.pSource : 1 - ex.pSource;
              const here = side === "yes" ? ex.pAmm : 1 - ex.pAmm;
              const S = side.toUpperCase();
              return (
                <ul className="mt-4 space-y-2.5 text-[14px]">
                  <li className="flex justify-between gap-4"><span className="text-mute">{sourceName} says {S} has a</span><span className="num text-src">{pc(crowd)} chance</span></li>
                  <li className="flex justify-between gap-4"><span className="text-mute">Here, one {S} share costs</span><span className="num text-paper">{cents(here)}</span></li>
                  <li className="flex justify-between gap-4"><span className="text-mute">If {S} happens, it pays</span><span className="num text-go">$1.00</span></li>
                  <li className="border-t border-line pt-2.5 text-[13px] leading-relaxed text-mute">
                    {crowd > here
                      ? <>That looks cheap by {Math.round((crowd - here) * 100)} points. Before calling it a deal, the crew subtracts fees and price impact. Most gaps don&apos;t survive that.</>
                      : <>No gap here: the price already matches the crowd. The crew would let it go.</>}
                  </li>
                </ul>
              );
            })()}
            <button onClick={() => onOpenMarket(s.markets.indexOf(ex))} className="mt-4 text-[13px] text-mute hover:text-paper">See this market →</button>
          </div>
        )}
      </section>

      {/* What you can do */}
      <section className="mt-14" aria-label="What you can do here">
        <h2 className="font-display text-[28px]">What you can do here</h2>
        <ul className="mt-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <Can n="01" title="Practice for free">{NET.testMoney ? "Connect a Solana wallet and get $25 of test money. Learn how it works without risking anything." : "Run a strategy with pretend money on Miokuri's real decisions before you put in any USDC."}</Can>
          <Can n="02" title="Copy it, or let it copy for you">Copy a buy with one click, or turn on Autopilot: it copies from a wallet you own, inside the limits you set.</Can>
          <Can n="03" title="Get a second opinion">Pick your own side and amount. The crew checks it with the same five rules it uses on itself, before you sign.</Can>
          <Can n="04" title="Check everything">Every yes and every no has a receipt written on Solana. Open any of them and verify it yourself.</Can>
        </ul>
      </section>

      {/* How it works */}
      <section className="mt-14 grid gap-10 lg:grid-cols-[1fr_1.1fr] lg:items-center" aria-label="How it works">
        <div className="overflow-hidden rounded-2xl bg-[#3e0376]">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/brand/miokuri-crew-1200.webp" alt="The Miokuri crew: Scout, Strategist, Miokuri, Trader, Auditor and Risk" width={1200} height={800} loading="lazy" className="block aspect-[3/2] w-full object-contain" />
        </div>
        <div>
          <h2 className="font-display text-[28px]">Who does what</h2>
          <ol className="mt-6 space-y-5">
            <Step n="Scout" title="Reads the crowd">The odds on Polymarket, the wallets that trade them, and calls posted on X.</Step>
            <Step n="Strategist" title="Works out the gap">How far the price here is from the crowd&apos;s chance, and what copying would cost.</Step>
            <Step n="Risk" title="Five checks, no AI">Fresh, worth it after costs, a sensible size, inside the limits, a trusted source. One no stops the trade.</Step>
            <Step n="Trader" title="The only one who spends">Buys only after every check passes. For you, it only prepares the move: you sign it.</Step>
            <Step n="Auditor" title="Writes the receipt">Hashes every decision and anchors it on Solana, including every no.</Step>
          </ol>
        </div>
      </section>

      {/* What it's watching */}
      {watching > 0 && (
        <section className="mt-14" aria-label="What it is watching">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <h2 className="font-display text-[28px]">What it&apos;s watching now</h2>
            <span className="text-[12.5px] text-dim">the crowd&apos;s chance of YES · gap means one side is priced off here, before costs</span>
          </div>
          <ul className="mt-5 grid gap-x-8 sm:grid-cols-2">
            {s.markets.map((m: Any, i: number) => {
              const gap = m.pSource != null && m.pAmm != null ? Math.abs(m.pSource - m.pAmm) : 0;
              return (
                <li key={m.pda} className="border-t border-line">
                  <button onClick={() => onOpenMarket(i)} className="group flex w-full items-center gap-3 py-3 text-left">
                    <span className="min-w-0 flex-1 truncate text-[14.5px] text-paper/90 group-hover:text-paper">{shortQ(m.name)}</span>
                    {gap >= 0.03 && <span className="shrink-0 rounded-full bg-go/15 px-2 py-0.5 text-[11px] text-go" title="The price here is 3+ points off the crowd. The crew still checks fees and price impact before anything is bought.">gap</span>}
                    <span className="num w-12 shrink-0 text-right text-[14px] text-src">{m.pSource != null ? pc(m.pSource) : "—"}</span>
                    <span className="shrink-0 text-dim group-hover:text-paper" aria-hidden>→</span>
                  </button>
                </li>
              );
            })}
          </ul>
        </section>
      )}

      <div className="mt-14 flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-line px-6 py-5">
        <div>
          <p className="text-[15px] text-paper">Ready to try? It takes a wallet and about a minute.</p>
          <a className="link mt-1 inline-block text-[12.5px] text-mute" href={`https://x.com/${s.brand?.x ?? "MiokuriMarket"}`} target="_blank" rel="noreferrer">Follow @{s.brand?.x ?? "MiokuriMarket"} on X for every decision ↗</a>
        </div>
        <button onClick={onTry} className="rounded-xl border border-paper/40 px-4 py-2.5 text-[14px] text-paper hover:bg-paper hover:text-ink">{NET.testMoney ? "Start with free test money" : "Connect your wallet"}</button>
      </div>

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

function Can({ n, title, children }: { n: string; title: string; children: React.ReactNode }) {
  return (
    <li className="rounded-2xl border border-line p-5">
      <span className="num text-[12px] text-dim">{n}</span>
      <p className="mt-2 text-[16px] text-paper">{title}</p>
      <p className="mt-1.5 text-[13.5px] leading-relaxed text-mute">{children}</p>
    </li>
  );
}

function Step({ n, title, children }: { n: string; title: string; children: React.ReactNode }) {
  return (
    <li className="grid grid-cols-[88px_1fr] gap-3">
      <span className="pt-0.5 text-[12.5px] text-dim">{n}</span>
      <div><p className="text-[16px] text-paper">{title}</p><p className="mt-0.5 text-[13.5px] leading-relaxed text-mute">{children}</p></div>
    </li>
  );
}
