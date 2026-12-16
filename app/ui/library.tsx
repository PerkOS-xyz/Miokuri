"use client";

import { NET } from "@/lib/network";
import { useMemo, useState } from "react";
import { msg, LOCALE, type T } from "@/lib/i18n";
import { describeRules } from "@/lib/social";
import { sortRows, type LibraryRow, type SortKey, type Source } from "@/lib/library";
import { useHref, useT } from "./i18n";
import { type Any, ago } from "./kit";
import { Rich } from "./rich";

/**
 * The strategy library: every strategy with a forward record, side by side. A comparison table on top and the
 * leading cards below, with search, kind tabs, source and price chips and a visible sort. The losing ones stay on the
 * board. Every number is a forward record with pretend money on Miokuri's real decisions, never a backtest.
 */
const SORTS: [SortKey, string][] = [["result", msg("Result after costs")], ["worst", msg("Smallest worst trade")], ["trades", msg("Most trades")], ["longest", msg("Longest record")], ["newest", msg("Newest||sort order")]];
const SOURCE_NAME: Record<Source, string> = { market_prob: msg("Polymarket prices"), wallet: msg("Wallets"), x_call: msg("X calls") };
const KIND: Record<LibraryRow["kind"], { label: string; dot: string }> = {
  template: { label: msg("Template||a kind of strategy"), dot: "bg-src" },
  strategy: { label: msg("Creator||a person who publishes strategies"), dot: "bg-go" },
  member: { label: msg("Visitor||a kind of strategy: one a visitor is practicing"), dot: "bg-hold" },
};
const usd = (x: number) => `${x < 0 ? "−" : x > 0 ? "+" : ""}$${Math.abs(x).toFixed(2)}`;
const pct = (x: number | null) => (x == null ? "—" : `${x > 0 ? "+" : x < 0 ? "−" : ""}${Math.abs(x).toFixed(1)}%`);
const tone = (x: number | null) => (x == null || x === 0 ? "text-mute" : x > 0 ? "text-go" : "text-alert");
const day = (ts: number, t: T) => new Date(ts).toLocaleDateString(LOCALE[t.lang], { month: "short", day: "numeric" });
const when = (ts: number, t: T) => new Date(ts).toLocaleString(LOCALE[t.lang], { month: "short", day: "numeric", hour: "numeric" });
/** Hourly points needed before a curve is drawn: fewer is not a line, it is a dot. */
const MIN_POINTS = 3;
const hasCurve = (r: LibraryRow) => (r.curve?.length ?? 0) >= MIN_POINTS;

/** A template's name is Miokuri's own text; a creator's is theirs and stays as written. */
const nameOf = (r: LibraryRow, t: T) => (r.kind === "strategy" ? r.name : t(r.name));

