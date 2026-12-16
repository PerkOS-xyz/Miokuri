"use client";

import { MarketFeed } from "./ui/market-feed";
import { barOf } from "@/lib/fees";
import { track } from "./ui/track";
import { TwoMarketsBlock } from "./ui/two-markets";
import { seatTitle } from "@/lib/crew";
import Link from "next/link";
import { StaticIntro } from "./ui/static-intro";
import { DecisionGraph } from "./ui/decision-graph";
import { NET } from "@/lib/network";

import dynamic from "next/dynamic";
import { useCallback, useEffect, useRef, useState } from "react";
import { sideWord } from "@/lib/explain";
import { msg, type T } from "@/lib/i18n";
import { useHref, useT } from "./ui/i18n";
import { type Any, Counter, OUTCOME, Tape, ago, kindOf, pct, short } from "./ui/kit";
import { ptsText } from "./ui/live";
import { Rich } from "./ui/rich";
import { type History, LiveChart, type Tick } from "./ui/LiveChart";
import { Pass } from "./ui/Pass";
import { Funnel, Learned, Verify, hindsight } from "./ui/extras";
import { DeskFull, TrackRecord } from "./ui/record";
import { StrategyLibrary } from "./ui/library";
import { Marketplace } from "./ui/market";
import { PerpsPaper } from "./ui/perps";
import { Landing } from "./ui/landing";
import type { CopyRequest, Me } from "./visitor";
import type { PageWallet } from "./wallet-root";
import { LangSwitch } from "./ui/lang-switch";
import { WalletMenu } from "./ui/wallet-menu";
import { SESSION_EVENT, sessionChanged, shareWallet, signInWith } from "@/lib/wallets/page-wallet";
import { usePoll } from "./ui/use-poll";

const Loading = () => { const t = useT(); return <p className="text-sm text-mute">{t("Loading…")}</p>; };
const Opening = () => { const t = useT(); return <p className="p-8 text-sm text-mute">{t("Opening your desk…")}</p>; };
const Visitor = dynamic(() => import("./visitor"), { ssr: false, loading: Loading });
// One wallet connection for the whole page, loaded in the browser only.
const WalletRoot = dynamic(() => import("./wallet-root"), { ssr: false });
const Terminal = dynamic(() => import("./terminal"), { ssr: false, loading: Opening });
const SimpleDesk = dynamic(() => import("./simple"), { ssr: false, loading: Opening });

const AUTO_MIN = process.env.NEXT_PUBLIC_AUTO_TURN_MIN || "";
const RECEIPTS_PAGE = 8;
const SOURCES_PAGE = 4;
const MODE_RANK: Record<string, number> = { execute: 0, paper: 1, pending: 2, ignore: 3 };
/** Busiest first: sources the desk acts on, then by how many signals they sent. */
const bySignal = (a: Any, b: Any) => (MODE_RANK[a.mode] ?? 2) - (MODE_RANK[b.mode] ?? 2) || b.score.signals - a.score.signals;
const EVIDENCE = ["", msg("claim, no record||how solid a source's record is"), msg("backtest||how solid a source's record is"), msg("paper||how solid a source's record is: practice only"), msg("real money, per platform||how solid a source's record is"), msg("real money, on-chain||how solid a source's record is")];
/** What the desk may do with a source, as shown on its card. */
const MODE_WORD: Record<string, string> = {
  execute: msg("execute||what the desk may do with a source: copy it with funds"),
  paper: msg("paper||what the desk may do with a source: copy it on paper only"),
  pending: msg("pending||what the desk may do with a source: not decided yet"),
  ignore: msg("ignore||what the desk may do with a source: not followed"),
};
const ORDER: Record<string, string> = {
  execute: msg("<b>Trader:</b> execute {amount} {unit}, {bps} bps."),
  pass: msg("<b>Trader:</b> pass {amount} {unit}, {bps} bps.||pass: the Trader decided not to buy"),
};
/** Points with one decimal and the sign they carry: "-2.1 pts". */
const pts = (x: number, t: T) => ptsText((x * 100).toFixed(1), t);
const SLIP: Record<string, string> = { go: "var(--go)", hold: "var(--hold)", wash: "var(--wash)", dim: "var(--line)" };

async function post(t: T, path: string, body?: unknown) {
  let admin = "";
  try { admin = localStorage.getItem("perkos-agent-admin") || ""; } catch { /* private mode */ }
  const res = await fetch(path, { method: "POST", headers: { "content-type": "application/json", ...(admin ? { "x-admin-token": admin } : {}) }, body: JSON.stringify(body ?? {}) });
  const json = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(json.error || t("request failed ({status})", { status: res.status }));
  return json;
}

