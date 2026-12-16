"use client";

import { LiveNum } from "./live";
import { NET } from "@/lib/network";

import { useState } from "react";
import { Verify } from "./extras";
import { type Any, Counter, ago } from "./kit";

const usd = (x: number) => `${x < 0 ? "−" : ""}$${Math.abs(x).toFixed(2)}`;
const cents = (x: number) => `${Math.round(x * 100)}¢`;
const shortQ = (q: string) => q.replace(/^Will (the )?/, "").replace(/ by December 31, 2026\?$| in 2026\?$| of 2026\?$| 2026\?$/, "").replace(/\?$/, "");
const KIND: Record<string, { word: string; tone: string }> = {
  bought: { word: "Bought", tone: "text-go" },
  practice: { word: "Practice", tone: "text-hold" },
  "let-go": { word: "Let go", tone: "text-paper" },
};

/**
 * The public track record: every buy (valued at what selling it would pay now) and every distinct no (judged by how the
 * crowd moved after it). The bad news is shown with the same weight as the good. Each row links its receipt on Solana
 * and can be re-hashed in the visitor's browser, so nothing here has to be taken on trust.
 */
export function TrackRecord({ s }: { s: Any }) {
  const rec = s.record;
  const [all, setAll] = useState(false);
  if (!rec) return null;
  const sourceName: string = s.source?.name ?? "Polymarket";
  const nameOf = (pda: string) => { const m = s.markets.find((x: Any) => x.pda === pda); return m ? shortQ(m.name) : "A market it no longer watches"; };
  const b = rec.bought, n = rec.letGo;
  const rows: Any[] = all ? rec.rows : rec.rows.slice(0, 6);

  return (
    <section className="mt-14" aria-label="Track record" id="track-record">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 className="font-display text-[28px]">The record, in public</h2>
        <span className="text-[12.5px] text-dim">every buy valued at what selling it would pay right now, fees included</span>
      </div>
      <DeskFull caps={s.caps} now={s.servedAt} />

      <div className="mt-6 grid gap-4 lg:grid-cols-3">
        {/* Buys */}
        <div className="spot rounded-2xl border border-line p-5" style={{ ["--glow" as string]: b.priced > 0 && b.pnl < 0 ? "var(--down)" : "var(--go)" }}>
          <p className="text-[12.5px] text-mute">When it said yes</p>
          <p className="mt-2 text-[15px] leading-relaxed text-paper">
            Bought <span className="num">{b.n}</span> time{b.n === 1 ? "" : "s"} with <span className="num">{usd(b.usdc)}</span>, fees included.
          </p>
          {b.priced > 0 ? (
            <>
              <p className="num mt-3 text-[30px] leading-none"><LiveNum value={b.pnl} fmt="signed-usd" className={b.pnl >= 0 ? "text-go" : "text-alert"} /></p>
              <p className="mt-2 text-[12.5px] leading-relaxed text-mute">
                What selling {b.priced === b.positions ? "every position" : `${b.priced} of ${b.positions} positions`} back into the pool would pay right now: {usd(b.exit)}, fees included. Unrealised: no market has resolved yet.
                {b.topShare != null && b.topShare >= 0.5 ? <> One position is {Math.round(b.topShare * 100)}% of that result, so it says little yet.</> : null}
              </p>
              <p className="mt-1.5 text-[12px] leading-relaxed text-dim">For reference only: at {sourceName}&apos;s price the same shares would be {usd(b.reference)}. The desk buys because the pool is cheaper than {sourceName}, so that number counts the discount as a win.</p>
            </>
          ) : <p className="mt-3 text-[13px] text-mute">No buy can be priced right now.</p>}
        </div>

        {/* Noes */}
        <div className="spot rounded-2xl border border-line p-5" style={{ ["--glow" as string]: "var(--hold)" }}>
          <p className="text-[12.5px] text-mute">When it said no</p>
          <p className="mt-2 text-[15px] leading-relaxed text-paper">
            In its latest 150 decisions, let <span className="num">{n.cases}</span> distinct trade{n.cases === 1 ? "" : "s"} go{n.n > n.cases ? <span className="text-mute"> (re-checked {n.n} times: the desk looks again every turn)</span> : null}.
          </p>
          {n.judged > 0 ? (
            <>
              <div className="mt-3 flex items-end gap-5">
                <div><p className="num text-[30px] leading-none text-go"><Counter value={n.away} /></p><p className="mt-1.5 text-[11.5px] text-dim">crowd moved away</p></div>
                <div><p className="num text-[30px] leading-none text-hold"><Counter value={n.toward} /></p><p className="mt-1.5 text-[11.5px] text-dim">crowd moved toward it</p></div>
                <div><p className="num text-[30px] leading-none text-mute"><Counter value={n.flat} /></p><p className="mt-1.5 text-[11.5px] text-dim">no real move</p></div>
              </div>
              <p className="mt-3 text-[12.5px] leading-relaxed text-mute">
                How {sourceName}&apos;s price for that side moved after the no. Moving away means the no looks right so far; moving toward it means it looks wrong so far. Markets haven&apos;t resolved, so neither is final.
              </p>
            </>
          ) : <p className="mt-3 text-[13px] text-mute">Noes are judged after ten minutes, once the price has had time to move.</p>}
        </div>

        {/* Verify */}
        <div className="spot rounded-2xl border border-line p-5" style={{ ["--glow" as string]: "var(--alert)" }}>
          <p className="text-[12.5px] text-mute">Don&apos;t trust us, check</p>
          <p className="mt-2 text-[14px] leading-relaxed text-paper">Every decision is a receipt. Its fingerprint (a SHA-256 hash) is written on Solana the moment it&apos;s made, so it can&apos;t be edited later.</p>
          <ol className="mt-3 space-y-1.5 text-[12.5px] leading-relaxed text-mute">
            <li>1. Pick any row below and press <span className="text-paper">Verify</span>: your browser recomputes the hash.</li>
            <li>2. Open <span className="text-paper">On Solana</span> and compare it with the one in the transaction.</li>
            <li>3. Or download the receipt and run <code className="num text-paper">shasum -a 256</code> on it yourself.</li>
          </ol>
        </div>
      </div>

      {rows.length > 0 && (
        <div className="mt-5 overflow-hidden rounded-2xl border border-line">
          <ul className="divide-y divide-line">
            {rows.map((r) => {
              const good = r.perShare == null ? null : r.kind === "let-go" ? r.perShare <= 0 : r.perShare >= 0;
              return (
                <li key={r.id} className="grid gap-x-4 gap-y-1.5 px-4 py-3 text-[13px] sm:grid-cols-[92px_1fr_auto] sm:items-center">
                  <span className={`text-[12px] font-medium uppercase tracking-wider ${KIND[r.kind]?.tone}`}>{KIND[r.kind]?.word}</span>
                  <div className="min-w-0">
                    <p className="truncate text-paper/90">{nameOf(r.marketPda)} · <span className="uppercase">{r.side}</span></p>
                    <p className="num mt-0.5 text-[12px] text-mute">
                      {r.kind === "let-go" ? `crowd ${cents(r.then)} then` : `paid ${cents(r.then)} a share`} · {r.kind === "let-go" ? "now" : "sells for"} {r.now == null ? "no price" : cents(r.now)}
                      {r.perShare != null && <> · <span className={good ? "text-go" : "text-hold"}>{Math.abs(r.perShare) < 0.005 ? "no real move" : r.kind === "let-go" ? `moved ${r.perShare > 0 ? "toward" : "away"} ${cents(Math.abs(r.perShare))}` : `${r.perShare > 0 ? "+" : "−"}${cents(Math.abs(r.perShare))}`}</span></>}
                      {" · "}{ago(r.ts)}
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[12px]">
                    <Verify id={r.id} root={r.root} anchorUrl={r.anchorUrl} />
                    {r.anchorUrl && <a className="link text-mute" href={r.anchorUrl} target="_blank" rel="noreferrer">On Solana ↗</a>}
                    <a className="link text-mute" href={`/api/receipt/${r.id}?raw=1`} download title="The exact bytes that were hashed">Download</a>
                    <a className="link text-paper" href={`/r/${r.id}`} target="_blank" rel="noreferrer" title="A page for this decision, with a card for X">Share ↗</a>
                  </div>
                </li>
              );
            })}
          </ul>
          {rec.rows.length > 6 && (
            <button onClick={() => setAll(!all)} className="w-full border-t border-line py-2.5 text-[12.5px] text-mute hover:text-paper">
              {all ? "Show fewer" : `Show the last ${rec.rows.length}`}
            </button>
          )}
        </div>
      )}
      <Earns e={s.economics} />
      <p className="mt-3 text-[12px] leading-relaxed text-dim">
        {NET.isMainnet ? "Real USDC on Solana mainnet." : "Test money on Solana devnet."} The markets haven&apos;t resolved yet, so every number here moves with the price. Buys are valued at what selling them back into the pool would pay; a no is judged by how the crowd&apos;s price moved after it. Past results don&apos;t predict future ones.
      </p>
    </section>
  );
}

