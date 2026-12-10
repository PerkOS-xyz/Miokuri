"use client";

import { MarketFeed } from "./ui/market-feed";
import { barOf } from "@/lib/fees";
import { copyCheck, fairFor } from "@/lib/copy-check";
import { track } from "./ui/track";
import { CrewActivity } from "./ui/crew-activity";
import { DeskToday } from "./ui/desk-today";
import { NET } from "@/lib/network";

import { useMemo, useState } from "react";
import { quoteSwap } from "@/lib/solana/pm-amm-helpers";
import { GATE_WORDS, crewForMove, narrate, payout } from "@/lib/explain";
import { AgentGraph } from "./ui/agent-graph";
import { Autopilot } from "./ui/autopilot";
import { ProPlan } from "./ui/pro";
import { Practice } from "./ui/practice";
import { CreatorStudio } from "./ui/market";
import { type Any, ago } from "./ui/kit";
import { WalletMenu } from "./ui/wallet-menu";
import { DEFAULT_STRATEGY, FEE, ready, useTrader, type CopyRequest, type Me } from "./visitor";
import type { PageWallet } from "./wallet-root";

interface Props {
  s: Any;
  wallet: PageWallet | null;
  me: Me | null;
  reloadMe: () => void;
  refresh: () => void;
  marketIdx: number;
  setMarketIdx: (i: number) => void;
  connect: (then: "stay" | "me") => void;
  goDesk: () => void;
  setMode: (m: "simple" | "pro") => void;
}

const AMOUNTS = [1, 5, 10, 25];
/** The most a visitor can put on one trade here (same as the rules form). */
const MAX_STAKE = 25;
const usd = (x: number) => `$${x.toFixed(2)}`;
const pc = (p: number) => `${Math.round(p * 100)}%`;
const cents = (p: number) => `${Math.round(p * 100)}¢`;
/** A question short enough for a chip: drop "Will", the year and the question mark. */
const shortQ = (q: string) => q.replace(/^Will (the )?/, "").replace(/ by December 31, 2026\?$| in 2026\?$| of 2026\?$| 2026\?$/, "").replace(/\?$/, "");
const daysLeft = (endTs: number) => {
  const s = endTs - Math.floor(Date.now() / 1000);
  if (s <= 0) return "closed";
  const d = Math.floor(s / 86400);
  return d >= 1 ? `${d} day${d === 1 ? "" : "s"}` : `${Math.max(Math.floor(s / 3600), 1)} h`;
};

export function ModeSwitch({ mode, setMode }: { mode: "simple" | "pro"; setMode: (m: "simple" | "pro") => void }) {
  return (
    <div className="flex rounded-lg border border-line p-0.5 text-xs" role="group" aria-label="View">
      {(["simple", "pro"] as const).map((m) => (
        <button key={m} onClick={() => setMode(m)} aria-pressed={mode === m}
          className={`rounded-md px-3 py-1 ${mode === m ? "bg-paper font-medium text-ink" : "text-mute hover:text-paper"}`}
          title={m === "pro" ? "Pro shows the chart, the agent book, fees and every number. Nothing is lost when you switch." : "The deal in plain words."}>
          {m === "simple" ? "Simple" : "Pro"}
        </button>
      ))}
    </div>
  );
}

