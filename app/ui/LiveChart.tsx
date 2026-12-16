"use client";

import { NET } from "@/lib/network";

import { useEffect, useMemo, useRef, useState } from "react";
import { sideWord } from "@/lib/explain";
import { LOCALE, msg } from "@/lib/i18n";
import { useT } from "./i18n";
import { type Any, clock, pct } from "./kit";
import { ptsText } from "./live";
import { Rich } from "./rich";

type Pt = { t: number; p: number };
type Mark = { t: number; p: number; kind: "agent" | "visitor" | "refusal" | "paper"; side?: string; usdc?: number; receiptId?: string };
export type History = { source?: Pt[]; venue?: Pt[]; marks?: Mark[] } | null;
export type Tick = { t: number; venue: number | null; source: number | null };

const RANGES: { id: string; label: string; ms: number | null }[] = [
  { id: "1h", label: msg("1H||chart range: one hour"), ms: 3600_000 },
  { id: "24h", label: msg("24H||chart range: 24 hours"), ms: 86_400_000 },
  { id: "all", label: msg("Since open||chart range: since this market opened"), ms: null },
];
const PAD = { l: 44, r: 118, t: 18, b: 26 };

/** Value of a series at time t: step-hold for the venue (price moves on trades), linear for the source. */
function at(series: Pt[], t: number, step: boolean): number | null {
  if (!series.length || t < series[0].t) return null;
  let lo = 0, hi = series.length - 1;
  while (lo < hi) { const mid = (lo + hi + 1) >> 1; if (series[mid].t <= t) lo = mid; else hi = mid - 1; }
  const a = series[lo], b = series[lo + 1];
  if (step || !b || b.t === a.t) return a.p;
  return a.p + ((b.p - a.p) * (t - a.t)) / (b.t - a.t);
}

/** What the desk already knows, when the history endpoint is not there: receipts carry the prices they were decided at. */
function fromReceipts(market: Any, receipts: Any[]): { venue: Pt[]; source: Pt[]; marks: Mark[] } {
  const mine = receipts.filter((r) => r.signal.marketPda === market.pda).sort((a, b) => a.ts - b.ts);
  const venue: Pt[] = [{ t: market.createdAt, p: market.initialPriceBps / 10_000 }];
  const source: Pt[] = [];
  const marks: Mark[] = [];
  if (market.openedAt?.t) source.push({ t: market.openedAt.t * 1000, p: market.openedAt.p });
  for (const r of mine) {
    const ex = r.execution && !r.execution.error ? r.execution : null;
    const onchain = ex && ex.mode === "onchain";
    if (onchain) { venue.push({ t: r.ts - 1, p: ex.pBefore }); venue.push({ t: r.ts, p: ex.pAfter }); }
    else if (r.risk?.pAmm != null) venue.push({ t: r.ts, p: r.risk.pAmm });
    if (r.signal.sourceType === "market_prob" && r.signal.pSource != null) source.push({ t: r.ts, p: r.signal.pSource });
    marks.push({ t: r.ts, p: onchain ? ex.pAfter : r.risk?.pAmm ?? 0.5, kind: r.outcome === "COPIED" ? "agent" : r.outcome === "PAPER" ? "paper" : "refusal", side: r.signal.side, usdc: ex?.amountInUsdc, receiptId: r.id });
  }
  return { venue, source, marks };
}

