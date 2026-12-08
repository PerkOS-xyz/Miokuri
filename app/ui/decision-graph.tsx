"use client";

import { CREW, seatTitle } from "@/lib/crew";
import { NET } from "@/lib/network";
import { useEffect, useMemo, useRef, useState } from "react";
import { GATE_NAME, GATE_ORDER, columns, counts, type Column } from "@/lib/graph";
import { type Any, OUTCOME, ago, kindOf } from "./kit";
import { Verify } from "./extras";

/**
 * The decision graph: how the five seats handled each recorded decision.
 *
 * One column = one receipt, oldest left, newest right. A path runs down through the seats it actually reached: when
 * Risk says no, it stops at the gate that said no, skips the Trader and still ends at the Auditor's receipt. Select a
 * column to see its receipt, check its hash in the browser and open it on Solana. Only recorded data: no seat timings
 * exist, so nothing here pretends to be running live, and a replay is labelled as one.
 */
const MIN_COL = 16, MAX_COL = 34, TOP = 14, LEFT_PAD = 10, RIGHT_PAD = 28;
type Row = { key: string; label: string; sub?: string };

export function DecisionGraph({ s, compact = false }: { s: Any; compact?: boolean }) {
  const [scope, setScope] = useState<"latest" | "trades">("latest");
  const [detail, setDetail] = useState(false);
  const [sel, setSel] = useState<string | null>(null);
  const [hover, setHover] = useState<string | null>(null);
  const [playing, setPlaying] = useState(false);
  const scroller = useRef<HTMLDivElement>(null);
  const [boxW, setBoxW] = useState(0);
  const hasCols = (scope === "trades" ? (s.trades ?? []).length : (s.receipts ?? []).length) > 0;
  // Columns spread over the width available, within limits; past that the graph scrolls sideways.
  useEffect(() => {
    const el = scroller.current; if (!el) return;
    const ro = new ResizeObserver(() => setBoxW(el.clientWidth));
    ro.observe(el); return () => ro.disconnect();
  }, [hasCols]);

  const trades: Any[] = useMemo(() => s.trades ?? [], [s.trades]);
  const cols = useMemo(() => columns(scope === "trades" ? trades : s.receipts ?? [], compact ? 30 : 40), [scope, trades, s.receipts, compact]);
  const n = counts(cols);
  const selected = cols.find((c) => c.id === sel) ?? cols[cols.length - 1] ?? null;
  const selIdx = selected ? cols.indexOf(selected) : -1;

  const rows: Row[] = detail
    ? [{ key: "scout", label: CREW.scout.name, sub: "Scout" }, { key: "strategist", label: CREW.strategist.name, sub: "Strategist" },
      ...(["freshness", "edge", "sizing", "exposure", "mandate"] as const).map((g, i) => ({ key: g, label: i === 0 ? seatTitle("risk") : "", sub: GATE_NAME[g] })),
      { key: "trader", label: CREW.trader.name, sub: "Trader" }, { key: "auditor", label: CREW.auditor.name, sub: "Auditor" }]
    : [{ key: "scout", label: CREW.scout.name, sub: "Scout" }, { key: "strategist", label: CREW.strategist.name, sub: "Strategist" }, { key: "risk", label: CREW.risk.name, sub: "Risk · 5 gates" }, { key: "trader", label: CREW.trader.name, sub: "Trader" }, { key: "auditor", label: CREW.auditor.name, sub: "Auditor · receipt" }];
  const ROW_H = detail ? 26 : 40;
  const H = TOP * 2 + ROW_H * (rows.length - 1);
  const COL_W = Math.max(MIN_COL, Math.min(MAX_COL, boxW ? (boxW - LEFT_PAD - RIGHT_PAD) / Math.max(cols.length, 1) : 18));
  const W = LEFT_PAD + Math.max(cols.length, 1) * COL_W + RIGHT_PAD;
  const y = (key: string) => TOP + rows.findIndex((r) => r.key === key) * ROW_H;
  const x = (i: number) => LEFT_PAD + i * COL_W + COL_W / 2;

  // Newest decisions are on the right: start scrolled there.
  useEffect(() => { const el = scroller.current; if (el) el.scrollLeft = el.scrollWidth; }, [cols.length, detail, scope]);

  // Replay walks the recorded decisions in order. It is a replay of the record, not live activity.
  useEffect(() => {
    if (!playing) return;
    const t = setTimeout(() => {
      const next = selIdx + 1;
      if (next >= cols.length) { setPlaying(false); return; }
      setSel(cols[next].id);
    }, 650);
    return () => clearTimeout(t);
  }, [playing, selIdx, cols]);
  const replay = () => { if (playing) { setPlaying(false); return; } if (cols.length) { setSel(cols[0].id); setPlaying(true); } };

  const move = (d: number) => { if (!cols.length) return; const i = Math.min(cols.length - 1, Math.max(0, (selIdx < 0 ? cols.length - 1 : selIdx) + d)); setSel(cols[i].id); setPlaying(false); };
  const market = (pda: string) => (s.markets ?? []).find((m: Any) => m.pda === pda)?.name ?? "a mirror market";

  /** The path one decision took through the seats, as SVG segments and nodes. */
  const drawCol = (c: Column, i: number) => {
    const cx = x(i), on = selected?.id === c.id, hot = hover === c.id;
    const op = on ? 1 : hot ? 0.85 : 0.42;
    const riskY = detail ? y(c.stoppedAt ?? "mandate") : y("risk");
    const reachesTrader = c.trader !== "not-reached";
    const tone = c.trader === "bought" ? "var(--go)" : c.trader === "paper" ? "var(--hold)" : c.trader === "failed" ? "var(--alert)" : "var(--wash)";
    const lineCol = on ? (c.riskGo ? tone : "var(--wash)") : "var(--dim)";
    const aY = y("auditor"), tY = y("trader");
    return (
      <g key={c.id} opacity={op} style={{ transition: "opacity 200ms" }}>
        {on && <rect x={cx - COL_W / 2} y={2} width={COL_W} height={H - 4} rx={5} fill="var(--ink-3)" />}
        {/* Scout → Strategist → Risk (down to the gate that said no) */}
        <line x1={cx} y1={y("scout")} x2={cx} y2={riskY} stroke={lineCol} strokeWidth={on ? 2 : 1.2} />
        {reachesTrader
          ? <path d={`M${cx},${riskY} L${cx},${tY} L${cx},${aY}`} fill="none" stroke={lineCol} strokeWidth={on ? 2 : 1.2} />
          : <path d={`M${cx},${riskY} C${cx + COL_W * 0.55},${riskY + (aY - riskY) * 0.35} ${cx + COL_W * 0.55},${aY - (aY - riskY) * 0.35} ${cx},${aY}`} fill="none" stroke={lineCol} strokeWidth={on ? 1.6 : 1} strokeDasharray="3 3" />}
        <circle cx={cx} cy={y("scout")} r={3.6} fill="var(--src)" />
        <circle cx={cx} cy={y("strategist")} r={3.6} fill="var(--accent)" />
        {detail
          ? c.gates.map((g) => {
            const gy = y(g.id); const after = !!c.stoppedAt && GATE_ORDER.indexOf(g.id) > GATE_ORDER.indexOf(c.stoppedAt);
            return g.pass
              ? <circle key={g.id} cx={cx} cy={gy} r={3} fill={after ? "none" : "var(--go)"} stroke={after ? "var(--dim)" : "none"} opacity={after ? 0.7 : 0.9} />
              : <g key={g.id}>{g.primary && on && <circle cx={cx} cy={gy} r={8} fill="none" stroke="var(--wash)" strokeOpacity={0.45} />}<StopMark cx={cx} cy={gy} r={g.primary ? 4.6 : 3.4} /></g>;
          })
          : c.riskGo ? <circle cx={cx} cy={y("risk")} r={4.6} fill="var(--go)" /> : <g>{on && <circle cx={cx} cy={y("risk")} r={9} fill="none" stroke="var(--wash)" strokeOpacity={0.45} />}<StopMark cx={cx} cy={y("risk")} r={5} /></g>}
        {reachesTrader
          ? c.trader === "passed" ? <circle cx={cx} cy={tY} r={4} fill="var(--ink)" stroke="var(--wash)" strokeWidth={1.4} /> : <circle cx={cx} cy={tY} r={5} fill={tone} />
          : <circle cx={cx} cy={tY} r={3.4} fill="none" stroke="var(--dim)" strokeDasharray="2 2" />}
        {/* The receipt: filled once its root is on Solana */}
        <rect x={cx - 4} y={aY - 5} width={8} height={10} rx={1.5} fill={c.anchored ? "var(--paper)" : "var(--ink)"} stroke={c.anchorFailed ? "var(--alert)" : "var(--paper)"} strokeWidth={1.2} />
        {on && <path d={`M${cx + 4},${aY} C${W - RIGHT_PAD / 2},${aY} ${W - 14},${TOP} ${W},${TOP}`} fill="none" stroke={c.riskGo ? tone : "var(--src)"} strokeWidth={1.4} opacity={0.9} />}
        {/* Hit area: the whole column */}
        <rect x={cx - COL_W / 2} y={0} width={COL_W} height={H} fill="transparent" style={{ cursor: "pointer" }}
          role="button" aria-label={`${OUTCOME[c.outcome]?.name ?? c.outcome}: ${c.headline}`} aria-pressed={on}
          onClick={() => { setSel(c.id); setPlaying(false); }} onMouseEnter={() => setHover(c.id)} onMouseLeave={() => setHover(null)} />
      </g>
    );
  };

  const stopsLine = Object.entries(n.stops).filter(([, v]) => v > 0).sort((a, b) => b[1] - a[1]);
  const stored = s.stored?.receipts ?? null;

  return (
    <section className={compact ? "" : "mt-14"} aria-label="Decision graph">
      {!compact && (
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <h2 className="font-display text-[clamp(1.5rem,3vw,2rem)] leading-tight">How the crew decided</h2>
            <p className="mt-1 max-w-2xl text-[14px] leading-relaxed text-mute">Each column is one recorded decision, oldest on the left. Follow it down: Risk stops most of them at a gate, the Trader only acts on the rest, and every one ends in a receipt on Solana. Tap a column to check its receipt.</p>
          </div>
        </div>
      )}

      <div className="mt-4 flex flex-wrap items-center gap-2 text-[12.5px]">
        <Seg value={scope} set={(v) => { setScope(v as "latest" | "trades"); setSel(null); setPlaying(false); }} options={[["latest", "Latest decisions"], ["trades", `Ones it traded (${trades.length})`]]} />
        <Seg value={detail ? "gates" : "simple"} set={(v) => setDetail(v === "gates")} options={[["simple", "Simple"], ["gates", "Show Risk's 5 gates"]]} />
        <button onClick={replay} disabled={!cols.length} className="rounded-lg border border-line px-3 py-1.5 text-mute hover:text-paper disabled:opacity-50" aria-pressed={playing}>
          {playing ? "❚❚ Pause" : "▶ Replay"}
        </button>
        <span className="text-[11.5px] text-dim">{playing ? "Replaying recorded decisions, not live" : ""}</span>
      </div>

      {/* Counters: same scope as the columns shown */}
      <div className="num mt-3 flex flex-wrap gap-x-6 gap-y-1 text-[13px]">
        <span><span className="text-paper">{n.decisions}</span> <span className="text-mute">decisions shown</span></span>
        <span><span className="text-wash">{n.saidNo}</span> <span className="text-mute">said no</span></span>
        <span><span className="text-go">{n.bought}</span> <span className="text-mute">bought</span></span>
        {n.paper > 0 && <span><span className="text-hold">{n.paper}</span> <span className="text-mute">paper</span></span>}
        {n.failed > 0 && <span><span className="text-alert">{n.failed}</span> <span className="text-mute">failed</span></span>}
        <span><span className="text-paper">{n.anchored}/{n.decisions}</span> <span className="text-mute">receipts on Solana</span></span>
      </div>
      {stopsLine.length > 0 && (
        <p className="mt-1 text-[12px] text-dim">Where Risk stopped them: {stopsLine.map(([g, v]) => `${GATE_NAME[g as keyof typeof GATE_NAME]} ${v}`).join(" · ")}</p>
      )}

      {!cols.length ? (
        <p className="mt-4 rounded-xl border border-line px-4 py-6 text-[13.5px] text-mute">{scope === "trades" ? "None of the stored decisions reached the Trader yet." : "No decisions recorded yet."}</p>
      ) : (
        <div className="mt-4 grid grid-cols-[minmax(0,1fr)] gap-4 lg:grid-cols-[minmax(0,1fr)_340px] lg:items-start">
          {/* Desktop and tablet: the graph */}
          <div className="hidden min-w-0 rounded-2xl border border-line bg-ink-2/60 p-3 sm:block">
            <div className="flex">
              <div className="shrink-0 pr-2" style={{ width: 92 }} aria-hidden>
                {rows.map((r, i) => (
                  <div key={r.key} className="flex flex-col justify-center text-right leading-tight" style={{ height: ROW_H, marginTop: i === 0 ? TOP - ROW_H / 2 : 0 }}>
                    {r.label && <span className="text-[12.5px] text-paper/90">{r.label}</span>}
                    {r.sub && <span className="text-[10.5px] text-dim">{r.sub}</span>}
                  </div>
                ))}
              </div>
              <div ref={scroller} className="min-w-0 flex-1 overflow-x-auto outline-none focus-visible:ring-1 focus-visible:ring-src" tabIndex={0}
                aria-label="Decisions, oldest to newest. Use the left and right arrow keys to move between them."
                onKeyDown={(e) => { if (e.key === "ArrowLeft") { e.preventDefault(); move(-1); } if (e.key === "ArrowRight") { e.preventDefault(); move(1); } }}>
                <svg width={W} height={H} viewBox={`0 0 ${W} ${H}`} className="block">
                  {rows.map((r) => <line key={r.key} x1={0} x2={W} y1={y(r.key)} y2={y(r.key)} stroke="var(--line)" strokeWidth={1} strokeDasharray={r.key === "trader" ? "2 4" : undefined} />)}
                  {cols.map(drawCol)}
                </svg>
              </div>
            </div>
            <Legend />
            <p className="mt-2 text-[11.5px] text-dim">
              {scope === "trades" ? "Every stored decision that reached the Trader." : `The latest ${cols.length} decisions`}{stored ? ` · ${stored} stored in all` : ""} · {NET.label}
            </p>
          </div>

          {/* Phone: a strip of decisions and the selected one's path, top to bottom */}
          <div className="sm:hidden">
            <div className="flex gap-1 overflow-x-auto pb-2" role="listbox" aria-label="Decisions, oldest to newest">
              {cols.map((c) => (
                <button key={c.id} onClick={() => setSel(c.id)} role="option" aria-selected={selected?.id === c.id} aria-label={`${OUTCOME[c.outcome]?.name}: ${c.headline}`}
                  className={`h-7 w-3.5 shrink-0 rounded-sm ${c.trader === "bought" ? "bg-go" : c.trader === "paper" ? "bg-hold" : c.trader === "failed" ? "bg-alert" : "bg-wash/40"} ${selected?.id === c.id ? "ring-2 ring-paper" : ""}`} />
              ))}
            </div>
            {selected && <PhonePath c={selected} />}
          </div>

          {selected && <ReceiptCard c={selected} market={market(selected.marketPda)} idx={selIdx} total={cols.length} move={move} />}
        </div>
      )}
    </section>
  );
}