/** My desk for people who have never traded: one market, what the crowd thinks, what Miokuri did and why, and the deal in dollars. */
export default function SimpleDesk(p: Props) {
  const { s, wallet, me, marketIdx, setMarketIdx } = p;
  const markets: Any[] = s.markets;
  const m: Any = markets[Math.min(marketIdx, markets.length - 1)];
  const sourceName: string = m?.sourceName ?? s.source?.name ?? "Polymarket";
  const conn = ready(wallet);
  const vm = useMemo(() => markets.map((x) => ({ pda: x.pda, name: x.name, pSource: x.pSource })), [markets]);
  const t = useTrader(wallet, vm, () => { p.refresh(); p.reloadMe(); });
  const last: Any = useMemo(() => s.receipts.find((r: Any) => r.signal.marketPda === m?.pda), [s.receipts, m?.pda]);
  const story = last ? narrate(last, sourceName) : null;
  const [loadedAt] = useState(() => Date.now());
  const stale = last ? loadedAt - last.ts > 3600_000 : false;

  // The cheap side: where the crowd's chance is higher than the price here.
  const crowdYes: number | null = m?.pSource ?? null, priceYes: number | null = m?.pAmm ?? null;
  const cheap: "yes" | "no" = crowdYes != null && priceYes != null && crowdYes - priceYes > 0 ? "yes" : "no";
  const [side, setSide] = useState<"yes" | "no" | null>(null);
  const pick = side ?? cheap;
  const [amt, setAmt] = useState(me?.member.strategy?.stakeUsdc ?? 5);
  const [ask, setAsk] = useState<"why" | "lose" | "wait" | null>(null);
  const [passed, setPassed] = useState(false);
  const [showReceipt, setShowReceipt] = useState(false);

  if (!m) return <p className="p-8 text-mute">No market yet.</p>;
  const a = t.accts[m.pda];
  const q = a ? quoteSwap(a, pick === "yes" ? "usdcToYes" : "usdcToNo", Math.round(amt * 1e6)) : null;
  const shares = q ? q.out / 1e6 : null;
  const fee = q ? q.fee / 1e6 : null;
  const deal = shares ? payout(amt, shares) : null;
  const crowd = crowdYes == null ? null : pick === "yes" ? crowdYes : 1 - crowdYes;
  const S = pick.toUpperCase(), O = pick === "yes" ? "NO" : "YES";
  const worth = deal && crowd != null ? crowd > deal.breakEven + 0.015 : false;
  // Copy Miokuri's latest buy on this market (not just its very last decision, which is usually a "no"), on its side
  // and only while it still beats its costs at the price you'd pay.
  const buyRx: Any = s.receipts.find((r: Any) => r.signal.marketPda === m.pda && (r.outcome === "COPIED" || r.outcome === "PAPER") && r.risk.mandate && !r.execution?.error) ?? null;
  const already = !!buyRx && !!me?.copies.some((c) => c.receiptId === buyRx.id);
  // The one copy rule every button uses (lib/copy-check): fee included, what's left under the fair price clears the bar.
  const check = buyRx && buyRx.signal.side === pick
    ? copyCheck({ acct: t.accts[m.pda], side: pick, stake: amt, feeBps: FEE.bps, bar: barOf(buyRx), fair: fairFor(m, pick), already })
    : null;
  const copyable = !!check?.ok;
  const copyOther = !!buyRx && !already && buyRx.signal.side !== pick;
  // One cost number: what the trade costs beyond the price shown (market fee + price impact), plus Miokuri's fee on a copy.
  const shown = priceYes == null ? null : pick === "yes" ? priceYes : 1 - priceYes;
  const allIn = shares != null && shown != null ? Math.max(0, amt - shares * shown) + (copyable ? amt * FEE.bps / 10_000 : 0) : null;
  const held = me?.positions.filter((x) => x.yes + x.no > 0) ?? [];

  const goTo = (id: string) => document.getElementById(id)?.scrollIntoView({ behavior: "smooth", block: "start" });

  const buy = async () => {
    setPassed(false);
    if (copyable) track("copy_sign");
    if (copyable && check?.limit != null) await t.buy(m.pda, pick, amt, { receiptId: buyRx.id, marketPda: m.pda, side: pick, maxAvgPrice: check.limit, headline: buyRx.headline } as CopyRequest);
    else await t.buy(m.pda, pick, amt);
  };

  return (
    <>
    {/* The same live feed as the public desk: every market, the perps behind the second opinion, when the next turn is. */}
    <MarketFeed markets={markets} servedAt={s.servedAt} lastTurnAt={s.lastTurnAt} turnEveryMs={s.turnEveryMs} />
    <div className="desk mx-auto flex min-h-[100dvh] max-w-[1240px] flex-col px-4 pb-10 pt-4 sm:px-6 lg:px-8">
      <header className="flex flex-wrap items-center gap-3">
        <button onClick={p.goDesk} className="flex items-center gap-2" title="Miokuri's public desk">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/brand/miokuri-avatar-256.webp" alt="Miokuri" width={32} height={32} className="h-8 w-8 rounded-lg" />
          <span className="font-display text-lg">Miokuri</span>
        </button>
        <span className="text-[13px] text-mute">Your desk</span>
        <div className="ml-auto flex items-center gap-2">
          <ModeSwitch mode="simple" setMode={p.setMode} />
          <WalletMenu wallet={wallet} active onConnect={() => p.connect("stay")} onOpenDesk={undefined} />
        </div>
      </header>

      <StartHere s={s} me={me} conn={conn} usdc={conn ? wallet.balances?.usdc ?? 0 : 0} t={t} connect={() => p.connect("stay")}
        open={(i, sd, a) => { setMarketIdx(i); setSide(sd); setAmt(a); setAsk(null); document.getElementById("your-move")?.scrollIntoView({ behavior: "smooth", block: "center" }); }} />

      {conn && me?.session && <DeskToday wallet={wallet} me={me} desk={{ turn: s.turn, lastTs: s.receipts[0]?.ts ?? null }} onPractice={() => goTo("practice-card")} onAutopilot={() => goTo("autopilot-card")} />}

      {markets.length > 1 && (
        <nav className="-mx-1 mt-5 flex gap-2 overflow-x-auto px-1 pb-1 text-[13px]" aria-label="Markets">
          {markets.map((x: Any, i: number) => {
            const g = x.pSource != null && x.pAmm != null ? Math.abs(x.pSource - x.pAmm) : 0;
            return (
              <button key={x.pda} onClick={() => { setMarketIdx(i); setSide(null); setAsk(null); }} title={x.name}
                className={`flex max-w-[260px] shrink-0 items-center gap-2 rounded-full border px-3 py-1 ${i === marketIdx ? "border-paper text-paper" : "border-line text-mute hover:text-paper"}`}>
                <span className="truncate">{shortQ(x.name)}</span>
                {x.pSource != null && <span className="num shrink-0 text-[11.5px] text-src">{pc(x.pSource)}</span>}
                {g >= 0.03 && <span className="shrink-0 rounded-full bg-go/15 px-1.5 text-[10.5px] text-go" title="The price here is 3+ points off the crowd, before fees and price impact">gap</span>}
              </button>
            );
          })}
        </nav>
      )}

      <div className="mt-6 grid gap-8 lg:grid-cols-[1.35fr_1fr]">
        {/* Left: the question, what the crowd thinks, what Miokuri did */}
        <div className="min-w-0">
          <h1 className="font-display text-[28px] leading-tight sm:text-[34px]">{m.name}</h1>
          <p className="mt-2 text-[13px] text-mute">Closes in {daysLeft(m.endTs)} · {NET.isMainnet ? "real USDC on Solana mainnet" : "test money on Solana devnet"}</p>

          {crowdYes != null && priceYes != null && (
            <section className="mt-8" aria-label="What the crowd thinks">
              <h2 className="font-display text-[22px]">What the crowd thinks</h2>
              <div className="mt-3 flex items-baseline justify-between text-[13px]">
                <span className="text-mute">On {sourceName}</span>
                <span><b className="font-display text-2xl font-normal text-src">{pc(crowdYes)}</b> <span className="text-mute">chance of YES</span></span>
              </div>
              <div className="relative mt-3 h-3 rounded-full bg-ink-3">
                <div className="absolute inset-y-0 left-0 rounded-full bg-src/70" style={{ width: pc(crowdYes) }} />
                <div className="absolute -top-1.5 h-6 w-0.5 bg-paper" style={{ left: pc(priceYes) }} title={`YES costs ${cents(priceYes)} here`} />
              </div>
              <div className="num relative mt-1.5 h-5 text-[11px] text-dim">
                <span className="absolute left-0">0%</span>
                <span className="absolute -translate-x-1/2 whitespace-nowrap font-sans text-[11.5px] text-paper" style={{ left: pc(priceYes) }}>here YES costs {cents(priceYes)}</span>
                <span className="absolute right-0">100%</span>
              </div>
              <p className="mt-3 text-[14px] leading-relaxed text-paper/90">
                {Math.abs(crowdYes - priceYes) < 0.015
                  ? <>Here the price matches what the crowd thinks. No side is cheap right now.</>
                  : <>Here {cheap === "no" ? "YES is priced higher" : "YES is priced lower"} than the crowd thinks, so <b className="font-medium text-go">{cheap.toUpperCase()} is the cheap side</b>: {cents(cheap === "no" ? 1 - priceYes : priceYes)} for something the crowd gives {pc(cheap === "no" ? 1 - crowdYes : crowdYes)}.</>}
              </p>
              {m.solana && (
                <p className="mt-2 text-[12.5px] text-mute">
                  On Solana today, <a className="link" href={m.solana.url} target="_blank" rel="noreferrer">{m.solana.venue}</a> sells the same question at {cents(m.solana.buyYes)} for YES and {cents(m.solana.buyNo)} for NO, with real money. {NET.isMainnet ? "Here it's real USDC too." : "Here it's test money."}
                </p>
              )}
            </section>
          )}

          <section className="mt-10" aria-label="What Miokuri did">
            <div className="flex items-center gap-3">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src="/brand/miokuri-avatar-256.webp" alt="" width={36} height={36} className="h-9 w-9 rounded-full" />
              <h2 className="font-display text-[22px]">What Miokuri did</h2>
            </div>
            <div className="mt-3 flex items-center gap-3 text-[12px]">
              {story && <span className={`rounded border px-1.5 py-0.5 font-medium uppercase tracking-wider ${story.verdict === "bought" ? "border-go/50 text-go" : story.verdict === "paper" ? "border-hold/50 text-hold" : "border-wash/50 text-wash"}`}>{story.verdict === "bought" ? "✓ Bought" : story.verdict === "paper" ? "Practice copy" : "Let it go"}</span>}
              {last && <span className="text-dim">{ago(last.ts)}</span>}
              {last && <button onClick={() => setShowReceipt(!showReceipt)} className="ml-auto text-mute hover:text-paper">Receipt {showReceipt ? "▴" : "▾"}</button>}
            </div>
            <p className="mt-2 text-[16px] leading-relaxed">{story ? <>&ldquo;{story.line}&rdquo;</> : "Miokuri hasn't decided anything on this market yet."}</p>
            {last && last.risk?.costs && (
              // The whole decision in one bar: the price gap Miokuri saw, against what copying would cost.
              <div className="mt-3" aria-label={`Gap ${(last.risk.costs.gapGross * 100).toFixed(1)} points against cost ${(last.risk.costs.totalCost * 100).toFixed(1)} points`}>
                <div className="num flex h-7 overflow-hidden rounded-lg border border-line text-[11.5px]">
                  <span className="grid min-w-[86px] place-items-center whitespace-nowrap bg-paper/85 px-2 text-ink" style={{ flexGrow: Math.max(last.risk.costs.gapGross, 0.004) * 1000, flexBasis: 0 }}>gap {(last.risk.costs.gapGross * 100).toFixed(1)} pts</span>
                  <span className="cost-hatch grid min-w-[86px] place-items-center whitespace-nowrap px-2 text-paper" style={{ flexGrow: Math.max(last.risk.costs.totalCost, 0.004) * 1000, flexBasis: 0 }}>cost {(last.risk.costs.totalCost * 100).toFixed(1)} pts</span>
                </div>
                <p className="mt-1 text-[12px] text-dim">{last.risk.costs.edgeNet > 0 ? `${(last.risk.costs.edgeNet * 100).toFixed(1)} pts left after costs` : "Costs ate the whole gap"} · fees, price impact, slippage and delay all counted</p>
              </div>
            )}
            {last && showReceipt && (
              <div className="num mt-3 space-y-0.5 border-l border-line pl-3 text-[12px] text-mute">
                <p>Receipt {last.id} · {new Date(last.ts).toLocaleString()}</p>
                <p>At decision: YES {cents(last.risk.pAmm)} here · crowd YES {pc(last.signal.pSource)}</p>
                <p>Gap {(last.risk.costs.gapGross * 100).toFixed(1)} pts · cost {(last.risk.costs.totalCost * 100).toFixed(1)} pts · net {(last.risk.costs.edgeNet * 100).toFixed(1)} pts</p>
                {last.signal.solanaQuote && <p>On Solana then ({last.signal.solanaQuote.venue}): YES {cents(last.signal.solanaQuote.buyYes)} · NO {cents(last.signal.solanaQuote.buyNo)}</p>}
                <p className="break-all">root {last.root}</p>
                {last.anchorUrl && <a className="link" href={last.anchorUrl} target="_blank" rel="noreferrer">Anchored on Solana {NET.label} ↗</a>}
              </div>
            )}
            {last && stale && <p className="mt-2 text-[12.5px] text-mute">That was {ago(last.ts)}. Prices have moved since; the deal on the right uses today&apos;s price.</p>}
            {last && (
              <ul className="mt-4 flex flex-wrap gap-2" aria-label="Safety checks">
                {last.risk.gates.map((g: Any, i: number) => {
                  const w = GATE_WORDS[g.id];
                  // Risk stops at the first check that says no; the ones after it were never looked at.
                  const first = last.risk.gates.findIndex((x: Any) => !x.pass);
                  const skipped = first >= 0 && i > first;
                  const state = skipped ? "skip" : g.pass ? "pass" : "fail";
                  return (
                    <li key={g.id} title={skipped ? "Not checked: an earlier check already said no" : w ? (g.pass ? w.pass : w.fail) : g.label}
                      className={`flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[12px] ${state === "pass" ? "border-go/40 text-go" : state === "fail" ? "border-wash/50 text-wash" : "border-line text-dim"}`}>
                      <span aria-hidden>{state === "pass" ? "✓" : state === "fail" ? "✕" : "–"}</span>{w?.name ?? g.id}<span className="sr-only">{state === "skip" ? "not checked" : state === "pass" ? "passed" : "failed"}</span>
                    </li>
                  );
                })}
              </ul>
            )}
            <div className="mt-5 flex flex-wrap gap-2 text-[13px]">
              {([["why", "Why?"], ["lose", "What can I lose?"], ["wait", "What if I wait?"]] as const).map(([k, label]) => (
                <button key={k} onClick={() => setAsk(ask === k ? null : k)} className={`rounded-lg border px-3 py-1.5 ${ask === k ? "border-paper text-paper" : "border-line text-mute hover:text-paper"}`}>{label}</button>
              ))}
            </div>
            {ask && (
              <p className="mt-3 rounded-lg bg-ink-2 px-4 py-3 text-[14px] leading-relaxed text-paper/90">
                {ask === "why" && (last
                  ? <>Miokuri only buys when the crowd&apos;s chance is clearly higher than the price, after the fee and the price moving against it. Each check above has to pass. {story?.verdict === "let go" ? "One didn't, so it waited. Letting a trade go is the most common right answer." : "They all did."}</>
                  : <>It hasn&apos;t looked at this market yet.</>)}
                {ask === "lose" && (deal ? <>Only what you put in. With {usd(amt)} on {S}, the worst case is {O} happens and you get $0 back: you lose {usd(amt)}, nothing more. No borrowing, no extra charges.</> : <>Only what you put in, never more.</>)}
                {ask === "wait" && <>Nothing is lost by waiting. Prices here move when people trade and when the crowd changes its mind. Miokuri checks again every few minutes; if the deal gets better it shows up here.</>}
              </p>
            )}
          </section>
        </div>

        {/* Right: the deal, in dollars */}
        <aside className="min-w-0 lg:sticky lg:top-4 lg:self-start">
          <section id="your-move" className="rounded-2xl border border-line bg-ink-2 p-5" aria-label="Your move">
            <div className="flex items-center justify-between">
              <h2 className="font-display text-[22px]">Your move</h2>
              <span className="rounded border border-line px-1.5 py-0.5 text-[10px] uppercase tracking-wider text-dim">{NET.isMainnet ? "Real USDC" : "Test money"}</span>
            </div>
            <p className="mt-4 text-[13px] text-mute">Choose a side</p>
            <div className="mt-1.5 grid grid-cols-2 gap-2" role="group" aria-label="Side">
              {(["yes", "no"] as const).map((k) => (
                <button key={k} onClick={() => setSide(k)} aria-pressed={pick === k}
                  className={`rounded-lg border py-2 text-[14px] ${pick === k ? "border-paper bg-paper font-medium text-ink" : "border-line text-mute hover:text-paper"}`}>
                  {k.toUpperCase()}{k === cheap ? <span className={`ml-1.5 text-[11px] ${pick === k ? "text-ink/60" : "text-go"}`}>cheap side</span> : null}
                </button>
              ))}
            </div>
            <p className="mt-4 text-[13px] text-mute">Your amount</p>
            <div className="mt-1.5 flex gap-2" role="group" aria-label="Amount">
              {AMOUNTS.map((v) => (
                <button key={v} onClick={() => setAmt(v)} aria-pressed={amt === v}
                  className={`num flex-1 rounded-lg border py-1.5 text-[13px] ${amt === v ? "border-paper text-paper" : "border-line text-mute hover:text-paper"}`}>${v}</button>
              ))}
            </div>

            <div className="mt-5 border-t border-line pt-4">
              <p className="text-[11.5px] uppercase tracking-wider text-mute">Possible outcomes</p>
              <div className="mt-2 space-y-2 text-[15px]">
                <p className="flex justify-between gap-3 text-go"><span><span aria-hidden>↗ </span>If {S} happens</span><span className="num">{deal ? `${usd(deal.back)} back (+${usd(deal.profit)})` : "…"}</span></p>
                <p className="flex justify-between gap-3 text-wash"><span><span aria-hidden>↘ </span>If {O} happens</span><span className="num">$0 back (−{usd(amt)})</span></p>
              </div>
            </div>
            <p className="mt-3 text-[12.5px] leading-relaxed text-mute">
              {deal && crowd != null ? <>It&apos;s worth it if {S} happens more than {pc(deal.breakEven)} of the time. The crowd says {pc(crowd)}. {worth ? <span className="text-go">The crowd&apos;s chance is above this price&apos;s break-even.</span> : <span className="text-wash">The crowd&apos;s chance isn&apos;t clearly above the break-even.</span>} </> : null}
              {allIn != null ? <>Cost, all in: <span className="text-paper">{usd(allIn)}</span> ({copyable && FEE.bps > 0 ? "Miokuri's copy fee, " : ""}the market&apos;s fee{fee != null ? ` ${usd(fee)}` : ""} and the price moving as you buy). </> : "Fee included. "}Numbers can move before you sign.
            </p>

            {deal && crowdYes != null && (
              <div className="mt-5 border-t border-line pt-4">
                <p className="text-[11.5px] uppercase tracking-wider text-mute">The crew checks your move</p>
                <div className="mt-3">
                  <AgentGraph compact runKey={`${m.pda}:${pick}`} steps={crewForMove({
                    side: pick, amount: amt, crowd: crowdYes, avgPrice: deal.breakEven,
                    minEdgeBps: me?.member.strategy?.minEdgeBps ?? DEFAULT_STRATEGY.minEdgeBps,
                    balance: conn ? wallet.balances?.usdc ?? 0 : amt, open: daysLeft(m.endTs) !== "closed",
                    maxStake: MAX_STAKE, sourceName,
                  })} />
                </div>
              </div>
            )}

            <div className="mt-5">
              {!conn ? (
                <button disabled={!wallet} onClick={() => p.connect("stay")} className="w-full rounded-xl bg-paper py-3 text-[15px] font-medium text-ink disabled:opacity-60">Connect a wallet to play</button>
              ) : t.low(amt) ? (
                <button disabled={!!t.busy} onClick={t.getFunds} className="w-full rounded-xl bg-paper py-3 text-[15px] font-medium text-ink disabled:opacity-60">{t.busy === "funds" ? "…" : NET.testMoney ? "Get free test money" : "How to add USDC"}</button>
              ) : (
                <button disabled={!!t.busy || !deal} onClick={buy} className="w-full rounded-xl bg-go py-3 text-[15px] font-medium text-ink disabled:opacity-50">
                  {t.busy ? "Sign in your wallet…" : copyable ? `Copy Miokuri: ${S} for ${usd(amt)}` : `Buy ${S} for ${usd(amt)}`}
                </button>
              )}
              {copyOther && <button onClick={() => setSide(buyRx.signal.side)} className="mt-2 w-full text-center text-[12.5px] text-go hover:underline">Miokuri bought {buyRx.signal.side.toUpperCase()} here {ago(buyRx.ts)}. Copy that instead</button>}
              {buyRx && !copyOther && !copyable && !already && check && check.verdict !== "no-price" && <p className="mt-2 text-center text-[12px] text-dim">{check.text} A buy here would be your own trade, not a copy.</p>}
              {conn && copyable && FEE.bps > 0 && <p className="mt-2 text-center text-[12px] text-dim">Includes Miokuri&apos;s {(FEE.bps / 100).toFixed(1)}% copy fee ({usd(amt * FEE.bps / 10_000)}), paid in the same transaction. Miokuri charges nothing on your own moves.</p>}
              <button onClick={() => setPassed(true)} className="mt-2 w-full py-1.5 text-[13px] text-mute hover:text-paper">Let it go</button>
              {passed && <p className="text-center text-[12.5px] text-mute">Good. Passing is often the right call, and it costs nothing.</p>}
              {t.msg && <p className="mt-2 text-[12.5px] text-mute">{t.msg.text} {t.msg.url && <a className="link" href={t.msg.url} target="_blank" rel="noreferrer">See it on Solana ↗</a>}</p>}
            </div>
          </section>

          {!conn && (
            <section className="mt-6" aria-label="Your money">
              <h2 className="font-display text-[22px]">Your money</h2>
              <p className="mt-2 text-[14px] text-mute">{NET.testMoney ? "Connect a wallet and get free test money to try it." : "Connect your wallet with some USDC to try it."}</p>
            </section>
          )}
        </aside>
      </div>

      {/* Your side of the desk: what you hold, practice and costs on the left; the autopilot on the right; publishing below. */}
      {conn && me?.session && (
        <>
          <div className="mt-10 grid items-start gap-5 lg:grid-cols-2">
            <div className="min-w-0 space-y-5">
              <div className="desk-cell"><CrewActivity me={me} /></div>
              <div className="desk-cell" id="positions-card">
                <section className="rounded-2xl border border-line p-5" aria-label="Your positions">
                  <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-0.5">
                    <h2 className="whitespace-nowrap font-display text-[22px]">Your positions</h2>
                    <span className="text-[12px] text-dim">valued at {sourceName}&apos;s price now</span>
                  </div>
                  {held.length === 0 ? (
                    <p className="mt-3 text-[14px] leading-relaxed text-mute">No open positions yet. Pick a side above to see what you could get back before you sign anything.</p>
                  ) : (
                    <ul className="mt-3 divide-y divide-line">
                      {held.map((x) => {
                        const sideHeld = x.no > x.yes ? "NO" : "YES", n = Math.max(x.no, x.yes);
                        const now = x.valueAtSource ?? x.valueAtAmm;
                        const diff = now == null ? null : now - x.spentHere;
                        return (
                          <li key={x.pda} className="py-3 text-[14px]">
                            <div className="flex items-start justify-between gap-3">
                              <p className="min-w-0 text-paper">{x.name.replace(/\?$/, "")}</p>
                              <span className={`shrink-0 rounded-full border px-2 py-0.5 text-[11.5px] ${sideHeld === "YES" ? "border-src/40 text-src" : "border-accent/40 text-[var(--src)]"}`}>{sideHeld}</span>
                            </div>
                            <div className="num mt-2 grid grid-cols-3 gap-2 text-[13px]">
                              <div><p className="font-sans text-[11px] text-dim">Put in</p><p className="text-mute">{usd(x.spentHere)}</p></div>
                              <div><p className="font-sans text-[11px] text-dim">Worth now</p><p className="text-paper">{now == null ? "—" : usd(now)}{diff != null && <span className={`ml-1 text-[12px] ${diff >= 0 ? "text-go" : "text-paper/70"}`}>{diff >= 0 ? "+" : "−"}{usd(Math.abs(diff))}</span>}</p></div>
                              <div><p className="font-sans text-[11px] text-dim">If {sideHeld} happens</p><p className="text-paper">{usd(n)}</p></div>
                            </div>
                          </li>
                        );
                      })}
                    </ul>
                  )}
                </section>
              </div>
              {wallet?.publicKey && <div className="desk-cell" id="practice-card"><Practice s={s} me={me} wallet={wallet} reloadMe={p.reloadMe} /></div>}
              {wallet?.publicKey && <div className="desk-cell"><ProPlan me={me} wallet={wallet.publicKey.toBase58()} reloadMe={p.reloadMe} /></div>}
            </div>
            <div className="desk-cell min-w-0" id="autopilot-card"><Autopilot wallet={wallet} me={me} reloadMe={p.reloadMe} /></div>
          </div>
          {wallet?.publicKey && <div className="desk-cell mt-5"><CreatorStudio s={s} me={me} wallet={wallet} reloadMe={p.reloadMe} /></div>}
        </>
      )}

      <footer className="mt-auto pt-10 text-[12px] text-dim">{NET.isMainnet ? "Real USDC on Solana mainnet." : "Test money on Solana devnet."} Miokuri explains what it does; it doesn&apos;t give financial advice. <button onClick={() => p.setMode("pro")} className="link">Switch to Pro</button> for the chart, fees and every number. <a className="link" href={`https://x.com/${s.brand?.x ?? "PerkOS_Miokuri"}`} target="_blank" rel="noreferrer">@{s.brand?.x ?? "PerkOS_Miokuri"} on X ↗</a></footer>
    </div>
    </>
  );
}

