"use client";

import { NET } from "@/lib/network";

import { useState } from "react";
import { Verify } from "./extras";
import { type Any, ago } from "./kit";

const usd = (x: number) => `${x < 0 ? "−" : ""}$${Math.abs(x).toFixed(2)}`;
const signed = (x: number) => `${x > 0 ? "+" : x < 0 ? "−" : ""}$${Math.abs(x).toFixed(2)}`;
const cents = (x: number) => `${Math.round(x * 100)}¢`;
const shortQ = (q: string) => q.replace(/^Will (the )?/, "").replace(/ by December 31, 2026\?$| in 2026\?$| of 2026\?$| 2026\?$/, "").replace(/\?$/, "");
const KIND: Record<string, { word: string; tone: string }> = {
  bought: { word: "Bought", tone: "text-go" },
  practice: { word: "Practice", tone: "text-hold" },
  "let-go": { word: "Said no", tone: "text-wash" },
};

/**
 * The public track record: every buy and every no, marked at today's price, in plain dollars. The bad news is shown
 * with the same weight as the good (a no that missed a gain is a missed gain). Each row links its receipt on Solana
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
        <span className="text-[12.5px] text-dim">every yes and every no, marked at {sourceName}&apos;s price right now</span>
      </div>
      <DeskFull caps={s.caps} />

      <div className="mt-6 grid gap-4 lg:grid-cols-3">
        {/* Buys */}
        <div className="rounded-2xl border border-line p-5">
          <p className="text-[12.5px] text-mute">When it said yes</p>
          <p className="mt-2 text-[15px] leading-relaxed text-paper">
            Bought <span className="num">{b.n}</span> time{b.n === 1 ? "" : "s"} with <span className="num">{usd(b.usdc)}</span>, fees included.
          </p>
          {b.marked > 0 ? (
            <>
              <p className="num mt-3 text-[30px] leading-none"><span className={b.pnl >= 0 ? "text-go" : "text-alert"}>{signed(b.pnl)}</span></p>
              <p className="mt-2 text-[12.5px] leading-relaxed text-mute">
                Its shares are worth {usd(b.value)} at {sourceName}&apos;s price{b.marked < b.n ? ` (${b.marked} of ${b.n} buys still have a price)` : ""}. At the pool&apos;s own price: {usd(b.valueAtVenue)}.
              </p>
            </>
          ) : <p className="mt-3 text-[13px] text-mute">No buy has a price to mark against yet.</p>}
        </div>

        {/* Noes */}
        <div className="rounded-2xl border border-line p-5">
          <p className="text-[12.5px] text-mute">When it said no</p>
          <p className="mt-2 text-[15px] leading-relaxed text-paper">
            Said no <span className="num">{n.n}</span> times. <span className="num">{n.judged}</span> of those were about the price and are old enough to judge.
          </p>
          {n.judged > 0 ? (
            <>
              <div className="mt-3 flex items-end gap-5">
                <div><p className="num text-[30px] leading-none text-go">{n.avoided}</p><p className="mt-1.5 text-[11.5px] text-dim">would have lost</p></div>
                <div><p className="num text-[30px] leading-none text-hold">{n.missed}</p><p className="mt-1.5 text-[11.5px] text-dim">would have gained</p></div>
              </div>
              <p className="mt-3 text-[12.5px] leading-relaxed text-mute">
                Buying one share on each of those noes would be <span className={n.oneShareEach <= 0 ? "text-go" : "text-hold"}>{signed(n.oneShareEach)}</span> today
                {n.oneShareEach <= 0 ? ": at today's prices, those noes avoided that. A what-if, not money anyone held." : ": at today's prices, the noes missed that. A what-if, and it goes on the record too."}
              </p>
            </>
          ) : <p className="mt-3 text-[13px] text-mute">Noes are judged after ten minutes, once the price has had time to move.</p>}
        </div>

        {/* Verify */}
        <div className="rounded-2xl border border-line p-5">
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
                      {r.kind === "let-go" ? "would have cost" : "paid"} {cents(r.then)} a share · now {r.now == null ? "no price" : cents(r.now)}
                      {r.perShare != null && <> · <span className={good ? "text-go" : "text-hold"}>{Math.abs(r.perShare) < 0.005 ? "under 1¢" : `${r.perShare > 0 ? "+" : "−"}${cents(Math.abs(r.perShare))}`}{r.kind === "let-go" ? (good ? " avoided" : " missed") : ""}</span></>}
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
        {NET.isMainnet ? "Real USDC on Solana mainnet." : "Test money on Solana devnet."} The markets haven&apos;t resolved yet, so every number here moves with the price. A no counts as avoided when buying then, after the costs the crew quoted, would be worth less now. Past results don&apos;t predict future ones.
      </p>
    </section>
  );
}

/** One calm line instead of a wall of identical noes: the daily cap is reached, when it frees up, and how many repeats were only counted. */
export function DeskFull({ caps }: { caps: Any }) {
  if (!caps || (!caps.full && !caps.repeats)) return null;
  const hrs = caps.resetsAt ? Math.max(0, (caps.resetsAt - Date.now()) / 3_600_000) : null;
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
          {" "}Your own moves are free, and Miokuri never holds your money.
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
          <span className="text-paper">The fee is a cost like any other.</span> A copy only goes through when the edge still clears the bar after the fee, and the price limit counts the fee too.
          <span className="num mt-2 block text-dim">AI cost per decision: ${e.aiPerDecision.toFixed(4)}, decided once for everyone</span>
        </p>
        {s?.yes > 0 && (
          <div>
            <p className="text-paper">Of its {s.yes} yes decisions, still a yes for you with a fee of</p>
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