function StopMark({ cx, cy, r }: { cx: number; cy: number; r: number }) {
  const d = r * 0.5;
  return (
    <g>
      <circle cx={cx} cy={cy} r={r} fill="var(--ink)" stroke="var(--wash)" strokeWidth={1.4} />
      <path d={`M${cx - d},${cy - d} L${cx + d},${cy + d} M${cx + d},${cy - d} L${cx - d},${cy + d}`} stroke="var(--wash)" strokeWidth={1.2} />
    </g>
  );
}

function Seg({ value, set, options }: { value: string; set: (v: string) => void; options: [string, string][] }) {
  return (
    <div className="inline-flex rounded-lg border border-line p-0.5" role="group">
      {options.map(([v, l]) => (
        <button key={v} onClick={() => set(v)} aria-pressed={value === v}
          className={`rounded-md px-2.5 py-1 ${value === v ? "bg-ink-3 text-paper" : "text-mute hover:text-paper"}`}>{l}</button>
      ))}
    </div>
  );
}

function Legend() {
  const dot = (bg: string, label: string, ring = false) => (
    <span className="inline-flex items-center gap-1.5"><span className={`inline-block h-2.5 w-2.5 rounded-full ${bg} ${ring ? "border border-wash bg-transparent" : ""}`} />{label}</span>
  );
  return (
    <div className="mt-3 flex flex-wrap gap-x-4 gap-y-1 border-t border-line pt-2 text-[11.5px] text-mute">
      {dot("bg-go", "passed / bought")}
      <span className="inline-flex items-center gap-1.5"><span className="text-wash">⊗</span>Risk said no</span>
      {dot("", "Trader not called", true)}
      {dot("bg-hold", "paper")}
      <span className="inline-flex items-center gap-1.5"><span className="inline-block h-2.5 w-2 rounded-[2px] bg-paper" />receipt on Solana</span>
    </div>
  );
}

