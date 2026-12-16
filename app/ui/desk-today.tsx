"use client";

import { seatTitle, type Seat } from "@/lib/crew";
import { sideWord } from "@/lib/explain";
import { NET } from "@/lib/network";
import { useEffect, useState } from "react";
import type { Me } from "../visitor";
import { useT } from "./i18n";
import { type Any, SEAT_COLOR, ago } from "./kit";
import { Rich } from "./rich";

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
  const t = useT();
  // Re-render every few seconds so "updated 12s ago" stays true.
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => { const timer = setInterval(() => setNow(Date.now()), 5000); return () => clearInterval(timer); }, []);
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
    ? { ts: latestAuto.ts, text: t("<who>Your autopilot:</who> {text}", { text: t(latestAuto.text) }), tx: latestAuto.tx, tone: latestAuto.kind === "bought" ? "text-go" : latestAuto.kind === "failed" ? "text-alert" : "text-wash" }
    : latestCopy ? { ts: latestCopy.ts, text: t("<who>You</who> copied {id}: {side} for {amount}.", { id: latestCopy.receiptId, side: sideWord(latestCopy.side, t), amount: usd(latestCopy.usdc) }), tx: latestCopy.tx, tone: "text-go" } : null;

  return (
    <section className="desk-overview relative mt-5 overflow-hidden rounded-[22px] border border-line" aria-label={t("Your desk today")}>
      <div className="desk-signature absolute inset-x-0 top-0" aria-hidden />
      <div className="grid lg:grid-cols-[minmax(0,1fr)_300px]">
        <div className="min-w-0 p-5 sm:p-6">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <h2 className="font-display text-[26px] leading-tight sm:text-[30px]">{t("Your desk today")}</h2>
            <span className="flex flex-wrap items-center gap-x-2 text-[12px] text-dim">
              <span className="live-dot inline-block h-1.5 w-1.5 rounded-full bg-go" aria-hidden />
              {secs == null ? t("live||the numbers update by themselves") : secs < 5 ? t("updated just now") : t("updated {n}s ago||seconds", { n: secs })}
              {desk && <span>· {desk.lastTs ? t("desk turn {n}, last decision {ago}||turn: one round of the crew's work", { n: desk.turn, ago: ago(desk.lastTs, t) }) : t("desk turn {n}||turn: one round of the crew's work", { n: desk.turn })}</span>}
              <span>· {t(NET.testMoney ? "test money, devnet" : "real USDC, mainnet")}</span>
            </span>
          </div>

          <div className="mt-5 grid grid-cols-2 gap-x-6 gap-y-5 sm:grid-cols-4">
            <Metric label={t("In your wallet")} value={<span className="text-paper">{usd(cash)}</span>} sub={t(NET.money)} big />
            <Metric label={t("Your positions now")} value={held.length ? <span className="text-paper">{usd(worth)}</span> : <span className="text-dim">—</span>}
              sub={held.length ? <Rich text={t.n(held.length, "{n} market · <b>{change}</b> vs put in", "{n} markets · <b>{change}</b> vs put in", { change: signed(worth - put) })} tags={{ b: (c) => <span className={worth - put >= 0 ? "text-go" : "text-paper"}>{c}</span> }} /> : t("none open yet||no positions")} />
            <Metric label={t("Autopilot")}
              value={<span className={apState === "on" ? "text-go" : apState === "paused" ? "text-hold" : "text-dim"}>{apState === "on" ? t("On||the autopilot is on") : apState === "paused" ? t("Paused||the autopilot is paused") : apState === "off" ? t("Off||the autopilot is off") : "—"}</span>}
              sub={apState === "on" || apState === "paused"
                ? <Rail spent={ap!.spent.day} cap={rules?.perDayUsdc ?? 0} />
                : apState === "off" ? <button onClick={onAutopilot} className="link">{t("Set it up")}</button> : t("not on this deployment")} />
            <Metric label={t("Practice||trading with pretend money")} value={pres && pres.priced > 0 ? <span className={pres.pnl > 0 ? "text-go" : "text-paper"}>{signed(pres.pnl)}</span> : <span className="text-dim">—</span>}
              sub={pr ? t.n(pres?.priced ?? 0, "{name} · {n} trade · pretend money", "{name} · {n} trades · pretend money", { name: t(pr.name) }) : <button onClick={onPractice} className="link">{t("Pick a strategy")}</button>} />
          </div>

          <div className="mt-5 flex flex-col gap-1 rounded-xl border border-line bg-ink/40 px-3.5 py-2.5 text-[13px] sm:flex-row sm:items-start sm:gap-3">
            <span className="mt-0.5 shrink-0 text-[11px] uppercase tracking-wider text-dim">{t("Latest for you")}</span>
            {latest ? (
              <p className="min-w-0 leading-relaxed text-mute">
                <Rich text={latest.text} tags={{ who: (c) => <span className={latest.tone}>{c}</span> }} />
                <span className="text-dim"> · {ago(latest.ts, t)}</span>
                {latest.tx && <> · <a className="link" href={NET.tx(latest.tx)} target="_blank" rel="noreferrer">{t("on Solana ↗||link to the transaction")}</a></>}
              </p>
            ) : <p className="text-mute">{t("No crew actions for you yet. Copy a decision or turn on the autopilot, and it shows up here.")}</p>}
          </div>
        </div>

        {/* The crew: the artwork on wide screens, the five portraits on small ones */}
        <div className="relative hidden min-h-[220px] lg:block" aria-hidden>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/brand/miokuri-crew-1200.webp" alt="" className="absolute inset-0 h-full w-full object-cover object-[62%_30%]" />
          <div className="absolute inset-0 bg-gradient-to-r from-[var(--ink-2)] via-[color-mix(in_srgb,var(--ink-2)_35%,transparent)] to-transparent" />
        </div>
        <div className="flex items-center gap-2 border-t border-line px-5 py-3 lg:hidden" aria-label={t("The crew")}>
          {SEATS.map((r) => (
            // eslint-disable-next-line @next/next/no-img-element
            <img key={r} src={`/brand/seats/${r}.webp`} alt={seatTitle(r as Seat, t)} width={36} height={36} className="h-9 w-9 rounded-full object-cover" style={{ boxShadow: `0 0 0 2px ${SEAT_COLOR[r]}66` }} />
          ))}
          <span className="ml-1 text-[12px] leading-snug text-dim">{t("Your crew · a receipt for every decision")}</span>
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
  const t = useT();
  const f = cap > 0 ? Math.min(1, spent / cap) : 0;
  return (
    <div>
      <div className="mt-0.5 h-1.5 w-full overflow-hidden rounded-full bg-ink-3" role="meter" aria-valuemin={0} aria-valuemax={cap} aria-valuenow={spent} aria-label={t("Spent in the last 24 hours")}>
        <div className="h-full rounded-full bg-go" style={{ width: `${f * 100}%` }} />
      </div>
      <p className="num mt-1">{t("{spent} of {cap} · last 24h", { spent: usd(spent), cap: usd(cap) })}</p>
    </div>
  );
}
