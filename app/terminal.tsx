"use client";

import { MarketFeed } from "./ui/market-feed";
import { barOf } from "@/lib/fees";
import { copyCheck, fairFor, signedPoints } from "@/lib/copy-check";
import { sideWord } from "@/lib/explain";
import { msg, type T } from "@/lib/i18n";
import { track } from "./ui/track";
import { MarketPicker } from "./ui/market-picker";
import { NET } from "@/lib/network";
import { useEffect, useMemo, useRef, useState } from "react";
import { quoteSwap, marketState, priceAfterBuy } from "@/lib/solana/pm-amm-helpers";
import { memberMessage, type MemberPayload } from "@/lib/member";
import type { MemberStrategy } from "@/lib/types";
import { useT } from "./ui/i18n";
import { type Any, OUTCOME, ago, clock, kindOf } from "./ui/kit";
import { type History, LiveChart, type Tick } from "./ui/LiveChart";
import { Rich } from "./ui/rich";
import { DEFAULT_STAKE, DEFAULT_STRATEGY, FEE, errText, ready, useTrader, type CopyRequest, type Me } from "./visitor";
import type { PageWallet } from "./wallet-root";
import { LangSwitch } from "./ui/lang-switch";
import { WalletMenu } from "./ui/wallet-menu";
import { ModeSwitch } from "./simple";
import { Autopilot } from "./ui/autopilot";
import { Practice } from "./ui/practice";
import { ProPlan } from "./ui/pro";

interface Props {
  s: Any;
  wallet: PageWallet | null;
  me: Me | null;
  reloadMe: () => void;
  refresh: () => void;
  marketIdx: number;
  setMarketIdx: (i: number) => void;
  history: Record<string, History>;
  ticks: Record<string, Tick[]>;
  connect: (then: "stay" | "me") => void;
  goDesk: () => void;
  onPick: (id: string) => void;
  setMode: (m: "simple" | "pro") => void;
}

const c = (p: number | null | undefined, d = 1) => (p == null ? "—" : `${(p * 100).toFixed(d)}c`);
const pctTxt = (p: number | null | undefined) => (p == null ? "—" : `${(p * 100).toFixed(1)}%`);
const nowMs = () => Date.now();
/** A gap with its sign: "+2.3 pts", "-1.1 pts". */
const gapPts = (g: number, t: T) => `${g >= 0 ? "+" : ""}${signedPoints(g, t)}`;
/** The five checks as the agent book names them. Show with t(). */
const GATE_IDS: Record<string, string> = {
  freshness: msg("freshness||name of a check"), edge: msg("edge||name of a check"), sizing: msg("sizing||name of a check"), exposure: msg("exposure||name of a check"), mandate: msg("mandate||name of a check"),
};
const left = (endTs: number, t: T) => {
  const s = endTs - Math.floor(nowMs() / 1000);
  if (s <= 0) return t("closed||market state");
  const d = Math.floor(s / 86400), h = Math.floor((s % 86400) / 3600);
  return d > 0 ? t("{d}d {h}h||days and hours, short", { d, h }) : t("{h}h {m}m||hours and minutes, short", { h, m: Math.floor((s % 3600) / 60) });
};
const Panel = ({ title, right, children, className = "" }: { title: React.ReactNode; right?: React.ReactNode; children: React.ReactNode; className?: string }) => (
  <section className={`flex min-h-0 flex-col rounded-xl border border-line bg-ink-2/80 ${className}`}>
    <div className="flex h-9 shrink-0 items-center justify-between gap-2 border-b border-line px-3 text-[12px]">
      <div className="flex min-w-0 items-center gap-1">{title}</div>{right}
    </div>
    <div className="min-h-0 flex-1">{children}</div>
  </section>
);

