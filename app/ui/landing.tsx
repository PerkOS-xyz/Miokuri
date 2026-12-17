"use client";

import { TwoMarketsBlock } from "./two-markets";
import { seatTitle } from "@/lib/crew";
import Link from "next/link";
import { Faq } from "./faq";
import { DecisionGraph } from "./decision-graph";
import { NET } from "@/lib/network";

import { useState } from "react";
import { crewForReceipt, sideWord } from "@/lib/explain";
import { AgentGraph } from "./agent-graph";
import { StrategyLibrary } from "./library";
import { Marketplace } from "./market";
import { TrackRecord } from "./record";
import { msg } from "@/lib/i18n";
import { useHref, useT } from "./i18n";
import { type Any, Counter, OUTCOME, ago } from "./kit";
import { ptsText } from "./live";
import { Rich } from "./rich";

const pc = (p: number) => `${Math.round(p * 100)}%`;
const cents = (p: number) => `${Math.round(p * 100)}¢`;
const shortQ = (q: string) => q.replace(/^Will (the )?/, "").replace(/ by December 31, 2026\?$| in 2026\?$| of 2026\?$| 2026\?$/, "").replace(/\?$/, "");
const COMPARE: [string, string, string, string][] = [
  [msg("When fees eat the gap"), msg("Copies anyway"), msg("Copies anyway"), msg("Says no, and shows the math")],
  [msg("The price you pay"), msg("Whatever it is when the copy lands"), msg("Today's price, even if it ran up"), msg("Only while it still beats its costs at the price you pay")],
  [msg("Where your money is"), msg("Often a bot's wallet or a shared key"), msg("Your account on the platform"), msg("A smart wallet you own; revoke on Solana any time")],
  [msg("Spending limits"), msg("Settings in an app"), msg("Settings in an app"), msg("A daily cap Solana enforces; per-trade and total limits the desk checks")],
  [msg("Proof"), msg("A leaderboard"), msg("A leaderboard"), msg("A receipt on Solana for every yes and every no")],
];
const VERDICT: Record<string, { word: string; tone: string }> = {
  COPIED: { word: msg("Bought||what the desk did with a signal"), tone: "text-go" },
  PAPER: { word: msg("Practice||what the desk did with a signal: a practice copy"), tone: "text-hold" },
  NOT_COPIED: { word: OUTCOME.NOT_COPIED.name, tone: "text-wash" },
  FAILED: { word: OUTCOME.FAILED.name, tone: "text-mute" },
};

/**
 * What a visitor without a wallet sees first, written for someone who has never traded: what a prediction market
 * is (with a live example), what they can do here, the crew replaying its last real decisions seat by seat, and
 * what it is watching. One primary action: try it with test money.
 */
