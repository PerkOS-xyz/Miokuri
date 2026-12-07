"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Connection, PublicKey } from "@solana/web3.js";
import type { MarketAccount } from "@pm-amm/sdk";
import { DynamicContextProvider } from "@dynamic-labs/sdk-react-core";
import { SolanaWalletConnectors } from "@dynamic-labs/solana";
import { DEVNET, getBalances } from "@/lib/burner/burner";
import { fetchMarkets, marketState, minOutput, quoteSwap } from "@/lib/solana/pm-amm-helpers";
import { useBrowserWallet } from "@/lib/wallets/useBrowserWallet";
import { useDynamicWallet } from "@/lib/wallets/useDynamicWallet";
import type { VisitorWallet } from "@/lib/wallets/types";
import { memberMessage, type MemberPayload } from "@/lib/member";
import type { MemberStrategy } from "@/lib/types";

interface Mk { pda: string; name: string; pSource: number | null }
export interface Src { id: string; label: string; type: string; url?: string }
/** A decision the visitor wants to copy: same market, same side, no worse a price than the agent allowed itself. */
export interface CopyRequest { receiptId: string; marketPda: string; side: "yes" | "no"; maxAvgPrice: number; headline: string }
interface Props {
  /** "panel": the small box next to the agent. "mydesk": the visitor's own dashboard. */
  view: "panel" | "mydesk";
  markets: Mk[];
  sources: Src[];
  copy: CopyRequest | null;
  onCopyDone: () => void;
  onTrade: () => void;
  /** Bumped by the header button: open the wallet picker right away. */
  connectAsk?: number;
  /** Called once, the first time a wallet connects in this page. */
  onConnected?: () => void;
}

const STAKE = 5;
const short = (a: string) => `${a.slice(0, 4)}…${a.slice(-4)}`;
const DYNAMIC_ENV = process.env.NEXT_PUBLIC_DYNAMIC_ENV_ID || "";
const KIND_KEY = "perkos-agent-wallet-kind";
const sol = (sig: string) => `https://solscan.io/tx/${sig}?cluster=devnet`;

/** The visitor's side of the desk. With a Dynamic environment the visitor connects a wallet; without one, a browser wallet. */
export default function Visitor(props: Props) {
  if (!DYNAMIC_ENV) return <BrowserOnly {...props} />;
  return (
    <DynamicContextProvider settings={{ environmentId: DYNAMIC_ENV, walletConnectors: [SolanaWalletConnectors], appName: "Miokuri", initialAuthenticationMode: "connect-only" }}>
      <WithDynamic {...props} />
    </DynamicContextProvider>
  );
}

function BrowserOnly(props: Props) {
  const w = useBrowserWallet(true);
  return <View wallet={w} {...props} />;
}

function WithDynamic(props: Props) {
  const dyn = useDynamicWallet();
  // Which wallet the visitor chose survives tab switches (each tab mounts this again).
  const [browser, setBrowserState] = useState(() => { try { return localStorage.getItem(KIND_KEY) === "browser"; } catch { return false; } });
  const setBrowser = (on: boolean) => { try { localStorage.setItem(KIND_KEY, on ? "browser" : "dynamic"); } catch { /* private mode */ } setBrowserState(on); };
  const local = useBrowserWallet(browser);
  const { connect, status } = dyn;
  const handled = useRef(0);
  useEffect(() => {
    if (!props.connectAsk || props.connectAsk === handled.current || status !== "idle" || browser) return;
    handled.current = props.connectAsk;
    connect?.();
  }, [props.connectAsk, status, connect, browser]);
  const { onConnected } = props;
  const wasIdle = useRef(false);
  useEffect(() => {
    if (status === "idle") wasIdle.current = true;
    else if (status === "ready" && wasIdle.current) { wasIdle.current = false; onConnected?.(); }
  }, [status, onConnected]);

  if (browser) return <View wallet={local} {...props} switchTo={{ label: "Connect your own wallet instead", go: () => setBrowser(false) }} />;
  if (dyn.status === "idle" || dyn.status === "loading") {
    return (
      <div className={props.view === "mydesk" ? "panel mx-auto max-w-xl px-6 py-8 text-center" : ""}>
        {props.view === "mydesk" && <h2 className="mb-2 font-display text-2xl">My desk</h2>}
        {props.view === "mydesk" && <p className="mb-4 text-[13px] text-mute">Connect a wallet to see your positions, the decisions you copied, your favorite sources and your own strategy.</p>}
        {props.copy && <CopyCard copy={props.copy} stake={STAKE} />}
        <button disabled={dyn.status === "loading"} onClick={dyn.connect} className="w-full rounded-xl bg-paper px-4 py-2.5 text-sm font-medium text-ink hover:opacity-90 disabled:opacity-60">{dyn.status === "loading" ? "Loading…" : "Connect a Solana wallet"}</button>
        <p className="mt-2 text-[12px] leading-relaxed text-mute">Phantom, Solflare, Backpack, or sign in with email for a new wallet. Devnet only: test funds, never real ones.</p>
        <button onClick={() => setBrowser(true)} className="link mt-2 text-xs text-dim">or use a throwaway wallet in this browser</button>
      </div>
    );
  }
  return <View wallet={dyn} {...props} />;
}

