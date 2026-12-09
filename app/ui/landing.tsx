"use client";

import { TwoMarketsBlock } from "./two-markets";
import { seatTitle } from "@/lib/crew";
import Link from "next/link";
import { Faq } from "./faq";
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
  ["The price you pay", "Whatever it is when the copy lands", "Today's price, even if it ran up", "Only while it still beats its costs at the price you pay"],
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
export function Landing({ s, onTry, onTest, onWatch, onOpenMarket }: { s: Any; onTry: () => void; onTest?: () => void; onWatch: () => void; onOpenMarket: (i: number) => void }) {
  // On devnet the first button gives a throwaway wallet in this browser, funded with test money: no extension, no sign-up.
  const start = NET.testMoney && onTest ? onTest : onTry;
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
          <p className="text-[12.5px] uppercase tracking-[0.14em] text-sol">AI copy trading for prediction markets &amp; perps</p>
          <h1 className="mt-3 font-display text-[34px] leading-[1.15] sm:text-[46px]">The copy trader that knows when to say <em className="text-sol not-italic">no</em>.</h1>
          <p className="mt-5 max-w-xl text-[16px] leading-relaxed text-mute">
            Miokuri watches {sourceName} with two AI models (a Strategist and an Auditor) and plain code: the Scout reads prices (a small model reads posts from X), and the Risk seat and the Trader, the only seat that spends, run on fixed rules no model can bend. It buys only when what&apos;s left after fees and price impact clears its bar, never above the price limit it sets. Perps are checked on paper only. Turn on Autopilot and it copies for you, from a wallet you own, inside limits you set, with the daily cap enforced by Solana. Every yes and every no is written on Solana, so you can check the record yourself.
          </p>
          {/* The two markets, and exactly what is live in each */}
          <div className="mt-5 flex flex-wrap gap-2 text-[12.5px]">
            <button onClick={() => document.getElementById("two-markets")?.scrollIntoView({ behavior: "smooth", block: "start" })} className="inline-flex items-center gap-2 rounded-full border border-go/40 bg-go/10 px-3 py-1.5 text-paper hover:border-go">
              <span className="h-1.5 w-1.5 rounded-full bg-go" aria-hidden />Prediction markets <span className="text-go">· live on pm-AMM</span>
            </button>
            <button onClick={() => document.getElementById("two-markets")?.scrollIntoView({ behavior: "smooth", block: "start" })} className="inline-flex items-center gap-2 rounded-full border border-hold/40 bg-hold/10 px-3 py-1.5 text-paper hover:border-hold">
              <span className="h-1.5 w-1.5 rounded-full bg-hold" aria-hidden />Perps <span className="text-hold">· on paper, Pacifica &amp; Bullet</span>
            </button>
          </div>
          <div className="mt-6 flex flex-wrap items-center gap-x-5 gap-y-3">
            <button onClick={start} className="rounded-xl bg-paper px-5 py-3 text-[15px] font-medium text-ink hover:opacity-90">{NET.testMoney ? "Start with free test money" : "Connect your wallet"}</button>
            {NET.testMoney && onTest && <button onClick={onTry} className="text-[14px] text-mute hover:text-paper">or connect Phantom / Solflare</button>}
            <Link href="/x" className="rounded-xl border border-line px-4 py-3 text-[14px] text-paper hover:border-paper/60">X-ray a trade you saw</Link>
            <button onClick={() => document.getElementById("track-record")?.scrollIntoView({ behavior: "smooth", block: "start" })} className="text-[14px] text-mute hover:text-paper">See its record ↓</button>
            <button onClick={onWatch} className="text-[14px] text-mute hover:text-paper">Watch it work ↓</button>
          </div>
          <p className="mt-3 text-[12.5px] text-dim">{NET.isMainnet ? "Solana mainnet · real USDC from your own wallet · nothing moves without your signature or the limits you sign" : "Solana devnet test money · nothing moves without your signature or the limits you sign · no real funds, ever"}</p>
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
        <Stat v={<><Counter value={s.totals.cases?.letGo ?? s.totals.refused} /> <span className="text-[13px] text-mute">of {s.totals.cases?.all ?? s.totals.receipts}</span></>} k="Distinct trades it let go, all time" />
        <Stat v={<Counter value={s.totals.copied} />} k="Buys it made on-chain, all time" />
        <Stat v={watching} k="Markets it watches" />
        <Stat v={<Counter value={s.totals.receipts + (s.perps?.receipts?.length ?? 0)} />} k={s.perps?.receipts?.length ? `Receipts anyone can check (${s.totals.receipts} trades, ${s.perps.receipts.length} perp checks)` : "Receipts anyone can check"} />
      </section>

      <ProofOnSolana s={s} />
      <TwoMarkets s={s} />
      <DecisionGraph s={s} />
      <TrackRecord s={s} />
      <StrategyLibrary s={s} onPractice={onTry} />
      {/* An empty shop window reads as a dead product: show it once someone has published a strategy. */}
      {(s.market?.strategies?.length ?? 0) > 0 && <Marketplace s={s} onConnect={onTry} />}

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
          <Can n="01" title="Practice for free">{NET.testMoney ? "Start with free test money: a test wallet in your browser, funded in seconds. Learn how it works without risking anything." : "Run a strategy with pretend money on Miokuri's real decisions before you put in any USDC."}</Can>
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
            <Step n={seatTitle("scout")} title="Reads the crowd">The odds on Polymarket, the wallets that trade them, and calls posted on X.</Step>
            <Step n={seatTitle("strategist")} title="Works out the gap">How far the price here is from the crowd&apos;s chance, and what copying would cost.</Step>
            <Step n={seatTitle("risk")} title="Five checks, no AI">Fresh, worth it after costs, a sensible size, inside the limits, a trusted source. One no stops the trade.</Step>
            <Step n={seatTitle("trader")} title="The only one who spends">Buys only after every check passes. For you, it only prepares the move: you sign it.</Step>
            <Step n={seatTitle("auditor")} title="Writes the receipt">Hashes every decision and anchors it on Solana, including every no.</Step>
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
          <p className="text-[15px] text-paper">{NET.testMoney ? "Ready to try? No wallet needed: a test wallet in this browser, funded in seconds." : "Ready to try? It takes a wallet and about a minute."}</p>
          <a className="link mt-1 inline-block text-[12.5px] text-mute" href={`https://x.com/${s.brand?.x ?? "PerkOS_Miokuri"}`} target="_blank" rel="noreferrer">Follow @{s.brand?.x ?? "PerkOS_Miokuri"} on X for every decision ↗</a>
        </div>
        <div className="flex flex-wrap items-center gap-3">
          {NET.testMoney && onTest && <button onClick={onTry} className="text-[13px] text-mute hover:text-paper">Connect Phantom / Solflare</button>}
          <button onClick={start} className="rounded-xl border border-paper/40 px-4 py-2.5 text-[14px] text-paper hover:bg-paper hover:text-ink">{NET.testMoney ? "Start with free test money" : "Connect your wallet"}</button>
        </div>
      </div>

      <div className="mt-16 flex items-center gap-4">
        <h2 className="font-display text-[22px]">The desk, live</h2>
        <span className="h-px flex-1 bg-line" />
      </div>
      <Faq />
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

/**
 * The two markets Miokuri works on, side by side, with what is actually live in each. Prediction markets: real trades
 * on pm-AMM mirrors (test money on devnet), copyable by hand or by Autopilot. Perps: the same crew decides, with fees
 * and funding counted, and writes a receipt, but on paper: nothing is traded. Numbers come from the desk, live.
 */
function TwoMarkets({ s }: { s: Any }) {
  const rows: Any[] = s.perps?.rows ?? [];
  const wouldCopy = rows.filter((r) => r.verdict.verdict === "paper_copy").length;
  const symbols = new Set(rows.map((r) => r.quote.symbol)).size;
  const venues = [...new Set(rows.map((r) => r.quote.venue))];
  const topPerps = [...rows].sort((a, b) => Math.abs(b.verdict.movePct) - Math.abs(a.verdict.movePct)).slice(0, 3);
  const topMarkets = [...(s.markets ?? [])].filter((m: Any) => m.pSource != null && m.pAmm != null)
    .sort((a: Any, b: Any) => Math.abs(b.pSource - b.pAmm) - Math.abs(a.pSource - a.pAmm)).slice(0, 3);
  const go = (id: string) => document.getElementById(id)?.scrollIntoView({ behavior: "smooth", block: "start" });
  return (
    <section className="mt-14 scroll-mt-6" id="two-markets" aria-label="Two markets">
      <h2 className="font-display text-[clamp(1.5rem,3vw,2rem)] leading-tight">Prediction markets and perps</h2>
      <p className="mt-1 max-w-2xl text-[14px] leading-relaxed text-mute">Prediction markets run through the crew and Aun&apos;s fixed Risk gates, with real (test) trades. Perps are on paper only: a simple rule, not validated yet, checks a move against fees and funding, and no money moves.</p>
      {/* Where the two halves meet: the same price question, priced by the crowd and by the perp market. */}
      {(s.markets ?? []).filter((m: Any) => m.perp).slice(0, 3).map((m: Any) => (
        <div key={m.pda}>
          <TwoMarketsBlock t={m.perp} />
          <p className="mt-1.5 px-1 text-[12px] text-dim">{m.name} · <a className="link" href={m.sourceUrl} target="_blank" rel="noreferrer">on {m.sourceName ?? "Polymarket"} ↗</a> · mirrored on Solana, where the desk can trade it</p>
        </div>
      ))}
      <div className="mt-5 grid gap-4 lg:grid-cols-2">
        <article className="rounded-2xl border border-go/30 bg-ink-2/60 p-5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="font-display text-[22px]">Prediction markets</h3>
            <span className="rounded-full bg-go/15 px-2.5 py-0.5 text-[12px] text-go">Live · {NET.testMoney ? "test money, devnet" : "real USDC"}</span>
          </div>
          <p className="mt-2 text-[13.5px] leading-relaxed text-mute">Polymarket questions mirrored on pm-AMM on Solana. The crew buys when the gap clears its bar after costs; you can copy a buy while it still beats its costs at the price you&apos;d pay (by the same bar Miokuri asked of itself), by hand or with Autopilot from a wallet you own.</p>
          <div className="num mt-4 grid grid-cols-4 gap-2 text-center">
            <Mini v={s.markets?.length ?? 0} k="markets" />
            <Mini v={s.totals?.cases?.all ?? s.totals?.receipts ?? 0} k="decisions" />
            <Mini v={s.totals?.copied ?? 0} k="bought" tone="text-go" />
            <Mini v={s.totals?.cases?.letGo ?? s.totals?.refused ?? 0} k="let go" tone="text-paper" />
          </div>
          {(s.totals?.paper ?? 0) + (s.totals?.failed ?? 0) > 0 && (
            <p className="num mt-1.5 text-[11.5px] text-dim">The rest: {s.totals?.paper ?? 0} paper {s.totals?.paper === 1 ? "copy" : "copies"} (a yes it couldn&apos;t place){s.totals?.failed ? `, ${s.totals.failed} failed to send` : ""}.</p>
          )}
          <ul className="num mt-4 space-y-1.5 text-[12.5px]">
            {topMarkets.map((m: Any) => {
              const g = m.pSource - m.pAmm;
              return (
                <li key={m.pda} className="flex items-center justify-between gap-3 border-t border-line pt-1.5">
                  <span className="truncate font-sans text-paper/90">{String(m.name).replace(/^Will /, "").replace(/\?$/, "")}</span>
                  <span className="shrink-0 text-mute">pm-AMM {(m.pAmm * 100).toFixed(0)}% · {sourceShort(m)} {(m.pSource * 100).toFixed(0)}% · <span className={Math.abs(g) >= 0.03 ? "text-go" : ""}>{g >= 0 ? "+" : "−"}{Math.abs(g * 100).toFixed(1)} pts</span></span>
                </li>
              );
            })}
          </ul>
          <button onClick={() => go("track-record")} className="mt-4 text-[13px] text-go hover:underline">See every decision and its receipt ↓</button>
        </article>

        <article className="rounded-2xl border border-hold/30 bg-ink-2/60 p-5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="font-display text-[22px]">Perps</h3>
            <span className="rounded-full bg-hold/15 px-2.5 py-0.5 text-[12px] text-hold">On paper · never traded</span>
          </div>
          <p className="mt-2 text-[13.5px] leading-relaxed text-mute">Perp markets on {venues.length ? venues.join(" and ") : "Solana perp venues"}. For each, the crew asks whether copying the crowd&apos;s side for a day would pay for getting in, getting out and the funding, and writes the answer as a receipt. No money moves yet.</p>
          <div className="num mt-4 grid grid-cols-4 gap-2 text-center">
            <Mini v={symbols} k="markets" />
            <Mini v={rows.length} k="venue reads" />
            <Mini v={wouldCopy} k="would copy" tone="text-hold" />
            <Mini v={rows.length - wouldCopy} k="let go" tone="text-wash" />
          </div>
          <ul className="num mt-4 space-y-1.5 text-[12.5px]">
            {topPerps.map((r: Any) => (
              <li key={`${r.quote.venue}:${r.quote.symbol}`} className="flex items-center justify-between gap-3 border-t border-line pt-1.5">
                <span className="font-sans text-paper/90">{r.quote.symbol} <span className="text-dim">· {r.quote.venue}</span></span>
                <span className="shrink-0 text-mute"><span className={r.verdict.movePct >= 0 ? "text-go" : "text-alert"}>{r.verdict.movePct >= 0 ? "+" : "−"}{Math.abs(r.verdict.movePct).toFixed(1)}%</span> 24h · <span className={r.verdict.verdict === "paper_copy" ? "text-hold" : "text-wash"}>{r.verdict.verdict === "paper_copy" ? `would copy ${r.verdict.side}` : "let go"}</span></span>
              </li>
            ))}
            {topPerps.length === 0 && <li className="font-sans text-mute">Reading the perp venues…</li>}
          </ul>
          <button onClick={() => go("perps")} className="mt-4 text-[13px] text-hold hover:underline">See every perp verdict ↓</button>
        </article>
      </div>
    </section>
  );
}

const sourceShort = (m: Any) => (m.sourceName ?? "Polymarket").split(" ")[0];
function Mini({ v, k, tone = "text-paper" }: { v: number; k: string; tone?: string }) {
  return <div className="rounded-xl border border-line bg-ink/40 px-2 py-2"><p className={`text-[20px] leading-none ${tone}`}>{v}</p><p className="mt-1 font-sans text-[11px] text-dim">{k}</p></div>;
}

const ProofLink = ({ href, children }: { href?: string | null; children: React.ReactNode }) =>
  href ? <a className="rounded-full border border-line px-3 py-1 text-mute hover:border-paper/40 hover:text-paper" href={href} target="_blank" rel="noreferrer">{children} ↗</a> : null;

/** What anyone can check on Solana right now: the numbers, each next to the account or transaction that proves it. */
function ProofOnSolana({ s }: { s: Any }) {
  const p = s.proof;
  if (!p) return null;
  const unit = s.venue?.unit ?? NET.unit;
  const latest = (s.receipts ?? []).find((r: Any) => r.anchorUrl)?.anchorUrl as string | undefined;
  return (
    <section className="mt-8 rounded-2xl border border-line bg-ink-2/40 p-5" aria-label="Check it on Solana">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 className="text-[16px] text-paper">Check it on Solana</h2>
        <span className="text-[12px] text-dim">{NET.testMoney ? "Solana devnet, test money" : "Solana mainnet"}</span>
      </div>
      <p className="num mt-2 text-[13px] leading-relaxed text-mute">
        {p.anchored} decisions anchored as Memo receipts · {p.deskTrades} buys by the desk on pm-AMM, {p.deskVolume.toFixed(2)} {unit} in volume ·{" "}
        {p.venueFees.toFixed(2)} {unit} in pm-AMM swap fees generated ({(p.venueFeeBps / 100).toFixed(0)}%, half to the market&apos;s creator)
        {p.copies > 0 ? <> · {p.copies} cop{p.copies === 1 ? "y" : "ies"} by {p.copyWallets} wallet{p.copyWallets === 1 ? "" : "s"}, {p.copyVolume.toFixed(2)} {unit}</> : null}
      </p>
      <div className="mt-3 flex flex-wrap gap-2 text-[12.5px]">
        <ProofLink href={latest}>Latest receipt (Memo)</ProofLink>
        <ProofLink href={p.links?.desk}>{p.links?.fund && p.links.fund === p.links.desk ? "Desk wallet, also the liquidity fund" : "Desk wallet"}</ProofLink>
        {(p.links?.markets ?? []).map((m: Any) => <ProofLink key={m.url} href={m.url}>Market: {String(m.name).replace(/^Will /, "").replace(/\?$/, "").slice(0, 32)}</ProofLink>)}
        <ProofLink href={p.links?.fee}>Fee account</ProofLink>
        {p.links?.fund !== p.links?.desk && <ProofLink href={p.links?.fund}>Liquidity fund</ProofLink>}
        <ProofLink href={p.links?.program}>pm-AMM program</ProofLink>
      </div>
    </section>
  );
}