/** My desk as a trading terminal: the market, the agent's book of decisions, your order form, and your account. */
export default function Terminal(p: Props) {
  const t = useT();
  const { s, wallet, me, marketIdx, setMarketIdx } = p;
  const markets: Any[] = s.markets;
  const m: Any = markets[Math.min(marketIdx, markets.length - 1)];
  const venueName: string = m?.venueName ?? s.venue?.name ?? "pm-AMM";
  const sourceName: string = m?.sourceName ?? s.source?.name ?? "Polymarket";
  const conn = ready(wallet);
  const vm = useMemo(() => markets.map((x) => ({ pda: x.pda, name: x.name, pSource: x.pSource })), [markets]);
  const tr = useTrader(wallet, vm, () => { p.refresh(); p.reloadMe(); });
  const book: Any[] = useMemo(() => s.receipts.filter((r: Any) => r.signal.marketPda === m?.pda), [s.receipts, m?.pda]);
  const gap = m && m.pSource != null && m.pAmm != null ? m.pSource - m.pAmm : null;
  const chartBox = useRef<HTMLDivElement>(null);
  const [chartH, setChartH] = useState(360);
  useEffect(() => {
    const el = chartBox.current; if (!el) return;
    const ro = new ResizeObserver((es) => setChartH(Math.max(Math.floor(es[0].contentRect.height) - 62, 200)));
    ro.observe(el); return () => ro.disconnect();
  }, []);
  const [tab, setTab] = useState<"positions" | "ready" | "copies" | "rules" | "autopilot" | "practice">("positions");
  const openCount = me?.matches.filter((x) => x.open).length ?? 0;

  if (!m) return <p className="p-8 text-mute">{t("No mirror market yet.")}</p>;

  return (
    <div className="flex min-h-[100dvh] flex-col gap-2 p-2 lg:h-[100dvh]">
      <div className="overflow-hidden rounded-xl border border-line"><MarketFeed markets={markets} servedAt={s.servedAt} lastTurnAt={s.lastTurnAt} turnEveryMs={s.turnEveryMs} /></div>
      {/* Top bar: who and where */}
      <header className="flex flex-wrap items-center gap-x-5 gap-y-2 rounded-xl border border-line bg-ink-2/80 px-3 py-2">
        <button onClick={p.goDesk} className="flex items-center gap-2" title={t("Miokuri's public desk")}>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/brand/miokuri-avatar-256.webp" alt="Miokuri" width={28} height={28} className="h-7 w-7 rounded-lg" />
          <span className="font-display text-[15px]">Miokuri</span>
          <span className="rounded bg-go/15 px-1.5 py-0.5 text-[10px] uppercase tracking-wider text-go">{t("My desk")}</span>
        </button>
        <MarketPicker markets={markets} receipts={s.receipts} perps={s.perps} idx={Math.min(marketIdx, markets.length - 1)} onPick={setMarketIdx} sourceName={sourceName} venueName={venueName} />
        <div className="num flex flex-wrap items-center gap-x-5 gap-y-1 text-[12px]">
          <Stat k={venueName} v={<span className="text-go">{pctTxt(m.pAmm)}</span>} />
          <Stat k={sourceName} v={<span className="text-src">{pctTxt(m.pSource)}</span>} />
          <Stat k={t("Gap||label: price difference")} v={<span className={gap == null ? "" : gap >= 0 ? "text-go" : "text-wash"}>{gap == null ? "—" : gapPts(gap, t)}</span>} />
          <Stat k={t("Closes in||label over the time left")} v={left(m.endTs, t)} />
          <Stat k={t("Agent decisions")} v={book.length} />
        </div>
        <div className="ml-auto flex items-center gap-2">
          <ModeSwitch mode="pro" setMode={p.setMode} />
          <button onClick={p.goDesk} className="rounded-lg border border-line px-3 py-1.5 text-xs text-mute hover:text-paper">{t("Public desk")}</button>
          <LangSwitch />
          <WalletMenu wallet={wallet} active onConnect={() => p.connect("stay")} />
        </div>
      </header>

      {/* Workspace */}
      <div className="grid min-h-0 flex-1 gap-2 lg:grid-cols-[minmax(0,1fr)_300px_320px] lg:grid-rows-[minmax(0,1fr)_280px]">
        <Panel title={<span className="text-paper">{t("Price · {venue} vs {source}", { venue: venueName, source: sourceName })}</span>} right={<span className="text-[11px] text-dim">{t("click a mark to open its receipt")}</span>} className="order-1 min-h-[380px] lg:order-none lg:min-h-0">
          <div ref={chartBox} className="h-full overflow-hidden px-2 pt-1">
            <LiveChart key={m.pda} market={m} receipts={s.receipts} history={p.history[m.pda] ?? null} ticks={p.ticks[m.pda] ?? []} venueName={venueName} sourceName={sourceName} picked={null} onPick={p.onPick} height={chartH} />
          </div>
        </Panel>

        <AgentBook book={book} m={m} gap={gap} className="order-3 h-[420px] lg:order-none lg:row-span-2 lg:h-auto lg:min-h-0" />

        <OrderForm {...p} m={m} tr={tr} conn={conn} book={book} className="order-2 lg:order-none lg:row-span-1" />

        <Panel className="order-4 min-h-[260px] lg:order-none lg:min-h-0" title={
          <>{(["positions", "ready", "copies", "autopilot", "practice", "rules"] as const).map((k) => (
            <button key={k} onClick={() => setTab(k)} className={`rounded-md px-2.5 py-1 ${tab === k ? "bg-ink-3 text-paper" : "text-mute hover:text-paper"}`}>
              {k === "positions" ? t("Positions") : k === "ready" ? <>{t("Ready to copy")}{openCount ? <span className="num ml-1 rounded-full bg-go px-1.5 text-[10px] text-ink">{openCount}</span> : null}</> : t(k === "copies" ? "My copies" : k === "autopilot" ? "Autopilot" : k === "practice" ? "Practice||trading with pretend money" : "Rules & favorites")}
            </button>))}</>
        }>
          <div className="h-full overflow-auto">
            {!conn ? <p className="p-4 text-[12.5px] text-mute">{t("Connect a wallet to see your positions, the decisions ready to copy and your rules. The market, the chart and the agent's book work without one.")}</p>
              : tab === "positions" ? <Positions me={me} />
              : tab === "ready" ? <ReadyTable me={me} tr={tr} markets={markets} sources={s.sources} />
              : tab === "copies" ? <Copies me={me} />
              // Same Autopilot and Practice as Simple: the two modes differ in layout, not in what you can do.
              : tab === "autopilot" ? (me && wallet ? <div className="p-2"><Autopilot wallet={wallet} me={me} reloadMe={p.reloadMe} /></div> : null)
              : tab === "practice" ? (me && wallet ? <div className="p-2"><Practice s={s} me={me} wallet={wallet} reloadMe={p.reloadMe} /><ProPlan me={me} /></div> : null)
              : me?.session ? <Rules wallet={wallet} me={me} reloadMe={p.reloadMe} sources={s.sources} />
              : <p className="p-4 text-[12.5px] text-mute">{t("Sign in with your wallet to see and change your rules: one signature, it can't move funds.")}</p>}
          </div>
        </Panel>

        <Account wallet={wallet} me={me} tr={tr} conn={conn} />
      </div>

      {/* Markets strip */}
      <footer className="num flex shrink-0 items-center gap-2 overflow-x-auto rounded-xl border border-line bg-ink-2/80 px-3 py-1.5 text-[11.5px]">
        <span className="shrink-0 uppercase tracking-wider text-dim">{t("Mirrors")}</span>
        {markets.map((x: Any, i: number) => {
          const g = x.pSource != null && x.pAmm != null ? x.pSource - x.pAmm : null;
          return (
            <button key={x.pda} onClick={() => setMarketIdx(i)} className={`shrink-0 rounded-md px-2 py-1 ${i === marketIdx ? "bg-ink-3 text-paper" : "text-mute hover:text-paper"}`}>
              {x.name.replace(/^Will /, "").replace(/\?$/, "").slice(0, 34)} <span className="text-go">{pctTxt(x.pAmm)}</span> <span className={g == null ? "" : g >= 0 ? "text-go" : "text-wash"}>{g == null ? "" : `${g >= 0 ? "+" : ""}${(g * 100).toFixed(1)}`}</span>
            </button>
          );
        })}
        <span className="ml-auto shrink-0 text-dim">{t(NET.isMainnet ? "Mainnet · real USDC" : "Devnet · test tokens")} · {t("you sign every trade")}</span>
      </footer>
    </div>
  );
}

