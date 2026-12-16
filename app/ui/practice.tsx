"use client";

import { NET } from "@/lib/network";

import { useState } from "react";
import { memberMessage, type MemberPayload } from "@/lib/member";
import { sideWord } from "@/lib/explain";
import { errText, type Me } from "../visitor";
import type { PageWallet } from "../wallet-root";
import { useT } from "./i18n";
import { type Any, ago } from "./kit";

const signed = (x: number) => `${x > 0 ? "+" : x < 0 ? "−" : ""}$${Math.abs(x).toFixed(2)}`;
const short = (a: string) => `${a.slice(0, 4)}…${a.slice(-4)}`;
const nowMs = () => Date.now();

/**
 * Practice a strategy: pick one of the plain-language templates and an amount, sign once, and it runs on Miokuri's
 * real decisions with pretend money from now on. Nothing is bought. Results count costs and Miokuri's fee.
 */
export function Practice({ s, me, wallet, reloadMe }: { s: Any; me: Me; wallet: PageWallet; reloadMe: () => void }) {
  const t = useT();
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
      if (!r.ok) throw new Error(j.error ?? t("desk {status}||error: the desk answered with this code", { status: r.status }));
      setChoosing(false); setNote(t(practice ? "Started. It counts Miokuri's decisions from now on." : "Stopped."));
      reloadMe();
    } catch (e) { setNote(t("Not saved: {why}", { why: errText((e as Error).message, t, 140) })); }
    setBusy(false);
  };
  const rank = mine ? p.ranked.findIndex((x: Any) => x.who === addr) : -1;

  return (
    <section className="mt-6 rounded-2xl border border-line p-5" aria-label={t("Practice a strategy")}>
      <div className="flex items-center justify-between gap-3">
        <h2 className="font-display text-[22px]">{t("Practice a strategy")}</h2>
        <span className="rounded-full border border-line px-2.5 py-0.5 text-[11.5px] text-mute">{t("pretend money")}</span>
      </div>

      {mine && !choosing ? (
        <>
          <p className="mt-2 text-[14px] text-paper">{t("{name} · {amount} a trade", { name: t(mine.name), amount: `$${mine.stakeUsdc}` })}</p>
          <p className="text-[12.5px] text-mute">{t(mine.rule)} {t("Started {ago}.", { ago: ago(mine.since, t) })}</p>
          <div className="num mt-3 grid grid-cols-3 gap-3 text-center">
            <Box k={t("Trades||how many")} v={String(mine.result.trades)} />
            <Box k={t("Put in||money put in")} v={`$${mine.result.invested.toFixed(2)}`} />
            <Box k={t("Result now")} v={mine.result.priced ? signed(mine.result.pnl) : "—"} tone={mine.result.pnl > 0 ? "text-go" : mine.result.pnl < 0 ? "text-alert" : ""} />
          </div>
          <p className="mt-3 text-[12.5px] text-mute">
            {mine.result.trades === 0
              ? t("Nothing yet: it only counts decisions Miokuri makes after you started, once they are 10 minutes old.")
              : rank >= 0 ? t("You're #{n} in the practice ranking.", { n: rank + 1 }) : t("It enters the ranking at {n} trades with a price.", { n: p.minTrades })}
          </p>
          {rank < 0 && mine.result.trades > 0 && (
            // How close it is to being ranked: priced trades out of the minimum.
            <div className="mt-2" role="meter" aria-valuemin={0} aria-valuemax={p.minTrades} aria-valuenow={Math.min(mine.result.priced, p.minTrades)} aria-label={t("Priced trades towards the ranking")}>
              <div className="flex gap-1">
                {Array.from({ length: p.minTrades }, (_, i) => <span key={i} className={`h-1.5 flex-1 rounded-full ${i < mine.result.priced ? "bg-hold" : "bg-ink-3"}`} />)}
              </div>
              <p className="num mt-1 text-[11.5px] text-dim">{t("{n} / {total} priced trades", { n: Math.min(mine.result.priced, p.minTrades), total: p.minTrades })}</p>
            </div>
          )}
          {mine.result.recent.length > 0 && (
            <ul className="mt-3 space-y-1 border-t border-line pt-3 text-[12px] text-mute">
              {mine.result.recent.map((x: Any) => (
                <li key={x.receiptId} className="num flex justify-between gap-3">
                  <span className="truncate">{x.now == null
                    ? t("{side} at {price} · now no price", { side: sideWord(x.side, t), price: `${Math.round(x.then * 100)}¢` })
                    : t("{side} at {price} · now {now}", { side: sideWord(x.side, t), price: `${Math.round(x.then * 100)}¢`, now: `${Math.round(x.now * 100)}¢` })}</span>
                  <span className="shrink-0 text-dim">{x.receiptId} · {ago(x.ts, t)}</span>
                </li>
              ))}
            </ul>
          )}
          <div className="mt-4 flex gap-2 text-[13px]">
            <button onClick={() => setChoosing(true)} disabled={busy} className="rounded-lg border border-line px-3 py-1.5 text-paper hover:border-paper/60">{t("Switch strategy")}</button>
            <button onClick={() => save(null)} disabled={busy} className="rounded-lg border border-line px-3 py-1.5 text-mute hover:text-paper">{busy ? t("Sign in your wallet…||sign the message") : t("Stop||verb: stop practicing")}</button>
          </div>
        </>
      ) : (
        <>
          <p className="mt-2 text-[13.5px] leading-relaxed text-mute">{t("Pick a strategy and run it on Miokuri's real decisions with pretend money, from now on. Nothing is bought. Results count costs and Miokuri's fee, and the best ones show up in the public ranking.")}</p>
          <ul className="mt-3 space-y-2">
            {p.templates.map((x: Any) => (
              <li key={x.id}>
                <button onClick={() => setPick(x.id)} aria-pressed={pick === x.id}
                  className={`w-full rounded-xl border px-3 py-2.5 text-left ${pick === x.id ? "border-paper/70 bg-ink-2" : "border-line hover:border-paper/40"}`}>
                  <span className="block text-[13.5px] text-paper">{t(x.name)}</span>
                  <span className="mt-0.5 block text-[12px] leading-snug text-mute">{t(x.rule)}</span>
                </button>
              </li>
            ))}
          </ul>
          <div className="mt-3 flex items-center gap-2 text-[12.5px] text-mute">
            <span>{t("Pretend amount a trade")}</span>
            {p.stakes.map((v: number) => (
              <button key={v} onClick={() => setStake(v)} aria-pressed={stake === v}
                className={`num rounded-lg border px-3 py-1 ${stake === v ? "border-paper text-paper" : "border-line hover:text-paper"}`}>${v}</button>
            ))}
          </div>
          <div className="mt-4 flex gap-2">
            <button onClick={() => save({ template: pick, stakeUsdc: stake })} disabled={busy} className="flex-1 rounded-xl bg-paper py-2.5 text-[14px] font-medium text-ink disabled:opacity-60">{busy ? t("Sign in your wallet…||sign the message") : t(mine ? "Switch and start over" : "Start practicing")}</button>
            {mine && <button onClick={() => setChoosing(false)} className="rounded-xl border border-line px-4 text-[13px] text-mute hover:text-paper">{t("Cancel")}</button>}
          </div>
          <p className="mt-2 text-[12px] text-dim">{t("One signature saves it. It can't move money. Switching starts the count again.")}</p>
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
  const t = useT();
  const p = s.practice;
  const [all, setAll] = useState(false);
  if (!p) return null;
  const rows: Any[] = all ? p.ranked : p.ranked.slice(0, 6);
  const label = (r: Any) => (r.kind === "template" ? t("{name} (template)", { name: t(r.name) }) : r.kind === "strategy" ? r.name : `${short(r.who)} · ${t(r.name)}`);
  return (
    <section className="mt-14" aria-label={t("Practice ranking")} id="practice-ranking">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 className="font-display text-[28px]">{t("Practice ranking")}</h2>
        <span className="text-[12.5px] text-dim">{t("strategies run on Miokuri's real decisions with pretend money · forward only")}</span>
      </div>
      <p className="mt-3 max-w-2xl text-[14px] leading-relaxed text-mute">{t("Each strategy counts only the decisions made after it started, at the price Miokuri was quoted plus costs and its fee, valued at what selling back into the pool would pay now, fees included (not at Polymarket's price, which would count the buying discount as a win). It needs {n} trades with a price to be ranked.", { n: p.minTrades })}</p>
      {rows.length > 0 ? (
        <div className="mt-5 overflow-x-auto rounded-2xl border border-line">
          <table className="w-full min-w-[560px] text-left text-[13px]">
            <thead><tr className="border-b border-line text-[11.5px] text-dim"><th className="px-4 py-2.5 font-normal">#</th><th className="px-4 py-2.5 font-normal">{t("Strategy")}</th><th className="px-4 py-2.5 font-normal">{t("Trades||how many")}</th><th className="px-4 py-2.5 font-normal">{t("Put in||money put in")}</th><th className="px-4 py-2.5 font-normal">{t("Return after costs")}</th><th className="px-4 py-2.5 font-normal">{t("Since||column: when it started")}</th></tr></thead>
            <tbody className="num divide-y divide-line">
              {rows.map((r: Any, i: number) => (
                <tr key={r.who}>
                  <td className="px-4 py-2.5 text-dim">{i + 1}</td>
                  <td className="px-4 py-2.5 font-sans text-paper">{label(r)}</td>
                  <td className="px-4 py-2.5 text-mute">{r.result.priced}</td>
                  <td className="px-4 py-2.5 text-mute">${r.result.invested.toFixed(2)}</td>
                  <td className={`px-4 py-2.5 ${r.result.returnPct > 0 ? "text-go" : r.result.returnPct < 0 ? "text-alert" : "text-mute"}`}>{r.result.returnPct > 0 ? "+" : ""}{r.result.returnPct}% <span className="text-dim">({signed(r.result.pnl)})</span></td>
                  <td className="px-4 py-2.5 text-dim">{ago(r.since, t)}</td>
                </tr>
              ))}
            </tbody>
          </table>
          {p.ranked.length > 6 && <button onClick={() => setAll(!all)} className="w-full border-t border-line py-2.5 text-[12.5px] text-mute hover:text-paper">{all ? t("Show fewer") : t("Show all {n}", { n: p.ranked.length })}</button>}
        </div>
      ) : (
        <p className="mt-5 rounded-2xl border border-line px-5 py-4 text-[13.5px] text-mute">{t("No strategy has {n} priced trades yet. The ranking fills in as Miokuri keeps deciding.", { n: p.minTrades })}</p>
      )}
      {p.early.length > 0 && <p className="mt-3 text-[12.5px] text-dim">{t("Too early to rank: {list}.", { list: p.early.map((r: Any) => `${r.kind === "member" ? short(r.who) : r.kind === "template" ? t(r.name) : r.name} (${r.result.trades})`).join(", ") })}</p>}
      <p className="mt-2 text-[12px] text-dim">{t("Pretend money on Miokuri's real {net} decisions. Markets haven't resolved, so returns move with the price. Past results don't predict future ones.", { net: NET.label })} {t.n(p.members, "{n} visitor practicing.", "{n} visitors practicing.")}</p>
    </section>
  );
}