export function StrategyLibrary({ s, onPractice }: { s: Any; onPractice?: () => void }) {
  const t = useT();
  // A creator's public rules arrive as English words; their card has the numbers, so they are told again in the page's language.
  const rows: LibraryRow[] = useMemo(() => {
    const cards = new Map<string, Any>((s.market?.strategies ?? []).map((c: Any) => [`strategy:${c.id}`, c]));
    return (s.library ?? []).map((r: LibraryRow) => {
      const rules = r.kind === "strategy" && r.priceUsdc === 0 ? cards.get(r.id)?.rules : null;
      return { ...r, rule: rules ? describeRules(rules, t) : r.rule && t(r.rule) };
    });
  }, [s.library, s.market, t]);
  const minTrades: number = s.practice?.minTrades ?? 3;
  const [q, setQ] = useState("");
  const [kind, setKind] = useState<"all" | LibraryRow["kind"]>("all");
  const [src, setSrc] = useState<Source | null>(null);
  const [price, setPrice] = useState<"free" | "paid" | null>(null);
  const [sort, setSort] = useState<SortKey>("result");
  const [all, setAll] = useState(false);

  const counts = { all: rows.length, template: rows.filter((r) => r.kind === "template").length, strategy: rows.filter((r) => r.kind === "strategy").length, member: rows.filter((r) => r.kind === "member").length };
  const anyPaid = rows.some((r) => r.priceUsdc > 0);
  const shown = useMemo(() => {
    const needle = q.trim().toLowerCase();
    const f = rows.filter((r) => (kind === "all" || r.kind === kind)
      && (!needle || `${nameOf(r, t)} ${r.by ?? ""} ${r.rule ?? ""}`.toLowerCase().includes(needle))
      && (!src || r.sources === "any" || (Array.isArray(r.sources) && r.sources.includes(src)))
      && (!price || (price === "free" ? r.priceUsdc === 0 : r.priceUsdc > 0)));
    return sortRows(f, sort);
  }, [rows, q, kind, src, price, sort, t]);
  const lead = sort === "result" ? shown.find((r) => r.ranked) ?? null : null;
  const table = all ? shown : shown.slice(0, 8);
  const [allCards, setAllCards] = useState(false);
  const cards = allCards ? shown : shown.slice(0, 6);

  if (!rows.length) return null;
  const sortName = SORTS.find(([k]) => k === sort)![1];
  const since = Math.min(...rows.map((r) => r.since));

  return (
    <section className="mt-14 scroll-mt-6" aria-label={t("Strategy library")} id="practice-ranking">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 className="font-display text-[clamp(1.5rem,3vw,2rem)] leading-tight">{t("Strategy library")}</h2>
          <p className="mt-1 max-w-2xl text-[14px] leading-relaxed text-mute">
            {t("Every strategy here runs on Miokuri's real decisions from the day it started, with pretend money, at the price Miokuri was quoted plus costs and its fee. Compare them, then practice one before anything else.")}
          </p>
        </div>
        <span className="rounded-full border border-line px-3 py-1 text-[12px] text-mute">{t("Forward records only · no backtests")}</span>
      </div>

      {/* Controls, right above the comparison */}
      <div className="mt-5 flex flex-wrap items-center gap-2 text-[12.5px]">
        <input value={q} onChange={(e) => setQ(e.target.value)} placeholder={t("Search by name, creator or rule")} aria-label={t("Search strategies")}
          className="min-w-[200px] flex-1 rounded-lg border border-line bg-ink-3 px-3 py-1.5 text-[13px] placeholder:text-dim sm:max-w-[280px]" />
        <div className="inline-flex rounded-lg border border-line p-0.5" role="group" aria-label={t("Kind||of strategy")}>
          {([["all", t("All||every kind of strategy")], ["template", t("Templates")], ["strategy", t("Creators")], ["member", t("Visitors")]] as const).filter(([k]) => k === "all" || counts[k] > 0).map(([k, l]) => (
            <button key={k} onClick={() => setKind(k)} aria-pressed={kind === k} disabled={k !== "all" && counts[k] === 0}
              className={`rounded-md px-2.5 py-1 disabled:opacity-40 ${kind === k ? "bg-ink-3 text-paper" : "text-mute hover:text-paper"}`}>
              {l} <span className="num text-dim">{counts[k]}</span>
            </button>
          ))}
        </div>
        <label className="ml-auto inline-flex items-center gap-1.5 text-mute">{t("Sort||label of a sort menu")}
          <select value={sort} onChange={(e) => setSort(e.target.value as SortKey)} className="rounded-lg border border-line bg-ink-3 px-2 py-1.5 text-[12.5px] text-paper">
            {SORTS.map(([k, l]) => <option key={k} value={k}>{t(l)}</option>)}
          </select>
        </label>
      </div>
      <div className="mt-2 flex flex-wrap gap-1.5 text-[12px]">
        {(Object.keys(SOURCE_NAME) as Source[]).map((k) => (
          <Chip key={k} on={src === k} set={() => setSrc(src === k ? null : k)}>{t(SOURCE_NAME[k])}</Chip>
        ))}
        {anyPaid && <><Chip on={price === "free"} set={() => setPrice(price === "free" ? null : "free")}>{t("Free||price: costs nothing")}</Chip><Chip on={price === "paid"} set={() => setPrice(price === "paid" ? null : "paid")}>{t("Paid||price: costs money")}</Chip></>}
      </div>
      <p className="mt-2 text-[11.5px] text-dim">
        {t("Showing {n} of {total} · sorted by {sort} · needs {min} priced trades to be compared · valued at what selling would pay now", { n: shown.length, total: rows.length, sort: t(sortName).toLowerCase(), min: minTrades })}
      </p>

      {shown.length === 0 ? (
        <p className="mt-4 rounded-2xl border border-line px-5 py-4 text-[13.5px] text-mute">{t("Nothing matches. Clear a filter to see the rest.")}</p>
      ) : (
        <>
          {/* The comparison table (tablet and up) */}
          <div className="mt-4 hidden overflow-x-auto rounded-2xl border border-line sm:block">
            <table className="w-full min-w-[760px] text-left text-[13px]">
              <thead>
                <tr className="border-b border-line text-[11.5px] text-dim">
                  <th className="px-3 py-2.5 font-normal">{t("Strategy||table column")}</th>
                  <th className="px-3 py-2.5 font-normal">{t("Kind||of strategy")}</th>
                  <th className="px-3 py-2.5 font-normal">{t("Record||table column: the results so far, drawn")}</th>
                  <th className={`px-3 py-2.5 font-normal ${sort === "result" ? "text-paper" : ""}`}>{t("Result after costs")}{sort === "result" ? " ↓" : ""}</th>
                  <th className={`px-3 py-2.5 font-normal ${sort === "worst" ? "text-paper" : ""}`}>{t("Worst trade")}{sort === "worst" ? " ↓" : ""}</th>
                  <th className={`px-3 py-2.5 font-normal ${sort === "trades" ? "text-paper" : ""}`}>{t("Trades||how many trades")}{sort === "trades" ? " ↓" : ""}</th>
                  <th className={`px-3 py-2.5 font-normal ${sort === "longest" || sort === "newest" ? "text-paper" : ""}`}>{t("Since||table column: a start date")}</th>
                  <th className="px-3 py-2.5 font-normal"><span className="sr-only">{t("Action")}</span></th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {table.map((r) => (
                  <tr key={r.id} className={lead?.id === r.id ? "bg-ink-3/60" : ""}>
                    <td className="max-w-[260px] px-3 py-2.5">
                      <p className="truncate text-paper">{nameOf(r, t)}{r.priceUsdc > 0 && <span className="num ml-1.5 text-[11.5px] text-hold">{t("${usd}/mo||price per month, short", { usd: r.priceUsdc })}</span>}</p>
                      <p className="truncate text-[11.5px] text-dim">{r.by ? <By name={r.by} /> : r.rule}</p>
                    </td>
                    <td className="px-3 py-2.5 text-mute"><span className={`mr-1.5 inline-block h-2 w-2 rounded-full ${KIND[r.kind].dot}`} />{t(KIND[r.kind].label)}</td>
                    <td className="px-3 py-2.5">{hasCurve(r) ? <Curve points={r.curve!} w={96} h={24} /> : <Bars strip={r.result.strip} w={96} h={24} />}</td>
                    <td className="num px-3 py-2.5">
                      {r.ranked ? <><span className={tone(r.result.returnPct)}>{pct(r.result.returnPct)}</span> <span className="text-dim">({usd(r.result.pnl)})</span></>
                        : <span className="rounded-full border border-line px-2 py-0.5 font-sans text-[11px] text-dim">{t("Too few trades")}</span>}
                    </td>
                    <td className={`num px-3 py-2.5 ${tone(r.result.worst)}`}>{r.result.worst == null ? "—" : usd(r.result.worst)}</td>
                    <td className="num px-3 py-2.5 text-mute">{r.result.priced}</td>
                    <td className="px-3 py-2.5 text-dim">{day(r.since, t)}</td>
                    <td className="px-3 py-2.5 text-right"><Action r={r} onPractice={onPractice} small /></td>
                  </tr>
                ))}
              </tbody>
            </table>
            {shown.length > 8 && <button onClick={() => setAll(!all)} className="w-full border-t border-line py-2.5 text-[12.5px] text-mute hover:text-paper">{all ? t("Show fewer") : t("Show all {n}", { n: shown.length })}</button>}
          </div>

          {/* Cards: a closer look at the first six */}
          <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {cards.map((r) => <Card key={r.id} r={r} lead={lead?.id === r.id} onPractice={onPractice} minTrades={minTrades} />)}
          </div>
          {/* On a phone the table is hidden: the cards carry the whole list. */}
          {shown.length > 6 && <button onClick={() => setAllCards(!allCards)} className="mt-3 w-full rounded-xl border border-line py-2.5 text-[12.5px] text-mute hover:text-paper sm:hidden">{allCards ? t("Show fewer") : t("Show all {n}", { n: shown.length })}</button>}
        </>
      )}

      <p className="mt-3 text-[12px] leading-relaxed text-dim">
        {t("Pretend money on Miokuri's real {net} decisions, counting only what came after each strategy started (the templates since {day}). Markets haven't resolved, so results move with the price. Curves are the result written down once an hour, never filled in; until a strategy has three of those, its trades show as bars, each valued at what selling it would pay today. Past results don't predict future ones. Not financial advice.", { net: NET.label, day: day(since, t) })}
      </p>
    </section>
  );
}