function Stat({ k, v }: { k: string; v: React.ReactNode }) {
  return <span className="flex flex-col leading-tight"><span className="text-[10px] uppercase tracking-wider text-dim">{k}</span><span className="text-[13px] text-paper">{v}</span></span>;
}

/** The agent's decisions on this market, newest first, laid out like an order book: what it took and what it let go. */
function AgentBook({ book, m, gap, className }: { book: Any[]; m: Any; gap: number | null; className?: string }) {
  const t = useT();
  const [sel, setSel] = useState<string | null>(null);
  const rows = book.slice(0, 40);
  const max = Math.max(...rows.map((r) => Math.abs(r.risk.costs.gapGross)), 0.01);
  const picked = rows.find((r) => r.id === sel) ?? null;
  return (
    <Panel className={className} title={<span className="text-paper">{t("Agent book")}</span>} right={<span className="text-[11px] text-dim">{t("this market")}</span>}>
      <div className="flex h-full flex-col">
        <div className="num grid grid-cols-[52px_40px_1fr_1fr] gap-1 border-b border-line px-3 py-1.5 text-[10px] uppercase tracking-wider text-dim">
          <span>{t("Time||column")}</span><span>{t("Side||YES or NO")}</span><span className="text-right">{t("Gap||label: price difference")}</span><span className="text-right">{t("Cost||column: cost of copying")}</span>
        </div>
        <div className="num flex items-center justify-between border-b border-line bg-ink-3/50 px-3 py-1.5 text-[12px]">
          <span className={gap == null ? "" : gap >= 0 ? "text-go" : "text-wash"}>{gap == null ? "—" : gapPts(gap, t)}</span>
          <span className="text-[10.5px] text-dim">{t("gap now · {here} vs {source}", { here: pctTxt(m.pAmm), source: pctTxt(m.pSource) })}</span>
        </div>
        <div className="min-h-0 flex-1 overflow-auto">
          {rows.length === 0 && <p className="p-3 text-[12px] text-dim">{t("No decisions on this market yet.")}</p>}
          {rows.map((r) => {
            const o = OUTCOME[r.outcome] ?? OUTCOME.FAILED;
            const took = r.outcome === "COPIED" || r.outcome === "PAPER";
            const w = Math.min(Math.abs(r.risk.costs.gapGross) / max, 1) * 100;
            return (
              <button key={r.id} onClick={() => setSel(sel === r.id ? null : r.id)}
                className={`num relative grid w-full grid-cols-[52px_40px_1fr_1fr] gap-1 px-3 py-1 text-left text-[11.5px] hover:bg-ink-3 ${sel === r.id ? "bg-ink-3" : ""}`}>
                <span className={`absolute inset-y-0 right-0 ${took ? "bg-go/12" : "bg-wash/10"}`} style={{ width: `${w}%` }} />
                <span className="relative text-dim">{clock(r.ts)}</span>
                <span className={`relative ${r.signal.side === "yes" ? "text-go" : "text-src"}`}>{sideWord(r.signal.side, t)}</span>
                <span className={`relative text-right ${took ? "text-go" : "text-wash"}`}>{(r.risk.costs.gapGross * 100).toFixed(1)}</span>
                <span className="relative text-right text-mute">{(r.risk.costs.totalCost * 100).toFixed(1)} <span className={`ml-1 ${o.text}`}>{took ? "●" : "○"}</span></span>
              </button>
            );
          })}
        </div>
        {picked && (
          <div className="border-t border-line px-3 py-2 text-[11.5px]">
            <p className="text-paper">{picked.headline}</p>
            <p className="mt-0.5 text-dim">{picked.id} · {ago(picked.ts, t)} · {t(kindOf(picked.signal.sourceType))}</p>
            <div className="mt-1 flex flex-wrap gap-1">
              {picked.risk.gates.map((g: Any) => <span key={g.id} className={`rounded border px-1.5 text-[10px] ${g.pass ? "border-go/40 text-go" : "border-wash/40 text-wash"}`}>{g.pass ? "✓" : "✕"} {GATE_IDS[g.id] ? t(GATE_IDS[g.id]) : g.id}</span>)}
            </div>
          </div>
        )}
        <p className="border-t border-line px-3 py-1.5 text-[10.5px] text-dim">{t("● copied · ○ let go. Bars: size of the gap. Gap and cost in pts.")}</p>
      </div>
    </Panel>
  );
}