function View(props: Props & { wallet: VisitorWallet; switchTo?: { label: string; go: () => void } }) {
  return props.view === "mydesk" ? <MyDesk {...props} /> : <Panel {...props} />;
}

/** Reading the mirrors, buying, copying and topping up: shared by the panel and My desk. */
function useTrader(wallet: VisitorWallet, markets: Mk[], onTrade: () => void) {
  const { client, publicKey, balances, refresh } = wallet;
  const [accts, setAccts] = useState<Record<string, MarketAccount>>({});
  const [busy, setBusy] = useState("");
  const [msg, setMsg] = useState<{ text: string; url?: string } | null>(null);
  const [gasAsked, setGasAsked] = useState(false);
  const pdas = markets.map((m) => m.pda).join(",");

  const read = useCallback(async () => {
    if (!client || !pdas || document.visibilityState === "hidden") return;
    try {
      const list = pdas.split(",");
      const rows = await fetchMarkets(client, list.map((p) => new PublicKey(p)));
      const next: Record<string, MarketAccount> = {};
      rows.forEach((r, i) => { if (r) next[list[i]] = r; });
      setAccts(next);
    } catch { /* RPC rate limit: try again on the next tick */ }
  }, [client, pdas]);
  useEffect(() => { const first = setTimeout(read, 0); const t = setInterval(read, 20_000); return () => { clearTimeout(first); clearInterval(t); }; }, [read]);

  // The public faucet sometimes has no SOL to give: the agent covers the visitor's fees once.
  useEffect(() => {
    if (!publicKey || !balances || gasAsked || balances.sol >= 0.003) return;
    const t = setTimeout(async () => {
      setGasAsked(true);
      await fetch("/api/gas", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ wallet: publicKey.toBase58() }) }).catch(() => undefined);
      refresh();
    }, 0);
    return () => clearTimeout(t);
  }, [publicKey, balances, gasAsked, refresh]);

  const buy = async (pda: string, side: "yes" | "no", stake: number, copyOf?: CopyRequest) => {
    if (busy || !client || !publicKey) return false;
    setBusy(copyOf ? "copy:" + copyOf.receiptId : pda + side); setMsg(null);
    let ok = false;
    try {
      const [fresh] = await fetchMarkets(client, [new PublicKey(pda)]);
      const now = fresh ?? accts[pda];
      if (!now) throw new Error("market not loaded yet");
      const dir = side === "yes" ? "usdcToYes" : "usdcToNo";
      const q = quoteSwap(now, dir, stake * 1e6);
      // A copy keeps the agent's own price limit: never more per share than the agent allowed itself.
      let minOut = minOutput(q, 150);
      if (copyOf) {
        const avg = stake / (q.out / 1e6);
        if (avg > copyOf.maxAvgPrice) throw new Error(`the price is ${(avg * 100).toFixed(1)}c now, past the agent's limit of ${(copyOf.maxAvgPrice * 100).toFixed(1)}c: nothing was sent`);
        minOut = Math.max(minOut, Math.ceil((stake / copyOf.maxAvgPrice) * 1e6));
      }
      const tx = await client.send.swap(new PublicKey(pda), dir, Math.round(stake * 1e6), minOut);
      setMsg({ text: `${copyOf ? `Copied ${copyOf.receiptId}: bought` : "Bought"} ${(q.out / 1e6).toFixed(2)} ${side.toUpperCase()} for ${stake} mUSDC.`, url: sol(tx) });
      await fetch("/api/visit", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ wallet: publicKey.toBase58(), tx, side, usdc: stake, marketPda: pda, copyOf: copyOf?.receiptId }) }).catch(() => undefined);
      await Promise.all([refresh(), read()]);
      onTrade();
      ok = true;
    } catch (e) { setMsg({ text: `${copyOf ? "Copy" : "Trade"} not sent: ${(e as Error).message.split("\n")[0].slice(0, 160)}` }); }
    setBusy("");
    return ok;
  };

  /** The faucet first; when it is out (it has a shared daily cap), the desk sends test funds once per wallet. */
  const getFunds = async () => {
    if (!publicKey) return;
    setBusy("funds"); setMsg(null);
    try {
      await wallet.fund().catch(() => undefined);
      const b = await getBalances(new Connection(DEVNET.rpc, "confirmed"), publicKey);
      if (b.usdc < STAKE) {
        const res = await fetch("/api/stake", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ wallet: publicKey.toBase58() }) });
        const j = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(j.error ?? `desk ${res.status}`);
        setMsg({ text: `The faucet was out, so the desk sent you ${j.amount} test mUSDC.`, url: sol(j.tx) });
      }
      await refresh();
    } catch (e) { setMsg({ text: `No test funds right now: ${(e as Error).message.slice(0, 140)}` }); }
    setBusy("");
  };
  const low = (stake: number) => (balances?.usdc ?? 0) < stake || (balances?.sol ?? 0) < 0.003;
  return { accts, busy, msg, buy, getFunds, low, read };
}