function By({ name }: { name: string }) {
  const t = useT();
  return <Rich text={t("by <x/>||the creator's name follows")} tags={{ x: () => name }} />;
}

function Chip({ on, set, children }: { on: boolean; set: () => void; children: React.ReactNode }) {
  return <button onClick={set} aria-pressed={on} className={`rounded-full border px-2.5 py-1 ${on ? "border-paper text-paper" : "border-line text-mute hover:text-paper"}`}>{children}</button>;
}

function Action({ r, onPractice, small }: { r: LibraryRow; onPractice?: () => void; small?: boolean }) {
  const t = useT(), h = useHref();
  const cls = `inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-lg border ${small ? "px-2.5 py-1 text-[12px]" : "px-3 py-1.5 text-[12.5px]"}`;
  if (r.kind === "template" && onPractice) return <button onClick={onPractice} className={`${cls} border-go/60 text-go hover:bg-go hover:text-ink`}>{t("Practice it")}</button>;
  if (r.kind === "strategy" && r.owner) return <a href={h(`/c/${r.owner}`)} className={`${cls} border-line text-paper hover:border-paper`}>{t("See creator ↗")}</a>;
  return null;
}

/** One bar per priced trade, in the order taken, height = its result at today's price. Positive up, negative down. */
function Bars({ strip, w, h, hover, fluid }: { strip: { pnl: number; ts: number }[]; w: number; h: number; hover?: (i: number | null) => void; fluid?: boolean }) {
  const t = useT();
  if (!strip.length) return <span className="text-[11.5px] text-dim">{t("no trades yet")}</span>;
  const max = Math.max(...strip.map((x) => Math.abs(x.pnl)), 0.01);
  // Bars share the width, never wider than a few pixels each, and the group is centred.
  const bw = Math.min(fluid ? 18 : 10, w / strip.length);
  const off = (w - bw * strip.length) / 2;
  const mid = h / 2;
  return (
    <svg width={fluid ? "100%" : w} height={h} viewBox={`0 0 ${w} ${h}`} preserveAspectRatio={fluid ? "none" : undefined} role="img" aria-label={t("{n} trades: {up} up, {down} down at today's price", { n: strip.length, up: strip.filter((x) => x.pnl > 0).length, down: strip.filter((x) => x.pnl < 0).length })}>
      <line x1={0} x2={w} y1={mid} y2={mid} stroke="var(--line)" />
      {strip.map((x, i) => {
        const bh = Math.max(1, (Math.abs(x.pnl) / max) * (mid - 1));
        return (
          <rect key={i} x={off + i * bw + bw * 0.15} width={Math.max(1, bw * 0.7)} y={x.pnl >= 0 ? mid - bh : mid} height={bh} rx={1}
            fill={x.pnl > 0 ? "var(--go)" : x.pnl < 0 ? "var(--alert)" : "var(--dim)"} opacity={0.9}
            onMouseEnter={hover ? () => hover(i) : undefined} onMouseLeave={hover ? () => hover(null) : undefined} />
        );
      })}
    </svg>
  );
}