/** One calm line instead of a wall of identical noes: the daily cap is reached, when it frees up, and how many repeats were only counted. */
/** `now` is when the desk's state was served, so the countdown belongs to the same reading as the caps. */
export function DeskFull({ caps, now }: { caps: Any; now?: number | null }) {
  if (!caps || (!caps.full && !caps.repeats)) return null;
  const hrs = caps.resetsAt && now ? Math.max(0, (caps.resetsAt - now) / 3_600_000) : null;
  const when = hrs == null ? "" : hrs < 1 ? " · room again in under an hour" : ` · room again in about ${Math.round(hrs)} h`;
  return (
    <div className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-1 rounded-xl border border-hold/40 bg-hold/5 px-4 py-2.5 text-[12.5px]" role="status">
      {caps.full
        ? <span className="text-paper">Desk full for today: it spent its ${caps.dailyCap} daily limit{when}.</span>
        : <span className="text-paper">Some markets are at their limit.</span>}
      {caps.repeats > 0 && <span className="text-mute">{caps.repeats} repeat{caps.repeats === 1 ? "" : "s"} of the same capped answer were counted, not written again.</span>}
    </div>
  );
}

/**
 * How Miokuri earns, said plainly and with its own numbers: a small fee on copies only, taken in the same transaction,
 * what one decision costs in AI, and how many of its yes decisions would still be a yes for a copier at each fee level.
 */
