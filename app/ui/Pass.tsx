"use client";

import { NET } from "@/lib/network";

import { useEffect, useState } from "react";
import { type Any, OUTCOME, SEATS, Scramble, ago, kindOf, pct, pts } from "./kit";

/**
 * The pass: one signal crossing the desk, seat by seat.
 * It replays a recorded receipt with the data that was actually decided. It never invents a step:
 * when Risk says no, the Trader seat is skipped and the Auditor still stamps a receipt.
 */
export function Pass({ fleet, receipt, live, working, seal, sources, onDone }: {
  fleet: Any[]; receipt: Any | null; live: boolean; working: boolean; seal: string; sources: Any[]; onDone: () => void;
}) {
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
    if (reduce) { const t = setTimeout(() => { setIdx(path.length - 1); setGate(gates.length); setDone(true); onDone(); }, 0); return () => clearTimeout(t); }
    let wait = 1500;
    if (seat === 2 && gate < gates.length) { const t = setTimeout(() => setGate((g) => g + 1), 330); return () => clearTimeout(t); }
    if (seat === 2) wait = 1500; else if (seat === 3) wait = 1900; else if (seat === 4) wait = 2600;
    const t = setTimeout(() => {
      if (idx >= path.length - 1) { setDone(true); onDone(); } else setIdx((i) => i + 1);
    }, wait);
    return () => clearTimeout(t);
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
              <span title={`0${i + 1} · ${st.title}`} className={`relative grid h-11 w-11 place-items-center rounded-full border text-[11px] transition-all duration-500 num
                ${active ? "scale-110 border-go bg-paper text-ink shadow-[0_0_0_6px_rgba(20,241,149,0.12)]" : stop ? "border-wash bg-ink-2 text-wash" : was ? "border-accent bg-ink-2 text-paper" : skip ? "border-dashed border-line bg-ink text-dim" : "border-line bg-ink-2 text-dim"}`}>
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={`/brand/seats/${st.role}.webp`} alt="" aria-hidden width={44} height={44}
                  className={`absolute inset-[2px] h-[calc(100%-4px)] w-[calc(100%-4px)] rounded-full object-cover transition-[filter,opacity] duration-500 ${active || was ? "" : skip ? "opacity-30 grayscale" : stop ? "opacity-60 grayscale" : "opacity-70 grayscale-[60%]"}`} />
                {active && <span className="pass-ping absolute inset-0 rounded-full border border-go" />}
                <span className="absolute -bottom-1 -right-1 rounded-full border border-line bg-ink px-1 text-[9px] leading-[14px] text-mute">0{i + 1}</span>
              </span>
              <span className={`mt-1.5 text-center text-[11px] leading-tight tracking-wide ${active ? "text-paper" : skip ? "text-dim line-through" : "text-mute"}`}>{st.title.split(" · ")[0]}<span className="block text-[9.5px] text-dim">{st.title.split(" · ")[1]}</span></span>
            </div>
          );
        })}
      </div>

      {/* What the active seat is doing, in the receipt's own words */}
      <div className="mt-3 min-h-[168px] rounded-xl border border-line bg-ink/60 px-4 py-3.5">
        {!receipt && (
          <div className="flex h-[140px] flex-col justify-center text-[13px] text-mute">
            {working ? <p className="flex items-center gap-2 text-paper"><span className="live-dot h-1.5 w-1.5 rounded-full bg-go" />The desk is reading its sources. Receipts land here as each decision closes.</p>
              : <p>Quiet. The next turn sends each fresh signal across the five seats, and it plays here.</p>}
          </div>
        )}
        {receipt && o && (
          <div key={id + ":" + seat} className="rise">
            <div className="flex items-center gap-2 text-[10.5px] uppercase tracking-[0.14em] text-dim">
              <span className={live ? "text-go" : ""}>{live ? "Live" : "Replay"}</span><span>·</span><span className="num normal-case tracking-normal">{receipt.id}</span><span>·</span><span className="normal-case tracking-normal">{kindOf(receipt.signal.sourceType)}</span>
              <span className="ml-auto normal-case tracking-normal">{ago(receipt.ts)}</span>
            </div>
            {seat === 0 && (
              <div className="mt-2.5">
                <p className="font-display text-[17px] leading-snug">{receipt.signal.claim}</p>
                <p className="mt-2 text-xs text-mute">Read by {receipt.signal.parsedBy}. Evidence {receipt.signal.evidence}/5{receipt.signal.promo ? " · flagged as promotion" : ""}. Says YES is worth <span className="num text-paper">{pct(receipt.signal.pSource)}</span>.</p>
                {receipt.signal.judged && (
                  <p className="num mt-1.5 text-xs text-mute">
                    Typed judgment ({receipt.signal.judged.by}): <span className="text-paper">{String(receipt.signal.judged.side).toUpperCase()} {pct(receipt.signal.judged.pSide)}</span>
                    {" · "}on topic {pct(receipt.signal.judged.pOnTopic)}{" · "}promotional {pct(receipt.signal.judged.pPromo)}
                  </p>
                )}
              </div>
            )}
            {seat === 1 && (
              <div className="mt-2.5">
                <p className="font-display text-[17px] leading-snug">Strategy v{receipt.strategyVersion}: {src?.mode === "execute" ? "this source may be copied with funds" : src?.mode === "paper" ? "this source is copied on paper only" : src?.mode === "ignore" ? "this source is not followed" : "the bar is set"}.</p>
                <p className="mt-2 text-xs text-mute">{src?.why || "The Strategist sets who is followed and how hard. It cannot spend."}</p>
              </div>
            )}
            {seat === 2 && (
              <div className="mt-2.5">
                <div className="flex flex-wrap gap-1.5">
                  {gates.map((g, i) => (
                    <span key={g.id} className={`rounded-md border px-2 py-1 text-[10.5px] transition-all duration-300 ${i < gate ? (g.pass ? "border-go/50 text-go" : "border-wash/60 bg-wash/10 text-wash") : "border-line text-dim opacity-50"}`}>
                      {i < gate ? (g.pass ? "✓ " : "✕ ") : ""}{g.label}
                    </span>
                  ))}
                </div>
                <div className="num mt-3 flex h-6 overflow-hidden rounded-md border border-line text-[10.5px]">
                  <span className="grid min-w-[84px] place-items-center whitespace-nowrap bg-paper/85 px-2 text-ink" style={{ flexGrow: Math.max(receipt.risk.costs.gapGross, 0.004) * 1000, flexBasis: 0 }}>gap {pts(receipt.risk.costs.gapGross)}</span>
                  <span className="cost-hatch grid min-w-[84px] place-items-center whitespace-nowrap px-2 text-paper" style={{ flexGrow: Math.max(receipt.risk.costs.totalCost, 0.004) * 1000, flexBasis: 0 }}>cost {pts(receipt.risk.costs.totalCost)}</span>
                </div>
                <p className={`mt-2.5 text-[13px] leading-snug transition-opacity duration-500 ${gate >= gates.length ? "opacity-100" : "opacity-0"}`}>{receipt.risk.reason}</p>
              </div>
            )}
            {seat === 3 && receipt.order && (
              <div className="mt-2.5">
                <p className="font-display text-[17px] leading-snug">{receipt.order.action === "execute" ? "Buys" : receipt.order.action === "paper" ? "Simulates" : "Holds"} <span className="num">{receipt.order.amountUsdc}</span> {NET.unit} of {String(receipt.signal.side).toUpperCase()}, {receipt.order.slippageBps} bps of slippage allowed.</p>
                {receipt.execution && !receipt.execution.error
                  ? <p className="num mt-2 text-xs text-mute">{receipt.execution.mode === "paper" ? "simulated fill" : "fill"} {receipt.execution.sharesOut.toFixed(2)} @ {(receipt.execution.avgPrice * 100).toFixed(1)}c · market <span className="text-paper">{pct(receipt.execution.pBefore)} → {pct(receipt.execution.pAfter)}</span></p>
                  : <p className="mt-2 text-xs text-mute">{receipt.execution?.error || receipt.order.rationale}</p>}
                {receipt.order.clamped?.length > 0 && <p className="mt-1 text-xs text-alert">Clamped by the rails: {receipt.order.clamped.join("; ")}</p>}
              </div>
            )}
            {seat === 4 && (
              <div className="mt-2.5 flex items-start gap-4">
                <div className="min-w-0 flex-1">
                  <p className="text-[13px] leading-snug text-paper/90">{receipt.headline}</p>
                  <p className="mt-2 break-all text-[10.5px] leading-relaxed"><span className="text-dim">root </span><Scramble key={id} text={receipt.root} active={!done} /></p>
                  <p className="mt-1.5 text-[11px] text-mute">
                    {receipt.anchorUrl ? <a className="link" href={receipt.anchorUrl} target="_blank" rel="noreferrer">Anchored on {NET.label}</a> : "Not anchored"} · <a className="link" href={`/api/receipt/${receipt.id}`} target="_blank" rel="noreferrer">verify the hash</a>
                  </p>
                </div>
                {/* The seal only comes down on a receipt that is really anchored. */}
                <div className={`stamp shrink-0 ${o.tone === "wash" ? "stamp-seal" : ""} ${o.text} ${receipt.anchorUrl ? "" : "border-dashed opacity-50"}`} title={receipt.anchorUrl ? "Anchored on-chain" : "Not anchored"}>
                  {o.tone === "wash" ? <><span className="font-display text-[26px] leading-none">{seal}</span><span className="mt-1 text-[8.5px] uppercase tracking-[0.2em]">let go</span></> : <span className="text-[10px] font-medium uppercase tracking-[0.18em]">{o.name}</span>}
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
              <span className="w-[112px] shrink-0 font-display text-[14px]">{SEATS[i].title}</span>
              <span className="min-w-0 flex-1 truncate text-[11px] text-mute" title={f.lastAction}>{f.lastAction}</span>
              <span className="num hidden w-[96px] shrink-0 truncate text-right text-[10px] text-dim xl:block" title={f.model}>{f.live ? String(f.model).split("/").pop() : "rule-based"}</span>
              <span className={`w-[62px] shrink-0 whitespace-nowrap text-right text-[9px] uppercase tracking-[0.1em] ${f.spendsFunds ? "text-go" : "text-dim"}`}>{f.spendsFunds ? "spends" : "no wallet"}</span>
            </div>
          );
        })}
      </div>
    </div>
  );
}