/**
 * The first thing a beginner sees on their desk: where they are in four steps, and today's best-looking deals in
 * plain words, each one a click that sets up the move with $1. Hides itself once every step is done.
 */
function StartHere({ s, me, conn, usdc, t, connect, open }: {
  s: Any; me: Me | null; conn: boolean; usdc: number; t: ReturnType<typeof useTrader>; connect: () => void;
  open: (marketIdx: number, side: "yes" | "no", amount: number) => void;
}) {
  const [hidden, setHidden] = useState(() => typeof window !== "undefined" && localStorage.getItem("miokuri-start-hidden") === "1");
  const markets: Any[] = s.markets;
  const picks = markets
    .map((m, i) => {
      if (m.pSource == null || m.pAmm == null) return null;
      const side: "yes" | "no" = m.pSource > m.pAmm ? "yes" : "no";
      const crowd = side === "yes" ? m.pSource : 1 - m.pSource, price = side === "yes" ? m.pAmm : 1 - m.pAmm;
      // What the crew last said here, so a gap it already turned down never reads as a tip.
      const rx: Any = s.receipts.find((r: Any) => r.signal.marketPda === m.pda);
      const said: "bought" | "let go" | null = !rx ? null : (rx.outcome === "COPIED" || rx.outcome === "PAPER") && rx.signal.side === side ? "bought" : rx.outcome === "NOT_COPIED" ? "let go" : null;
      return { i, m, side, crowd, price, gap: crowd - price, said };
    })
    .filter((x): x is NonNullable<typeof x> => !!x && x.gap >= 0.02)
    .sort((a, b) => Number(b.said === "bought") - Number(a.said === "bought") || Number(a.said === "let go") - Number(b.said === "let go") || b.gap - a.gap)
    .slice(0, 3);
  const isBuy = (r: Any) => (r.outcome === "COPIED" || r.outcome === "PAPER") && r.risk?.mandate && !r.execution?.error;
  const boughtIdx = markets.findIndex((m) => s.receipts.some((r: Any) => r.signal.marketPda === m.pda && isBuy(r)));
  const boughtSide = boughtIdx >= 0 ? s.receipts.find((r: Any) => r.signal.marketPda === markets[boughtIdx].pda && isBuy(r)).signal.side : "yes";
  const holds = (me?.positions ?? []).some((x) => x.yes + x.no > 0);
  const copied = (me?.copies.length ?? 0) > 0;
  const steps = [
    { done: conn, label: "Connect a wallet", hint: "Phantom or any Solana wallet. Nothing moves without your signature, or the Autopilot limits you sign.", act: conn ? null : { label: "Connect", go: connect } },
    { done: conn && usdc >= 1, label: NET.testMoney ? "Get free test money" : "Add USDC to your wallet", hint: NET.testMoney ? "Free devnet test money from the faucet (about 1,000 test USDC), plus a little SOL for fees." : "Send USDC and a little SOL (for fees) to your wallet.", act: conn && usdc < 1 ? { label: t.busy === "funds" ? "Sending…" : "Get it", go: t.getFunds } : null },
    { done: holds, label: "Try $1 on a deal", hint: picks[0] && picks[0].said !== "let go" ? `${shortQ(picks[0].m.name)}: ${picks[0].side.toUpperCase()} costs less than the crowd's chance.` : "Pick any market and a side. $1 is enough to learn; the desk shows the costs first.", act: !holds && picks[0] ? { label: "Set it up", go: () => open(picks[0].i, picks[0].side, 1) } : null },
    { done: copied, label: "Copy one of Miokuri's buys", hint: "Same trade, only while it still beats its costs at the price you'd pay. If the price moves past that, nothing is bought.", act: !copied && boughtIdx >= 0 ? { label: "Show me", go: () => open(boughtIdx, boughtSide, 1) } : null },
  ];
  const doneN = steps.filter((x) => x.done).length;
  if (hidden || doneN === steps.length) return null;

  return (
    <section className="mt-5 grid gap-6 rounded-2xl border border-line p-5 lg:grid-cols-[1fr_1.1fr]" aria-label="Start here">
      <div>
        <div className="flex items-baseline justify-between gap-3">
          <h2 className="font-display text-[22px]">Start here</h2>
          <span className="num text-[12px] text-dim">{doneN} of {steps.length} done</span>
        </div>
        <ol className="mt-3 space-y-2.5">
          {steps.map((x, i) => {
            const next = !x.done && steps.slice(0, i).every((y) => y.done);
            return (
              <li key={x.label} className={`flex items-start gap-3 ${x.done ? "opacity-60" : ""}`}>
                <span className={`num mt-0.5 grid h-5 w-5 shrink-0 place-items-center rounded-full border text-[11px] ${x.done ? "border-go bg-go/15 text-go" : next ? "border-paper text-paper" : "border-line text-dim"}`} aria-hidden>{x.done ? "✓" : i + 1}</span>
                <div className="min-w-0 flex-1">
                  <p className={`text-[14px] ${x.done ? "text-mute line-through" : "text-paper"}`}>{x.label}<span className="sr-only">{x.done ? " (done)" : ""}</span></p>
                  {!x.done && <p className="text-[12.5px] text-mute">{x.hint}</p>}
                </div>
                {x.act && next && (
                  <button onClick={x.act.go} disabled={!!t.busy} className="shrink-0 rounded-lg bg-paper px-3 py-1.5 text-[13px] font-medium text-ink disabled:opacity-60">{x.act.label}</button>
                )}
              </li>
            );
          })}
        </ol>
        {t.msg && <p role="status" className="mt-3 text-[12.5px] text-mute">{t.msg.text} {t.msg.url && <a className="link" href={t.msg.url} target="_blank" rel="noreferrer">See it on Solana ↗</a>}</p>}
        <button onClick={() => { localStorage.setItem("miokuri-start-hidden", "1"); setHidden(true); }} className="mt-3 text-[12px] text-dim hover:text-paper">Hide this guide</button>
      </div>
      <div className="lg:border-l lg:border-line lg:pl-6">
        <h3 className="text-[14px] text-paper">Biggest gaps right now</h3>
        <p className="text-[12.5px] text-mute">Where the price here is furthest from what the crowd thinks, before costs. A gap is not a buy: fees and price impact can eat it, so each one shows what Miokuri last decided.</p>
        {picks.length === 0 ? <p className="mt-3 text-[13px] text-mute">No clear gaps right now. Waiting is fine: it costs nothing.</p> : (
          <ul className="mt-3 space-y-2">
            {picks.map((x) => (
              <li key={x.m.pda}>
                <button onClick={() => open(x.i, x.side, 1)} className="spot group flex w-full items-center gap-3 rounded-lg border border-line px-3 py-2 text-left hover:border-paper/50"
                  style={{ ["--glow" as string]: x.said === "bought" ? "var(--go)" : x.said === "let go" ? "var(--wash)" : "var(--accent)" }}>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-[13.5px] text-paper">{shortQ(x.m.name)}</span>
                    <span className="block text-[12px] text-mute"><b className="font-medium text-go">{x.side.toUpperCase()}</b> costs {cents(x.price)}, the crowd gives it {pc(x.crowd)}{x.said && <> · <span className={x.said === "bought" ? "text-go" : "text-paper"}>{x.said === "bought" ? "Miokuri bought it" : "Miokuri let it go"}</span></>}</span>
                  </span>
                  <span className="num shrink-0 text-[12px] text-go">+{Math.round(x.gap * 100)} pts</span>
                  <span className="shrink-0 text-dim group-hover:text-paper" aria-hidden>→</span>
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
    </section>
  );
}