function Card({ r, lead, onPractice, minTrades }: { r: LibraryRow; lead: boolean; onPractice?: () => void; minTrades: number }) {
  const t = useT();
  const [hi, setHi] = useState<number | null>(null);
  const [hc, setHc] = useState<number | null>(null);
  const x = hi != null ? r.result.strip[hi] : null;
  const c = hc != null && r.curve ? r.curve[hc] : null;
  const negative = r.ranked && (r.result.returnPct ?? 0) < 0;
  return (
    <article className={`flex flex-col rounded-2xl border p-4 ${lead ? "border-go/60" : negative ? "border-alert/30" : "border-line"} bg-ink-2/60`}>
      <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
        <span className="inline-flex items-center gap-1 rounded-full border border-line px-2 py-0.5 text-mute"><span className={`h-1.5 w-1.5 rounded-full ${KIND[r.kind].dot}`} />{t(KIND[r.kind].label)}</span>
        {r.onlyDeskYes && <span className="rounded-full border border-line px-2 py-0.5 text-mute">{t("Only Miokuri's buys")}</span>}
        {Array.isArray(r.sources) && r.sources.map((k) => <span key={k} className="rounded-full border border-line px-2 py-0.5 text-mute">{t(SOURCE_NAME[k])}</span>)}
        {r.sources === "any" && !r.onlyDeskYes && <span className="rounded-full border border-line px-2 py-0.5 text-mute">{t("Any source")}</span>}
        {r.priceUsdc > 0 && <span className="num rounded-full border border-hold/50 px-2 py-0.5 text-hold">{t("${usd}/mo||price per month, short", { usd: r.priceUsdc })}</span>}
        {lead && <span className="ml-auto rounded-full bg-go/15 px-2 py-0.5 text-go">{t("#1 on result after costs")}</span>}
      </div>

      {/* Its recorded hourly result once there are enough points; until then, its trades as bars */}
      <div className="relative mt-3 rounded-xl border border-line bg-ink/50 px-2 pb-1 pt-5">
        {hasCurve(r) ? (
          <>
            <span className="absolute left-2 top-1 text-[10.5px] text-dim">{c ? `${when(c.at, t)} · ${pct(c.pct)} · ${t.n(c.priced, "{n} trade", "{n} trades")}` : t("result after costs, recorded hourly since {day}", { day: day(r.curve![0].at, t) })}</span>
            <span className={`num absolute right-2 top-1 text-[11px] ${tone(r.result.returnPct)}`}>{r.ranked ? pct(r.result.returnPct) : ""}</span>
            <Curve points={r.curve!} w={280} h={56} hover={setHc} fluid />
          </>
        ) : (
          <>
            <span className="absolute left-2 top-1 text-[10.5px] text-dim">{x ? t("trade {n} · {day} · {result} today", { n: hi! + 1, day: day(x.ts, t), result: usd(x.pnl) }) : t("each trade, marked at today's price")}</span>
            <span className={`num absolute right-2 top-1 text-[11px] ${tone(r.result.returnPct)}`}>{r.ranked ? pct(r.result.returnPct) : ""}</span>
            <Bars strip={r.result.strip} w={280} h={56} hover={setHi} fluid />
          </>
        )}
      </div>
      {!hasCurve(r) && r.kind !== "member" && <p className="mt-1 text-[10.5px] text-dim">{t("History collecting: {n} of {total} hourly points so far.", { n: r.curve?.length ?? 0, total: MIN_POINTS })}</p>}

      <h3 className="mt-3 text-[16px] leading-snug text-paper">{nameOf(r, t)}</h3>
      <p className="text-[12px] text-dim">{r.by ? <By name={r.by} /> : r.kind === "template" ? t("Miokuri template") : ""}{r.followers > 0 ? ` · ${t("{n} following||people who follow a strategy", { n: r.followers })}` : ""}</p>
      {r.rule && <p className="mt-1.5 line-clamp-2 text-[12.5px] leading-relaxed text-mute">{r.rule}</p>}

      <dl className="num mt-3 grid grid-cols-3 gap-2 text-[12px]">
        <div><dt className="font-sans text-[10.5px] text-dim">{t("Result")}</dt><dd className={r.ranked ? tone(r.result.returnPct) : "text-dim"}>{r.ranked ? pct(r.result.returnPct) : t("too few||trades to show a result")}</dd></div>
        <div><dt className="font-sans text-[10.5px] text-dim">{t("Worst trade")}</dt><dd className={tone(r.result.worst)}>{r.result.worst == null ? "—" : usd(r.result.worst)}</dd></div>
        <div><dt className="font-sans text-[10.5px] text-dim">{t("Trades||how many trades")}</dt><dd className="text-mute">{r.result.priced}{!r.ranked ? <span className="text-dim"> / {minTrades}</span> : ""}</dd></div>
      </dl>

      <div className="mt-auto flex items-center justify-between gap-2 pt-3">
        <span className="text-[11px] text-dim">{t("Forward record since {day} · {ago}", { day: day(r.since, t), ago: ago(r.since, t) })}</span>
        <Action r={r} onPractice={onPractice} />
      </div>
    </article>
  );
}

