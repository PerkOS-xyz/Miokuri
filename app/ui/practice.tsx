"use client";

import { NET } from "@/lib/network";

import { useState } from "react";
import { memberMessage, type MemberPayload } from "@/lib/member";
import type { Me } from "../visitor";
import type { PageWallet } from "../wallet-root";
import { type Any, ago } from "./kit";

const signed = (x: number) => `${x > 0 ? "+" : x < 0 ? "−" : ""}$${Math.abs(x).toFixed(2)}`;
const short = (a: string) => `${a.slice(0, 4)}…${a.slice(-4)}`;
const nowMs = () => Date.now();

/**
 * Practice a strategy: pick one of the plain-language templates and an amount, sign once, and it runs on Miokuri's
 * real decisions with pretend money from now on. Nothing is bought. Results count costs and Miokuri's fee.
 */
export function Practice({ s, me, wallet, reloadMe }: { s: Any; me: Me; wallet: PageWallet; reloadMe: () => void }) {
  const p = s.practice;
  const mine = me.practice ?? null;
  const [pick, setPick] = useState<string>(mine?.template ?? "copy-miokuri");
  const [stake, setStake] = useState<number>(mine?.stakeUsdc ?? 5);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState("");
  const [choosing, setChoosing] = useState(false);
  const addr = wallet.publicKey?.toBase58() ?? "";
  if (!p || !addr) return null;

  const save = async (practice: { template: string; stakeUsdc: number } | null) => {
    setBusy(true); setNote("");
    try {
      const payload: MemberPayload = { favorites: me.member.favorites, strategy: me.member.strategy, practice };
      const ts = nowMs();
      const signature = await wallet.signMessage(memberMessage(addr, ts, payload));
      const r = await fetch("/api/me", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ wallet: addr, ts, payload, signature }) });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(j.error ?? `desk ${r.status}`);
      setChoosing(false); setNote(practice ? "Started. It counts Miokuri's decisions from now on." : "Stopped.");
      reloadMe();
    } catch (e) { setNote(`Not saved: ${(e as Error).message.slice(0, 140)}`); }
    setBusy(false);
  };
  const rank = mine ? p.ranked.findIndex((x: Any) => x.who === addr) : -1;

  return (
    <section className="mt-6 rounded-2xl border border-line p-5" aria-label="Practice a strategy">
      <div className="flex items-center justify-between gap-3">
        <h2 className="font-display text-[22px]">Practice a strategy</h2>
        <span className="rounded-full border border-line px-2.5 py-0.5 text-[11.5px] text-mute">pretend money</span>
      </div>

      {mine && !choosing ? (
        <>
          <p className="mt-2 text-[14px] text-paper">{mine.name} · ${mine.stakeUsdc} a trade</p>
          <p className="text-[12.5px] text-mute">{mine.rule} Started {ago(mine.since)}.</p>
          <div className="num mt-3 grid grid-cols-3 gap-3 text-center">
            <Box k="Trades" v={String(mine.result.trades)} />
            <Box k="Put in" v={`$${mine.result.invested.toFixed(2)}`} />
            <Box k="Result now" v={mine.result.priced ? signed(mine.result.pnl) : "—"} tone={mine.result.pnl > 0 ? "text-go" : mine.result.pnl < 0 ? "text-alert" : ""} />
          </div>
          <p className="mt-3 text-[12.5px] text-mute">
            {mine.result.trades === 0
              ? "Nothing yet: it only counts decisions Miokuri makes after you started, once they are 10 minutes old."
              : rank >= 0 ? `You're #${rank + 1} in the practice ranking.` : `It enters the ranking at ${p.minTrades} trades with a price.`}
          </p>
          {rank < 0 && mine.result.trades > 0 && (
            // How close it is to being ranked: priced trades out of the minimum.
            <div className="mt-2" role="meter" aria-valuemin={0} aria-valuemax={p.minTrades} aria-valuenow={Math.min(mine.result.priced, p.minTrades)} aria-label="Priced trades towards the ranking">
              <div className="flex gap-1">
                {Array.from({ length: p.minTrades }, (_, i) => <span key={i} className={`h-1.5 flex-1 rounded-full ${i < mine.result.priced ? "bg-hold" : "bg-ink-3"}`} />)}
              </div>
              <p className="num mt-1 text-[11.5px] text-dim">{Math.min(mine.result.priced, p.minTrades)} / {p.minTrades} priced trades</p>
            </div>
          )}
          {mine.result.recent.length > 0 && (
            <ul className="mt-3 space-y-1 border-t border-line pt-3 text-[12px] text-mute">
              {mine.result.recent.map((t: Any) => (
                <li key={t.receiptId} className="num flex justify-between gap-3">
                  <span className="truncate">{t.side.toUpperCase()} at {Math.round(t.then * 100)}¢ · now {t.now == null ? "no price" : `${Math.round(t.now * 100)}¢`}</span>
                  <span className="shrink-0 text-dim">{t.receiptId} · {ago(t.ts)}</span>
                </li>
              ))}
            </ul>
          )}
          <div className="mt-4 flex gap-2 text-[13px]">
            <button onClick={() => setChoosing(true)} disabled={busy} className="rounded-lg border border-line px-3 py-1.5 text-paper hover:border-paper/60">Switch strategy</button>
            <button onClick={() => save(null)} disabled={busy} className="rounded-lg border border-line px-3 py-1.5 text-mute hover:text-paper">{busy ? "Sign in your wallet…" : "Stop"}</button>
          </div>
        </>
      ) : (
        <>
          <p className="mt-2 text-[13.5px] leading-relaxed text-mute">Pick a strategy and run it on Miokuri&apos;s real decisions with pretend money, from now on. Nothing is bought. Results count costs and Miokuri&apos;s fee, and the best ones show up in the public ranking.</p>
          <ul className="mt-3 space-y-2">
            {p.templates.map((t: Any) => (
              <li key={t.id}>
                <button onClick={() => setPick(t.id)} aria-pressed={pick === t.id}
                  className={`w-full rounded-xl border px-3 py-2.5 text-left ${pick === t.id ? "border-paper/70 bg-ink-2" : "border-line hover:border-paper/40"}`}>
                  <span className="block text-[13.5px] text-paper">{t.name}</span>
                  <span className="mt-0.5 block text-[12px] leading-snug text-mute">{t.rule}</span>
                </button>
              </li>
            ))}
          </ul>
          <div className="mt-3 flex items-center gap-2 text-[12.5px] text-mute">
            <span>Pretend amount a trade</span>
            {p.stakes.map((v: number) => (
              <button key={v} onClick={() => setStake(v)} aria-pressed={stake === v}
                className={`num rounded-lg border px-3 py-1 ${stake === v ? "border-paper text-paper" : "border-line hover:text-paper"}`}>${v}</button>
            ))}
          </div>
          <div className="mt-4 flex gap-2">
            <button onClick={() => save({ template: pick, stakeUsdc: stake })} disabled={busy} className="flex-1 rounded-xl bg-paper py-2.5 text-[14px] font-medium text-ink disabled:opacity-60">{busy ? "Sign in your wallet…" : mine ? "Switch and start over" : "Start practicing"}</button>
            {mine && <button onClick={() => setChoosing(false)} className="rounded-xl border border-line px-4 text-[13px] text-mute hover:text-paper">Cancel</button>}
          </div>
          <p className="mt-2 text-[12px] text-dim">One signature saves it. It can&apos;t move money. Switching starts the count again.</p>
        </>
      )}
      {note && <p className="mt-3 text-[12.5px] text-mute">{note}</p>}
    </section>
  );
}