function WalletLine({ wallet, t }: { wallet: VisitorWallet; t: ReturnType<typeof useTrader> }) {
  const { publicKey, balances, status, error } = wallet;
  if (!publicKey) return null;
  return (
    <div>
      <p className="num flex flex-wrap items-center gap-x-2 text-xs text-mute">
        <span className="text-paper">{wallet.label}</span>
        <a className="link" href={`https://solscan.io/account/${publicKey.toBase58()}?cluster=devnet`} target="_blank" rel="noreferrer">{short(publicKey.toBase58())}</a>
        <span>{balances ? `${balances.usdc.toFixed(0)} mUSDC · ${balances.sol.toFixed(3)} SOL` : "reading balances…"}</span>
        {wallet.disconnect && <button onClick={wallet.disconnect} className="link ml-auto text-dim">Disconnect</button>}
      </p>
      {status === "error" && error && t.low(STAKE) && <p className="mt-1 text-xs text-wash">Faucet: {error}. The desk can cover you instead.</p>}
      {t.low(STAKE) && balances && <button disabled={!!t.busy} onClick={t.getFunds} className="mt-2 rounded-lg border border-paper/60 px-3 py-1.5 text-xs hover:bg-paper hover:text-ink">{t.busy === "funds" ? "Getting test funds…" : "Get test funds"}</button>}
    </div>
  );
}

function CopyCard({ copy, stake, onCopy, busy, cancel }: { copy: CopyRequest; stake: number; onCopy?: () => void; busy?: boolean; cancel?: () => void }) {
  return (
    <div className="mb-3 rounded-xl border border-go/40 bg-go/5 px-3 py-3 text-left">
      <p className="text-[11px] uppercase tracking-[0.14em] text-go">Copy decision {copy.receiptId}</p>
      <p className="mt-1 text-[13px] leading-snug text-paper">{copy.headline}</p>
      <p className="mt-1 text-xs text-mute">Same market and side, {stake} mUSDC, at no worse than {(copy.maxAvgPrice * 100).toFixed(1)}c a share: the limit the agent gave itself. If the price has moved past it, nothing is sent.</p>
      {onCopy && (
        <div className="mt-2.5 flex gap-2">
          <button disabled={busy} onClick={onCopy} className="num rounded-lg bg-go px-3 py-1.5 text-xs font-medium text-ink disabled:opacity-60">{busy ? "Signing…" : `Copy with ${stake} mUSDC`}</button>
          {cancel && <button onClick={cancel} className="rounded-lg border border-line px-3 py-1.5 text-xs text-mute hover:text-paper">Not now</button>}
        </div>
      )}
    </div>
  );
}

