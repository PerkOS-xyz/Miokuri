"use client";

import { type Any } from "./kit";
import { useT } from "./i18n";
import { LiveNum, NextTurn, RefreshRing, ptsText, useFlash } from "./live";

const shortQ = (q: string) => q.replace(/^Will (the )?/, "").replace(/ by December 31, 2026\?$| in 2026\?$| of 2026\?$| 2026\?$/, "").replace(/\?$/, "");

/** One market in the feed: the crowd's chance, the pool's price and the gap. It flashes when the crowd's price moves. */
function MarketItem({ m, dup }: { m: Any; dup: boolean }) {
  const t = useT();
  const flash = useFlash(m.pSource);
  const gap = m.pSource != null && m.pAmm != null ? m.pSource - m.pAmm : null;
  return (
    <span aria-hidden={dup} className={`flex items-center gap-2 whitespace-nowrap rounded px-4 py-1.5 text-[11.5px] ${flash}`}>
      <span className="max-w-[260px] truncate text-paper/90">{shortQ(String(m.name))}</span>
      <span className="text-dim">{t("crowd||the chance Polymarket gives, next to a number")}</span><LiveNum value={m.pSource} fmt="pct" className="text-src" />
      <span className="text-dim">{t("pool||the price in the Solana pool, next to a number")}</span><LiveNum value={m.pAmm} fmt="pct" className="text-paper" />
      {gap != null && <span className={`num ${Math.abs(gap) >= 0.05 ? "text-go" : "text-dim"}`}>{ptsText(`${gap >= 0 ? "+" : "−"}${Math.abs(gap * 100).toFixed(1)}`, t)}</span>}
    </span>
  );
}

/** One perp price (the second opinion's input), flashing when it moves. */
function PerpItem({ asset, spot, venue, dup }: { asset: string; spot: number; venue: string; dup: boolean }) {
  const t = useT();
  const flash = useFlash(spot);
  return (
    <span aria-hidden={dup} className={`flex items-center gap-2 whitespace-nowrap rounded px-4 py-1.5 text-[11.5px] ${flash}`}>
      <span className="font-medium text-paper">{t("{asset} perp", { asset })}</span>
      <LiveNum value={spot} fmt="usd" className="text-paper" />
      <span className="text-dim">{venue}</span>
    </span>
  );
}

/**
 * The live feed across the top: every market the desk mirrors (the crowd's chance, the pool's price, the gap) and the
 * perp prices it reads for its second opinion. Refreshed with the desk's state; whatever moved flashes once.
 */
export function MarketFeed({ markets, servedAt, lastTurnAt, turnEveryMs }: { markets: Any[]; servedAt?: number | null; lastTurnAt?: number | null; turnEveryMs?: number }) {
  const t = useT();
  const live = markets.filter((m) => m.pSource != null);
  if (!live.length) return null;
  const perps = [...new Map(markets.filter((m) => m.perp?.spot).map((m) => [m.perp.asset, { asset: m.perp.asset, spot: m.perp.spot, venue: m.perp.venue }])).values()];
  const row = (dup: boolean) => (
    <div className="flex shrink-0 items-center" aria-hidden={dup}>
      {live.map((m) => <MarketItem key={(dup ? "b" : "a") + m.pda} m={m} dup={dup} />)}
      {perps.map((p) => <PerpItem key={(dup ? "b" : "a") + p.asset} {...p} dup={dup} />)}
    </div>
  );
  return (
    <div className="flex items-center border-b border-line bg-ink-2/50" aria-label={t("Live market feed")}>
      <span className="z-10 hidden shrink-0 items-center gap-2 border-r border-line bg-ink-2 px-4 py-2 text-[10px] uppercase tracking-[0.18em] text-src sm:flex">
        <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" aria-hidden><path d="M3 12h4l3-8 4 16 3-8h4" /></svg>
        {t("Market feed")}
      </span>
      <div className="tape relative min-w-0 flex-1 overflow-hidden">
        <div className="tape-track flex w-max">{row(false)}{row(true)}</div>
      </div>
      {/* When this data arrived (the page re-reads the desk every 45 s) and when the desk looks at the markets again. */}
      <span className="z-10 hidden shrink-0 items-center gap-3 border-l border-line bg-ink-2 px-3 py-2 md:flex">
        <RefreshRing at={servedAt ?? null} every={45_000} />
        <NextTurn lastTurnAt={lastTurnAt ?? null} everyMs={turnEveryMs ?? 300_000} />
      </span>
    </div>
  );
}