/** Buy a side yourself, at a quote read from the chain, with the agent's read next to it. */
function OrderForm({ m, tr, conn, wallet, book, me, connect, className }: Props & { m: Any; tr: ReturnType<typeof useTrader>; conn: boolean; book: Any[]; className?: string }) {
  const t = useT();
  const [side, setSide] = useState<"yes" | "no">("no");
  const [amt, setAmt] = useState<number>(me?.member.strategy?.stakeUsdc ?? DEFAULT_STAKE);
  const a = tr.accts[m.pda];
  const closed = a ? marketState(a).expired || marketState(a).resolved : false;
  const q = a && amt > 0 ? quoteSwap(a, side === "yes" ? "usdcToYes" : "usdcToNo", Math.round(amt * 1e6)) : null;
  const shares = q ? q.out / 1e6 : null;
  const avg = shares ? amt / shares : null;
  const after = a && amt > 0 ? priceAfterBuy(a, side === "yes" ? "usdcToYes" : "usdcToNo", Math.round(amt * 1e6)) : null;
  const fee = q ? q.fee / 1e6 : null;
  const fair = m.pSource == null ? null : side === "yes" ? m.pSource : 1 - m.pSource;
  const edge = avg != null && fair != null ? fair - avg : null;
  const last = book.find((r: Any) => (r.outcome === "COPIED" || r.outcome === "PAPER") && r.risk.mandate && !r.execution?.error);
  // The one copy rule every button uses (lib/copy-check), at the amount chosen here.
  const lastCheck = last ? copyCheck({ acct: a, side: last.signal.side, stake: amt, feeBps: FEE.bps, bar: barOf(last),
    fair: fairFor(m, last.signal.side), already: !!me?.copies.some((x) => x.receiptId === last.id) }, t) : null;
  const lastOpen = !!lastCheck?.ok;
  const bal = wallet?.balances?.usdc ?? 0;
  return (
    <Panel className={`min-h-[420px] lg:min-h-0 ${className ?? ""}`} title={<span className="text-paper">{t("Order||panel: buy a side")}</span>} right={<span className="text-[11px] text-dim">{t("market · {venue}||market order: bought at the current price", { venue: m.venueName ?? "pm-AMM" })}</span>}>
      <div className="flex h-full flex-col gap-3 overflow-auto p-3 text-[12.5px]">
        <div className="grid grid-cols-2 rounded-lg bg-ink-3 p-1">
          {(["yes", "no"] as const).map((k) => (
            <button key={k} onClick={() => setSide(k)} className={`rounded-md py-1.5 font-medium ${side === k ? (k === "yes" ? "bg-go text-ink" : "bg-src text-ink") : "text-mute hover:text-paper"}`}>{t("Buy {side}", { side: sideWord(k, t) })}</button>
          ))}
        </div>
        <label className="block">
          <span className="flex justify-between text-[11px] text-dim"><span>{t("Amount||money")}</span><span className="num">{t("Available {amount} {unit}", { amount: conn ? bal.toFixed(2) : "—", unit: NET.unit })}</span></span>
          <div className="mt-1 flex items-center rounded-lg border border-line bg-ink-3 px-3">
            <input type="number" min={1} max={25} step={1} value={amt} onChange={(e) => setAmt(Math.min(Math.max(Number(e.target.value) || 0, 0), 25))} className="num w-full bg-transparent py-2 text-[15px] outline-none" />
            <span className="text-[11px] text-dim">{NET.unit}</span>
          </div>
          <input type="range" min={1} max={25} step={1} value={amt || 1} onChange={(e) => setAmt(Number(e.target.value))} className="mt-2 w-full accent-[var(--go)]" />
        </label>
        <div className="num space-y-1 rounded-lg border border-line px-3 py-2 text-[12px]">
          <Row k={t("Avg price")} v={c(avg)} />
          <Row k={t("Shares")} v={shares == null ? "—" : shares.toFixed(2)} />
          <Row k={t("Fee")} v={fee == null ? "—" : `${fee.toFixed(3)} ${NET.unit}`} />
          <Row k={t("{side} price after||after your buy", { side: sideWord("yes", t) })} v={pctTxt(after)} />
          <Row k={t("Fair ({source})||the fair price, from this source", { source: m.sourceName ?? "Polymarket" })} v={c(fair)} />
          {m.solana && <Row k={t("On Solana ({venue})", { venue: m.solana.venue })} v={<a className="link" href={m.solana.url} target="_blank" rel="noreferrer">{c(side === "yes" ? m.solana.buyYes : m.solana.buyNo)}</a>} />}
          <Row k={t("Edge after costs")} v={<span className={edge == null ? "" : edge > 0.015 ? "text-go" : "text-wash"}>{edge == null ? "—" : gapPts(edge, t)}</span>} />
        </div>
        <p className="text-[11.5px] text-mute">{edge == null ? t("Reading the market…") : <Rich text={t(edge > 0.015 ? "The agent’s read: <b>this side still clears its costs</b>." : "The agent’s read: <b>this does not clear its costs</b>. It would let this go.")} tags={{ b: (x) => <span className={edge > 0.015 ? "text-go" : "text-wash"}>{x}</span> }} />}</p>
        {!conn ? (
          <button disabled={!wallet} onClick={() => connect("stay")} className="rounded-lg bg-paper py-2.5 font-medium text-ink disabled:opacity-60">{t("Connect wallet to trade")}</button>
        ) : tr.low(amt) ? (
          <button disabled={!!tr.busy} onClick={tr.getFunds} className="rounded-lg bg-hold py-2.5 font-medium text-ink disabled:opacity-60">{tr.busy === "funds" ? (NET.testMoney ? t("Getting test funds…") : "…") : t(NET.testMoney ? "Get free test funds" : "How to add USDC")}</button>
        ) : (
          <button disabled={!!tr.busy || closed || !q || amt < 1} onClick={() => tr.buy(m.pda, side, amt)} className={`rounded-lg py-2.5 font-medium text-ink disabled:opacity-50 ${side === "yes" ? "bg-go" : "bg-src"}`}>
            {tr.busy === m.pda + side ? t("Signing…") : closed ? t("Market closed") : t("Buy {side} · {amount} {unit}", { side: sideWord(side, t), amount: amt, unit: NET.unit })}
          </button>
        )}
        {last && (
          <div className="rounded-lg border border-go/30 bg-go/5 px-3 py-2">
            <p className="text-[10.5px] uppercase tracking-wider text-go">{t("Agent's last decision here")} · {last.id}</p>
            <p className="mt-0.5 text-[12px] text-paper">{last.headline}</p>
            {conn && me?.copies.some((x) => x.receiptId === last.id) ? (
              <p className="num mt-1 text-[11.5px] text-go">{t("You copied this decision ✓ · see My copies below")}</p>
            ) : conn && lastOpen ? (
              <button disabled={!!tr.busy || tr.low(amt)} onClick={() => { track("copy_sign"); if (lastCheck?.limit != null) void tr.buy(m.pda, last.signal.side, amt, { receiptId: last.id, marketPda: m.pda, side: last.signal.side, maxAvgPrice: lastCheck.limit, headline: last.headline } as CopyRequest); }}
                className="num mt-1.5 rounded-md bg-go px-2.5 py-1 text-[11.5px] font-medium text-ink disabled:opacity-50">
                {tr.busy === "copy:" + last.id ? t("Signing…") : t("Copy {side} · {amount} {unit} ≤ {limit}||copy button: at most this price a share", { side: sideWord(last.signal.side, t), amount: amt, unit: NET.unit, limit: c(lastCheck?.limit ?? null) })}
              </button>
            ) : <p className="num mt-1 text-[11px] text-dim">{lastOpen ? t("Connect to copy it.") : lastCheck?.text}</p>}
            {conn && lastOpen && FEE.bps > 0 && <p className="mt-1 text-[10.5px] text-dim">{t("Includes Miokuri's {pct}% copy fee ({fee} {unit}).", { pct: (FEE.bps / 100).toFixed(1), fee: (amt * FEE.bps / 10_000).toFixed(2), unit: NET.unit })}</p>}
          </div>
        )}
        {tr.msg && <p className="text-[11.5px] text-mute">{tr.msg.text} {tr.msg.url && <a className="link" href={tr.msg.url} target="_blank" rel="noreferrer">{t("tx ↗||link to the transaction")}</a>}</p>}
        <p className="mt-auto text-[10.5px] text-dim">{t(NET.isMainnet ? "Real USDC on mainnet." : "Devnet test tokens.")} {t("Your wallet signs the swap; slippage limit 1.5%. A copy pays Miokuri's {pct}% fee and is offered only while what's left under the fair price, at the price you pay, still clears the desk's bar.", { pct: (FEE.bps / 100).toFixed(1) })}</p>
      </div>
    </Panel>
  );
}