/** The small box next to the agent: trade the mirrors yourself, or copy one decision. */
function Panel({ wallet, markets, copy, onCopyDone, onTrade, switchTo }: Props & { wallet: VisitorWallet; switchTo?: { label: string; go: () => void } }) {
  const t = useTrader(wallet, markets, onTrade);
  const { client, publicKey, status, error } = wallet;
  if (status === "loading" || status === "funding") return <p className="text-sm text-mute">{status === "loading" ? "Opening the wallet…" : "Asking the devnet faucet for test funds…"}</p>;
  if (!publicKey || !client) return <p className="text-sm text-mute">{error ?? "Wallet unavailable."}</p>;
  return (
    <div>
      <WalletLine wallet={wallet} t={t} />
      <div className="mt-3">
        {copy && <CopyCard copy={copy} stake={STAKE} busy={t.busy === "copy:" + copy.receiptId}
          onCopy={t.low(STAKE) ? undefined : async () => { if (await t.buy(copy.marketPda, copy.side, STAKE, copy)) onCopyDone(); }} cancel={onCopyDone} />}
      </div>
      <div className="space-y-3">
        {markets.map((m) => {
          const a = t.accts[m.pda];
          if (!a || m.pSource == null) return <p key={m.pda} className="text-xs text-dim">Reading “{m.name.slice(0, 40)}…”</p>;
          const st = marketState(a);
          const row = (side: "yes" | "no") => {
            const q = quoteSwap(a, side === "yes" ? "usdcToYes" : "usdcToNo", STAKE * 1e6);
            const avg = STAKE / (q.out / 1e6);
            const fair = side === "yes" ? m.pSource! : 1 - m.pSource!;
            return { side, avg, edge: fair - avg };
          };
          const rows = st.expired || st.resolved ? [] : [row("yes"), row("no")];
          const best = rows.slice().sort((x, y) => y.edge - x.edge)[0];
          return (
            <div key={m.pda} className="rounded-xl border border-line px-3 py-3">
              <p className="text-[13.5px] leading-snug">{m.name}</p>
              <p className="mt-1.5 text-xs text-mute">
                {!best ? "Market closed." : best.edge > 0.015
                  ? <>The agent’s read: <span className="text-go">{best.side.toUpperCase()} still clears costs</span> by {(best.edge * 100).toFixed(1)} pts at this size.</>
                  : <>The agent’s read: <span className="text-wash">no side clears its costs right now</span>. Best is {best.side.toUpperCase()} at {(best.edge * 100).toFixed(1)} pts after fee and impact.</>}
              </p>
              <div className="mt-2.5 flex flex-wrap gap-2">
                {rows.map((r) => (
                  <button key={r.side} disabled={!!t.busy || t.low(STAKE)} onClick={() => t.buy(m.pda, r.side, STAKE)}
                    className="num rounded-lg border border-line px-3 py-1.5 text-xs hover:border-paper/60">
                    {t.busy === m.pda + r.side ? "Signing…" : `Buy ${r.side.toUpperCase()} · ${STAKE} mUSDC @ ${(r.avg * 100).toFixed(1)}c`}
                  </button>
                ))}
              </div>
            </div>
          );
        })}
      </div>
      {t.msg && <p className="mt-3 text-xs text-mute">{t.msg.text} {t.msg.url && <a className="link" href={t.msg.url} target="_blank" rel="noreferrer">View on Solscan</a>}</p>}
      <p className="mt-3 text-[11px] leading-relaxed text-dim">
        {wallet.kind === "browser" ? "The key lives in this browser only (localStorage). " : "Your wallet signs every trade; the desk never holds your key. "}
        Devnet play money: never send real funds.
      </p>
      {switchTo && <button onClick={switchTo.go} className="link mt-1 text-xs text-dim">{switchTo.label}</button>}
    </div>
  );
}

interface Me {
  member: { favorites: string[]; strategy: MemberStrategy | null; updatedAt: number };
  positions: { pda: string; name: string; yes: number; no: number; pAmm: number | null; pSource: number | null; spentHere: number; valueAtAmm: number | null; valueAtSource: number | null }[];
  copies: { tx: string; ts: number; side: string; usdc: number; receiptId: string; headline: string; agentAvg: number | null; maxAvg: number | null }[];
  matches: { id: string; ts: number; headline: string; sourceId: string; marketPda: string; side: "yes" | "no"; maxAvgPrice: number; edgeNet: number; favorite: boolean; priceNow: number | null; open: boolean }[];
}
const DEFAULT_STRATEGY: MemberStrategy = { stakeUsdc: 5, minEdgeBps: 150, onlyFavorites: false };

