"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { msg, type T } from "@/lib/i18n";
import { useT } from "./i18n";
import type { Any } from "./kit";

/**
 * The Pro market picker, the way trading terminals do it: the current market is a button with its key numbers; it
 * opens a searchable table of every market with the numbers that decide whether it is worth a look (price here, the
 * source's price, the gap, 24h volume, time left, how often Miokuri looked and what it last did), sortable by column.
 * A second tab lists the perps Miokuri watches on paper. Keyboard: "/" opens it, arrows move, Enter picks, Esc closes.
 */
type SortKey = "gap" | "here" | "source" | "volume" | "closes" | "decisions";
const pct = (p: number | null | undefined) => (p == null ? "—" : `${(p * 100).toFixed(1)}%`);
const pts = (g: number | null) => (g == null ? "—" : `${g >= 0 ? "+" : "−"}${Math.abs(g * 100).toFixed(1)}`);
const short = (q: string) => q.replace(/^Will /, "").replace(/\?$/, "");
const money = (v: number | null | undefined) => (v == null ? "—" : v >= 1e6 ? `$${(v / 1e6).toFixed(1)}M` : v >= 1e3 ? `$${(v / 1e3).toFixed(0)}k` : `$${v.toFixed(0)}`);
const closes = (endTs: number, t: T) => {
  const s = endTs - Date.now() / 1000;
  if (s <= 0) return t("closed||market state");
  const d = Math.floor(s / 86400), h = Math.floor((s % 86400) / 3600);
  return d > 0 ? t("{d}d {h}h||days and hours, short", { d, h }) : t("{h}h||hours, short", { h });
};
/** What Miokuri last did on a market. Show `word` with t(). */
const LAST: Record<string, { word: string; c: string }> = {
  COPIED: { word: msg("bought||what Miokuri did"), c: "text-go" }, PAPER: { word: msg("paper||what Miokuri did: a practice copy"), c: "text-hold" }, NOT_COPIED: { word: msg("let go||what Miokuri did"), c: "text-wash" }, FAILED: { word: msg("failed||what Miokuri did"), c: "text-alert" },
};