export function Landing({ s, onTry, onTest, onWatch, onOpenMarket }: { s: Any; onTry: () => void; onTest?: () => void; onWatch: () => void; onOpenMarket: (i: number) => void }) {
  const t = useT(), h = useHref();
  // On devnet the first button gives a throwaway wallet in this browser, funded with test money: no extension, no sign-up.
  const start = NET.testMoney && onTest ? onTest : onTry;
  const recent: Any[] = s.receipts.slice(0, 5);
  const [pick, setPick] = useState(0);
  const r = recent[Math.min(pick, recent.length - 1)];
  const mkOf = (x: Any) => s.markets.find((m: Any) => m.pda === x?.signal.marketPda);
  const verdict = (x: Any) => (VERDICT[x.outcome] ? t(VERDICT[x.outcome].word) : "");
  const watching = s.markets.length;
  const sourceName = s.source?.name ?? "Polymarket";
  // The live example for "what is a prediction market": the market with the biggest gap between the two prices.
  const ex = [...s.markets].filter((m: Any) => m.pSource != null && m.pAmm != null).sort((a: Any, b: Any) => Math.abs(b.pSource - b.pAmm) - Math.abs(a.pSource - a.pAmm))[0];

  return (
    <div>
      {/* Hero */}
      <section className="mt-10 grid gap-10 lg:grid-cols-[1.1fr_1fr] lg:items-start">
        <div className="lg:pt-6">
          <p className="text-[12.5px] uppercase tracking-[0.14em] text-sol">{t("AI copy trading for prediction markets & perps")}</p>
          <h1 className="mt-3 font-display text-[34px] leading-[1.15] sm:text-[46px]"><Rich text={t("The copy trader that knows when to say <em>no</em>.")} tags={{ em: (c) => <em className="text-sol not-italic">{c}</em> }} /></h1>
          <p className="mt-5 max-w-xl text-[16px] leading-relaxed text-mute">
            {t("Miokuri watches {source} with two AI models (a Strategist and an Auditor) and plain code: the Scout reads prices (a small model reads posts from X), and the Risk seat and the Trader, the only seat that spends, run on fixed rules no model can bend. It buys only when what's left after fees and price impact clears its bar, never above the price limit it sets. The BTC, ETH and SOL perps give it a second opinion on price questions; it doesn't trade them. Turn on Autopilot and it copies for you, from a wallet you own, inside limits you set, with the daily cap enforced by Solana. Every yes and every no is written on Solana, so you can check the record yourself.", { source: sourceName })}
          </p>
          {/* The two markets, and exactly what is live in each */}
          <div className="mt-5 flex flex-wrap gap-2 text-[12.5px]">
            <button onClick={() => document.getElementById("two-markets")?.scrollIntoView({ behavior: "smooth", block: "start" })} className="inline-flex items-center gap-2 rounded-full border border-go/40 bg-go/10 px-3 py-1.5 text-paper hover:border-go">
              <span className="h-1.5 w-1.5 rounded-full bg-go" aria-hidden /><Rich text={t("Prediction markets <b>· live on pm-AMM</b>")} tags={{ b: (c) => <span className="text-go">{c}</span> }} />
            </button>
            <button onClick={() => document.getElementById("two-markets")?.scrollIntoView({ behavior: "smooth", block: "start" })} className="inline-flex items-center gap-2 rounded-full border border-hold/40 bg-hold/10 px-3 py-1.5 text-paper hover:border-hold">
              <span className="h-1.5 w-1.5 rounded-full bg-hold" aria-hidden /><Rich text={t("Perps <b>· second opinion on price questions</b>")} tags={{ b: (c) => <span className="text-hold">{c}</span> }} />
            </button>
          </div>
          <div className="mt-6 flex flex-wrap items-center gap-x-5 gap-y-3">
            <button onClick={start} className="rounded-xl bg-paper px-5 py-3 text-[15px] font-medium text-ink hover:opacity-90">{t(NET.testMoney ? "Start with free test money" : "Connect your wallet")}</button>
            {NET.testMoney && onTest && <button onClick={onTry} className="text-[14px] text-mute hover:text-paper">{t("or connect Phantom / Solflare")}</button>}
            <Link href={h("/x")} className="rounded-xl border border-line px-4 py-3 text-[14px] text-paper hover:border-paper/60">{t("X-ray a trade you saw")}</Link>
            <Link href={h("/positions")} className="rounded-xl border border-line px-4 py-3 text-[14px] text-paper hover:border-paper/60">{t("Check your open positions")}</Link>
            <button onClick={() => document.getElementById("track-record")?.scrollIntoView({ behavior: "smooth", block: "start" })} className="text-[14px] text-mute hover:text-paper">{t("See its record ↓")}</button>
            <button onClick={onWatch} className="text-[14px] text-mute hover:text-paper">{t("Watch it work ↓")}</button>
          </div>
          <p className="mt-3 text-[12.5px] text-dim">{t(NET.isMainnet ? "Solana mainnet · real USDC from your own wallet · nothing moves without your signature or the limits you sign" : "Solana devnet test money · nothing moves without your signature or the limits you sign · no real funds, ever")}</p>
        </div>

        {/* The crew, replaying a real decision */}
        <div className="rounded-2xl border border-line bg-ink-2/60 p-5">
          <div className="flex items-center gap-3">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src="/brand/miokuri-avatar-512.webp" alt="" width={40} height={40} className="h-10 w-10 rounded-xl border border-line object-cover" />
            <div className="min-w-0 flex-1">
              <p className="flex items-center gap-2 text-[12px] text-mute"><span className="live-dot inline-block h-1.5 w-1.5 rounded-full bg-go" />{t("The crew, live")}{r ? ` · ${ago(r.ts, t)}` : ""}</p>
              <p className="truncate text-[14px] text-paper">{r && mkOf(r) ? shortQ(mkOf(r).name) : t("Waiting for its first decision")}</p>
            </div>
            {r && <span className={`shrink-0 text-[12px] font-medium uppercase tracking-wider ${VERDICT[r.outcome]?.tone}`}>{verdict(r)}</span>}
          </div>
          {r && <div className="mt-5"><AgentGraph steps={crewForReceipt(r, sourceName, t)} runKey={r.id} compact /></div>}
          {recent.length > 1 && (
            <div className="mt-5 border-t border-line pt-3">
              <p className="text-[11.5px] text-dim">{t("Replay one of its last decisions")}</p>
              <div className="mt-2 flex flex-wrap gap-1.5">
                {recent.map((x, i) => (
                  <button key={x.id} onClick={() => setPick(i)} aria-pressed={i === pick}
                    className={`rounded-full border px-2.5 py-1 text-[11.5px] ${i === pick ? "border-paper/60 text-paper" : "border-line text-mute hover:text-paper"}`}>
                    <span className={VERDICT[x.outcome]?.tone}>{verdict(x)}</span> · {ago(x.ts, t)}
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>
      </section>

      {/* Real numbers */}
      <section className="num mt-12 grid grid-cols-2 gap-x-8 gap-y-5 border-y border-line py-6 sm:grid-cols-4" aria-label={t("Live numbers")}>
        <Stat v={<Rich text={t("<n/> <x>of {total}</x>||how many trades it let go, out of all of them", { total: s.totals.cases?.all ?? s.totals.receipts })} tags={{ n: () => <Counter value={s.totals.cases?.letGo ?? s.totals.refused} />, x: (c) => <span className="text-[13px] text-mute">{c}</span> }} />} k={t("Distinct trades it let go, all time")} />
        <Stat v={<Counter value={s.totals.copied} />} k={t("Buys it made on-chain, all time")} />
        <Stat v={watching} k={t("Markets it watches")} />
        <Stat v={<Counter value={s.totals.receipts + (s.perps?.receipts?.length ?? 0)} />} k={s.perps?.receipts?.length ? t("Receipts anyone can check ({trades} trades, {perps} perp checks)", { trades: s.totals.receipts, perps: s.perps.receipts.length }) : t("Receipts anyone can check")} />
      </section>

      <ProofOnSolana s={s} />
      <TwoMarkets s={s} />
      <DecisionGraph s={s} />
      <TrackRecord s={s} />
      <StrategyLibrary s={s} onPractice={onTry} />
      {/* An empty shop window reads as a dead product: show it once someone has published a strategy. */}
      {(s.market?.strategies?.length ?? 0) > 0 && <Marketplace s={s} onConnect={onTry} />}

      {/* Why not just copy */}
      <section className="mt-14" aria-label={t("Why not just copy")}>
        <h2 className="font-display text-[28px]">{t("Why not just copy the top traders?")}</h2>
        <p className="mt-3 max-w-2xl text-[15px] leading-relaxed text-mute">{t("Copying sounds easy. But by the time you copy, the price has moved, and fees take another bite. A good trader can still be a bad trade to copy. Here is what changes.")}</p>
        <div className="mt-6 overflow-x-auto rounded-2xl border border-line">
          <table className="w-full min-w-[620px] text-left text-[13.5px]">
            <thead>
              <tr className="border-b border-line text-[12px] text-dim">
                <th className="px-4 py-3 font-normal"> </th>
                <th className="px-4 py-3 font-normal">{t("A copy bot that mirrors everything")}</th>
                <th className="px-4 py-3 font-normal">{t("Copying at today's price")}</th>
                <th className="px-4 py-3 font-medium text-paper">Miokuri</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {COMPARE.map(([k, a, b, c]) => (
                <tr key={k}>
                  <td className="px-4 py-3 text-mute">{t(k)}</td>
                  <td className="px-4 py-3 text-mute">{t(a)}</td>
                  <td className="px-4 py-3 text-mute">{t(b)}</td>
                  <td className="px-4 py-3 text-paper"><span className="mr-1.5 text-go">✓</span>{t(c)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      {/* What a prediction market is, with a live example */}
      <section className="mt-14 grid gap-8 lg:grid-cols-[1fr_1fr]" aria-label={t("What is a prediction market")}>
        <div>
          <h2 className="font-display text-[28px]">{t("New to this? It's simpler than it sounds.")}</h2>
          <p className="mt-4 text-[15px] leading-relaxed text-mute">
            <Rich text={t("A prediction market asks a yes-or-no question about the future. You buy a share of YES or NO. If your side happens, each share pays <x>$1</x>. If not, it pays nothing. The price is the crowd's guess of the chance.")} tags={{ x: (c) => <span className="text-paper">{c}</span> }} />
          </p>
          <p className="mt-3 text-[15px] leading-relaxed text-mute">
            {t("The same question can cost different amounts in different places. When it's cheaper here than the crowd thinks it should be, there may be a deal. Miokuri's job is to tell a real deal from one that fees would eat.")}
          </p>
        </div>
        {ex && (
          <div className="rounded-2xl border border-line p-5">
            <p className="text-[11.5px] uppercase tracking-wider text-dim">{t("Live example, right now")}</p>
            <p className="mt-2 text-[16px] text-paper">{shortQ(ex.name)}?</p>
            {(() => {
              const side = ex.pSource > ex.pAmm ? "yes" : "no";
              const crowd = side === "yes" ? ex.pSource : 1 - ex.pSource;
              const here = side === "yes" ? ex.pAmm : 1 - ex.pAmm;
              const S = sideWord(side, t);
              // One sentence per line of the list: its words on the left, its number on the right.
              const line = (text: string, tone: string) => (
                <li className="flex justify-between gap-4"><Rich text={text} tags={{ l: (c) => <span className="text-mute">{c}</span>, v: (c) => <span className={`num ${tone}`}>{c}</span> }} /></li>
              );
              return (
                <ul className="mt-4 space-y-2.5 text-[14px]">
                  {line(t("<l>{who} says {side} has a</l><v>{chance} chance</v>", { who: sourceName, side: S, chance: pc(crowd) }), "text-src")}
                  {line(t("<l>Here, one {side} share costs</l><v>{price}</v>", { side: S, price: cents(here) }), "text-paper")}
                  {line(t("<l>If {side} happens, it pays</l><v>$1.00</v>", { side: S }), "text-go")}
                  <li className="border-t border-line pt-2.5 text-[13px] leading-relaxed text-mute">
                    {crowd > here
                      ? t("That looks cheap by {n} points. Before calling it a deal, the crew subtracts fees and price impact. Most gaps don't survive that.", { n: Math.round((crowd - here) * 100) })
                      : t("No gap here: the price already matches the crowd. The crew would let it go.")}
                  </li>
                </ul>
              );
            })()}
            <button onClick={() => onOpenMarket(s.markets.indexOf(ex))} className="mt-4 text-[13px] text-mute hover:text-paper">{t("See this market →")}</button>
          </div>
        )}
      </section>

      {/* What you can do */}
      <section className="mt-14" aria-label={t("What you can do here")}>
        <h2 className="font-display text-[28px]">{t("What you can do here")}</h2>
        <ul className="mt-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <Can n="01" title={t("Practice for free")}>{t(NET.testMoney ? "Start with free test money: a test wallet in your browser, funded in seconds. Learn how it works without risking anything." : "Run a strategy with pretend money on Miokuri's real decisions before you put in any USDC.")}</Can>
          <Can n="02" title={t("Copy it, or let it copy for you")}>{t("Copy a buy with one click, or turn on Autopilot: it copies from a wallet you own, inside the limits you set.")}</Can>
          <Can n="03" title={t("Get a second opinion")}>{t("Pick your own side and amount. The crew checks it with the same five rules it uses on itself, before you sign.")}</Can>
          <Can n="04" title={t("Check everything")}>{t("Every yes and every no has a receipt written on Solana. Open any of them and verify it yourself.")}</Can>
        </ul>
      </section>

      {/* How it works */}
      <section className="mt-14 grid gap-10 lg:grid-cols-[1fr_1.1fr] lg:items-center" aria-label={t("How it works")}>
        <div className="overflow-hidden rounded-2xl bg-[#3e0376]">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/brand/miokuri-crew-1200.webp" alt={t("The Miokuri crew: Scout, Strategist, Miokuri, Trader, Auditor and Risk")} width={1200} height={800} loading="lazy" className="block aspect-[3/2] w-full object-contain" />
        </div>
        <div>
          <h2 className="font-display text-[28px]">{t("Who does what")}</h2>
          <ol className="mt-6 space-y-5">
            <Step n={seatTitle("scout", t)} title={t("Reads the crowd")}>{t("The odds on Polymarket, the wallets that trade them, and calls posted on X.")}</Step>
            <Step n={seatTitle("strategist", t)} title={t("Works out the gap")}>{t("How far the price here is from the crowd's chance, and what copying would cost.")}</Step>
            <Step n={seatTitle("risk", t)} title={t("Five checks, no AI")}>{t("Fresh, worth it after costs, a sensible size, inside the limits, a trusted source. One no stops the trade.")}</Step>
            <Step n={seatTitle("trader", t)} title={t("The only one who spends")}>{t("Buys only after every check passes. For you, it only prepares the move: you sign it.")}</Step>
            <Step n={seatTitle("auditor", t)} title={t("Writes the receipt")}>{t("Hashes every decision and anchors it on Solana, including every no.")}</Step>
          </ol>
        </div>
      </section>

      {/* What it's watching */}
      {watching > 0 && (
        <section className="mt-14" aria-label={t("What it is watching")}>
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <h2 className="font-display text-[28px]">{t("What it's watching now")}</h2>
            <span className="text-[12.5px] text-dim">{t("the crowd's chance of YES · gap means one side is priced off here, before costs")}</span>
          </div>
          <ul className="mt-5 grid gap-x-8 sm:grid-cols-2">
            {s.markets.map((m: Any, i: number) => {
              const gap = m.pSource != null && m.pAmm != null ? Math.abs(m.pSource - m.pAmm) : 0;
              return (
                <li key={m.pda} className="border-t border-line">
                  <button onClick={() => onOpenMarket(i)} className="group flex w-full items-center gap-3 py-3 text-left">
                    <span className="min-w-0 flex-1 truncate text-[14.5px] text-paper/90 group-hover:text-paper">{shortQ(m.name)}</span>
                    {gap >= 0.03 && <span className="shrink-0 rounded-full bg-go/15 px-2 py-0.5 text-[11px] text-go" title={t("The price here is 3+ points off the crowd. The crew still checks fees and price impact before anything is bought.")}>{t("gap||label on a market: the price here differs from the crowd's")}</span>}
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
          <p className="text-[15px] text-paper">{t(NET.testMoney ? "Ready to try? No wallet needed: a test wallet in this browser, funded in seconds." : "Ready to try? It takes a wallet and about a minute.")}</p>
          <a className="link mt-1 inline-block text-[12.5px] text-mute" href={`https://x.com/${s.brand?.x ?? "PerkOS_Miokuri"}`} target="_blank" rel="noreferrer">{t("Follow @{handle} on X for every decision ↗", { handle: s.brand?.x ?? "PerkOS_Miokuri" })}</a>
        </div>
        <div className="flex flex-wrap items-center gap-3">
          {NET.testMoney && onTest && <button onClick={onTry} className="text-[13px] text-mute hover:text-paper">{t("Connect Phantom / Solflare")}</button>}
          <button onClick={start} className="rounded-xl border border-paper/40 px-4 py-2.5 text-[14px] text-paper hover:bg-paper hover:text-ink">{t(NET.testMoney ? "Start with free test money" : "Connect your wallet")}</button>
        </div>
      </div>

      <div className="mt-16 flex items-center gap-4">
        <h2 className="font-display text-[22px]">{t("The desk, live")}</h2>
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
 * on pm-AMM mirrors (test money on devnet), copyable by hand or by Autopilot. Perps: a second opinion on price
 * questions (the paper "would copy" rule was retired after its public grading); nothing is traded. Live numbers.
 */
function TwoMarkets({ s }: { s: Any }) {
  const t = useT();
  const rows: Any[] = s.perps?.rows ?? [];
  const venues = [...new Set(rows.map((r) => r.quote.venue))].filter((v) => v === "Pacifica");
  const rec = s.perps?.record, retired = !!s.perps?.retired;
  const topMarkets = [...(s.markets ?? [])].filter((m: Any) => m.pSource != null && m.pAmm != null)
    .sort((a: Any, b: Any) => Math.abs(b.pSource - b.pAmm) - Math.abs(a.pSource - a.pAmm)).slice(0, 3);
  const go = (id: string) => document.getElementById(id)?.scrollIntoView({ behavior: "smooth", block: "start" });
  return (
    <section className="mt-14 scroll-mt-6" id="two-markets" aria-label={t("Two markets")}>
      <h2 className="font-display text-[clamp(1.5rem,3vw,2rem)] leading-tight">{t("Prediction markets and perps")}</h2>
      <p className="mt-1 max-w-2xl text-[14px] leading-relaxed text-mute">{t("Prediction markets run through the crew and Aun's fixed Risk gates, with real (test) trades. Perps are a second opinion: the perp market prices the same question, and Risk uses the lower of the two fair prices. Miokuri doesn't trade perps.")}</p>
      {/* Where the two halves meet: the same price question, priced by the crowd and by the perp market. */}
      {(s.markets ?? []).filter((m: Any) => m.perp).slice(0, 3).map((m: Any) => (
        <div key={m.pda}>
          <TwoMarketsBlock data={m.perp} />
          <p className="mt-1.5 px-1 text-[12px] text-dim"><Rich text={t("<name/> · <a>on {source} ↗</a> · mirrored on Solana, where the desk can trade it||name: the market's question", { source: m.sourceName ?? "Polymarket" })} tags={{ name: () => m.name, a: (c) => <a className="link" href={m.sourceUrl} target="_blank" rel="noreferrer">{c}</a> }} /></p>
        </div>
      ))}
      <div className="mt-5 grid gap-4 lg:grid-cols-2">
        <article className="spot rounded-2xl border border-go/30 bg-ink-2/60 p-5" style={{ ["--glow" as string]: "var(--go)" }}>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="font-display text-[22px]">{t("Prediction markets")}</h3>
            <span className="rounded-full bg-go/15 px-2.5 py-0.5 text-[12px] text-go">{t(NET.testMoney ? "Live · test money, devnet" : "Live · real USDC")}</span>
          </div>
          <p className="mt-2 text-[13.5px] leading-relaxed text-mute">{t("Polymarket questions mirrored on pm-AMM on Solana. The crew buys when the gap clears its bar after costs; you can copy a buy while it still beats its costs at the price you'd pay (by the same bar Miokuri asked of itself), by hand or with Autopilot from a wallet you own.")}</p>
          <div className="num mt-4 grid grid-cols-4 gap-2 text-center">
            <Mini v={s.markets?.length ?? 0} k={t("markets||label under a count")} />
            <Mini v={s.totals?.cases?.all ?? s.totals?.receipts ?? 0} k={t("decisions||label under a count")} />
            <Mini v={s.totals?.copied ?? 0} k={t("bought||label under a count: decisions that ended in a buy")} tone="text-go" />
            <Mini v={s.totals?.cases?.letGo ?? s.totals?.refused ?? 0} k={t("let go||label under a count: decisions not to copy")} tone="text-paper" />
          </div>
          {(s.totals?.paper ?? 0) + (s.totals?.failed ?? 0) > 0 && (
            <p className="num mt-1.5 text-[11.5px] text-dim">{s.totals?.failed
              ? t.n(s.totals?.paper ?? 0, "The rest: {n} paper copy (a yes it couldn't place), {failed} failed to send.", "The rest: {n} paper copies (a yes it couldn't place), {failed} failed to send.", { failed: s.totals.failed })
              : t.n(s.totals?.paper ?? 0, "The rest: {n} paper copy (a yes it couldn't place).", "The rest: {n} paper copies (a yes it couldn't place).")}</p>
          )}
          <ul className="num mt-4 space-y-1.5 text-[12.5px]">
            {topMarkets.map((m: Any) => {
              const g = m.pSource - m.pAmm;
              return (
                <li key={m.pda} className="flex items-center justify-between gap-3 border-t border-line pt-1.5">
                  <span className="truncate font-sans text-paper/90">{String(m.name).replace(/^Will /, "").replace(/\?$/, "")}</span>
                  <span className="shrink-0 text-mute">pm-AMM {(m.pAmm * 100).toFixed(0)}% · {sourceShort(m)} {(m.pSource * 100).toFixed(0)}% · <span className={Math.abs(g) >= 0.03 ? "text-go" : ""}>{ptsText(`${g >= 0 ? "+" : "−"}${Math.abs(g * 100).toFixed(1)}`, t)}</span></span>
                </li>
              );
            })}
          </ul>
          <button onClick={() => go("track-record")} className="mt-4 text-[13px] text-go hover:underline">{t("See every decision and its receipt ↓")}</button>
        </article>

        <article className="spot rounded-2xl border border-line bg-ink-2/60 p-5" style={{ ["--glow" as string]: "var(--accent)" }}>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="font-display text-[22px]">{t("Perps")}</h3>
            <span className="rounded-full bg-sol/15 px-2.5 py-0.5 text-[12px] text-paper">{t("Second opinion · never traded")}</span>
          </div>
          <p className="mt-2 text-[13.5px] leading-relaxed text-mute">
            {t("Miokuri reads the BTC, ETH and SOL perps on {venue} to price the same question a second way (the “Two markets” cards above), and Risk uses the lower of the two fair prices. It doesn't trade perps.", { venue: venues.join(", ") || "Pacifica" })}
          </p>
          {retired && rec?.graded > 0 && (
            <p className="mt-3 text-[13px] leading-relaxed text-mute">
              <Rich text={t("It also used to make paper “would copy” calls on perps. Graded 24 h later, those calls averaged <v>{bps} bps</v> after costs ({positive} of {total} positive), so the rule was <x>retired</x>. The grades stay public.", { bps: rec.wouldCopy.avgBps?.toFixed(0) ?? "", positive: rec.wouldCopy.positive, total: rec.wouldCopy.n })}
                tags={{ v: (c) => <span className="text-hold">{c}</span>, x: (c) => <span className="text-paper">{c}</span> }} />
            </p>
          )}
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
  const t = useT();
  const p = s.proof;
  if (!p) return null;
  const unit = s.venue?.unit ?? NET.unit;
  const latest = (s.receipts ?? []).find((r: Any) => r.anchorUrl)?.anchorUrl as string | undefined;
  return (
    <section className="mt-8 rounded-2xl border border-line bg-ink-2/40 p-5" aria-label={t("Check it on Solana")}>
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 className="text-[16px] text-paper">{t("Check it on Solana")}</h2>
        <span className="text-[12px] text-dim">{t(NET.testMoney ? "Solana devnet, test money" : "Solana mainnet")}</span>
      </div>
      <p className="num mt-2 text-[13px] leading-relaxed text-mute">
        {t("{decisions} decisions anchored as Memo receipts · {buys} buys by the desk on pm-AMM, {volume} {unit} in volume · {fees} {unit} in pm-AMM swap fees generated ({rate}%, half to the market's creator)", { decisions: p.anchored, buys: p.deskTrades, volume: p.deskVolume.toFixed(2), fees: p.venueFees.toFixed(2), rate: (p.venueFeeBps / 100).toFixed(0), unit })}
        {p.copies > 0 ? <> · {p.copies === 1
          ? t("1 copy by 1 wallet, {volume} {unit}", { volume: p.copyVolume.toFixed(2), unit })
          : t.n(p.copyWallets, "{copies} copies by {n} wallet, {volume} {unit}", "{copies} copies by {n} wallets, {volume} {unit}", { copies: p.copies, volume: p.copyVolume.toFixed(2), unit })}</> : null}
      </p>
      <div className="mt-3 flex flex-wrap gap-2 text-[12.5px]">
        <ProofLink href={latest}>{t("Latest receipt (Memo)")}</ProofLink>
        <ProofLink href={p.links?.desk}>{t(p.links?.fund && p.links.fund === p.links.desk ? "Desk wallet, also the liquidity fund" : "Desk wallet")}</ProofLink>
        {(p.links?.markets ?? []).map((m: Any) => <ProofLink key={m.url} href={m.url}>{t("Market: {name}", { name: String(m.name).replace(/^Will /, "").replace(/\?$/, "").slice(0, 32) })}</ProofLink>)}
        <ProofLink href={p.links?.fee}>{t("Fee account")}</ProofLink>
        {p.links?.fund !== p.links?.desk && <ProofLink href={p.links?.fund}>{t("Liquidity fund")}</ProofLink>}
        <ProofLink href={p.links?.program}>{t("pm-AMM program||the Solana program")}</ProofLink>
      </div>
    </section>
  );
}
