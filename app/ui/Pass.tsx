"use client";

import { NET } from "@/lib/network";

import { useEffect, useState } from "react";
import { CREW, seatTitle } from "@/lib/crew";
import { sideWord } from "@/lib/explain";
import { msg } from "@/lib/i18n";
import { useT } from "./i18n";
import { type Any, OUTCOME, SEATS, Scramble, ago, kindOf, pct } from "./kit";
import { ptsText } from "./live";
import { Rich } from "./rich";

/** What the Strategist's version says about this signal's source, by the source's mode. */
const SOURCE_RULE: Record<string, string> = {
  execute: msg("Strategy v{n}: this source may be copied with funds."),
  paper: msg("Strategy v{n}: this source is copied on paper only."),
  ignore: msg("Strategy v{n}: this source is not followed."),
  other: msg("Strategy v{n}: the bar is set."),
};
const ORDER: Record<string, string> = {
  execute: msg("Buys <x>{amount}</x> {unit} of {side}, {bps} bps of slippage allowed."),
  paper: msg("Simulates <x>{amount}</x> {unit} of {side}, {bps} bps of slippage allowed."),
  pass: msg("Holds <x>{amount}</x> {unit} of {side}, {bps} bps of slippage allowed."),
};

/**
 * The pass: one signal crossing the desk, seat by seat.
 * It replays a recorded receipt with the data that was actually decided. It never invents a step:
 * when Risk says no, the Trader seat is skipped and the Auditor still stamps a receipt.
 */