/**
 * The recorded curve: result after costs at each hour it was written down, oldest left. Only recorded points: no
 * smoothing, no filling. A gap in the record shows as a longer straight segment, with the times on hover.
 */
function Curve({ points, w, h, hover, fluid }: { points: { at: number; pct: number }[]; w: number; h: number; hover?: (i: number | null) => void; fluid?: boolean }) {
  const t = useT();
  const t0 = points[0].at, t1 = points[points.length - 1].at;
  const lo = Math.min(0, ...points.map((p) => p.pct)), hi = Math.max(0, ...points.map((p) => p.pct));
  const span = hi - lo || 1, pad = 3;
  const X = (at: number) => (t1 === t0 ? w / 2 : ((at - t0) / (t1 - t0)) * (w - 2 * pad) + pad);
  const Y = (v: number) => pad + (1 - (v - lo) / span) * (h - 2 * pad);
  const last = points[points.length - 1];
  const col = last.pct > 0 ? "var(--go)" : last.pct < 0 ? "var(--alert)" : "var(--mute)";
  const d = points.map((p, i) => `${i ? "L" : "M"}${X(p.at).toFixed(1)},${Y(p.pct).toFixed(1)}`).join(" ");
  return (
    <svg width={fluid ? "100%" : w} height={h} viewBox={`0 0 ${w} ${h}`} preserveAspectRatio={fluid ? "none" : undefined} role="img"
      aria-label={t("Recorded hourly from {from} to {to}: {result}% now", { from: when(t0, t), to: when(t1, t), result: `${last.pct > 0 ? "+" : ""}${last.pct.toFixed(1)}` })}>
      <line x1={0} x2={w} y1={Y(0)} y2={Y(0)} stroke="var(--line)" strokeDasharray="2 3" />
      <path d={`${d} L${X(t1).toFixed(1)},${Y(0).toFixed(1)} L${X(t0).toFixed(1)},${Y(0).toFixed(1)} Z`} fill={col} opacity={0.08} />
      <path d={d} fill="none" stroke={col} strokeWidth={1.5} vectorEffect="non-scaling-stroke" />
      {hover && points.map((p, i) => (
        <rect key={i} x={X(p.at) - (w / points.length) / 2} y={0} width={w / points.length} height={h} fill="transparent"
          onMouseEnter={() => hover(i)} onMouseLeave={() => hover(null)} />
      ))}
    </svg>
  );
}
