"use client";

import { useState } from "react";
import { type Any, ago } from "./kit";

/** Perps, on paper: the Funding Gate's verdict per market and venue. Nothing here is ever traded. */
export function PerpsPaper({ perps }: { perps: Any }) {
  const [open, setOpen] = useState<string | null>(null);
  if (perps?.retired) return <PerpsRetired r={perps.record} />;
  if (!perps?.rows?.length) return null;
  const symbols: string[] = [...new Set<string>(perps.rows.map((r: Any) => r.quote.symbol))];
  const venues: string[] = [...new Set<string>(perps.rows.map((r: Any) => r.quote.venue))];
  const cell = (sym: string, venue: string) => perps.rows.find((r: Any) => r.quote.symbol === sym && r.quote.venue === venue);
  const sel = open ? perps.rows.find((r: Any) => `${r.quote.venue}:${r.quote.symbol}` === open) : null;
  const rec = sel ? perps.receipts.find((p: Any) => p.quote.venue === sel.quote.venue && p.quote.symbol === sel.quote.symbol) : null;
  const apr = (x: number) => `${x >= 0 ? "+" : "−"}${Math.abs(x * 100).toFixed(0)}%`;

  return (
    <section className="panel mt-4 scroll-mt-6 px-4 py-4 sm:px-5" aria-label="Perps on paper" id="perps">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 className="font-display text-lg">Perps, on paper</h2>
        <span className="rounded border border-hold/50 px-1.5 py-0.5 text-[10px] uppercase tracking-wider text-hold">paper only · never traded</span>
      </div>
      <p className="mt-1 max-w-3xl text-[12.5px] leading-relaxed text-mute">
        On paper only, no money moves. The question: if a day&apos;s move kept going, would it pay for getting in, getting out and the funding? The rule assumes half of yesterday&apos;s move repeats, and <span className="text-paper">it isn&apos;t validated yet</span>: daily moves rarely carry over. Each row says how big a move it would take just to cover the costs. Prices and funding are read from public APIs.
      </p>
      <PerpsRecord r={perps.record} />
      <div className="mt-3 overflow-x-auto">
        <table className="num w-full min-w-[520px] text-[12.5px]">
          <thead className="text-[10.5px] uppercase tracking-wider text-dim">
            <tr><th className="py-1.5 text-left font-normal">Market</th><th className="py-1.5 text-right font-normal">24h</th>{venues.map((v) => <th key={v} className="py-1.5 text-right font-normal">{v}</th>)}</tr>
          </thead>
          <tbody>
            {symbols.map((sym) => {
              const any = cell(sym, venues[0]) ?? cell(sym, venues[1]);
              return (
                <tr key={sym} className="border-t border-line">
                  <td className="py-2 text-paper">{sym}</td>
                  <td className={`py-2 text-right ${any.verdict.movePct >= 0 ? "text-go" : "text-wash"}`}>{any.verdict.movePct >= 0 ? "+" : "−"}{Math.abs(any.verdict.movePct).toFixed(1)}%</td>
                  {venues.map((v) => {
                    const c = cell(sym, v);
                    if (!c) return <td key={v} className="py-2 text-right text-dim">—</td>;
                    const k = `${v}:${sym}`, yes = c.verdict.verdict === "paper_copy";
                    return (
                      <td key={v} className="py-2 text-right">
                        <button onClick={() => setOpen(open === k ? null : k)} title={c.verdict.line}
                          className={`rounded-md border px-2 py-0.5 ${open === k ? "bg-ink-3" : ""} ${yes ? "border-hold/50 text-hold" : "border-wash/40 text-wash"}`}>
                          {yes ? "would copy" : "let go"} <span className="text-dim">· funding {apr(c.verdict.fundingApr)}/yr</span>
                        </button>
                      </td>
                    );
                  })}
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      {sel && (
        <div className="mt-3 rounded-lg bg-ink-2 px-4 py-3 text-[13px] leading-relaxed">
          <p className="text-paper">{sel.verdict.line}</p>
          {/* The move that only covers costs, from the verdict's own numbers (the rule expects half the move to repeat). */}
          <p className="mt-1 text-[12.5px] text-mute">Unvalidated rule. Just covering the costs would take a {(((sel.verdict.feesBps + Math.max(sel.verdict.fundingBps, 0) + 10) / 0.5) / 100).toFixed(1)}% move.</p>
          <p className="num mt-1.5 text-[11.5px] text-mute">
            {sel.quote.venue} {sel.quote.symbol}: mark {sel.quote.mark} · expected {sel.verdict.expectedBps} bps · fees {sel.verdict.feesBps} · funding {sel.verdict.fundingBps} · left {sel.verdict.edgeBps} bps
            {rec && <> · receipt {rec.id} ({ago(rec.ts)}){rec.anchorUrl && <> · <a className="link" href={rec.anchorUrl} target="_blank" rel="noreferrer">anchored ↗</a></>}</>}
          </p>
        </div>
      )}
      {perps.failed?.length ? <p className="mt-2 text-[11.5px] text-dim">Unreachable this turn: {perps.failed.join(", ")}.</p> : null}
    </section>
  );
}

/** The rule's own report card: every call graded with the price after its 24 h hold, after its own fees and funding. */
function PerpsRecord({ r }: { r: Any }) {
  if (!r) return null;
  const bps = (x: number | null) => (x == null ? "—" : `${x > 0 ? "+" : x < 0 ? "−" : ""}${Math.abs(x).toFixed(1)} bps`);
  const hrs: number | null = r.nextInHours ?? null;
  return (
    <div className="mt-3 rounded-lg border border-line px-4 py-3 text-[12.5px] leading-relaxed">
      <p className="text-paper">How the rule is doing, graded after 24 h</p>
      {r.graded > 0 ? (
        <p className="num mt-1 text-mute">
          &ldquo;Would copy&rdquo;: {r.wouldCopy.n} graded, average <span className={r.wouldCopy.avgBps > 0 ? "text-go" : "text-hold"}>{bps(r.wouldCopy.avgBps)}</span> after costs, {r.wouldCopy.positive} of {r.wouldCopy.n} positive.
          {" "}&ldquo;Let go&rdquo;: {r.letGo.n} graded, a position would have averaged {bps(r.letGo.avgBps)}.
        </p>
      ) : (
        <p className="mt-1 text-mute">No call is graded yet: each one is checked 24 h after it was made, against the price then.{hrs != null ? ` The first grades land in about ${hrs} h.` : ""}</p>
      )}
      <p className="mt-1 text-[11.5px] text-dim">A 1x position on the call&apos;s side, from the price at the call to the price 24 h later (Pacifica hourly candles), minus the fees and funding the call quoted. Nothing was traded.</p>
    </div>
  );
}

/** The paper perps rule, retired after its public grading: what it did, how it scored, and what perps are for now. */
function PerpsRetired({ r }: { r: Any }) {
  const bps = (x: number | null) => (x == null ? "—" : `${x > 0 ? "+" : x < 0 ? "−" : ""}${Math.abs(x).toFixed(0)} bps`);
  return (
    <section className="panel mt-4 px-4 py-4 sm:px-5" aria-label="Perps" id="perps">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 className="font-display text-lg">Perps</h2>
        <span className="rounded border border-line px-1.5 py-0.5 text-[10px] uppercase tracking-wider text-mute">second opinion only · never traded</span>
      </div>
      <p className="mt-1 max-w-3xl text-[12.5px] leading-relaxed text-mute">
        The BTC, ETH and SOL perps on Pacifica now give a second opinion on price questions (&ldquo;Two markets, one question&rdquo;): Risk prices a trade against the lower of the crowd&apos;s and the perp&apos;s chance. Miokuri doesn&apos;t trade perps.
      </p>
      {r?.graded > 0 && (
        <p className="mt-2 max-w-3xl text-[12.5px] leading-relaxed text-mute">
          <span className="text-paper">Retired: the paper &ldquo;would copy&rdquo; rule.</span> It assumed half of a day&apos;s move would repeat. Graded 24 h after each call against the real price, its {r.wouldCopy.n} &ldquo;would copy&rdquo; calls averaged <span className="text-hold">{bps(r.wouldCopy.avgBps)}</span> after costs ({r.wouldCopy.positive} positive), and its {r.letGo.n} &ldquo;let go&rdquo; calls {bps(r.letGo.avgBps)}. So it was switched off. The grades stay here.
        </p>
      )}
    </section>
  );
}