export function LiveChart({ market, receipts, history, ticks, venueName, sourceName, picked, onPick, height }: {
  market: Any; receipts: Any[]; history: History; ticks: Tick[]; venueName: string; sourceName: string; picked: string | null; onPick: (id: string) => void;
  /** Fixed chart height (the terminal fills its panel); default depends on width. */
  height?: number;
}) {
  const t = useT();
  const box = useRef<HTMLDivElement>(null);
  const [w, setW] = useState(760);
  const [range, setRange] = useState("all");
  const [hover, setHover] = useState<number | null>(null);
  const h = height ?? (w < 560 ? 250 : 330);

  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const ro = new ResizeObserver((es) => setW(Math.max(Math.floor(es[0].contentRect.width), 300)));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const data = useMemo(() => {
    const base = fromReceipts(market, receipts);
    const venue = [...(history?.venue?.length ? history.venue : base.venue)];
    const source = [...(history?.source?.length ? history.source : base.source)];
    const marks = history?.marks?.length ? history.marks : base.marks;
    for (const k of ticks) {
      if (k.venue != null && (!venue.length || k.t > venue[venue.length - 1].t)) venue.push({ t: k.t, p: k.venue });
      if (k.source != null && (!source.length || k.t > source[source.length - 1].t)) source.push({ t: k.t, p: k.source });
    }
    venue.sort((a, b) => a.t - b.t); source.sort((a, b) => a.t - b.t);
    const now = Math.max(venue[venue.length - 1]?.t ?? 0, source[source.length - 1]?.t ?? 0, market.createdAt + 1);
    return { venue, source, marks, now };
  }, [market, receipts, history, ticks]);

  const view = useMemo(() => {
    const { venue, source, marks, now } = data;
    const r = RANGES.find((x) => x.id === range)!;
    const open = market.createdAt - Math.max((now - market.createdAt) * 0.06, 60_000);
    const t0 = r.ms == null ? open : r.id === "1h" ? now - r.ms : Math.max(now - r.ms, open);
    const t1 = now;
    const N = Math.min(Math.max(Math.floor(w / 5), 60), 220);
    const samples: { t: number; v: number | null; s: number | null }[] = [];
    for (let i = 0; i <= N; i++) { const ms = t0 + ((t1 - t0) * i) / N; samples.push({ t: ms, v: at(venue, ms, true), s: at(source, ms, false) }); }
    const vals: number[] = [];
    for (const k of samples) { if (k.v != null) vals.push(k.v); if (k.s != null) vals.push(k.s); }
    for (const m of marks) if (m.t >= t0) vals.push(m.p);
    let lo = vals.length ? Math.min(...vals) : 0.4, hi = vals.length ? Math.max(...vals) : 0.6;
    const span = Math.max(hi - lo, 0.05);
    lo = Math.max(lo - span * 0.18, 0); hi = Math.min(hi + span * 0.18, 1);
    const x = (ms: number) => PAD.l + ((ms - t0) / Math.max(t1 - t0, 1)) * (w - PAD.l - PAD.r);
    const y = (p: number) => PAD.t + (1 - (p - lo) / Math.max(hi - lo, 1e-6)) * (h - PAD.t - PAD.b);

    // Venue: a step line, because the price only moves when someone trades.
    const vIn = venue.filter((p) => p.t >= t0 && p.t <= t1);
    const v0 = at(venue, t0, true);
    let vPath = "";
    if (v0 != null) vPath = `M${x(t0).toFixed(1)} ${y(v0).toFixed(1)}`;
    for (const p of vIn) vPath += vPath ? `H${x(p.t).toFixed(1)}V${y(p.p).toFixed(1)}` : `M${x(p.t).toFixed(1)} ${y(p.p).toFixed(1)}`;
    if (vPath) vPath += `H${x(t1).toFixed(1)}`;
    // Source: a continuous line.
    const sIn = source.filter((p) => p.t >= t0 && p.t <= t1);
    const s0 = at(source, t0, false);
    const sPts: Pt[] = [...(s0 != null ? [{ t: t0, p: s0 }] : []), ...sIn];
    const sEnd = at(source, t1, false);
    if (sEnd != null) sPts.push({ t: t1, p: sEnd });
    const sPath = sPts.map((p, i) => `${i ? "L" : "M"}${x(p.t).toFixed(1)} ${y(p.p).toFixed(1)}`).join("");
    // The gap between the two, shaded: that band is what the agent is paid (or not) to close.
    const both = samples.filter((k) => k.v != null && k.s != null);
    const band = both.length > 1
      ? `M${both.map((k) => `${x(k.t).toFixed(1)} ${y(k.s!).toFixed(1)}`).join("L")}L${[...both].reverse().map((k) => `${x(k.t).toFixed(1)} ${y(k.v!).toFixed(1)}`).join("L")}Z`
      : "";
    const ticksY = [0, 1, 2, 3].map((i) => lo + ((hi - lo) * i) / 3);
    const ticksX = [0, 1, 2, 3].map((i) => t0 + ((t1 - t0) * i) / 3);
    return { t0, t1, x, y, vPath, sPath, band, ticksY, ticksX, vNow: at(venue, t1, true), sNow: at(source, t1, false), marks: marks.filter((m) => m.t >= t0 && m.t <= t1) };
  }, [data, range, w, h, market.createdAt]);

  const { x, y } = view;
  const gap = view.vNow != null && view.sNow != null ? view.sNow - view.vNow : null;
  const hv = hover != null ? { t: hover, v: at(data.venue, hover, true), s: at(data.source, hover, false) } : null;
  const day = view.t1 - view.t0 > 36 * 3600_000;
  const xl = (ms: number) => (day ? new Date(ms).toLocaleDateString(LOCALE[t.lang], { month: "short", day: "numeric" }) : clock(ms));
  const sideOf = (side?: string) => (side ? sideWord(side, t) : "");
  // Keep the two end labels from sitting on top of each other.
  let vy = view.vNow != null ? y(view.vNow) : 0, sy = view.sNow != null ? y(view.sNow) : 0;
  if (view.vNow != null && view.sNow != null && Math.abs(vy - sy) < 30) { const mid = (vy + sy) / 2; const up = vy <= sy; vy = mid + (up ? -15 : 15); sy = mid + (up ? 15 : -15); }

  return (
    <div>
      <div className="flex flex-wrap items-center justify-between gap-x-5 gap-y-2 px-1 pb-2">
        <div className="flex flex-wrap items-center gap-x-5 gap-y-1 text-[11.5px]">
          <span className="flex items-center gap-2 text-mute"><i className="inline-block h-[3px] w-5 rounded bg-go" />{venueName} <b className="num font-normal text-paper">{pct(view.vNow)}</b></span>
          <span className="flex items-center gap-2 text-mute"><i className="inline-block h-[3px] w-5 rounded bg-src" />{sourceName} <b className="num font-normal text-paper">{pct(view.sNow)}</b></span>
          <span className="flex items-center gap-2 text-mute"><i className="inline-block h-2.5 w-5 rounded-sm" style={{ background: "repeating-linear-gradient(135deg, rgba(153,69,255,.75) 0 2px, transparent 2px 5px)" }} /><Rich text={t("gap <x/>||the difference between two prices")} tags={{ x: () => <b className="num font-normal text-paper">{gap == null ? "—" : ptsText(`${gap > 0 ? "+" : ""}${(gap * 100).toFixed(1)}`, t)}</b> }} /></span>
        </div>
        <div className="flex items-center gap-1 text-[10.5px] uppercase tracking-[0.12em]">
          {RANGES.map((r) => (
            <button key={r.id} onClick={() => setRange(r.id)} className={`rounded-md px-2 py-1 ${range === r.id ? "bg-paper text-ink" : "text-dim hover:text-paper"}`}>{t(r.label)}</button>
          ))}
        </div>
      </div>

      <div ref={box} className="relative w-full overflow-hidden">
        <svg width={w} height={h} className="block select-none" role="img" aria-label={t("Price of {market} on {venue} against {source}", { market: market.name, venue: venueName, source: sourceName })}
          onMouseMove={(e) => { const r = e.currentTarget.getBoundingClientRect(); const px = e.clientX - r.left; if (px < PAD.l || px > w - PAD.r) { setHover(null); return; } setHover(view.t0 + ((px - PAD.l) / (w - PAD.l - PAD.r)) * (view.t1 - view.t0)); }}
          onMouseLeave={() => setHover(null)}>
          <defs>
            <pattern id="gap-hatch" width="6" height="6" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><rect width="2" height="6" fill="rgba(153,69,255,0.65)" /></pattern>
            <clipPath id="plot"><rect x={PAD.l} y={0} width={Math.max(w - PAD.l - PAD.r, 10)} height={h - PAD.b + 4} /></clipPath>
            <linearGradient id="sol-line" x1="0" x2="1"><stop offset="0" stopColor="#9945ff" /><stop offset="1" stopColor="#14f195" /></linearGradient>
          </defs>
          {view.ticksY.map((p, i) => (
            <g key={i}>
              <line x1={PAD.l} x2={w - PAD.r} y1={y(p)} y2={y(p)} stroke="var(--line)" strokeDasharray="2 5" />
              <text x={PAD.l - 8} y={y(p) + 3.5} textAnchor="end" className="num" fontSize="10" fill="var(--dim)">{(p * 100).toFixed(0)}%</text>
            </g>
          ))}
          {view.ticksX.map((ms, i) => (
            <text key={i} x={x(ms)} y={h - 7} textAnchor={i === 0 ? "start" : i === 3 ? "end" : "middle"} className="num" fontSize="10" fill="var(--dim)">{xl(ms)}</text>
          ))}
          <g clipPath="url(#plot)">
            {view.band && <path d={view.band} fill="url(#gap-hatch)" opacity="0.55" className="chart-fade" />}
            {view.sPath && <path d={view.sPath} fill="none" stroke="var(--src)" strokeWidth="1.6" strokeLinejoin="round" pathLength={1} className="chart-draw" />}
            {view.vPath && <path d={view.vPath} fill="none" stroke="var(--go)" strokeWidth="2.2" strokeLinejoin="round" pathLength={1} style={{ filter: "drop-shadow(0 0 6px rgba(20,241,149,0.45))" }} className="chart-draw" />}
            {view.marks.map((m, i) => {
              const cx = x(m.t), cy = y(m.p), on = picked && m.receiptId === picked;
              return (
                <g key={(m.receiptId ?? "v") + m.t} className="chart-mark" style={{ animationDelay: `${Math.min(i * 45, 900)}ms`, transformOrigin: `${cx}px ${cy}px`, cursor: m.receiptId ? "pointer" : "default" }}
                  onClick={() => m.receiptId && onPick(m.receiptId)}>
                  <title>{m.kind === "agent" ? t("Copied {amount} {unit} {side}", { amount: m.usdc ?? "", unit: NET.unit, side: sideOf(m.side) }) : m.kind === "paper" ? t("Paper copy||what the desk did with a signal") : m.kind === "visitor" ? t("Visitor bought {side}", { side: sideOf(m.side) }) : t("Let go||what the desk did with a signal")}{m.receiptId ? ` · ${m.receiptId}` : ""}</title>
                  {on && <circle cx={cx} cy={cy} r="13" fill="none" stroke="var(--paper)" strokeOpacity="0.5" />}
                  {m.kind === "agent" && <><circle cx={cx} cy={cy} r="10" fill="var(--go)" opacity="0.2" /><circle cx={cx} cy={cy} r="4.5" fill="var(--paper)" stroke="var(--go)" strokeWidth="2" /></>}
                  {m.kind === "paper" && <circle cx={cx} cy={cy} r="4.5" fill="var(--ink)" stroke="var(--hold)" strokeWidth="1.6" strokeDasharray="2 2" />}
                  {m.kind === "refusal" && <><circle cx={cx} cy={cy} r="4" fill="var(--ink)" stroke="var(--wash)" strokeWidth="1.4" /><line x1={cx} x2={cx} y1={cy - 6} y2={cy - 13} stroke="var(--wash)" strokeWidth="1.2" strokeOpacity="0.6" /></>}
                  {m.kind === "visitor" && <rect x={cx - 3.5} y={cy - 3.5} width="7" height="7" transform={`rotate(45 ${cx} ${cy})`} fill="var(--paper)" stroke="var(--ink)" strokeWidth="1.2" />}
                </g>
              );
            })}
          </g>
          {view.vNow != null && view.sNow != null && (
            <line x1={x(view.t1)} x2={x(view.t1)} y1={y(view.vNow)} y2={y(view.sNow)} stroke="var(--src)" strokeOpacity="0.8" strokeDasharray="1 3" />
          )}
          {view.sNow != null && (
            <g>
              <circle cx={x(view.t1)} cy={y(view.sNow)} r="3.5" fill="var(--src)" />
              <g transform={`translate(${x(view.t1) + 10} ${sy})`}><text className="num" fontSize="11" fill="var(--src)" dy="-1">{pct(view.sNow)}</text><text fontSize="9.5" fill="var(--dim)" dy="11">{sourceName}</text></g>
            </g>
          )}
          {view.vNow != null && (
            <g>
              <circle cx={x(view.t1)} cy={y(view.vNow)} r="9" fill="var(--go)" className="chart-halo" style={{ transformOrigin: `${x(view.t1)}px ${y(view.vNow)}px` }} />
              <circle cx={x(view.t1)} cy={y(view.vNow)} r="4" fill="var(--go)" />
              <g transform={`translate(${x(view.t1) + 10} ${vy})`}><text className="num" fontSize="11" fill="var(--go)" dy="-1">{pct(view.vNow)}</text><text fontSize="9.5" fill="var(--dim)" dy="11">{venueName}</text></g>
            </g>
          )}
          {hv && (
            <g pointerEvents="none">
              <line x1={x(hv.t)} x2={x(hv.t)} y1={PAD.t} y2={h - PAD.b} stroke="var(--mute)" strokeOpacity="0.5" />
              {hv.v != null && <circle cx={x(hv.t)} cy={y(hv.v)} r="3" fill="var(--go)" />}
              {hv.s != null && <circle cx={x(hv.t)} cy={y(hv.s)} r="3" fill="var(--src)" />}
            </g>
          )}
        </svg>
        {hv && (
          <div className="num pointer-events-none absolute left-12 top-1 rounded-md border border-line bg-ink/90 px-2.5 py-1.5 text-[10.5px] leading-relaxed text-mute">
            <div className="text-paper">{new Date(hv.t).toLocaleString(LOCALE[t.lang], { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit", hour12: false })}</div>
            <div>{venueName} <span className="text-go">{pct(hv.v)}</span> · {sourceName} <span className="text-src">{pct(hv.s)}</span></div>
            {hv.v != null && hv.s != null && <div><Rich text={t("gap <x/>||the difference between two prices")} tags={{ x: () => <span className="text-paper">{ptsText(((hv.s! - hv.v!) * 100).toFixed(1), t)}</span> }} /></div>}
          </div>
        )}
      </div>

      <div className="mt-2 flex flex-wrap items-center gap-x-5 gap-y-1 px-1 text-[10.5px] text-dim">
        <span className="flex items-center gap-1.5"><i className="inline-block h-2 w-2 rounded-full border-2 border-go bg-paper" />{t("copied on-chain||mark on the chart")}</span>
        <span className="flex items-center gap-1.5"><i className="inline-block h-2 w-2 rounded-full border border-dashed border-hold" />{t("paper copy||mark on the chart")}</span>
        <span className="flex items-center gap-1.5"><i className="inline-block h-2 w-2 rounded-full border border-wash" />{t("let go||mark on the chart: the desk did not copy")}</span>
        <span className="flex items-center gap-1.5"><i className="inline-block h-1.5 w-1.5 rotate-45 bg-paper" />{t("visitor trade||mark on the chart")}</span>
        <span className="ml-auto">{t("click a mark to open its receipt")}</span>
      </div>
    </div>
  );
}