const traderText = (c: Column) => ({
  "not-reached": "Not called: Risk said no, so no money moved.",
  passed: "Called, and chose not to trade.",
  bought: `Bought ${c.side.toUpperCase()} on-chain.`,
  paper: "Paper copy: recorded, no money moved.",
  failed: "Tried to trade and it failed: nothing was bought.",
}[c.trader]);

function PhonePath({ c }: { c: Column }) {
  const stop = c.gates.find((g) => g.primary);
  const steps: [string, string, string][] = [
    [seatTitle("scout"), `Read a ${kindOf(c.sourceType)} signal.`, "text-src"],
    [seatTitle("strategist"), "Applied the current strategy.", "text-accent"],
    [seatTitle("risk"), c.riskGo ? "All 5 gates passed." : `Stopped at "${GATE_NAME[stop?.id ?? "edge"]}".`, c.riskGo ? "text-go" : "text-wash"],
    [seatTitle("trader"), traderText(c), c.trader === "bought" ? "text-go" : "text-dim"],
    [seatTitle("auditor"), c.anchored ? "Wrote the receipt and put its fingerprint on Solana." : "Wrote the receipt.", "text-paper"],
  ];
  return (
    <ol className="mt-1 space-y-2 border-l border-line pl-3 text-[13px]">
      {steps.map(([who, what, tone]) => <li key={who}><span className={`font-medium ${tone}`}>{who}</span> <span className="text-mute">· {what}</span></li>)}
    </ol>
  );
}