export function Pass({ fleet, receipt, live, working, seal, sources, onDone }: {
  fleet: Any[]; receipt: Any | null; live: boolean; working: boolean; seal: string; sources: Any[]; onDone: () => void;
}) {
  const t = useT();
  const go = receipt ? receipt.risk.verdict === "GO" && !!receipt.order : false;
  const path = go ? [0, 1, 2, 3, 4] : [0, 1, 2, 4];
  const [idx, setIdx] = useState(0);
  const [gate, setGate] = useState(0);
  const [done, setDone] = useState(false);
  const id = receipt?.id ?? "";
  const gates: Any[] = receipt?.risk.gates ?? [];
  const seat = path[Math.min(idx, path.length - 1)];

  useEffect(() => {
    if (!receipt || done) return;
    const reduce = typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (reduce) { const timer = setTimeout(() => { setIdx(path.length - 1); setGate(gates.length); setDone(true); onDone(); }, 0); return () => clearTimeout(timer); }
    let wait = 1500;
    if (seat === 2 && gate < gates.length) { const timer = setTimeout(() => setGate((g) => g + 1), 330); return () => clearTimeout(timer); }
    if (seat === 2) wait = 1500; else if (seat === 3) wait = 1900; else if (seat === 4) wait = 2600;
    const timer = setTimeout(() => {
      if (idx >= path.length - 1) { setDone(true); onDone(); } else setIdx((i) => i + 1);
    }, wait);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id, idx, gate, done]);

  const o = receipt ? OUTCOME[receipt.outcome] ?? OUTCOME.FAILED : null;
  const src = receipt ? sources.find((x) => x.id === receipt.signal.sourceId) : null;
  const reached = (s: number) => receipt != null && path.indexOf(s) !== -1 && path.indexOf(s) <= idx;
  const skipped = (s: number) => receipt != null && path.indexOf(s) === -1 && idx >= path.indexOf(4);
  const blocked = receipt != null && !go && seat >= 2 && gate >= gates.length;

  return (
    <div>
      {/* Rail */}
      <div className={`pass-rail relative mx-1 mt-1 h-[74px] ${working && !receipt ? "is-working" : ""}`}>
        <div className="absolute left-[10%] right-[10%] top-[22px] h-px bg-line" />
        <div className="pass-sweep absolute left-[10%] right-[10%] top-[21px] h-[3px]" />
        {receipt && (
          <div className="rail-fill absolute left-[10%] top-[21px] h-[3px] rounded transition-[width] duration-700 ease-out" style={{ width: `${(seat / 4) * 80}%` }} />
        )}
        {SEATS.map((st, i) => {
          const active = receipt != null && !done && seat === i;
          const was = reached(i) && !active;
          const skip = skipped(i);
          const stop = i === 2 && blocked;
          return (
            <div key={st.role} className="absolute top-0 flex w-[20%] flex-col items-center" style={{ left: `${i * 20}%` }}>
              <span title={`0${i + 1} · ${seatTitle(st.role, t)}`} className={`relative grid h-11 w-11 place-items-center rounded-full border text-[11px] transition-all duration-500 num
                ${active ? "scale-110 border-go bg-paper text-ink shadow-[0_0_0_6px_rgba(20,241,149,0.12)]" : stop ? "border-wash bg-ink-2 text-wash" : was ? "border-accent bg-ink-2 text-paper" : skip ? "border-dashed border-line bg-ink text-dim" : "border-line bg-ink-2 text-dim"}`}>
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={`/brand/seats/${st.role}.webp`} alt="" aria-hidden width={44} height={44}
                  className={`absolute inset-[2px] h-[calc(100%-4px)] w-[calc(100%-4px)] rounded-full object-cover transition-[filter,opacity] duration-500 ${active || was ? "" : skip ? "opacity-30 grayscale" : stop ? "opacity-60 grayscale" : "opacity-70 grayscale-[60%]"}`} />
                {active && <span className="pass-ping absolute inset-0 rounded-full border border-go" />}
                <span className="absolute -bottom-1 -right-1 rounded-full border border-line bg-ink px-1 text-[9px] leading-[14px] text-mute">0{i + 1}</span>
              </span>
              <span className={`mt-1.5 text-center text-[11px] leading-tight tracking-wide ${active ? "text-paper" : skip ? "text-dim line-through" : "text-mute"}`}>{CREW[st.role].name}<span className="block text-[9.5px] text-dim">{t(CREW[st.role].seat)}</span></span>
            </div>
          );
        })}
      </div>

      {/* What the active seat is doing, in the receipt's own words */}
      <div className="mt-3 min-h-[168px] rounded-xl border border-line bg-ink/60 px-4 py-3.5">
        {!receipt && (
          <div className="flex h-[140px] flex-col justify-center text-[13px] text-mute">
            {working ? <p className="flex items-center gap-2 text-paper"><span className="live-dot h-1.5 w-1.5 rounded-full bg-go" />{t("The desk is reading its sources. Receipts land here as each decision closes.")}</p>
              : <p>{t("Quiet. The next turn sends each fresh signal across the five seats, and it plays here.")}</p>}
          </div>
        )}
        {receipt && o && (
          <div key={id + ":" + seat} className="rise">
            <div className="flex items-center gap-2 text-[10.5px] uppercase tracking-[0.14em] text-dim">
              <span className={live ? "text-go" : ""}>{live ? t("Live||this decision is happening now") : t("Replay||a recorded decision played again")}</span><span>·</span><span className="num normal-case tracking-normal">{receipt.id}</span><span>·</span><span className="normal-case tracking-normal">{t(kindOf(receipt.signal.sourceType))}</span>
              <span className="ml-auto normal-case tracking-normal">{ago(receipt.ts, t)}</span>
            </div>
            {seat === 0 && (
              <div className="mt-2.5">
                <p className="font-display text-[17px] leading-snug">{receipt.signal.claim}</p>
                <p className="mt-2 text-xs text-mute">{t(receipt.signal.promo ? "Read by {who}. Evidence {n}/5 · flagged as promotion." : "Read by {who}. Evidence {n}/5.", { who: receipt.signal.parsedBy, n: receipt.signal.evidence })} <Rich text={t("Says {side} is worth <x>{price}</x>.", { side: sideWord("yes", t), price: pct(receipt.signal.pSource) })} tags={{ x: (c) => <span className="num text-paper">{c}</span> }} /></p>
                {receipt.signal.judged && (
                  <p className="num mt-1.5 text-xs text-mute">
                    <Rich text={t("Typed judgment ({by}): <x>{side} {chance}</x> · on topic {topic} · promotional {promo}", {
                      by: receipt.signal.judged.by, chance: pct(receipt.signal.judged.pSide), topic: pct(receipt.signal.judged.pOnTopic), promo: pct(receipt.signal.judged.pPromo),
                      side: receipt.signal.judged.side === "yes" || receipt.signal.judged.side === "no" ? sideWord(receipt.signal.judged.side, t) : t("UNCLEAR||the post doesn't say which side of the market"),
                    })} tags={{ x: (c) => <span className="text-paper">{c}</span> }} />
                  </p>
                )}
              </div>
            )}
            {seat === 1 && (
              <div className="mt-2.5">
                <p className="font-display text-[17px] leading-snug">{t(SOURCE_RULE[src?.mode && src.mode in SOURCE_RULE ? src.mode : "other"], { n: receipt.strategyVersion })}</p>
                <p className="mt-2 text-xs text-mute">{src?.why || t("The Strategist sets who is followed and how hard. It cannot spend.")}</p>
              </div>
            )}
            {seat === 2 && (
              <div className="mt-2.5">
                <div className="flex flex-wrap gap-1.5">
                  {gates.map((g, i) => (
                    <span key={g.id} className={`rounded-md border px-2 py-1 text-[10.5px] transition-all duration-300 ${i < gate ? (g.pass ? "border-go/50 text-go" : "border-wash/60 bg-wash/10 text-wash") : "border-line text-dim opacity-50"}`}>
                      {i < gate ? (g.pass ? "✓ " : "✕ ") : ""}{t(g.label)}
                    </span>
                  ))}
                </div>
                <div className="num mt-3 flex h-6 overflow-hidden rounded-md border border-line text-[10.5px]">
                  <span className="grid min-w-[84px] place-items-center whitespace-nowrap bg-paper/85 px-2 text-ink" style={{ flexGrow: Math.max(receipt.risk.costs.gapGross, 0.004) * 1000, flexBasis: 0 }}>{t("gap {points}", { points: ptsText((receipt.risk.costs.gapGross * 100).toFixed(1), t) })}</span>
                  <span className="cost-hatch grid min-w-[84px] place-items-center whitespace-nowrap px-2 text-paper" style={{ flexGrow: Math.max(receipt.risk.costs.totalCost, 0.004) * 1000, flexBasis: 0 }}>{t("cost {points}", { points: ptsText((receipt.risk.costs.totalCost * 100).toFixed(1), t) })}</span>
                </div>
                <p className={`mt-2.5 text-[13px] leading-snug transition-opacity duration-500 ${gate >= gates.length ? "opacity-100" : "opacity-0"}`}>{receipt.risk.reason}</p>
              </div>
            )}
            {seat === 3 && receipt.order && (
              <div className="mt-2.5">
                <p className="font-display text-[17px] leading-snug"><Rich text={t(ORDER[receipt.order.action in ORDER ? receipt.order.action : "pass"], { amount: receipt.order.amountUsdc, unit: NET.unit, side: sideWord(receipt.signal.side, t), bps: receipt.order.slippageBps })} tags={{ x: (c) => <span className="num">{c}</span> }} /></p>
                {receipt.execution && !receipt.execution.error
                  ? <p className="num mt-2 text-xs text-mute"><Rich text={t(receipt.execution.mode === "paper"
                      ? "simulated fill {shares} @ {price}c · market <x>{before} → {after}</x>||fill: the shares bought and their price"
                      : "fill {shares} @ {price}c · market <x>{before} → {after}</x>||fill: the shares bought and their price", { shares: receipt.execution.sharesOut.toFixed(2), price: (receipt.execution.avgPrice * 100).toFixed(1), before: pct(receipt.execution.pBefore), after: pct(receipt.execution.pAfter) })} tags={{ x: (c) => <span className="text-paper">{c}</span> }} /></p>
                  : <p className="mt-2 text-xs text-mute">{receipt.execution?.error ? t(receipt.execution.error) : receipt.order.rationale}</p>}
                {receipt.order.clamped?.length > 0 && <p className="mt-1 text-xs text-alert">{t("Clamped by the rails: {list}", { list: receipt.order.clamped.join("; ") })}</p>}
              </div>
            )}
            {seat === 4 && (
              <div className="mt-2.5 flex items-start gap-4">
                <div className="min-w-0 flex-1">
                  <p className="text-[13px] leading-snug text-paper/90">{receipt.headline}</p>
                  <p className="mt-2 break-all text-[10.5px] leading-relaxed"><span className="text-dim">{t("root||the receipt's hash")} </span><Scramble key={id} text={receipt.root} active={!done} /></p>
                  <p className="mt-1.5 text-[11px] text-mute">
                    {receipt.anchorUrl ? <a className="link" href={receipt.anchorUrl} target="_blank" rel="noreferrer">{t("Anchored on {net}", { net: NET.label })}</a> : t("Not anchored")} · <a className="link" href={`/api/receipt/${receipt.id}`} target="_blank" rel="noreferrer">{t("verify the hash")}</a>
                  </p>
                </div>
                {/* The seal only comes down on a receipt that is really anchored. */}
                <div className={`stamp shrink-0 ${o.tone === "wash" ? "stamp-seal" : ""} ${o.text} ${receipt.anchorUrl ? "" : "border-dashed opacity-50"}`} title={receipt.anchorUrl ? t("Anchored on-chain") : t("Not anchored")}>
                  {o.tone === "wash" ? <><span className="font-display text-[26px] leading-none">{seal}</span><span className="mt-1 text-[8.5px] uppercase tracking-[0.2em]">{t("let go||stamp on a receipt: the desk did not copy")}</span></> : <span className="text-[10px] font-medium uppercase tracking-[0.18em]">{t(o.name)}</span>}
                </div>
              </div>
            )}
          </div>
        )}
      </div>

      {/* The five seats */}
      <div className="mt-3 divide-y divide-line rounded-xl border border-line">
        {fleet.map((f: Any, i: number) => {
          const active = receipt != null && !done && seat === i;
          return (
            <div key={f.role} className={`flex items-center gap-3 px-3 py-2 transition-colors duration-500 ${active ? "bg-ink-3" : ""}`}>
              <span className={`num w-5 shrink-0 text-[10px] ${active ? "text-paper" : "text-dim"}`}>0{i + 1}</span>
              <span className="w-[112px] shrink-0 font-display text-[14px]">{seatTitle(SEATS[i].role, t)}</span>
              <span className="min-w-0 flex-1 truncate text-[11px] text-mute" title={f.lastAction}>{f.lastAction}</span>
              <span className="num hidden w-[96px] shrink-0 truncate text-right text-[10px] text-dim xl:block" title={f.model}>{f.live ? String(f.model).split("/").pop() : t("rule-based||runs on fixed rules, not a model")}</span>
              <span className={`w-[62px] shrink-0 whitespace-nowrap text-right text-[9px] uppercase tracking-[0.1em] ${f.spendsFunds ? "text-go" : "text-dim"}`}>{f.spendsFunds ? t("spends||this seat can spend money") : t("no wallet||this seat cannot spend")}</span>
            </div>
          );
        })}
      </div>
    </div>
  );
}