export function MarketPicker({ markets, receipts, perps, idx, onPick, sourceName, venueName }: {
  markets: Any[]; receipts: Any[]; perps: Any | null; idx: number; onPick: (i: number) => void; sourceName: string; venueName: string;
}) {
  const t = useT();
  const [open, setOpen] = useState(false);
  const [tab, setTab] = useState<"predictions" | "perps">("predictions");
  const [q, setQ] = useState("");
  const [sort, setSort] = useState<{ k: SortKey; desc: boolean }>({ k: "gap", desc: true });
  const [hi, setHi] = useState(0);
  const box = useRef<HTMLDivElement>(null);
  const search = useRef<HTMLInputElement>(null);
  const m = markets[idx];

  const rows = useMemo(() => {
    const per = new Map<string, Any[]>();
    for (const r of receipts) { const k = r.signal.marketPda; if (!per.has(k)) per.set(k, []); per.get(k)!.push(r); }
    const needle = q.trim().toLowerCase();
    const all = markets.map((x, i) => {
      const rs = per.get(x.pda) ?? [];
      const gap = x.pSource != null && x.pAmm != null ? x.pSource - x.pAmm : null;
      return { i, x, gap, decisions: rs.length, last: rs[0] ?? null };
    }).filter((r) => !needle || r.x.name.toLowerCase().includes(needle));
    const val = (r: (typeof all)[number]): number => {
      switch (sort.k) {
        case "gap": return r.gap == null ? -1 : Math.abs(r.gap);
        case "here": return r.x.pAmm ?? -1;
        case "source": return r.x.pSource ?? -1;
        case "volume": return r.x.volume24h ?? -1;
        case "closes": return r.x.endTs ?? Infinity;
        case "decisions": return r.decisions;
      }
    };
    return all.sort((a, b) => (sort.desc ? val(b) - val(a) : val(a) - val(b)));
  }, [markets, receipts, q, sort]);

  const perpRows: Any[] = useMemo(() => {
    const needle = q.trim().toLowerCase();
    return (perps?.rows ?? []).filter((r: Any) => !needle || `${r.quote.symbol} ${r.quote.venue}`.toLowerCase().includes(needle))
      .sort((a: Any, b: Any) => Math.abs(b.verdict.movePct) - Math.abs(a.verdict.movePct));
  }, [perps, q]);

  // Open with "/", close with Esc or a click outside.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const typing = (e.target as HTMLElement)?.closest?.("input, textarea, select");
      if (e.key === "/" && !typing && !open) { e.preventDefault(); setOpen(true); }
      if (e.key === "Escape" && open) setOpen(false);
    };
    const onDown = (e: MouseEvent) => { if (open && box.current && !box.current.contains(e.target as Node)) setOpen(false); };
    window.addEventListener("keydown", onKey); window.addEventListener("mousedown", onDown);
    return () => { window.removeEventListener("keydown", onKey); window.removeEventListener("mousedown", onDown); };
  }, [open]);
  useEffect(() => { if (open) setTimeout(() => search.current?.focus(), 0); }, [open]);

  const pick = (i: number) => { onPick(i); setOpen(false); setQ(""); };
  const head = (k: SortKey, label: string, right = true) => (
    <th className={`px-2 py-2 font-normal ${right ? "text-right" : ""}`}>
      <button onClick={() => setSort((s) => ({ k, desc: s.k === k ? !s.desc : true }))} className={`hover:text-paper ${sort.k === k ? "text-paper" : ""}`}>
        {label}{sort.k === k ? (sort.desc ? " ↓" : " ↑") : ""}
      </button>
    </th>
  );
  const gapNow = m && m.pSource != null && m.pAmm != null ? m.pSource - m.pAmm : null;

  return (
    <div ref={box} className="relative">
      <button onClick={() => setOpen(!open)} aria-expanded={open} aria-haspopup="dialog" title={t("Change market ( / )")}
        className={`flex max-w-[420px] items-center gap-2 rounded-lg border px-2.5 py-1.5 text-left text-[13px] ${open ? "border-src/60 bg-ink-3" : "border-line bg-ink-3 hover:border-src/40"}`}>
        <span className="min-w-0 truncate font-medium text-paper">{m ? short(m.name) : t("Pick a market")}</span>
        {m && <span className={`num shrink-0 text-[11.5px] ${gapNow == null ? "text-dim" : gapNow >= 0 ? "text-go" : "text-wash"}`}>{pts(gapNow)}</span>}
        <span className="num shrink-0 rounded border border-line px-1 text-[10px] text-dim">{markets.length}</span>
        <span className="shrink-0 text-dim" aria-hidden>▾</span>
      </button>

      {open && (
        <div role="dialog" aria-label={t("Choose a market")} className="absolute left-0 top-[calc(100%+6px)] z-50 w-[min(860px,calc(100vw-1.5rem))] overflow-hidden rounded-xl border border-line bg-ink-2 shadow-[0_24px_60px_rgb(0_0_0/0.55)]">
          <div className="flex flex-wrap items-center gap-2 border-b border-line p-2.5">
            <input ref={search} value={q} onChange={(e) => { setQ(e.target.value); setHi(0); }} placeholder={t("Search markets…")} aria-label={t("Search markets")}
              onKeyDown={(e) => {
                if (tab !== "predictions") return;
                if (e.key === "ArrowDown") { e.preventDefault(); setHi((h) => Math.min(rows.length - 1, h + 1)); }
                if (e.key === "ArrowUp") { e.preventDefault(); setHi((h) => Math.max(0, h - 1)); }
                if (e.key === "Enter" && rows[hi]) pick(rows[hi].i);
              }}
              className="min-w-[200px] flex-1 rounded-lg border border-line bg-ink-3 px-3 py-1.5 text-[13px] placeholder:text-dim" />
            <div className="inline-flex rounded-lg border border-line p-0.5 text-[12.5px]" role="tablist">
              <button role="tab" aria-selected={tab === "predictions"} onClick={() => setTab("predictions")} className={`rounded-md px-2.5 py-1 ${tab === "predictions" ? "bg-ink-3 text-paper" : "text-mute hover:text-paper"}`}>{t("Predictions||tab: prediction markets")} <span className="num text-dim">{markets.length}</span></button>
              {!perps?.retired && <button role="tab" aria-selected={tab === "perps"} onClick={() => setTab("perps")} className={`rounded-md px-2.5 py-1 ${tab === "perps" ? "bg-ink-3 text-paper" : "text-mute hover:text-paper"}`}>{t("Perps · paper||tab: perps, practice only")} <span className="num text-dim">{perps?.rows?.length ?? 0}</span></button>}
            </div>
            <span className="text-[11px] text-dim">{t("/ to open · ↑↓ Enter · Esc")}</span>
          </div>

          <div className="max-h-[min(62vh,520px)] overflow-auto">
            {tab === "predictions" ? (
              <table className="w-full text-[12.5px]">
                <thead className="sticky top-0 bg-ink-2 text-[11px] text-dim">
                  <tr className="border-b border-line">
                    <th className="px-3 py-2 text-left font-normal">{t("Market")}</th>
                    {head("here", venueName)}{head("source", sourceName)}{head("gap", t("Gap pts||column: the gap, in percentage points"))}{head("volume", t("24h vol||column: volume in 24 hours"))}{head("closes", t("Closes||column: time left"))}{head("decisions", t("Decisions*||column"))}
                    <th className="px-3 py-2 text-right font-normal">{t("Last||column: what Miokuri last did here")}</th>
                  </tr>
                </thead>
                <tbody className="num">
                  {rows.map((r, k) => {
                    const l = r.last ? LAST[r.last.outcome] : null;
                    return (
                      <tr key={r.x.pda} onClick={() => pick(r.i)} onMouseEnter={() => setHi(k)} aria-selected={r.i === idx}
                        className={`cursor-pointer border-b border-line/60 ${k === hi ? "bg-ink-3" : ""} ${r.i === idx ? "text-paper" : "text-mute"}`}>
                        <td className="max-w-[300px] px-3 py-2 font-sans">
                          <span className="flex items-center gap-1.5">{r.i === idx && <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-go" aria-label={t("current")} />}<span className="truncate text-paper/90">{short(r.x.name)}</span></span>
                        </td>
                        <td className="px-2 py-2 text-right text-go">{pct(r.x.pAmm)}</td>
                        <td className="px-2 py-2 text-right text-src">{pct(r.x.pSource)}</td>
                        <td className={`px-2 py-2 text-right ${r.gap == null ? "" : Math.abs(r.gap) >= 0.03 ? "font-medium text-go" : "text-mute"}`}>{pts(r.gap)}</td>
                        <td className="px-2 py-2 text-right">{money(r.x.volume24h)}</td>
                        <td className="px-2 py-2 text-right">{closes(r.x.endTs, t)}</td>
                        <td className="px-2 py-2 text-right">{r.decisions}</td>
                        <td className={`px-3 py-2 text-right font-sans ${l?.c ?? "text-dim"}`}>{l ? t(l.word) : "—"}</td>
                      </tr>
                    );
                  })}
                  {rows.length === 0 && <tr><td colSpan={8} className="px-3 py-6 text-center font-sans text-mute">{t("No market matches.")}</td></tr>}
                </tbody>
              </table>
            ) : null}
            {tab === "predictions" ? (
              <p className="px-3 py-2 text-[11px] text-dim">{t("Prices live · gap = {source} minus {venue}, before costs (green when 3+ pts) · *in Miokuri's latest {n} decisions", { source: sourceName, venue: venueName, n: receipts.length })}</p>
            ) : (
              <>
                <p className="border-b border-line px-3 py-2 text-[12px] text-mute">{t("Perps are watched on paper: Miokuri writes what it would do, never with money. You can't trade them here yet.")}</p>
                <table className="w-full text-[12.5px]">
                  <thead className="sticky top-0 bg-ink-2 text-[11px] text-dim">
                    <tr className="border-b border-line">
                      <th className="px-3 py-2 text-left font-normal">{t("Market")}</th><th className="px-2 py-2 text-right font-normal">{t("Mark||column: a perp's mark price")}</th><th className="px-2 py-2 text-right font-normal">{t("24h||column: change in 24 hours")}</th>
                      <th className="px-2 py-2 text-right font-normal">{t("Funding / yr||column: funding rate per year")}</th><th className="px-2 py-2 text-right font-normal">{t("Edge bps")}</th><th className="px-3 py-2 text-right font-normal">{t("Miokuri would||column: what Miokuri would do: copy long, copy short, let go")}</th>
                    </tr>
                  </thead>
                  <tbody className="num">
                    {perpRows.map((r: Any) => (
                      <tr key={`${r.quote.venue}:${r.quote.symbol}`} className="border-b border-line/60 text-mute">
                        <td className="px-3 py-2 font-sans"><span className="text-paper/90">{r.quote.symbol}</span> <span className="text-dim">· {r.quote.venue}</span></td>
                        <td className="px-2 py-2 text-right text-paper/90">{r.quote.mark >= 100 ? r.quote.mark.toFixed(2) : r.quote.mark.toPrecision(4)}</td>
                        <td className={`px-2 py-2 text-right ${r.verdict.movePct >= 0 ? "text-go" : "text-alert"}`}>{r.verdict.movePct >= 0 ? "+" : "−"}{Math.abs(r.verdict.movePct).toFixed(1)}%</td>
                        <td className="px-2 py-2 text-right">{(r.verdict.fundingApr * 100).toFixed(0)}%</td>
                        <td className="px-2 py-2 text-right">{r.verdict.edgeBps.toFixed(0)}</td>
                        <td className="px-3 py-2 text-right font-sans">
                          <span className={r.verdict.verdict === "paper_copy" ? "text-hold" : "text-wash"}>{r.verdict.verdict !== "paper_copy" ? t("let go||what Miokuri did") : t(r.verdict.side === "long" ? "copy long" : "copy short")}</span>
                          {r.quote.url && <a className="link ml-2 text-dim" href={r.quote.url} target="_blank" rel="noreferrer">↗</a>}
                        </td>
                      </tr>
                    ))}
                    {perpRows.length === 0 && <tr><td colSpan={6} className="px-3 py-6 text-center font-sans text-mute">{t("No perps read yet.")}</td></tr>}
                  </tbody>
                </table>
              </>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