function ReceiptCard({ c, market, idx, total, move }: { c: Column; market: string; idx: number; total: number; move: (d: number) => void }) {
  const o = OUTCOME[c.outcome] ?? OUTCOME.FAILED;
  const stop = c.gates.find((g) => g.primary);
  return (
    <div className={`rounded-2xl border ${o.border} bg-ink-2/60 p-4`} aria-live="polite">
      <div className="flex items-center justify-between gap-2 text-[12px]">
        <span className={`rounded-full border ${o.border} px-2 py-0.5 ${o.text}`}>{o.name}</span>
        <span className="text-dim">{ago(c.ts)} · turn {c.turn}</span>
      </div>
      <p className="mt-3 text-[14.5px] leading-snug text-paper">{market}</p>
      <p className="mt-1 text-[12.5px] text-mute">{c.side.toUpperCase()} · from a {kindOf(c.sourceType)}</p>
      <p className="mt-3 text-[13.5px] leading-relaxed text-paper/90">
        {stop ? <>Risk stopped it at <span className="text-wash">&ldquo;{GATE_NAME[stop.id]}&rdquo;</span>: {stop.detail}</> : c.headline}
      </p>
      <ul className="mt-3 space-y-1 text-[12px]">
        {c.gates.map((g) => (
          <li key={g.id} className="flex gap-2">
            <span className={g.pass ? "text-go" : "text-wash"} aria-label={g.pass ? "passed" : "said no"}>{g.pass ? "✓" : "✕"}</span>
            <span className={`min-w-0 ${g.primary ? "text-paper" : "text-mute"}`}><span className="text-paper/90">{GATE_NAME[g.id]}</span> · {g.detail}</span>
          </li>
        ))}
      </ul>
      <p className="mt-3 text-[12.5px] text-mute"><span className="text-paper/90">{seatTitle("trader")}</span> · {traderText(c)}{c.txUrl && <> <a className="link" href={c.txUrl} target="_blank" rel="noreferrer">trade ↗</a></>}</p>
      <div className="mt-3 border-t border-line pt-3 text-[12px]">
        <p className="text-mute">Receipt <span className="num text-paper/90">{c.id}</span> · fingerprint <span className="num">{c.root.slice(0, 8)}…{c.root.slice(-6)}</span></p>
        <div className="mt-2 flex flex-wrap items-center gap-2">
          <Verify id={c.id} root={c.root} anchorUrl={c.anchorUrl} />
          {c.anchorUrl && <a className="link" href={c.anchorUrl} target="_blank" rel="noreferrer">On Solana ↗</a>}
          <a className="link" href={`/r/${c.id}`}>Open the receipt</a>
        </div>
        {c.anchorFailed && <p className="mt-2 text-alert">Its fingerprint could not be written on Solana; the receipt is still recorded.</p>}
      </div>
      <div className="mt-3 flex items-center justify-between text-[12px] text-mute">
        <button onClick={() => move(-1)} disabled={idx <= 0} className="rounded-md border border-line px-2 py-1 hover:text-paper disabled:opacity-40">← Older</button>
        <span className="num text-dim">{idx + 1} / {total}</span>
        <button onClick={() => move(1)} disabled={idx >= total - 1} className="rounded-md border border-line px-2 py-1 hover:text-paper disabled:opacity-40">Newer →</button>
      </div>
    </div>
  );
}