function Row({ k, v }: { k: string; v: React.ReactNode }) {
  return <div className="flex justify-between gap-3"><span className="text-dim">{k}</span><span className="text-paper">{v}</span></div>;
}

function Account({ wallet, me, tr, conn }: { wallet: PageWallet | null; me: Me | null; tr: ReturnType<typeof useTrader>; conn: boolean }) {
  const t = useT();
  const spent = me?.positions.reduce((a, p) => a + p.spentHere, 0) ?? 0;
  const worth = me?.positions.reduce((a, p) => a + (p.valueAtSource ?? p.valueAtAmm ?? 0), 0) ?? 0;
  const pnl = worth - spent;
  return (
    <Panel className="order-5 min-h-[200px] lg:order-none lg:min-h-0" title={<span className="text-paper">{t("Account")}</span>} right={conn ? <a className="link text-[11px] text-dim" href={`https://solscan.io/account/${wallet!.publicKey!.toBase58()}${NET.explorerSuffix}`} target="_blank" rel="noreferrer">Solscan ↗</a> : null}>
      <div className="num space-y-1.5 p-3 text-[12.5px]">
        {!conn ? <p className="text-mute">{t("No wallet connected.")}</p> : (<>
          <Row k={NET.unit} v={(wallet!.balances?.usdc ?? 0).toFixed(2)} />
          <Row k={t("SOL (fees)")} v={(wallet!.balances?.sol ?? 0).toFixed(3)} />
          <Row k={t("Positions worth||value of the positions")} v={worth.toFixed(2)} />
          <Row k={t("Spent here")} v={spent.toFixed(2)} />
          <Row k={t("P&L (unrealised)")} v={<span className={pnl >= 0 ? "text-go" : "text-wash"}>{pnl >= 0 ? "+" : ""}{pnl.toFixed(2)}</span>} />
          {tr.low(DEFAULT_STAKE) && <button disabled={!!tr.busy} onClick={tr.getFunds} className="mt-2 w-full rounded-lg border border-paper/60 py-1.5 text-xs hover:bg-paper hover:text-ink">{tr.busy === "funds" ? (NET.testMoney ? t("Getting test funds…") : "…") : t(NET.testMoney ? "Get free test funds" : "How to add USDC")}</button>}
        </>)}
      </div>
    </Panel>
  );
}