function Box({ k, v, tone = "" }: { k: string; v: string; tone?: string }) {
  return <div className="rounded-lg bg-ink-2 px-2 py-2"><div className={`text-[14px] text-paper ${tone}`}>{v}</div><div className="mt-0.5 font-sans text-[11px] text-dim">{k}</div></div>;
}

/** The public practice ranking: templates and visitors, by return after costs, forward only. */
export function PracticeBoard({ s }: { s: Any }) {
  const p = s.practice;
  const [all, setAll] = useState(false);
  if (!p) return null;
  const rows: Any[] = all ? p.ranked : p.ranked.slice(0, 6);
  const label = (r: Any) => (r.kind === "template" ? `${r.name} (template)` : r.kind === "strategy" ? r.name : `${short(r.who)} · ${r.name}`);
  return (
    <section className="mt-14" aria-label="Practice ranking" id="practice-ranking">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 className="font-display text-[28px]">Practice ranking</h2>
        <span className="text-[12.5px] text-dim">strategies run on Miokuri&apos;s real decisions with pretend money · forward only</span>
      </div>
      <p className="mt-3 max-w-2xl text-[14px] leading-relaxed text-mute">Each strategy counts only the decisions made after it started, at the price Miokuri was quoted plus costs and its fee, valued at what selling back into the pool would pay now, fees included (not at Polymarket&apos;s price, which would count the buying discount as a win). It needs {p.minTrades} trades with a price to be ranked.</p>
      {rows.length > 0 ? (
        <div className="mt-5 overflow-x-auto rounded-2xl border border-line">
          <table className="w-full min-w-[560px] text-left text-[13px]">
            <thead><tr className="border-b border-line text-[11.5px] text-dim"><th className="px-4 py-2.5 font-normal">#</th><th className="px-4 py-2.5 font-normal">Strategy</th><th className="px-4 py-2.5 font-normal">Trades</th><th className="px-4 py-2.5 font-normal">Put in</th><th className="px-4 py-2.5 font-normal">Return after costs</th><th className="px-4 py-2.5 font-normal">Since</th></tr></thead>
            <tbody className="num divide-y divide-line">
              {rows.map((r: Any, i: number) => (
                <tr key={r.who}>
                  <td className="px-4 py-2.5 text-dim">{i + 1}</td>
                  <td className="px-4 py-2.5 font-sans text-paper">{label(r)}</td>
                  <td className="px-4 py-2.5 text-mute">{r.result.priced}</td>
                  <td className="px-4 py-2.5 text-mute">${r.result.invested.toFixed(2)}</td>
                  <td className={`px-4 py-2.5 ${r.result.returnPct > 0 ? "text-go" : r.result.returnPct < 0 ? "text-alert" : "text-mute"}`}>{r.result.returnPct > 0 ? "+" : ""}{r.result.returnPct}% <span className="text-dim">({signed(r.result.pnl)})</span></td>
                  <td className="px-4 py-2.5 text-dim">{ago(r.since)}</td>
                </tr>
              ))}
            </tbody>
          </table>
          {p.ranked.length > 6 && <button onClick={() => setAll(!all)} className="w-full border-t border-line py-2.5 text-[12.5px] text-mute hover:text-paper">{all ? "Show fewer" : `Show all ${p.ranked.length}`}</button>}
        </div>
      ) : (
        <p className="mt-5 rounded-2xl border border-line px-5 py-4 text-[13.5px] text-mute">No strategy has {p.minTrades} priced trades yet. The ranking fills in as Miokuri keeps deciding.</p>
      )}
      {p.early.length > 0 && <p className="mt-3 text-[12.5px] text-dim">Too early to rank: {p.early.map((r: Any) => `${r.kind === "member" ? short(r.who) : r.name} (${r.result.trades})`).join(", ")}.</p>}
      <p className="mt-2 text-[12px] text-dim">Pretend money on Miokuri&apos;s real {NET.label} decisions. Markets haven&apos;t resolved, so returns move with the price. Past results don&apos;t predict future ones. {p.members} visitor{p.members === 1 ? "" : "s"} practicing.</p>
    </section>
  );
}