export default function Home() {
  const t = useT(), h = useHref();
  const [s, setS] = useState<Any>(null);
  const [busy, setBusy] = useState("");
  const [err, setErr] = useState("");
  const [auto, setAuto] = useState(false);
  const [open, setOpen] = useState<string | null>(null);
  // Receipts shown at once; the rest stay one click away so the page does not run for metres.
  const [shown, setShown] = useState(RECEIPTS_PAGE);
  const [allSources, setAllSources] = useState(false);
  const [copyReq, setCopyReq] = useState<CopyRequest | null>(null);
  const [wallet, setWallet] = useState<PageWallet | null>(null);
  const [me, setMe] = useState<Me | null>(null);
  // Which page: the agent's public desk, or the visitor's own (?view=me). The URL keeps it across refresh and back.
  const [view, setViewState] = useState<"desk" | "me">("desk");
  const afterConnect = useRef<"stay" | "me" | null>(null);
  // My desk opens in Simple (the deal in plain words); Pro is the full terminal. The choice is remembered here.
  const [mode, setModeState] = useState<"simple" | "pro">("simple");
  const setMode = useCallback((m: "simple" | "pro") => { setModeState(m); try { localStorage.setItem("perkos-agent-mode", m); } catch { /* private mode */ } }, []);
  useEffect(() => { const timer = setTimeout(() => { try { if (localStorage.getItem("perkos-agent-mode") === "pro") setModeState("pro"); } catch { /* */ } }, 0); return () => clearTimeout(timer); }, []);
  const visitorRef = useRef<HTMLElement>(null);
  const [flash, setFlash] = useState<string | null>(null);
  // Decisions that arrived since the last read: they slide in and glow once (light is data: only real new receipts).
  const seenIds = useRef<Set<string> | null>(null);
  const [fresh, setFresh] = useState<Set<string>>(new Set());
  const [call, setCall] = useState({ url: "", text: "", marketPda: "" });
  const [callSent, setCallSent] = useState(false);
  const [owner, setOwner] = useState(false);
  const [ownerBox, setOwnerBox] = useState(false);
  const [ownerMsg, setOwnerMsg] = useState("");
  const [marketIdx, setMarketIdx] = useState(0);
  const [ticks, setTicks] = useState<Record<string, Tick[]>>({});
  const [history, setHistory] = useState<Record<string, History>>({});
  const [play, setPlay] = useState<{ id: string; live: boolean; key: number } | null>(null);
  const busyRef = useRef(false);
  const seen = useRef<Set<string> | null>(null);
  const queue = useRef<{ id: string; live: boolean }[]>([]);
  const playing = useRef(false);
  const playKey = useRef(0);
  const passRef = useRef<HTMLDivElement>(null);
  const sRef = useRef<Any>(null);
  useEffect(() => { sRef.current = s; }, [s]);
  const ids = useRef<string[]>([]);
  const liveNow = useRef(false);
  const idle = useRef({ i: 0, timer: 0 as unknown as ReturnType<typeof setTimeout> });

  const next = useCallback(() => {
    clearTimeout(idle.current.timer);
    const n = queue.current.shift();
    if (!n) { playing.current = false; liveNow.current = false; return; }
    playing.current = true; liveNow.current = n.live; playKey.current += 1;
    setPlay({ ...n, key: playKey.current });
  }, []);
  // When nothing new is happening, the desk keeps showing its work: it walks back through recent receipts, marked as replays.
  const passDone = useCallback(() => {
    playing.current = false; liveNow.current = false;
    if (queue.current.length) { setTimeout(next, 900); return; }
    clearTimeout(idle.current.timer);
    idle.current.timer = setTimeout(() => {
      const list = ids.current.slice(0, 8);
      if (playing.current || queue.current.length || list.length < 2 || document.hidden) return;
      idle.current.i = (idle.current.i + 1) % list.length;
      queue.current.push({ id: list[idle.current.i], live: false });
      next();
    }, 7000);
  }, [next]);
  const replay = useCallback((id: string) => {
    clearTimeout(idle.current.timer);
    queue.current = []; playing.current = true; liveNow.current = false; playKey.current += 1;
    setPlay({ id, live: false, key: playKey.current });
    passRef.current?.scrollIntoView({ behavior: "smooth", block: "center" });
  }, []);
  const setView = useCallback((v: "desk" | "me") => {
    setViewState(v);
    const url = new URL(window.location.href);
    if (v === "me") url.searchParams.set("view", "me"); else url.searchParams.delete("view");
    if (url.toString() !== window.location.href) window.history.pushState({ view: v }, "", url);
    window.scrollTo({ top: 0 });
  }, []);
  useEffect(() => {
    const sync = () => setViewState(new URLSearchParams(window.location.search).get("view") === "me" ? "me" : "desk");
    const timer = setTimeout(sync, 0);
    window.addEventListener("popstate", sync);
    return () => { clearTimeout(timer); window.removeEventListener("popstate", sync); };
  }, []);
  /** Connect the visitor's wallet, then stay (copying one decision here) or go to My desk. */
  const connect = useCallback((then: "stay" | "me") => { afterConnect.current = then; wallet?.connect?.(); }, [wallet]);
  const addr = wallet?.publicKey?.toBase58() ?? "";
  const connected = !!addr && !!wallet && (wallet.status === "ready" || wallet.status === "error");
  // Aun's chat sits outside this page: it needs the wallet to sign in, and tells this page when it did.
  useEffect(() => {
    shareWallet({ address: connected ? addr : "", signMessage: (text) => wallet ? wallet.signMessage(text) : Promise.reject(new Error("no wallet")), connect: () => connect("stay") });
    return () => shareWallet(null);
  }, [connected, addr, wallet, connect]);
  useEffect(() => {
    if (!connected) return;
    if (afterConnect.current === "me") { const timer = setTimeout(() => setView("me"), 0); afterConnect.current = null; return () => clearTimeout(timer); }
    afterConnect.current = null;
  }, [connected, setView]);
  const lastMe = useRef("");
  /** Returns whether anything changed, so an idle page asks less often. */
  const reloadMe = useCallback(async (): Promise<boolean> => {
    if (!addr) { setMe(null); lastMe.current = ""; return false; }
    try {
      const r = await fetch(`/api/me?wallet=${addr}`, { cache: "no-store" });
      if (!r.ok) return false;
      const text = await r.text();
      if (text === lastMe.current) return false;
      lastMe.current = text;
      setMe({ ...JSON.parse(text), fetchedAt: Date.now() });
      return true;
    } catch { return false; }
  }, [addr]);
  usePoll(reloadMe, 20_000, 60_000);
  useEffect(() => {
    const again = () => void reloadMe();
    window.addEventListener(SESSION_EVENT, again);
    return () => window.removeEventListener(SESSION_EVENT, again);
  }, [reloadMe]);

  // Sign in with the wallet: one signature (it can't move funds) so the desk shows this wallet's private data to this
  // browser only. Asked once when a wallet connects; if declined, a small prompt stays until the visitor signs.
  const [signing, setSigning] = useState(false);
  const [signInMsg, setSignInMsg] = useState("");
  const askedFor = useRef("");
  const signIn = useCallback(async () => {
    if (!wallet?.signMessage || !addr) return;
    setSigning(true); setSignInMsg("");
    try {
      await signInWith({ address: addr, signMessage: (text) => wallet.signMessage(text) });
      await reloadMe();
    } catch (e) {
      setSignInMsg(/reject|declin|cancel/i.test((e as Error).message) ? t("You declined the sign-in. Your desk stays hidden until you sign.") : t((e as Error).message.split("\n")[0]).slice(0, 140));
    } finally { setSigning(false); }
  }, [wallet, addr, reloadMe, t]);
  useEffect(() => {
    if (!me || me.session !== false || !addr || askedFor.current === addr || !(wallet?.status === "ready")) return;
    askedFor.current = addr;
    const timer = setTimeout(() => { void signIn(); }, 0);
    return () => clearTimeout(timer);
  }, [me, addr, wallet?.status, signIn]);
  // Disconnecting signs this browser out (only on a real disconnect, not while the wallet is still reconnecting).
  const prevAddr = useRef("");
  useEffect(() => {
    if (prevAddr.current && !addr) void fetch("/api/session", { method: "DELETE" }).catch(() => undefined).then(sessionChanged);
    prevAddr.current = addr;
  }, [addr]);

  /** "Copy this decision": open the copy card for this receipt's market and side; the copy check sets the price limit. */
  useEffect(() => {
    const ids: string[] = (s?.receipts ?? []).map((r: Any) => r.id);
    if (!ids.length) return;
    const before = seenIds.current;
    seenIds.current = new Set(ids);
    if (!before) return; // the first read is not "new"
    const added = ids.filter((id) => !before.has(id));
    if (!added.length) return;
    const t0 = setTimeout(() => setFresh(new Set(added)), 0);
    const t1 = setTimeout(() => setFresh(new Set()), 6000);
    return () => { clearTimeout(t0); clearTimeout(t1); };
  }, [s?.receipts]);

  // Funnel: one home view per page load, one "connect" per wallet address.
  useEffect(() => { track("home_view"); }, []);
  const trackedAddr = useRef("");
  useEffect(() => { if (connected && addr && trackedAddr.current !== addr) { trackedAddr.current = addr; track("connect"); } }, [connected, addr]);

  const copyDecision = useCallback((r: Any) => {
    setCopyReq({ receiptId: r.id, marketPda: r.signal.marketPda, side: r.signal.side, maxAvgPrice: r.risk.mandate.maxAvgPrice, headline: r.headline, bar: barOf(r), copiedBy: r.copiedBy ?? 0 });
    // The panel may not be on the page yet (the desk is still loading): try for a few seconds.
    let tries = 0;
    const go = () => { if (visitorRef.current) visitorRef.current.scrollIntoView({ behavior: "smooth", block: "start" }); else if (++tries < 40) setTimeout(go, 150); };
    setTimeout(go, 60);
  }, []);
  // "Copy this trade" from a shared receipt page lands here as /?copy=<id>: open that buy, ready to sign.
  useEffect(() => {
    const url = new URL(window.location.href);
    const id = url.searchParams.get("copy");
    if (!id || !/^r\d{1,7}-\d{1,9}$/.test(id)) return;
    url.searchParams.delete("copy");
    window.history.replaceState(window.history.state, "", url);
    void fetch(`/api/receipt/${id}`).then((x) => x.json()).then((j) => {
      const r = j?.canonical ? JSON.parse(j.canonical) : null;
      if (r && (r.outcome === "COPIED" || r.outcome === "PAPER") && r.risk?.mandate && !r.execution?.error) copyDecision({ ...r, id, copiedBy: j.copiedBy ?? 0 });
    }).catch(() => undefined);
  }, [copyDecision]);

  const pick = useCallback((id: string) => {
    // A receipt picked from the tape may be further down than the list shows: show enough to include it.
    const at = sRef.current?.receipts.findIndex((r: Any) => r.id === id) ?? -1;
    if (at >= 0) setShown((n) => Math.max(n, Math.ceil((at + 1) / RECEIPTS_PAGE) * RECEIPTS_PAGE));
    setOpen(id); setFlash(id);
    setTimeout(() => document.getElementById(`slip-${id}`)?.scrollIntoView({ behavior: "smooth", block: "center" }), 60);
    setTimeout(() => setFlash(null), 1800);
  }, []);

  const lastState = useRef("");
  /** Returns whether the desk changed (a turn, a receipt, a price), so an idle page asks less often. */
  const refresh = useCallback(async (): Promise<boolean> => {
    try {
      const res = await fetch("/api/state", { cache: "no-store" });
      const json = await res.json();
      if (json.error) { setErr(json.error); return false; }
      const mark = [json.turn, json.killSwitch, json.receipts?.length, json.receipts?.[0]?.id, ...(json.markets ?? []).map((m: Any) => `${m.pAmm}/${m.pSource}`)].join("|");
      const changed = mark !== lastState.current;
      lastState.current = mark;
      setS(json);
      const readAt = Date.now();
      setTicks((prev) => {
        const out = { ...prev };
        for (const m of json.markets) out[m.pda] = [...(prev[m.pda] ?? []), { t: readAt, venue: m.pAmm, source: m.pSource }].slice(-600);
        return out;
      });
      const now: string[] = json.receipts.map((r: Any) => r.id);
      ids.current = now;
      if (!seen.current) {
        seen.current = new Set(now);
        if (now[0]) queue.current.push({ id: now[0], live: false });
      } else {
        const fresh = now.filter((x) => !seen.current!.has(x)).reverse();
        if (fresh.length) {
          queue.current = queue.current.filter((q) => q.live); // a fresh decision goes ahead of any replay
          for (const id of fresh) { seen.current.add(id); queue.current.push({ id, live: true }); }
          if (queue.current.length > 5) queue.current = queue.current.slice(-5);
          idle.current.i = 0;
          if (!liveNow.current) playing.current = false;
        }
      }
      if (!playing.current && queue.current.length) next();
      return changed;
    } catch (e) { setErr((e as Error).message); return false; }
  }, [next]);

  const act = useCallback(async (label: string, fn: () => Promise<unknown>) => {
    if (busyRef.current) return;
    busyRef.current = true; setBusy(label); setErr("");
    try { await fn(); } catch (e) { setErr((e as Error).message); }
    busyRef.current = false; setBusy("");
    await refresh();
  }, [refresh]);

  const unlock = async (token: string) => {
    const res = await fetch("/api/owner", { method: "POST", headers: { "x-admin-token": token } }).then((r) => r.json()).catch(() => ({ ok: false }));
    if (!res.ok) { setOwnerMsg(t("That key does not match.")); return; }
    try { localStorage.setItem("perkos-agent-admin", token); } catch { /* private mode */ }
    setOwner(true); setOwnerBox(false); setOwnerMsg("");
  };

  // Every 8 s while the desk is moving, easing to 30 s while it is quiet; paused in a hidden tab.
  usePoll(refresh, 8000, 30_000);
  useEffect(() => { const timer = setTimeout(() => {
    try {
      if (localStorage.getItem("perkos-agent-admin")) setOwner(true);
    } catch { /* private mode */ }
  }, 0); return () => clearTimeout(timer); }, []);
  useEffect(() => {
    if (!auto) return;
    const timer = setInterval(() => act("turn", () => post(t, "/api/turn")), 45_000);
    return () => clearInterval(timer);
  }, [auto, act, t]);

  const pda: string = s?.markets?.[Math.min(marketIdx, Math.max((s?.markets?.length ?? 1) - 1, 0))]?.pda ?? "";
  const turn: number = s?.turn ?? 0;
  useEffect(() => {
    if (!pda) return;
    let off = false;
    const load = async () => {
      try {
        const res = await fetch(`/api/history?market=${pda}`, { cache: "no-store" });
        if (!res.ok || !(res.headers.get("content-type") || "").includes("json")) return;
        const json = await res.json();
        if (!off && json && !json.error) setHistory((prev) => ({ ...prev, [pda]: json }));
      } catch { /* the chart falls back to what the receipts recorded */ }
    };
    const first = setTimeout(load, 0);
    const timer = setInterval(() => { if (document.visibilityState !== "hidden") void load(); }, 45_000);
    return () => { off = true; clearTimeout(first); clearInterval(timer); };
  }, [pda, turn]);

  // Before the live desk loads (and in the HTML search engines and AI assistants read): what Miokuri is, in words.
  if (!s) return <StaticIntro err={err} />;

  const noSol = s.wallet.sol < 0.01;
  const hasMarkets = s.markets.length > 0;
  const visitorMarkets = s.markets.map((x: Any) => ({ pda: x.pda, name: x.name, pSource: x.pSource, perp: x.perp ?? null }));
  const visitorSources = s.sources.map((x: Any) => ({ id: x.id, label: x.label, type: x.type, url: x.url, signals: x.score?.signals ?? 0 }));
  const readyCount = me?.matches.filter((x) => x.open).length ?? 0;
  const canAdmin = s.adminOpen || owner;
  // With real money a pasted call is the owner's: strangers must not choose what the desk reads. A turn always is.
  const canCall = !NET.isMainnet || canAdmin;
  const m = hasMarkets ? s.markets[Math.min(marketIdx, s.markets.length - 1)] : null;
  const venueName: string = m?.venueName ?? s.venue?.name ?? "pm-AMM";
  const sourceName: string = m?.sourceName ?? s.source?.name ?? "Polymarket";
  const gap = m && m.pSource != null && m.pAmm != null ? m.pSource - m.pAmm : null;
  const playReceipt = play ? s.receipts.find((r: Any) => r.id === play.id) ?? null : null;
  const working = busy === "turn" || busy === "call";

  return (
    <>
      <WalletRoot onWallet={setWallet} />
      {connected && me && me.session === false && (
        <div className="fixed bottom-4 left-1/2 z-50 w-[min(560px,calc(100vw-2rem))] -translate-x-1/2 rounded-2xl border border-src/40 bg-ink-2 px-4 py-3 shadow-[0_18px_40px_rgb(0_0_0/0.5)]" role="status">
          <div className="flex flex-wrap items-center gap-3">
            <p className="min-w-0 flex-1 text-[13px] leading-snug text-mute">
              <span className="text-paper">{t("Sign in to open your desk.")}</span> {t("One signature proves this wallet is yours; it can't move funds or change settings.")}
              {signInMsg && <span className="mt-1 block text-[12px] text-wash">{signInMsg}</span>}
            </p>
            <button onClick={() => void signIn()} disabled={signing} className="shrink-0 rounded-xl bg-paper px-4 py-2 text-[13px] font-medium text-ink disabled:opacity-60">{signing ? t("Check your wallet…") : t("Sign in")}</button>
          </div>
        </div>
      )}
      {view === "me" && hasMarkets && mode === "simple" ? (
        <SimpleDesk s={s} wallet={wallet} me={me} reloadMe={reloadMe} refresh={refresh} marketIdx={marketIdx} setMarketIdx={setMarketIdx}
          connect={connect} goDesk={() => setView("desk")} setMode={setMode} />
      ) : view === "me" && hasMarkets ? (
        <Terminal setMode={setMode} s={s} wallet={wallet} me={me} reloadMe={reloadMe} refresh={refresh} marketIdx={marketIdx} setMarketIdx={setMarketIdx}
          history={history} ticks={ticks} connect={connect} goDesk={() => setView("desk")} onPick={(id) => { setView("desk"); setTimeout(() => pick(id), 300); }} />
      ) : (<>
      <MarketFeed markets={s.markets ?? []} servedAt={s.servedAt} lastTurnAt={s.lastTurnAt} turnEveryMs={s.turnEveryMs} />
      <Tape receipts={s.receipts} onPick={pick} fresh={fresh} />
      <main className="mx-auto max-w-[1280px] px-5 pb-24 pt-6">
        {/* Identity */}
        <header className="flex flex-wrap items-center gap-x-4 gap-y-3">
          <button onClick={() => setView("desk")} className="flex min-w-0 items-center gap-3 text-left" title={t("Miokuri's public desk")}>
            <span className={`relative shrink-0 ${view === "me" ? "h-10 w-10" : "h-16 w-16"}`}>
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src="/brand/miokuri-avatar-256.webp" alt={t("{name}, the agent", { name: s.brand.name })} width={64} height={64} className="h-full w-full rounded-2xl border border-line object-cover" />
              <span className={`seal absolute -bottom-1.5 -right-1.5 grid place-items-center font-display ${view === "me" ? "h-5 w-5 text-[11px]" : "h-6 w-6 text-[13px]"}`} title={s.brand.kanji}>{s.brand.seal}</span>
            </span>
            {view === "me" ? (
              <span className="font-display text-xl">{s.brand.name}</span>
            ) : (
              <span className="min-w-0">
                <span className="block font-display text-[22px] leading-tight tracking-wide sm:text-[28px] sm:leading-none">{s.brand.name} <span className="text-mute">· {t(s.brand.descriptor)}</span></span>
                <span className="mt-1.5 block text-[13px] text-mute"><span className="text-paper">Solana {NET.label}</span> · <span className="font-display">{s.brand.kanji}</span> {t(s.brand.meaning)}</span>
              </span>
            )}
          </button>
          {hasMarkets && (
            <nav className="ml-auto flex rounded-xl border border-line p-1 text-[13px]" aria-label={t("Pages||name of the page menu, for screen readers")}>
              <button onClick={() => setView("desk")} aria-current={view === "desk" ? "page" : undefined}
                className={`rounded-lg px-3.5 py-1.5 ${view === "desk" ? "bg-ink-3 text-paper" : "text-mute hover:text-paper"}`}>Miokuri</button>
              <button onClick={() => setView("me")} aria-current={view === "me" ? "page" : undefined}
                className={`relative rounded-lg px-3.5 py-1.5 ${view === "me" ? "bg-go font-medium text-ink" : "text-mute hover:text-paper"}`}>
                {t("My desk")}{connected && readyCount > 0 && <span className={`num ml-1.5 rounded-full px-1.5 text-[10.5px] ${view === "me" ? "bg-ink text-go" : "bg-go text-ink"}`}>{readyCount}</span>}
              </button>
            </nav>
          )}
          <div className={`flex flex-wrap items-center justify-end gap-2 ${hasMarkets ? "" : "ml-auto"}`}>
            <LangSwitch />
            <WalletMenu wallet={wallet} onOpenDesk={() => setView("me")} onConnect={() => connect("me")} />
            {canAdmin && <button onClick={() => act("kill", () => post(t, "/api/kill", { on: !s.killSwitch }))}
              className={`rounded-xl border px-3 py-2 text-xs ${s.killSwitch ? "border-alert bg-alert text-white" : "border-line text-mute hover:text-paper"}`}>
              {s.killSwitch ? t("Kill switch ON") : t("Kill switch")}
            </button>}
            {!canAdmin && s.killSwitch && <span className="rounded-xl border border-alert/60 px-3 py-2 text-xs text-alert">{t("Paused by operator")}</span>}
          </div>
        </header>


        {!connected ? (
          <Landing s={s} onTry={() => connect("me")} onTest={() => { afterConnect.current = "me"; wallet?.useBrowser?.(); }} onWatch={() => document.getElementById("desk-live")?.scrollIntoView({ behavior: "smooth", block: "start" })}
            onOpenMarket={(i) => { setMarketIdx(i); setView("me"); }} />
        ) : (
        /* What it is, and the number that says it */
        <section className="mt-10 grid gap-8 lg:grid-cols-[1.2fr_1fr] lg:items-end">
          <div>
            <p className="font-display text-[30px] leading-[1.22] sm:text-[42px]"><Rich text={t("It tells you when <em>not</em> to copy a signal, and proves it.")} tags={{ em: (c) => <em className="text-sol not-italic">{c}</em> }} /></p>
            <p className="mt-4 max-w-xl text-sm leading-relaxed text-mute">{t(s.brand.tagline)} {t("Each one is hashed and written to Solana {net}, so a no is as verifiable as a trade.", { net: NET.label })}</p>
            <Link href={h("/x")} className="mt-4 inline-block rounded-xl border border-line px-4 py-2.5 text-[13.5px] text-paper hover:border-paper/60">{t("Copy X-ray: paste a trade you saw, see what copying it costs now →")}</Link>
          </div>
          <div className="lg:justify-self-end">
            <p className="font-display text-[22px] leading-none text-mute">
              <Rich text={t("<n/> of <total/> distinct trades let go, all time")} tags={{
                n: () => <span className="text-sol text-[64px] leading-none"><Counter plain value={s.totals.cases?.letGo ?? s.totals.refused} /></span>,
                total: () => <span className="text-paper"><Counter value={s.totals.cases?.all ?? s.totals.receipts} /></span>,
              }} />
            </p>
            <div className="mt-4 grid grid-cols-2 gap-x-7 gap-y-3 sm:grid-cols-4">
              <Stat k={t("Copied on-chain")} v={<Counter value={s.totals.copied} />} />
              <Stat k={t("Deployed||money put into trades so far")} v={<><Counter value={s.totals.spentUsdc} decimals={2} /> <span className="text-[11px] text-dim">{NET.unit}</span></>} />
              <Stat k={t("Visitor trades")} v={<Counter value={s.totals.visitorTrades} />} />
              <Stat k={t("Inference cost||what running the AI models has cost")} v={<Counter value={s.totals.inferenceUsd} decimals={4} prefix="$" />} />
            </div>
            <a className="num mt-4 inline-flex items-center gap-2 rounded-lg border border-line px-3 py-1.5 text-xs text-mute hover:text-paper" href={s.wallet.explorer} target="_blank" rel="noreferrer" title={t("The agent's own wallet on Solscan ({net})", { net: NET.label })}>
              <span className="live-dot inline-block h-1.5 w-1.5 rounded-full" style={{ background: "var(--sol)" }} /><span className="text-dim">{t("Agent wallet")}</span> {short(s.wallet.address)} · {s.wallet.usdc.toFixed(0)} {NET.unit} · {s.wallet.sol.toFixed(2)} SOL ↗
            </a>
          </div>
        </section>
        )}
        {connected && <TrackRecord s={s} />}
        {connected && <StrategyLibrary s={s} onPractice={() => { setView("me"); window.scrollTo({ top: 0, behavior: "smooth" }); }} />}
        {connected && (s.market?.strategies?.length ?? 0) > 0 && <Marketplace s={s} wallet={wallet} me={me} reloadMe={reloadMe} />}

        {(err || s.warnings.length > 0 || noSol || !s.llmLive || s.readOnly) && (
          <section className="mt-6 space-y-2 text-[13px]">
            {err && <p className="rounded-xl border border-alert/50 bg-alert/10 px-4 py-2.5 text-paper">{t(err)}</p>}
            {s.readOnly && <p className="rounded-xl border border-accent/50 bg-accent/10 px-4 py-2.5 text-paper">{t("This deployment is showing the desk's recorded history. Live turns and visitor trades open once its shared store is connected.")}</p>}
            {noSol && <p className="rounded-xl border border-accent/50 bg-accent/10 px-4 py-2.5 text-paper"><Rich text={t(NET.isMainnet
              ? "The agent wallet has no SOL for fees. Send a little SOL to <a>{address}</a>, then run a turn."
              : "The agent wallet has no devnet SOL for fees. Send a little devnet SOL to <a>{address}</a>, then run a turn.", { address: s.wallet.address })} tags={{ a: (c) => <span className="num">{c}</span> }} /></p>}
            {!s.llmLive && <p className="rounded-xl border border-line px-4 py-2.5 text-mute">{t("No model key is set: Scout, Strategist, Trader and Auditor are running on their rule-based fallbacks. Risk never uses a model.")}</p>}
            {s.warnings.map((w: string) => <p key={w} className="rounded-xl border border-line px-4 py-2.5 text-mute">{t(w)}</p>)}
          </section>
        )}

        {/* Live: the market on the left, the desk deciding on the right */}
        <section id="desk-live" className="mt-8 grid scroll-mt-6 gap-4 lg:grid-cols-[1.4fr_1fr]">
          <div className="panel min-w-0 px-4 py-4 sm:px-5">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div className="min-w-0">
                <div className="flex items-center gap-2 text-[10.5px] uppercase tracking-[0.14em] text-dim"><span className="live-dot h-1.5 w-1.5 rounded-full bg-go" />{t("Mirror market · live")}</div>
                {m ? <h2 className="mt-1.5 font-display text-[21px] leading-snug">{m.name}</h2> : <h2 className="mt-1.5 font-display text-[21px]">{t("No mirror market yet")}</h2>}
              </div>
              <div className="flex items-center gap-2">
                {s.markets.length > 1 && (
                  <select value={marketIdx} onChange={(e) => setMarketIdx(Number(e.target.value))} className="rounded-lg border border-line bg-ink-3 px-2 py-1.5 text-xs">
                    {s.markets.map((x: Any, i: number) => <option key={x.pda} value={i}>{x.name.slice(0, 48)}</option>)}
                  </select>
                )}
                {canAdmin && <button disabled={!!busy || noSol} onClick={() => act("mirror", () => post(t, "/api/mirror"))} className="rounded-lg border border-line px-3 py-1.5 text-xs text-mute hover:text-paper">{busy === "mirror" ? t("Opening…||a market is being opened") : t("Open a mirror")}</button>}
              </div>
            </div>
            {m ? (
              <>
                <div className="mt-4 grid grid-cols-3 gap-3 border-y border-line py-3">
                  <Big k={venueName} v={m.pAmm} tone="text-go" />
                  <Big k={sourceName} v={m.pSource} tone="text-src" />
                  <div><div className="label">{t("Gap to close")}</div><div className="num mt-1 text-[26px] leading-none">{gap == null ? "—" : <Counter value={gap * 100} decimals={1} prefix={gap > 0 ? "+" : ""} suffix={ptsText("", t)} />}</div></div>
                </div>
                <div className="mt-3">
                  <LiveChart key={m.pda} market={m} receipts={s.receipts} history={history[m.pda] ?? null} ticks={ticks[m.pda] ?? []} venueName={venueName} sourceName={sourceName} picked={open} onPick={pick} />
                </div>
                <p className="mt-3 text-[11.5px] leading-relaxed text-dim">{t("A {source} question, re-opened on {venue} at {price}%: {note}. The gap is real drift. Resolution is manual by the agent, following the source's rule.", { source: sourceName, venue: venueName, price: (m.initialPriceBps / 100).toFixed(1), note: m.openedAt.note })}</p>
                <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-xs">
                  <a className="link" href={m.venueUrl ?? m.ammUrl} target="_blank" rel="noreferrer">{t("Trade on {venue}", { venue: venueName })}</a>
                  <a className="link" href={m.sourceUrl ?? m.polymarketUrl} target="_blank" rel="noreferrer">{t("{source} source||link to the original question", { source: sourceName })}</a>
                  <a className="link" href={m.explorer} target="_blank" rel="noreferrer">Solscan</a>
                </div>
              </>
            ) : <p className="mt-4 text-sm text-mute">{t("Opening one picks a liquid question from the source and seeds it with {amount} {unit}.", { amount: s.rails.mirrorDepositUsdc, unit: NET.unit })}</p>}
          </div>

          <div ref={passRef} className="panel min-w-0 px-4 py-4 sm:px-5">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <div className="text-[10.5px] uppercase tracking-[0.14em] text-dim">{t("The desk · five seats")}</div>
                <h2 className="mt-1.5 font-display text-[21px] leading-snug">{t("One signal, seat by seat")}</h2>
              </div>
              <div className="flex items-center gap-3">
                {canAdmin && <label className="flex items-center gap-1.5 text-[11px] text-mute"><input type="checkbox" checked={auto} onChange={(e) => setAuto(e.target.checked)} className="accent-[var(--go)]" />{t("every 45s||run a turn every 45 seconds")}</label>}
                {canAdmin && <button disabled={!!busy || !hasMarkets} onClick={() => act("turn", () => post(t, "/api/turn"))}
                  className="btn-sol rounded-xl px-4 py-2 text-sm font-semibold">{busy === "turn" ? t("Working…") : t("Run turn {n}", { n: s.turn + 1 })}</button>}
              </div>
            </div>
            <p className="mt-1 text-xs text-mute">{t("Each seat has its own job and permissions: the Strategist and the Auditor use AI models, the Scout, Risk and the Trader run on fixed rules. Only the Trader can spend.")}{AUTO_MIN ? ` ${t("The desk runs a turn on its own every {n} minutes.", { n: AUTO_MIN })}` : ""}</p>
            <div className="mt-3">
              <Pass key={play?.key ?? 0} fleet={s.fleet} receipt={working && !play?.live ? null : playReceipt} live={!!play?.live} working={working} seal={s.brand.seal} sources={s.sources} onDone={passDone} />
            </div>
          </div>
        </section>

        {/* The crew: one face per seat, Miokuri in the middle */}
        <section className="panel mt-4 overflow-hidden"><div className="bg-[#3e0376]">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/brand/miokuri-crew-1200.webp" alt={t("The Miokuri crew: Hikari the Scout with a spyglass, Kenji the Strategist with a go board, Miokuri, Rin the Trader with the key card, Tadashi the Auditor with ledger and stamp, and Aun, the Risk seat, a stone komainu at five gate posts")} width={1200} height={800} loading="lazy" className="mx-auto block aspect-[3/2] max-h-[460px] w-full object-contain" /></div>
          <div className="grid grid-cols-3 gap-x-4 gap-y-1.5 px-4 py-3 text-[11.5px] text-mute sm:grid-cols-6 sm:px-5">
            {[[seatTitle("scout", t), t("reads the sources||what this crew member does"), "#03E1FF"], [seatTitle("strategist", t), t("sets who to follow||what this crew member does"), "#9945FF"], [s.brand.name, t("the desk itself||what Miokuri is in the crew"), "#9945FF"], [seatTitle("trader", t), t("only one who spends||what this crew member does"), "#14F195"], [seatTitle("auditor", t), t("stamps every receipt||what this crew member does"), "#DC1FFF"], [seatTitle("risk", t), t("five gates, no model||what this crew member does"), "#a8a29e"]].map(([n, j, c]) => (
              <div key={n}><span className="mr-1.5 inline-block h-1.5 w-1.5 rounded-full align-middle" style={{ background: c }} /><span className="text-paper">{n}</span> · {j}</div>
            ))}
          </div>
        </section>

        {(s.markets ?? []).filter((m: Any) => m.perp).slice(0, 3).map((m: Any) => <TwoMarketsBlock key={m.pda} data={m.perp} />)}
        <PerpsPaper perps={s.perps} />

        {s.receipts.length > 0 && (
          <section className="panel mt-4 px-4 py-4 sm:px-5">
            <div className="mb-3 flex flex-wrap items-baseline justify-between gap-2">
              <h2 className="font-display text-lg">{t("Where signals stop")}</h2>
              <span className="text-[11px] text-dim">{t("last {n} decisions on record · every gate is fixed code, not a model", { n: s.receipts.length })}</span>
            </div>
            <Funnel receipts={s.receipts} />
          </section>
        )}

        {s.receipts.length > 0 && (
          <section className="panel mt-4 px-4 py-4 sm:px-5">
            <div className="mb-1 flex flex-wrap items-baseline justify-between gap-2">
              <h2 className="font-display text-lg">{t("Decision graph")}</h2>
              <span className="text-[11px] text-dim">{t("one column per receipt · tap one to check it")}</span>
            </div>
            <DecisionGraph s={s} compact />
          </section>
        )}

        <div className="mt-8 grid gap-6 lg:grid-cols-[0.95fr_1.25fr]">
          <div className="min-w-0 space-y-5">
            {hasMarkets && (
              <section ref={visitorRef} className="panel scroll-mt-6 px-4 py-4 sm:px-5">
                <h2 className="font-display text-lg">{t("Trade the mirrors")}</h2>
                <p className="mt-1 text-[13px] text-mute">{t("Buy a side yourself, or copy one of the agent's buys while it still beats its costs at the price you'd pay (by the same bar Miokuri asked of itself).")} {t(NET.testMoney ? "Test funds, and you sign every trade." : "Your own USDC, and you sign every trade.")}</p>
                <div className="mt-3">
                  <Visitor view="panel" wallet={wallet} me={me} reloadMe={reloadMe} markets={visitorMarkets} sources={visitorSources} copy={copyReq} onCopyDone={() => setCopyReq(null)} onTrade={() => { refresh(); reloadMe(); }} connect={connect} goMe={() => setView("me")} />
                </div>
              </section>
            )}

            {hasMarkets && canCall && (
              <section className="panel px-4 py-4 sm:px-5">
                <h2 className="font-display text-lg">{t("Should I copy this call?")}</h2>
                <p className="mt-1 text-[13px] text-mute">{t("Paste a post from X. The Scout structures it, Risk prices the copy, and you get a receipt either way.")}</p>
                <select value={call.marketPda || s.markets[0].pda} onChange={(e) => setCall({ ...call, marketPda: e.target.value })} className="mt-3 w-full rounded-lg border border-line bg-ink-3 px-3 py-2 text-sm">
                  {s.markets.map((x: Any) => <option key={x.pda} value={x.pda}>{x.name}</option>)}
                </select>
                <input value={call.url} onChange={(e) => setCall({ ...call, url: e.target.value })} placeholder="https://x.com/handle/status/…" className="mt-2 w-full rounded-lg border border-line bg-ink-3 px-3 py-2 text-sm placeholder:text-dim" />
                <textarea value={call.text} onChange={(e) => setCall({ ...call, text: e.target.value })} rows={3} placeholder={t("Text of the post")} className="mt-2 w-full rounded-lg border border-line bg-ink-3 px-3 py-2 text-sm placeholder:text-dim" />
                <button disabled={!!busy || call.text.trim().length < 8} onClick={() => act("call", async () => { await post(t, "/api/call", { ...call, marketPda: call.marketPda || s.markets[0].pda }); setCall({ url: "", text: "", marketPda: call.marketPda }); setCallSent(true); if (canAdmin) await post(t, "/api/turn"); })}
                  className="mt-2 rounded-lg border border-paper/60 px-3 py-2 text-sm hover:bg-paper hover:text-ink">{busy === "call" ? t("Desk is working…") : t("Send to the desk")}</button>
                {callSent && <p className="mt-2 text-[12.5px] text-go" role="status">{t("Sent. The crew reads it on its next turn, within about five minutes.")}</p>}
              </section>
            )}

            <section className="panel px-4 py-4 sm:px-5">
              <div className="flex items-center justify-between">
                <h2 className="font-display text-lg">{s.strategy ? t("Strategy v{n}", { n: s.strategy.version }) : t("Strategy||the rules the Strategist wrote")}</h2>
                <span className="label">{t("written by the Strategist")}</span>
              </div>
              {s.strategy ? (
                <>
                  <p className="mt-2 text-[13.5px] leading-relaxed text-paper/90">{s.strategy.thesis}</p>
                  <div className="num mt-3 flex flex-wrap gap-x-5 gap-y-1 text-xs text-mute">
                    <span>{t("net edge ≥ {points}", { points: ptsText((s.strategy.minEdgeBps / 100).toFixed(1), t) })}</span><span>{s.strategy.kellyFraction.toFixed(2)}× Kelly</span>
                    <span>{t("max {amount} {unit} / trade", { amount: s.rails.maxTradeUsdc, unit: NET.unit })}</span><span>{t("max {amount} / day", { amount: s.rails.maxDailySpendUsdc })}</span>
                  </div>
                  <p className="mt-2 text-[11.5px] text-dim">
                    {s.judge?.live
                      ? <Rich text={t("Pasted calls are judged by <b>{judge}</b>: a side needs 80% probability before it can become a trade.", { judge: s.judge.name })} tags={{ b: (c) => <span className="text-paper">{c}</span> }} />
                      : t("Pasted calls are judged by rules (no judge key set): a side needs 80% probability before it can become a trade.")}
                  </p>
                </>
              ) : <p className="mt-2 text-sm text-mute">{t("The Strategist writes the first version on the next turn.")}</p>}
            </section>

            <Learned learning={s.learning} />

            <section>
              <h2 className="font-display text-xl">{t("Sources||where the desk gets its signals")}</h2>
              <p className="mt-1 text-[13px] text-mute">{t("Scored only on signals captured after the agent started following them.")}</p>
              <div className="mt-3 space-y-2">
                {s.sources.length === 0 && <div className="panel px-4 py-4 text-sm text-mute">{t("Sources appear when a mirror market opens.")}</div>}
                {[...s.sources].sort(bySignal).slice(0, allSources ? s.sources.length : SOURCES_PAGE).map((x: Any) => (
                  <div key={x.id} className="panel px-4 py-3">
                    <div className="flex items-start justify-between gap-3">
                      <a className="link text-sm" href={x.url || undefined} target="_blank" rel="noreferrer">{x.label}</a>
                      <div className="flex shrink-0 gap-1.5 text-[10px] uppercase tracking-wider">
                        {x.promo && <span className="rounded border border-alert/60 px-1.5 py-0.5 text-alert">{t("promo||label: this looks like an advert")}</span>}
                        <span className={`rounded border px-1.5 py-0.5 ${x.mode === "execute" ? "border-go/50 text-go" : x.mode === "paper" ? "border-hold/50 text-hold" : "border-line text-dim"}`}>{MODE_WORD[x.mode] ? t(MODE_WORD[x.mode]) : x.mode}</span>
                      </div>
                    </div>
                    <p className="mt-1 text-[11.5px] text-dim">{t("Evidence {n}/5 · {what}", { n: x.evidence, what: t(EVIDENCE[x.evidence]) })}{x.why ? ` · ${x.why}` : ""}</p>
                    {x.minEdgeBps != null && x.mode !== "ignore" && (
                      <p className="num mt-1 text-[11.5px] text-mute">
                        {t("Runs with net edge ≥ {points} · size {size}×", { points: ptsText((x.minEdgeBps / 100).toFixed(2), t), size: Number(x.weight ?? 1).toFixed(2) })}
                        {x.learned && <span className="ml-1.5 rounded border border-hold/50 px-1 text-[10px] uppercase tracking-wider text-hold">{t("learned {lesson}||set by a lesson the desk learned; lesson: its id", { lesson: x.learned.lessonId })}</span>}
                      </p>
                    )}
                    <div className="num mt-2 grid grid-cols-4 gap-2 text-xs">
                      <div><div className="label">{t("Signals")}</div>{x.score.signals}</div>
                      <div><div className="label">{t("Let go||what the desk did with a signal")}</div>{x.score.refused}</div>
                      <div><div className="label">{t("Source PnL||profit and loss at the source's own price")}</div>{x.score.sourcePnl.toFixed(2)}</div>
                      <div><div className="label">{t("Copied PnL||profit and loss of the desk's copies")}</div>{x.score.copyPnl.toFixed(2)}</div>
                    </div>
                  </div>
                ))}
              </div>
              {s.sources.length > SOURCES_PAGE && (
                <button onClick={() => setAllSources(!allSources)} className="mt-2 w-full rounded-lg border border-line px-3 py-1.5 text-xs text-mute hover:text-paper">
                  {allSources ? t("Show the busiest only") : t.n(s.sources.length - SOURCES_PAGE, "Show {n} more source", "Show {n} more sources")}
                </button>
              )}
              {s.sources.length > 0 && <p className="mt-2 text-[11px] leading-relaxed text-dim">{t("PnL in {unit}, marked at the current source price, unrealised. “Source” is the same stake at the source’s own price; “Copied” is what the agent actually got. The difference is the cost of copying.", { unit: NET.unit })}</p>}
            </section>
          </div>

          {/* The ledger */}
          <div id="receipts" className="min-w-0 scroll-mt-6">
            <div className="flex items-end justify-between gap-3">
              <div>
                <h2 className="font-display text-xl">{t("Decision receipts")}</h2>
                <p className="mt-1 text-[13px] text-mute">{t("One per signal, copied or let go. The root is a SHA-256 of the full decision, written to Solana {net}.", { net: NET.label })}</p>
              </div>
              <span className="num shrink-0 text-xs text-dim">{t("{n} on record||decision receipts", { n: s.totals.receipts })}</span>
            </div>
            <DeskFull caps={s.caps} now={s.servedAt} />
            <div className="mt-3 space-y-2.5">
              {s.receipts.length === 0 && <div className="panel px-4 py-8 text-sm text-mute">{t("No decisions yet. Run a turn and the first receipts land here.")}</div>}
              {s.receipts.slice(0, shown).map((r: Any) => {
                const c = r.risk.costs; const isOpen = open === r.id; const o = OUTCOME[r.outcome] ?? OUTCOME.FAILED;
                const hs = hindsight(r, s.markets.find((x: Any) => x.pda === r.signal.marketPda)?.pSource);
                return (
                  <article key={r.id} id={`slip-${r.id}`} className={`panel slip rise overflow-hidden ${flash === r.id ? "slip-flash" : ""} ${fresh.has(r.id) ? "arrive" : ""}`} style={{ ["--slip" as string]: SLIP[o.tone] }}>
                    <button onClick={() => setOpen(isOpen ? null : r.id)} className="block w-full px-5 py-3.5 text-left">
                      <div className="flex items-center gap-2.5">
                        <span className={`rounded-md border px-2 py-0.5 text-[10.5px] font-medium uppercase tracking-wider ${o.text} ${o.border}`}>{t(o.name)}</span>
                        <span className="text-xs text-mute">{t(kindOf(r.signal.sourceType))}</span>
                        {r.signal.promo && <span className="rounded border border-alert/60 px-1.5 text-[10px] uppercase text-alert">{t("promo||label: this looks like an advert")}</span>}
                        <span className="num ml-auto text-[11px] text-dim">{r.id} · {ago(r.ts, t)}</span>
                      </div>
                      <p className="mt-2 text-[14.5px] leading-snug">{r.headline}</p>
                      {s.caps?.repeatsOf?.[r.id] > 0 && <p className="mt-1 text-[12px] text-dim">{t.n(s.caps.repeatsOf[r.id], "Same answer {n} more time since, while the caps stayed full: counted, not written again.", "Same answer {n} more times since, while the caps stayed full: counted, not written again.")}</p>}
                      <p className="mt-1 text-xs text-mute">{r.signal.claim}</p>
                      <div className="num mt-3 flex h-6 items-stretch overflow-hidden rounded-md border border-line text-[10.5px]">
                        <Bar w={Math.max(c.gapGross, 0)} tone="bg-paper/85 text-ink" label={t("gap {points}", { points: pts(c.gapGross, t) })} />
                        <Bar w={c.totalCost} tone="cost-hatch text-paper" label={t("cost {points}", { points: pts(c.totalCost, t) })} />
                      </div>
                    </button>
                    {isOpen && (
                      <div className="border-t border-line px-5 py-4 text-[13px]">
                        <p className="leading-relaxed text-paper/90">{r.note}</p>
                        {hs != null && (
                          <p className="mt-2 rounded-lg border border-line px-3 py-2 text-xs text-mute">
                            <span className="text-paper">{t("Was letting go right?")}</span>{" "}
                            <Rich text={t("Copying it would be worth <v>{points}</v> per share today, after the costs quoted then.", { points: ptsText(`${hs > 0 ? "+" : ""}${(hs * 100).toFixed(1)}`, t) })} tags={{ v: (c) => <span className={`num ${hs > 0 ? "text-src" : "text-go"}`}>{c}</span> }} />{" "}
                            {t(hs > 0 ? "So far this one would have paid. It stays on the record." : "So far, letting it go was the better call.")} <span className="text-dim">{t("Unrealised, at the source's price now.")}</span>
                          </p>
                        )}
                        <div className="num mt-3 grid grid-cols-2 gap-x-6 gap-y-1 text-xs text-mute sm:grid-cols-3">
                          <span>{t("fee {points}", { points: pts(c.fee, t) })}</span><span>{t("price impact {points}", { points: pts(c.priceImpact, t) })}</span><span>{t("slippage buffer {points}", { points: pts(c.slippageBuffer, t) })}</span>
                          <span>{t("latency {points}", { points: pts(c.latencyPenalty, t) })}</span><span>{t("inference {cost}||cost of running the AI models", { cost: pts(c.inference, t) })}</span><span className="text-paper">{t("net edge {points}", { points: pts(c.edgeNet, t) })}</span>
                        </div>
                        <ul className="mt-4 space-y-1.5">
                          {r.risk.gates.map((g: Any) => (
                            <li key={g.id} className="flex gap-2.5">
                              <span className={`num mt-0.5 w-10 shrink-0 text-[10.5px] uppercase ${g.pass ? "text-go" : "text-wash"}`}>{g.pass ? t("pass||this check said yes") : t("stop||this check said no")}</span>
                              <span><span className="text-paper">{t(g.label)}.</span> <span className="text-mute">{g.detail}</span></span>
                            </li>
                          ))}
                        </ul>
                        {r.order && <p className="mt-4 text-mute"><Rich text={t(ORDER[r.order.action === "execute" ? "execute" : "pass"], { amount: r.order.amountUsdc, unit: NET.unit, bps: r.order.slippageBps })} tags={{ b: (c) => <span className="text-paper">{c}</span> }} /> {r.order.rationale}{r.order.clamped.length ? ` ${t("Clamped by the rails: {list}.", { list: r.order.clamped.join("; ") })}` : ""}</p>}
                        {r.execution && !r.execution.error && <p className="num mt-2 text-xs text-mute">{t(r.execution.mode === "paper"
                          ? "SIMULATED fill: {shares} {side} @ {price}c · market {before} → {after}||fill: the shares bought and their price"
                          : "fill: {shares} {side} @ {price}c · market {before} → {after}||fill: the shares bought and their price", { shares: r.execution.sharesOut.toFixed(2), side: sideWord(r.signal.side, t), price: (r.execution.avgPrice * 100).toFixed(1), before: pct(r.execution.pBefore), after: pct(r.execution.pAfter) })}</p>}
                        <div className="num mt-4 flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] text-dim">
                          <button onClick={() => replay(r.id)} className="rounded-md border border-line px-2 py-1 text-paper hover:border-paper">{t("▶ Replay on the desk")}</button>
                          <span title={r.root}>{t("root {hash}…||the receipt's hash", { hash: r.root.slice(0, 16) })}</span>
                          {r.txUrl && <a className="link" href={r.txUrl} target="_blank" rel="noreferrer">{t("swap tx||link to the buy's transaction")}</a>}
                          {r.anchorUrl ? <a className="link" href={r.anchorUrl} target="_blank" rel="noreferrer">{t("on-chain anchor||link to the transaction that holds the receipt's hash")}</a> : <span>{r.anchor?.error ? t("not anchored: {why}", { why: t(r.anchor.error) }) : t("not anchored")}</span>}
                          <a className="link" href={r.signal.evidenceUrl || undefined} target="_blank" rel="noreferrer">{t("source evidence||link to what the source showed")}</a>
                          <Verify id={r.id} root={r.root} anchorUrl={r.anchorUrl} /> <a href={h(`/r/${r.id}`)} target="_blank" rel="noreferrer" className="ml-2 underline underline-offset-2 hover:text-paper" title={t("A page for this decision, with a card for X")}>{t("Share ↗||verb")}</a>
                          {(r.outcome === "COPIED" || r.outcome === "PAPER") && r.risk.mandate && !r.execution?.error && s.markets.some((x: Any) => x.pda === r.signal.marketPda) && (
                            // Opens the copy card, which runs the one copy rule (lib/copy-check) at the live price before anything is signed.
                            <button onClick={() => { track("copy_open"); copyDecision(r); }} className="rounded-md border border-go/50 px-2 py-0.5 text-go hover:bg-go hover:text-ink">{connected ? t("Check a copy||see whether this trade is still worth copying") : t("Copy this decision")}{r.copiedBy ? ` · ${t("{n} copied||how many people copied this decision", { n: r.copiedBy })}` : ""}</button>
                          )}
                          <a className="link" href={`/api/receipt/${r.id}`} target="_blank" rel="noreferrer">{t("raw bytes||the exact bytes of the receipt")}</a>
                          <span>{t("inference {cost}||cost of running the AI models", { cost: `$${r.inferenceUsd.toFixed(5)}` })}</span>
                        </div>
                      </div>
                    )}
                  </article>
                );
              })}
            </div>
            {s.receipts.length > RECEIPTS_PAGE && (
              <div className="mt-3 flex items-center justify-between gap-3 text-xs text-mute">
                <span className="num">{t("showing {n} of {total}", { n: Math.min(shown, s.receipts.length), total: s.receipts.length })}</span>
                <div className="flex gap-2">
                  {shown > RECEIPTS_PAGE && <button onClick={() => { setShown(RECEIPTS_PAGE); document.getElementById("receipts")?.scrollIntoView({ behavior: "smooth", block: "start" }); }} className="rounded-lg border border-line px-3 py-1.5 hover:text-paper">{t("Show fewer")}</button>}
                  {shown < s.receipts.length && <button onClick={() => setShown((n) => n + RECEIPTS_PAGE)} className="rounded-lg border border-line px-3 py-1.5 text-paper hover:border-accent">{t("Show {n} more", { n: Math.min(RECEIPTS_PAGE, s.receipts.length - shown) })}</button>}
                </div>
              </div>
            )}

            <h2 className="mt-9 font-display text-xl">{t("Desk log")}</h2>
            <div className="panel mt-3 max-h-72 overflow-auto px-4 py-3 text-xs">
              {s.events.length === 0 && <p className="text-mute">{t("Quiet.||nothing has happened yet")}</p>}
              {s.events.map((e: Any, i: number) => (
                <p key={i} className="flex gap-3 py-0.5"><span className="num w-14 shrink-0 text-dim">{new Date(e.ts).toLocaleTimeString([], { hour12: false })}</span><span className="w-16 shrink-0 uppercase tracking-wider text-dim">{e.role}</span><span className="text-mute">{e.text}</span></p>
              ))}
            </div>
          </div>
        </div>


        <footer className="mt-14 border-t border-line pt-5 text-[11.5px] leading-relaxed text-dim">
          {t(NET.fine)} {s.brand.name} · {t(s.brand.descriptor)}. {t(s.brand.builtBy)}.{" "}
          <a className="link" href={`https://x.com/${s.brand.x ?? "PerkOS_Miokuri"}`} target="_blank" rel="noreferrer">{t("Follow @{handle} on X ↗", { handle: s.brand.x ?? "PerkOS_Miokuri" })}</a>
          {!s.adminOpen && !owner && (
            <span className="ml-2">
              {ownerBox ? (
                <form className="mt-2 flex items-center gap-2" onSubmit={(e) => { e.preventDefault(); const v = new FormData(e.currentTarget).get("k"); if (v) unlock(String(v)); }}>
                  <input name="k" type="password" autoComplete="off" placeholder={t("Owner key")} className="rounded-lg border border-line bg-transparent px-2 py-1 text-[11.5px] text-paper outline-none" />
                  <button className="rounded-lg border border-line px-2 py-1 text-mute hover:text-paper">{t("Unlock||verb: open the owner's controls")}</button>
                  {ownerMsg && <span className="text-alert">{ownerMsg}</span>}
                </form>
              ) : <button onClick={() => setOwnerBox(true)} className="underline decoration-dotted hover:text-mute">{t("Owner||the person who runs this desk")}</button>}
            </span>
          )}
        </footer>
      </main>
      </>)}
    </>
  );
}

function Stat({ k, v }: { k: string; v: React.ReactNode }) {
  return <div><div className="label">{k}</div><div className="num mt-1 text-lg">{v}</div></div>;
}

function Big({ k, v, tone = "" }: { k: string; v: number | null; tone?: string }) {
  return <div><div className="label">{k}</div><div className={`num mt-1 text-[26px] leading-none ${tone}`}>{v == null ? "—" : <Counter value={v * 100} decimals={1} suffix="%" />}</div></div>;
}

function Bar({ w, tone, label }: { w: number; tone: string; label: string }) {
  return <span className={`grid min-w-[84px] place-items-center whitespace-nowrap px-2 ${tone}`} style={{ flexGrow: Math.max(w, 0.004) * 1000, flexBasis: 0 }}>{label}</span>;
}