const TH = ({ children, r }: { children: React.ReactNode; r?: boolean }) => <th className={`sticky top-0 bg-ink-2 px-3 py-1.5 font-normal uppercase tracking-wider text-dim ${r ? "text-right" : "text-left"}`}>{children}</th>;
const TD = ({ children, r, className = "" }: { children: React.ReactNode; r?: boolean; className?: string }) => <td className={`px-3 py-1.5 ${r ? "text-right" : ""} ${className}`}>{children}</td>;

function Positions({ me }: { me: Me | null }) {
  const t = useT();
  if (!me) return <p className="p-4 text-[12px] text-dim">{t("Reading…||loading data")}</p>;
  if (!me.positions.length) return <p className="p-4 text-[12.5px] text-mute">{t("Nothing held yet. Buy a side or copy a decision; it shows here with its on-chain transaction.")}</p>;
  return (
    <table className="num w-full text-[12px]">
      <thead className="text-[10px]"><tr><TH>{t("Market")}</TH><TH r>{sideWord("yes", t)}</TH><TH r>{sideWord("no", t)}</TH><TH r>{t("Spent||column: money")}</TH><TH r>{t("Worth||column: value now")}</TH><TH r>{t("P&L||profit and loss")}</TH><TH>{t("From||column: which decisions the position came from")}</TH></tr></thead>
      <tbody>
        {me.positions.map((p) => {
          const w = p.valueAtSource ?? p.valueAtAmm ?? 0, pnl = w - p.spentHere;
          const from = me.copies.filter((x) => x.marketPda === p.pda);
          return (
            <tr key={p.pda} className="border-t border-line">
              <TD className="max-w-[260px] truncate text-paper">{p.name}</TD><TD r>{p.yes.toFixed(2)}</TD><TD r>{p.no.toFixed(2)}</TD><TD r>{p.spentHere.toFixed(2)}</TD><TD r>{w.toFixed(2)}</TD>
              <TD r className={pnl >= 0 ? "text-go" : "text-wash"}>{pnl >= 0 ? "+" : ""}{pnl.toFixed(2)}</TD>
              <TD className="text-dim">{from.length ? from.map((x) => x.receiptId).join(", ") : t("own trades||made by the visitor, not copied")}</TD>
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}

function ReadyTable({ me, tr, markets, sources }: { me: Me | null; tr: ReturnType<typeof useTrader>; markets: Any[]; sources: Any[] }) {
  const t = useT();
  const fairOf = (pda: string, side: "yes" | "no") => fairFor(markets.find((x) => x.pda === pda), side);
  if (!me) return <p className="p-4 text-[12px] text-dim">{t("Reading…||loading data")}</p>;
  const stake = me.member.strategy?.stakeUsdc ?? DEFAULT_STAKE;
  const open = me.matches.filter((x) => x.open);
  if (!open.length) return <p className="p-4 text-[12.5px] text-mute">{me.matches.length
    ? t("Nothing clears your rules right now ({n} missed: the price moved past the agent's limit). The desk decides every few minutes.", { n: me.matches.length })
    : t("Nothing clears your rules right now. The desk decides every few minutes.")}</p>;
  const name = (pda: string) => (markets.find((x) => x.pda === pda)?.name ?? "").replace(/^Will /, "").replace(/\?$/, "");
  const src = (id: string) => sources.find((x: Any) => x.id === id)?.label.trim() ?? id;
  return (
    <table className="num w-full text-[12px]">
      <thead className="text-[10px]"><tr><TH>{t("Decision")}</TH><TH>{t("Market")}</TH><TH>{t("Source||column: where the signal came from")}</TH><TH>{t("Side||YES or NO")}</TH><TH r>{t("Edge||column: gain left after costs")}</TH><TH r>{t("Now||column: price now")}</TH><TH r>{t("Limit||column: highest price allowed")}</TH><TH r> </TH></tr></thead>
      <tbody>
        {open.map((x) => (
          <tr key={x.id} className="border-t border-line">
            <TD className="text-dim">{x.id}</TD><TD className="max-w-[220px] truncate text-paper">{name(x.marketPda)}</TD><TD className="max-w-[160px] truncate text-mute">{x.favorite ? "★ " : ""}{src(x.sourceId)}</TD>
            <TD className={x.side === "yes" ? "text-go" : "text-src"}>{sideWord(x.side, t)}</TD><TD r className="text-go">{(x.edgeNet * 100).toFixed(1)}</TD><TD r>{c(x.priceNow)}</TD><TD r>{c(x.maxAvgPrice)}</TD>
            <TD r>{(() => {
              const ck = copyCheck({ acct: tr.accts[x.marketPda], side: x.side, stake, feeBps: FEE.bps, bar: null, fair: fairOf(x.marketPda, x.side) }, t);
              return ck.ok
                ? <button disabled={!!tr.busy || tr.low(stake)} title={t("Includes Miokuri's {pct}% copy fee ({fee} {unit})", { pct: (FEE.bps / 100).toFixed(1), fee: ck.fee.toFixed(2), unit: NET.unit })} onClick={() => { track("copy_sign"); if (ck.limit != null) void tr.buy(x.marketPda, x.side, stake, { receiptId: x.id, marketPda: x.marketPda, side: x.side, maxAvgPrice: ck.limit, headline: x.headline }); }}
                    className="rounded-md bg-go px-2.5 py-0.5 text-[11px] font-medium text-ink disabled:opacity-50">{tr.busy === "copy:" + x.id ? t("Signing…") : t("Copy {amount} +fee||copy button: amount, the fee is extra", { amount: stake })}</button>
                : <span className="text-[10.5px] text-dim" title={ck.text}>{ck.verdict === "late" ? t("too late") : ck.verdict === "gap-gone" ? t("gap gone") : "—"}</span>;
            })()}</TD>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

function Copies({ me }: { me: Me | null }) {
  const t = useT();
  if (!me) return <p className="p-4 text-[12px] text-dim">{t("Reading…||loading data")}</p>;
  if (!me.copies.length) return <p className="p-4 text-[12.5px] text-mute">{t("No copies yet. “Ready to copy” lists the agent's decisions that clear your rules.")}</p>;
  return (
    <table className="num w-full text-[12px]">
      <thead className="text-[10px]"><tr><TH>{t("Time||column")}</TH><TH>{t("Decision")}</TH><TH>{t("Side||YES or NO")}</TH><TH r>{NET.unit}</TH><TH r>{t("Agent paid")}</TH><TH r>{t("Limit||column: highest price allowed")}</TH><TH r>{t("Tx||column: link to the transaction")}</TH></tr></thead>
      <tbody>
        {me.copies.map((x) => (
          <tr key={x.tx} className="border-t border-line">
            <TD className="text-dim">{clock(x.ts)}</TD><TD className="text-paper">{x.receiptId}</TD><TD className={x.side === "yes" ? "text-go" : "text-src"}>{sideWord(x.side, t)}</TD>
            <TD r>{x.usdc.toFixed(2)}</TD><TD r>{c(x.agentAvg)}</TD><TD r>{c(x.maxAvg)}</TD>
            <TD r><a className="link" href={`https://solscan.io/tx/${x.tx}${NET.explorerSuffix}`} target="_blank" rel="noreferrer">↗</a></TD>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

/** Your rules and favorites, saved with a signed message (it cannot move funds). */
function Rules({ wallet, me, reloadMe, sources }: { wallet: PageWallet | null; me: Me | null; reloadMe: () => void; sources: Any[] }) {
  const t = useT();
  const [draft, setDraft] = useState<MemberStrategy | null>(null);
  const [favs, setFavs] = useState<Set<string> | null>(null);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState("");
  if (!wallet?.publicKey) return null;
  const saved = me?.member.strategy ?? null;
  const rules = draft ?? saved ?? DEFAULT_STRATEGY;
  const f = favs ?? new Set(me?.member.favorites ?? []);
  const dirty = draft != null || favs != null;
  const toggle = (id: string) => { const n = new Set(f); if (n.has(id)) n.delete(id); else n.add(id); setFavs(n); };
  const save = async () => {
    setBusy(true); setNote("");
    try {
      const addr = wallet.publicKey!.toBase58();
      const payload: MemberPayload = { favorites: [...f].sort(), strategy: rules };
      const ts = nowMs();
      const signature = await wallet.signMessage(memberMessage(addr, ts, payload));
      const r = await fetch("/api/me", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ wallet: addr, ts, payload, signature }) });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(j.error ?? t("desk {status}||error: the desk answered with this code", { status: r.status }));
      setDraft(null); setFavs(null); setNote(t("Saved with your wallet's signature.")); reloadMe();
    } catch (e) { setNote(t("Not saved: {why}", { why: errText((e as Error).message, t, 120) })); }
    setBusy(false);
  };
  return (
    <div className="grid gap-4 p-3 text-[12.5px] md:grid-cols-[260px_1fr]">
      <div className="space-y-2.5">
        <label className="block"><span className="text-[11px] text-dim">{t("Stake per copy ({unit})", { unit: NET.unit })}</span>
          <input type="number" min={1} max={25} value={rules.stakeUsdc} onChange={(e) => setDraft({ ...rules, stakeUsdc: Number(e.target.value) })} className="num mt-1 w-full rounded-lg border border-line bg-ink-3 px-2.5 py-1.5" /></label>
        <label className="block"><span className="text-[11px] text-dim">{t("Minimum net edge (pts)")}</span>
          <input type="number" min={1} max={15} step={0.1} value={rules.minEdgeBps / 100} onChange={(e) => setDraft({ ...rules, minEdgeBps: Math.round(Number(e.target.value) * 100) })} className="num mt-1 w-full rounded-lg border border-line bg-ink-3 px-2.5 py-1.5" /></label>
        <label className="flex items-center gap-2"><input type="checkbox" checked={rules.onlyFavorites} onChange={(e) => setDraft({ ...rules, onlyFavorites: e.target.checked })} /> {t("Only my favorite sources")}</label>
        {(dirty || !saved) && <button disabled={busy} onClick={save} className="w-full rounded-lg bg-go py-2 font-medium text-ink disabled:opacity-60">{t(busy ? "Waiting for your wallet…" : "Save (sign message)")}</button>}
        <p className="text-[11px] text-dim">{note || t(saved ? "Saved." : "Not saved: defaults in use.")} {t("The signature cannot move funds.")}</p>
      </div>
      <div className="grid content-start gap-1.5 sm:grid-cols-2">
        {sources.map((x: Any) => (
          <button key={x.id} onClick={() => toggle(x.id)} className={`flex items-center gap-2 truncate rounded-lg border px-2.5 py-1.5 text-left ${f.has(x.id) ? "border-hold/60 text-paper" : "border-line text-mute hover:text-paper"}`}>
            <span className={f.has(x.id) ? "text-hold" : "text-dim"}>{f.has(x.id) ? "★" : "☆"}</span><span className="truncate">{x.label.trim()}</span>
          </button>
        ))}
      </div>
    </div>
  );
}
