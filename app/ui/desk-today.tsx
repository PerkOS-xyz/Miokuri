"use client";

import { seatTitle, type Seat } from "@/lib/crew";
import { NET } from "@/lib/network";
import { useEffect, useState } from "react";
import type { Me } from "../visitor";
import { type Any, SEAT_COLOR, ago } from "./kit";

/**
 * "Your desk today": the first thing a signed-in visitor sees. Their own state, from their own data only: money in the
 * wallet, what their positions are worth now, the autopilot and what it spent in the last 24 hours against its cap,
 * their practice, and the latest thing that actually happened for them. Nothing is estimated or invented: a number
 * that isn't known shows as "—" with the reason.
 */
const usd = (x: number) => `$${Math.abs(x).toFixed(2)}`;
const signed = (x: number) => `${x > 0 ? "+" : x < 0 ? "−" : ""}${usd(x)}`;
const SEATS = ["scout", "strategist", "risk", "trader", "auditor"] as const;

export function DeskToday({ wallet, me, desk, onPractice, onAutopilot }: { wallet: Any; me: Me; desk?: { turn: number; lastTs: number | null }; onPractice?: () => void; onAutopilot?: () => void }) {
  // Re-render every few seconds so "updated 12s ago" stays true.
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => { const t = setInterval(() => setNow(Date.now()), 5000); return () => clearInterval(t); }, []);
  const secs = me.fetchedAt ? Math.max(0, Math.round((now - me.fetchedAt) / 1000)) : null;
  const cash: number = wallet?.balances?.usdc ?? 0;
  const held = me.positions.filter((x) => x.yes + x.no > 0);
  const priced = held.filter((x) => (x.valueAtSource ?? x.valueAtAmm) != null);
  const worth = priced.reduce((a, x) => a + (x.valueAtSource ?? x.valueAtAmm ?? 0), 0);
  const put = priced.reduce((a, x) => a + x.spentHere, 0);
  const ap = me.autopilot;
  const rules = me.member.autopilot ?? null;
  const apState = !ap?.available ? "unavailable" : !ap.granted ? "off" : rules?.on ? "on" : "paused";
  const pr = me.practice;
  const pres = pr?.result;

  // The latest thing that happened for this visitor: their own copy, or their autopilot's buy or "no".
  const latestCopy = me.copies[0] ?? null;
  const latestAuto = ap?.log?.[0] ?? null;
  const latest = latestAuto && (!latestCopy || latestAuto.ts >= latestCopy.ts)
    ? { ts: latestAuto.ts, who: "Your autopilot", text: latestAuto.text, tx: latestAuto.tx, tone: latestAuto.kind === "bought" ? "text-go" : latestAuto.kind === "failed" ? "text-alert" : "text-wash" }
    : latestCopy ? { ts: latestCopy.ts, who: "You", text: `copied ${latestCopy.receiptId}: ${latestCopy.side.toUpperCase()} for ${usd(latestCopy.usdc)}.`, tx: latestCopy.tx, tone: "text-go" } : null;

  return (
    <section className="desk-overview relative mt-5 overflow-hidden rounded-[22px] border border-line" aria-label="Your desk today">
      <div className="desk-signature absolute inset-x-0 top-0" aria-hidden />
      <div className="grid lg:grid-cols-[minmax(0,1fr)_300px]">
        <div className="min-w-0 p-5 sm:p-6">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <h2 className="font-display text-[26px] leading-tight sm:text-[30px]">Your desk today</h2>
            <span className="flex flex-wrap items-center gap-x-2 text-[12px] text-dim">
              <span className="live-dot inline-block h-1.5 w-1.5 rounded-full bg-go" aria-hidden />
              {secs != null ? `updated ${secs < 5 ? "just now" : `${secs}s ago`}` : "live"}
              {desk && <span>· desk turn {desk.turn}{desk.lastTs ? `, last decision ${ago(desk.lastTs)}` : ""}</span>}
              <span>· {NET.testMoney ? "test money, devnet" : "real USDC, mainnet"}</span>
            </span>
          </div>

          <div className="mt-5 grid grid-cols-2 gap-x-6 gap-y-5 sm:grid-cols-4">
            <Metric label="In your wallet" value={<span className="text-paper">{usd(cash)}</span>} sub={NET.money} big />
            <Metric label="Your positions now" value={held.length ? <span className="text-paper">{usd(worth)}</span> : <span className="text-dim">—</span>}
              sub={held.length ? <>{held.length} market{held.length === 1 ? "" : "s"} · <span className={worth - put >= 0 ? "text-go" : "text-paper"}>{signed(worth - put)}</span> vs put in</> : "none open yet"} />
            <Metric label="Autopilot"
              value={<span className={apState === "on" ? "text-go" : apState === "paused" ? "text-hold" : "text-dim"}>{apState === "on" ? "On" : apState === "paused" ? "Paused" : apState === "off" ? "Off" : "—"}</span>}
              sub={apState === "on" || apState === "paused"
                ? <Rail spent={ap!.spent.day} cap={rules?.perDayUsdc ?? 0} />
                : apState === "off" ? <button onClick={onAutopilot} className="link">Set it up</button> : "not on this deployment"} />
            <Metric label="Practice" value={pres && pres.priced > 0 ? <span className={pres.pnl > 0 ? "text-go" : "text-paper"}>{signed(pres.pnl)}</span> : <span className="text-dim">—</span>}
              sub={pr ? <>{pr.name} · {pres?.priced ?? 0} trade{pres?.priced === 1 ? "" : "s"} · pretend money</> : <button onClick={onPractice} className="link">Pick a strategy</button>} />
          </div>

          <div className="mt-5 flex flex-col gap-1 rounded-xl border border-line bg-ink/40 px-3.5 py-2.5 text-[13px] sm:flex-row sm:items-start sm:gap-3">
            <span className="mt-0.5 shrink-0 text-[11px] uppercase tracking-wider text-dim">Latest for you</span>
            {latest ? (
              <p className="min-w-0 leading-relaxed text-mute">
                <span className={latest.tone}>{latest.who}</span> {latest.who === "Your autopilot" ? latest.text.replace(/^./, (c) => c.toLowerCase()) : latest.text}
                <span className="text-dim"> · {ago(latest.ts)}</span>
                {latest.tx && <> · <a className="link" href={NET.tx(latest.tx)} target="_blank" rel="noreferrer">on Solana ↗</a></>}
              </p>
            ) : <p className="text-mute">No crew actions for you yet. Copy a decision or turn on the autopilot, and it shows up here.</p>}
          </div>
        </div>

        {/* The crew: the artwork on wide screens, the five portraits on small ones */}
        <div className="relative hidden min-h-[220px] lg:block" aria-hidden>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/brand/miokuri-crew-1200.webp" alt="" className="absolute inset-0 h-full w-full object-cover object-[62%_30%]" />
          <div className="absolute inset-0 bg-gradient-to-r from-[var(--ink-2)] via-[color-mix(in_srgb,var(--ink-2)_35%,transparent)] to-transparent" />
        </div>
        <div className="flex items-center gap-2 border-t border-line px-5 py-3 lg:hidden" aria-label="The crew">
          {SEATS.map((r) => (
            // eslint-disable-next-line @next/next/no-img-element
            <img key={r} src={`/brand/seats/${r}.webp`} alt={seatTitle(r as Seat)} width={36} height={36} className="h-9 w-9 rounded-full object-cover" style={{ boxShadow: `0 0 0 2px ${SEAT_COLOR[r]}66` }} />
          ))}
          <span className="ml-1 text-[12px] leading-snug text-dim">Your crew · a receipt for every decision</span>
        </div>
      </div>
    </section>
  );
}

function Metric({ label, value, sub, big }: { label: string; value: React.ReactNode; sub: React.ReactNode; big?: boolean }) {
  return (
    <div className="min-w-0">
      <p className="text-[12px] text-mute">{label}</p>
      <p className={`num mt-1 leading-none tracking-tight ${big ? "text-[34px] sm:text-[40px]" : "text-[26px] sm:text-[28px]"}`}>{value}</p>
      <div className="mt-1.5 text-[12px] leading-snug text-dim">{sub}</div>
    </div>
  );
}

/** Spent in the last 24 hours against the daily cap Solana enforces. */
function Rail({ spent, cap }: { spent: number; cap: number }) {
  const f = cap > 0 ? Math.min(1, spent / cap) : 0;
  return (
    <div>
      <div className="mt-0.5 h-1.5 w-full overflow-hidden rounded-full bg-ink-3" role="meter" aria-valuemin={0} aria-valuemax={cap} aria-valuenow={spent} aria-label="Spent in the last 24 hours">
        <div className="h-full rounded-full bg-go" style={{ width: `${f * 100}%` }} />
      </div>
      <p className="num mt-1">{usd(spent)} of {usd(cap)} · last 24h</p>
    </div>
  );
}