function Earns({ e }: { e: Any }) {
  if (!e) return null;
  const pct = (bps: number) => `${Number((bps / 100).toFixed(2))}%`;
  const s = e.sensitivity;
  return (
    <div className="mt-5 rounded-2xl border border-line p-5" aria-label="How Miokuri earns">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <p className="text-[16px] text-paper">How Miokuri earns</p>
        <a className="link text-[12px] text-mute" href={e.feeAccountUrl} target="_blank" rel="noreferrer">Fee account on Solana ↗</a>
      </div>
      <div className="mt-3 grid gap-5 text-[13px] leading-relaxed text-mute lg:grid-cols-3">
        <p>
          <span className="text-paper">{pct(e.feeBps)} of each trade you copy</span>, taken from your own wallet in the same transaction as the buy.
          {e.liquidityFund?.poolShare > 0
            ? <> {100 - e.liquidityFund.poolShare}% goes to Miokuri&apos;s fee account and <span className="text-paper">{e.liquidityFund.poolShare}% goes back into the market&apos;s pool</span>, so the markets you trade get deeper as they&apos;re used.</>
            : <> It goes only to Miokuri&apos;s fee account.</>}
          {" "}Miokuri charges nothing on your own moves (the pool&apos;s own fee still applies), and never holds your money.
          <span className="num mt-2 block text-dim">{e.feeCopies > 0
            ? <>So far: {usd(e.feesCollected)} from {e.feeCopies} copied trade{e.feeCopies === 1 ? "" : "s"}{NET.isMainnet ? "" : " (test money)"}</>
            : <>No copies yet{NET.isMainnet ? "" : " on this devnet desk"}: the first one starts this record.</>}</span>
          {e.liquidityFund?.poolShare > 0 && (e.liquidityFund.received > 0 || e.liquidityFund.deposited > 0) && (
            <span className="num mt-1 block text-dim">
              Back into the pools: {usd(e.liquidityFund.deposited)} deposited{e.liquidityFund.owed > 0 ? `, ${usd(e.liquidityFund.owed)} waiting for the next deposit` : ""}
              {e.liquidityFund.deposits?.[0]?.url && <> · <a className="link" href={e.liquidityFund.deposits[0].url} target="_blank" rel="noreferrer">latest deposit ↗</a></>}
            </span>
          )}
        </p>
        <p>
          <span className="text-paper">The fee is a cost like any other.</span> A copy only goes through when what&apos;s left under the fair price, at the price you pay with the fee, still clears the bar Miokuri asked of itself.
          <span className="num mt-2 block text-dim">AI cost per decision: ${e.aiPerDecision.toFixed(4)}, decided once for everyone</span>
        </p>
        {s?.yes > 0 && (
          <div>
            {(() => { const at = s.levels.find((l: Any) => l.bps === e.feeBps); return at ? <p className="mb-2 text-[14px] text-paper">At today&apos;s {pct(e.feeBps)} fee, <span className={at.stillYes / s.yes < 0.5 ? "text-hold" : "text-go"}>{at.stillYes} of Miokuri&apos;s {s.yes} recent buys</span> would still be worth it for someone copying them.</p> : null; })()}
            <p className="text-paper">Of its {s.yes} recent yes decisions, still a yes for you with a fee of</p>
            <ul className="num mt-2 grid grid-cols-5 gap-1.5 text-center">
              {s.levels.map((l: Any) => (
                <li key={l.bps} className={`rounded-lg border px-1 py-1.5 ${l.bps === e.feeBps ? "border-paper/60 text-paper" : "border-line"}`}>
                  <span className="block text-[15px]">{l.stillYes}</span>
                  <span className="block text-[10.5px] text-dim">{pct(l.bps)}</span>
                </li>
              ))}
            </ul>
          </div>
        )}
      </div>
    </div>
  );
}