/** The visitor's own dashboard: what it holds, what it copied, who it follows, and its own rails. */
function MyDesk({ wallet, markets, sources, onTrade, switchTo }: Props & { wallet: VisitorWallet; switchTo?: { label: string; go: () => void } }) {
  const addr = wallet.publicKey?.toBase58() ?? "";
  const [me, setMe] = useState<Me | null>(null);
  const [favs, setFavs] = useState<Set<string> | null>(null);
  const [strategy, setStrategy] = useState<MemberStrategy | null>(null);
  const [saving, setSaving] = useState(false);
  const [note, setNote] = useState("");
  const load = useCallback(async () => {
    if (!addr) return;
    try { const r = await fetch(`/api/me?wallet=${addr}`, { cache: "no-store" }); if (r.ok) setMe(await r.json()); } catch { /* next tick */ }
  }, [addr]);
  const t = useTrader(wallet, markets, () => { onTrade(); load(); });
  useEffect(() => { const first = setTimeout(load, 0); const iv = setInterval(load, 20_000); return () => { clearTimeout(first); clearInterval(iv); }; }, [load]);

  const savedFavs = useMemo(() => new Set(me?.member.favorites ?? []), [me]);
  const draftFavs = favs ?? savedFavs;
  const draftStrategy = strategy ?? me?.member.strategy ?? DEFAULT_STRATEGY;
  const dirty = favs != null || strategy != null;
  const stake = me?.member.strategy?.stakeUsdc ?? STAKE;
  const mkName = (pda: string) => markets.find((m) => m.pda === pda)?.name ?? "";
  const srcLabel = (id: string) => sources.find((s) => s.id === id)?.label.trim() ?? id;

  if (wallet.status === "loading" || wallet.status === "funding") return <p className="panel px-5 py-6 text-sm text-mute">{wallet.status === "loading" ? "Opening the wallet…" : "Asking the devnet faucet for test funds…"}</p>;
  if (!wallet.publicKey || !wallet.client) return <p className="panel px-5 py-6 text-sm text-mute">{wallet.error ?? "Wallet unavailable."}</p>;

  const toggle = (id: string) => { const n = new Set(draftFavs); if (n.has(id)) n.delete(id); else n.add(id); setFavs(n); };
  const save = async () => {
    setSaving(true); setNote("");
    try {
      const payload: MemberPayload = { favorites: [...draftFavs].sort(), strategy: draftStrategy };
      const ts = Date.now();
      const signature = await wallet.signMessage(memberMessage(addr, ts, payload));
      const r = await fetch("/api/me", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ wallet: addr, ts, payload, signature }) });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(j.error ?? `desk ${r.status}`);
      setFavs(null); setStrategy(null); setNote("Saved. Signed by your wallet, so only you can change it.");
      await load();
    } catch (e) { setNote(`Not saved: ${(e as Error).message.slice(0, 140)}`); }
    setSaving(false);
  };
  const totalSpent = me?.positions.reduce((a, p) => a + p.spentHere, 0) ?? 0;
  const totalValue = me?.positions.reduce((a, p) => a + (p.valueAtSource ?? p.valueAtAmm ?? 0), 0) ?? 0;

  return (
    <div className="grid gap-5 lg:grid-cols-[1.25fr_1fr]">
      <div className="min-w-0 space-y-5">
        <section className="panel px-4 py-4 sm:px-5">
          <div className="flex items-baseline justify-between gap-3">
            <h2 className="font-display text-xl">My desk</h2>
            <span className="label">devnet · test funds</span>
          </div>
          <div className="mt-2"><WalletLine wallet={wallet} t={t} /></div>
          <div className="num mt-4 grid grid-cols-3 gap-3 text-xs">
            <div><div className="label">Positions</div><span className="text-lg text-paper">{me?.positions.filter((p) => p.yes + p.no > 0).length ?? "…"}</span></div>
            <div><div className="label">Spent here</div><span className="text-lg text-paper">{totalSpent.toFixed(2)}</span> <span className="text-dim">mUSDC</span></div>
            <div><div className="label">Worth now</div><span className={`text-lg ${totalValue >= totalSpent ? "text-go" : "text-wash"}`}>{totalValue.toFixed(2)}</span> <span className="text-dim">mUSDC</span></div>
          </div>
        </section>

        <section className="panel px-4 py-4 sm:px-5">
          <h3 className="font-display text-lg">Fits your strategy</h3>
          <p className="mt-1 text-[12.5px] text-mute">{me?.member.strategy ? <>The agent’s decisions from the last two days that clear your own rails{me.member.strategy.onlyFavorites ? ", from your favorites only" : ""}.</> : "The agent’s recent decisions. Save a strategy to filter them to your own rails."} Copying keeps the agent’s price limit.</p>
          <div className="mt-3 space-y-2.5">
            {!me && <p className="text-xs text-dim">Reading…</p>}
            {me && me.matches.length === 0 && <p className="text-xs text-dim">Nothing fits right now. The desk decides every few minutes; matches show up here.</p>}
            {me?.matches.map((x) => {
              const req: CopyRequest = { receiptId: x.id, marketPda: x.marketPda, side: x.side, maxAvgPrice: x.maxAvgPrice, headline: x.headline };
              return (
                <div key={x.id} className="rounded-xl border border-line px-3 py-2.5">
                  <div className="flex items-center gap-2 text-[11px] text-dim">
                    <span className="num">{x.id}</span>{x.favorite && <span className="text-hold">★ favorite</span>}
                    <span className="truncate">{srcLabel(x.sourceId)}</span>
                    <span className="num ml-auto shrink-0 text-go">edge {(x.edgeNet * 100).toFixed(1)} pts</span>
                  </div>
                  <p className="mt-1 text-[13px] leading-snug text-paper">{x.headline}</p>
                  <p className="text-[11.5px] text-mute">{mkName(x.marketPda)}</p>
                  {x.open ? (
                    <button disabled={!!t.busy || t.low(stake)} onClick={() => t.buy(x.marketPda, x.side, stake, req)}
                      className="num mt-2 rounded-lg bg-go px-3 py-1.5 text-xs font-medium text-ink disabled:opacity-50">
                      {t.busy === "copy:" + x.id ? "Signing…" : `Copy ${x.side.toUpperCase()} · ${stake} mUSDC, ≤ ${(x.maxAvgPrice * 100).toFixed(1)}c`}
                    </button>
                  ) : <p className="num mt-1.5 text-[11.5px] text-dim">Missed: {x.side.toUpperCase()} is {x.priceNow == null ? "unknown" : `${(x.priceNow * 100).toFixed(1)}c`} now, past the agent’s {(x.maxAvgPrice * 100).toFixed(1)}c limit.</p>}
                </div>
              );
            })}
          </div>
          {t.msg && <p className="mt-3 text-xs text-mute">{t.msg.text} {t.msg.url && <a className="link" href={t.msg.url} target="_blank" rel="noreferrer">View on Solscan</a>}</p>}
        </section>

        <section className="panel px-4 py-4 sm:px-5">
          <h3 className="font-display text-lg">Positions</h3>
          <p className="mt-1 text-[12.5px] text-mute">Read from the chain for this wallet. Worth is marked at the outside price the mirror follows, unrealised.</p>
          <div className="mt-3 space-y-2">
            {me && me.positions.length === 0 && <p className="text-xs text-dim">No positions yet. Copy a decision or buy a side to start.</p>}
            {me?.positions.map((p) => (
              <div key={p.pda} className="rounded-xl border border-line px-3 py-2.5 text-xs">
                <p className="text-[13px] text-paper">{p.name}</p>
                <div className="num mt-1.5 grid grid-cols-4 gap-2">
                  <div><div className="label">YES</div>{p.yes.toFixed(2)}</div>
                  <div><div className="label">NO</div>{p.no.toFixed(2)}</div>
                  <div><div className="label">Spent here</div>{p.spentHere.toFixed(2)}</div>
                  <div><div className="label">Worth now</div><span className={(p.valueAtSource ?? 0) >= p.spentHere ? "text-go" : "text-wash"}>{(p.valueAtSource ?? p.valueAtAmm ?? 0).toFixed(2)}</span></div>
                </div>
              </div>
            ))}
          </div>
        </section>

        <section className="panel px-4 py-4 sm:px-5">
          <h3 className="font-display text-lg">Decisions I copied</h3>
          <div className="mt-2 space-y-2">
            {me && me.copies.length === 0 && <p className="text-xs text-dim">None yet. “Copy this decision” on any copied receipt, or from the list above.</p>}
            {me?.copies.map((c) => (
              <div key={c.tx} className="flex flex-wrap items-baseline gap-x-3 gap-y-1 border-t border-line pt-2 text-xs first:border-0 first:pt-0">
                <span className="num text-paper">{c.receiptId}</span>
                <span className="text-mute">{c.side.toUpperCase()} · {c.usdc.toFixed(2)} mUSDC</span>
                {c.agentAvg != null && <span className="num text-dim">agent paid {(c.agentAvg * 100).toFixed(1)}c · limit {(c.maxAvg! * 100).toFixed(1)}c</span>}
                <a className="link ml-auto text-dim" href={sol(c.tx)} target="_blank" rel="noreferrer">tx</a>
                <p className="w-full text-[12px] text-mute">{c.headline}</p>
              </div>
            ))}
          </div>
        </section>
      </div>

      <div className="min-w-0 space-y-5">
        <section className="panel px-4 py-4 sm:px-5">
          <h3 className="font-display text-lg">My strategy</h3>
          <p className="mt-1 text-[12.5px] text-mute">Your own rails. The desk shows you only decisions that clear them; you still sign each copy. Saved with a signature from your wallet: it cannot move funds.</p>
          <div className="mt-3 space-y-3 text-sm">
            <label className="block"><span className="label">Stake per copy (mUSDC)</span>
              <input type="number" min={1} max={25} step={1} value={draftStrategy.stakeUsdc} onChange={(e) => setStrategy({ ...draftStrategy, stakeUsdc: Number(e.target.value) })} className="num mt-1 w-full rounded-lg border border-line bg-ink-3 px-3 py-2" />
            </label>
            <label className="block"><span className="label">Minimum net edge (pts)</span>
              <input type="number" min={1} max={15} step={0.1} value={draftStrategy.minEdgeBps / 100} onChange={(e) => setStrategy({ ...draftStrategy, minEdgeBps: Math.round(Number(e.target.value) * 100) })} className="num mt-1 w-full rounded-lg border border-line bg-ink-3 px-3 py-2" />
            </label>
            <label className="flex items-center gap-2 text-[13px]"><input type="checkbox" checked={draftStrategy.onlyFavorites} onChange={(e) => setStrategy({ ...draftStrategy, onlyFavorites: e.target.checked })} /> Only decisions from my favorite sources</label>
          </div>
        </section>

        <section className="panel px-4 py-4 sm:px-5">
          <h3 className="font-display text-lg">Favorite sources</h3>
          <p className="mt-1 text-[12.5px] text-mute">Star the markets, wallets and X accounts you trust. Their decisions show first, and “only favorites” filters to them.</p>
          <div className="mt-3 space-y-1.5">
            {sources.map((s) => (
              <button key={s.id} onClick={() => toggle(s.id)} className={`flex w-full items-center gap-2 rounded-lg border px-3 py-2 text-left text-[13px] ${draftFavs.has(s.id) ? "border-hold/60 text-paper" : "border-line text-mute hover:text-paper"}`}>
                <span className={draftFavs.has(s.id) ? "text-hold" : "text-dim"}>{draftFavs.has(s.id) ? "★" : "☆"}</span>
                <span className="truncate">{s.label.trim()}</span>
                <span className="ml-auto shrink-0 text-[10px] uppercase tracking-wider text-dim">{s.type.replace("_", " ")}</span>
              </button>
            ))}
          </div>
        </section>

        <div className="sticky bottom-4">
          <button disabled={!dirty || saving} onClick={save} className="w-full rounded-xl bg-paper px-4 py-2.5 text-sm font-medium text-ink shadow-lg disabled:opacity-40">{saving ? "Waiting for your wallet…" : dirty ? "Save my desk (sign with wallet)" : "Saved"}</button>
          {note && <p className="mt-2 text-xs text-mute">{note}</p>}
        </div>
        {switchTo && <button onClick={switchTo.go} className="link text-xs text-dim">{switchTo.label}</button>}
      </div>
    </div>
  );
}
