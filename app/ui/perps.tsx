"use client";

import { useState } from "react";
import { useT } from "./i18n";
import { type Any, ago } from "./kit";
import { Rich } from "./rich";

/** Perps, on paper: the Funding Gate's verdict per market and venue. Nothing here is ever traded. */
export function PerpsPaper({ perps }: { perps: Any }) {
  const t = useT();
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
    <section className="panel mt-4 scroll-mt-6 px-4 py-4 sm:px-5" aria-label={t("Perps on paper")} id="perps">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 className="font-display text-lg">{t("Perps, on paper")}</h2>
        <span className="rounded border border-hold/50 px-1.5 py-0.5 text-[10px] uppercase tracking-wider text-hold">{t("paper only · never traded")}</span>
      </div>
      <p className="mt-1 max-w-3xl text-[12.5px] leading-relaxed text-mute">
        <Rich text={t("On paper only, no money moves. The question: if a day's move kept going, would it pay for getting in, getting out and the funding? The rule assumes half of yesterday's move repeats, and <b>it isn't validated yet</b>: daily moves rarely carry over. Each row says how big a move it would take just to cover the costs. Prices and funding are read from public APIs.")} tags={{ b: (c) => <span className="text-paper">{c}</span> }} />
      </p>
      <PerpsRecord r={perps.record} />
      <div className="mt-3 overflow-x-auto">
        <table className="num w-full min-w-[520px] text-[12.5px]">
          <thead className="text-[10.5px] uppercase tracking-wider text-dim">
            <tr><th className="py-1.5 text-left font-normal">{t("Market||table column")}</th><th className="py-1.5 text-right font-normal">{t("24h||table column: the move in a day")}</th>{venues.map((v) => <th key={v} className="py-1.5 text-right font-normal">{v}</th>)}</tr>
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
                          {yes ? t("would copy") : t("let go||a verdict: not worth copying")} <span className="text-dim">· {t("funding {rate}/yr", { rate: apr(c.verdict.fundingApr) })}</span>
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
          <p className="mt-1 text-[12.5px] text-mute">{t("Unvalidated rule. Just covering the costs would take a {pct}% move.", { pct: (((sel.verdict.feesBps + Math.max(sel.verdict.fundingBps, 0) + 10) / 0.5) / 100).toFixed(1) })}</p>
          <p className="num mt-1.5 text-[11.5px] text-mute">
            {sel.quote.venue} {sel.quote.symbol}: {t("mark {mark} · expected {expected} bps · fees {fees} · funding {funding} · left {left} bps", { mark: sel.quote.mark, expected: sel.verdict.expectedBps, fees: sel.verdict.feesBps, funding: sel.verdict.fundingBps, left: sel.verdict.edgeBps })}
            {rec && <> · {t("receipt {id} ({ago})", { id: rec.id, ago: ago(rec.ts, t) })}{rec.anchorUrl && <> · <a className="link" href={rec.anchorUrl} target="_blank" rel="noreferrer">{t("anchored ↗")}</a></>}</>}
          </p>
        </div>
      )}
      {perps.failed?.length ? <p className="mt-2 text-[11.5px] text-dim">{t("Unreachable this turn: {list}.", { list: perps.failed.join(", ") })}</p> : null}
    </section>
  );
}

/** The rule's own report card: every call graded with the price after its 24 h hold, after its own fees and funding. */
function PerpsRecord({ r }: { r: Any }) {
  const t = useT();
  if (!r) return null;
  const bps = (x: number | null) => (x == null ? "—" : `${x > 0 ? "+" : x < 0 ? "−" : ""}${Math.abs(x).toFixed(1)} bps`);
  const hrs: number | null = r.nextInHours ?? null;
  return (
    <div className="mt-3 rounded-lg border border-line px-4 py-3 text-[12.5px] leading-relaxed">
      <p className="text-paper">{t("How the rule is doing, graded after 24 h")}</p>
      {r.graded > 0 ? (
        <p className="num mt-1 text-mute">
          <Rich text={t("“Would copy”: {n} graded, average <v>{avg}</v> after costs, {positive} of {n} positive.", { n: r.wouldCopy.n, avg: bps(r.wouldCopy.avgBps), positive: r.wouldCopy.positive })} tags={{ v: (c) => <span className={r.wouldCopy.avgBps > 0 ? "text-go" : "text-hold"}>{c}</span> }} />
          {" "}{t("“Let go”: {n} graded, a position would have averaged {avg}.", { n: r.letGo.n, avg: bps(r.letGo.avgBps) })}
        </p>
      ) : (
        <p className="mt-1 text-mute">{t("No call is graded yet: each one is checked 24 h after it was made, against the price then.")}{hrs != null ? ` ${t("The first grades land in about {hours} h.", { hours: hrs })}` : ""}</p>
      )}
      <p className="mt-1 text-[11.5px] text-dim">{t("A 1x position on the call's side, from the price at the call to the price 24 h later (Pacifica hourly candles), minus the fees and funding the call quoted. Nothing was traded.")}</p>
    </div>
  );
}

/** The paper perps rule, retired after its public grading: what it did, how it scored, and what perps are for now. */
function PerpsRetired({ r }: { r: Any }) {
  const t = useT();
  const bps = (x: number | null) => (x == null ? "—" : `${x > 0 ? "+" : x < 0 ? "−" : ""}${Math.abs(x).toFixed(0)} bps`);
  return (
    <section className="panel mt-4 px-4 py-4 sm:px-5" aria-label={t("Perps")} id="perps">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 className="font-display text-lg">{t("Perps")}</h2>
        <span className="rounded border border-line px-1.5 py-0.5 text-[10px] uppercase tracking-wider text-mute">{t("second opinion only · never traded")}</span>
      </div>
      <p className="mt-1 max-w-3xl text-[12.5px] leading-relaxed text-mute">
        {t("The BTC, ETH and SOL perps on Pacifica now give a second opinion on price questions (“Two markets, one question”): Risk prices a trade against the lower of the crowd's and the perp's chance. Miokuri doesn't trade perps.")}
      </p>
      {r?.graded > 0 && (
        <p className="mt-2 max-w-3xl text-[12.5px] leading-relaxed text-mute">
          <Rich text={t("<b>Retired: the paper “would copy” rule.</b> It assumed half of a day's move would repeat. Graded 24 h after each call against the real price, its {n} “would copy” calls averaged <v>{avg}</v> after costs ({positive} positive), and its {letGo} “let go” calls {letGoAvg}. So it was switched off. The grades stay here.", {
            n: r.wouldCopy.n, avg: bps(r.wouldCopy.avgBps), positive: r.wouldCopy.positive, letGo: r.letGo.n, letGoAvg: bps(r.letGo.avgBps),
          })} tags={{ b: (c) => <span className="text-paper">{c}</span>, v: (c) => <span className="text-hold">{c}</span> }} />
        </p>
      )}
    </section>
  );
}
