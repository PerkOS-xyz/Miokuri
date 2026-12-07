"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Connection, PublicKey } from "@solana/web3.js";
import { DEVNET, getBalances } from "@/lib/burner/burner";
import type { MarketAccount } from "@pm-amm/sdk";
import { DynamicContextProvider } from "@dynamic-labs/sdk-react-core";
import { SolanaWalletConnectors } from "@dynamic-labs/solana";
import { fetchMarkets, marketState, minOutput, quoteSwap } from "@/lib/solana/pm-amm-helpers";
import { useBrowserWallet } from "@/lib/wallets/useBrowserWallet";
import { useDynamicWallet } from "@/lib/wallets/useDynamicWallet";
import type { VisitorWallet } from "@/lib/wallets/types";

interface Mk { pda: string; name: string; pSource: number | null }
/** A decision the visitor wants to copy: same market, same side, no worse a price than the agent allowed itself. */
export interface CopyRequest { receiptId: string; marketPda: string; side: "yes" | "no"; maxAvgPrice: number; headline: string }
interface Props { markets: Mk[]; copy: CopyRequest | null; onCopyDone: () => void; onTrade: () => void; /** Bumped by the header button: open the wallet picker right away. */ connectAsk?: number }

const STAKE = 5;
const short = (a: string) => `${a.slice(0, 4)}…${a.slice(-4)}`;
const DYNAMIC_ENV = process.env.NEXT_PUBLIC_DYNAMIC_ENV_ID || "";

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
  return <Panel wallet={useBrowserWallet(true)} {...props} />;
}

function WithDynamic(props: Props) {
  const dyn = useDynamicWallet();
  const [browser, setBrowser] = useState(false);
  const { connect, status } = dyn;
  // The header's "Connect wallet" opens the picker directly (once per click), not just this panel.
  const handled = useRef(0);
  useEffect(() => {
    if (!props.connectAsk || props.connectAsk === handled.current || status !== "idle") return;
    handled.current = props.connectAsk;
    connect?.();
  }, [props.connectAsk, status, connect]);
  const local = useBrowserWallet(browser);
  if (browser) return <Panel wallet={local} {...props} switchTo={{ label: "Connect your own wallet instead", go: () => setBrowser(false) }} />;
  if (dyn.status === "idle") {
    return (
      <div>
        {props.copy && <CopyCard copy={props.copy} />}
        <button onClick={dyn.connect} className="w-full rounded-xl bg-paper px-4 py-2.5 text-sm font-medium text-ink hover:opacity-90">Connect a Solana wallet</button>
        <p className="mt-2 text-[12px] leading-relaxed text-mute">Phantom, Solflare, Backpack, or sign in with email for a new wallet. Devnet only: you get test mUSDC from the faucet, never real funds.</p>
        <button onClick={() => setBrowser(true)} className="link mt-2 text-xs text-dim">or use a throwaway wallet in this browser</button>
      </div>
    );
  }
  return <Panel wallet={dyn} {...props} />;
}

function CopyCard({ copy, onCopy, busy, cancel }: { copy: CopyRequest; onCopy?: () => void; busy?: boolean; cancel?: () => void }) {
  return (
    <div className="mb-3 rounded-xl border border-go/40 bg-go/5 px-3 py-3">
      <p className="text-[11px] uppercase tracking-[0.14em] text-go">Copy decision {copy.receiptId}</p>
      <p className="mt-1 text-[13px] leading-snug text-paper">{copy.headline}</p>
      <p className="mt-1 text-xs text-mute">Same market and side, {STAKE} mUSDC, at no worse than {(copy.maxAvgPrice * 100).toFixed(1)}c a share: the limit the agent gave itself. If the price has moved past it, nothing is sent.</p>
      {onCopy && (
        <div className="mt-2.5 flex gap-2">
          <button disabled={busy} onClick={onCopy} className="num rounded-lg bg-go px-3 py-1.5 text-xs font-medium text-ink disabled:opacity-60">{busy ? "Signing…" : `Copy with ${STAKE} mUSDC`}</button>
          {cancel && <button onClick={cancel} className="rounded-lg border border-line px-3 py-1.5 text-xs text-mute hover:text-paper">Not now</button>}
        </div>
      )}
    </div>
  );
}

/** A visitor trades the mirror markets from its wallet, and sees what the agent would say first. */
function Panel({ wallet, markets, copy, onCopyDone, onTrade, switchTo }: Props & { wallet: VisitorWallet; switchTo?: { label: string; go: () => void } }) {
  const { client, publicKey, balances, status, error, refresh } = wallet;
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

  if (status === "loading" || status === "funding") return <p className="text-sm text-mute">{status === "loading" ? "Opening the wallet…" : "Asking the devnet faucet for test funds…"}</p>;
  if (!publicKey || !client) return <p className="text-sm text-mute">{error ?? "Wallet unavailable."}</p>;

  const buy = async (pda: string, side: "yes" | "no", copyOf?: CopyRequest) => {
    const acct = accts[pda];
    if (busy) return;
    setBusy(copyOf ? "copy" : pda + side); setMsg(null);
    try {
      const [fresh] = await fetchMarkets(client, [new PublicKey(pda)]);
      const now = fresh ?? acct;
      if (!now) throw new Error("market not loaded yet");
      const dir = side === "yes" ? "usdcToYes" : "usdcToNo";
      const q = quoteSwap(now, dir, STAKE * 1e6);
      // A copy keeps the agent's own price limit: never more per share than the agent allowed itself.
      let minOut = minOutput(q, 150);
      if (copyOf) {
        const avg = STAKE / (q.out / 1e6);
        if (avg > copyOf.maxAvgPrice) throw new Error(`the price is ${(avg * 100).toFixed(1)}c now, past the agent's limit of ${(copyOf.maxAvgPrice * 100).toFixed(1)}c: nothing was sent`);
        minOut = Math.max(minOut, Math.ceil((STAKE / copyOf.maxAvgPrice) * 1e6));
      }
      const tx = await client.send.swap(new PublicKey(pda), dir, STAKE * 1e6, minOut);
      setMsg({ text: `${copyOf ? `Copied ${copyOf.receiptId}: bought` : "Bought"} ${(q.out / 1e6).toFixed(2)} ${side.toUpperCase()} for ${STAKE} mUSDC.`, url: `https://solscan.io/tx/${tx}?cluster=devnet` });
      await fetch("/api/visit", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ wallet: publicKey.toBase58(), tx, side, usdc: STAKE, marketPda: pda, copyOf: copyOf?.receiptId }) }).catch(() => undefined);
      await Promise.all([refresh(), read()]);
      if (copyOf) onCopyDone();
      onTrade();
    } catch (e) { setMsg({ text: `${copyOf ? "Copy" : "Trade"} not sent: ${(e as Error).message.split("\n")[0].slice(0, 160)}` }); }
    setBusy("");
  };
  const lowFunds = (balances?.usdc ?? 0) < STAKE || (balances?.sol ?? 0) < 0.003;
  /** The faucet first; when it is out (it has a shared daily cap), the desk sends test funds once per wallet. */
  const getFunds = async () => {
    setBusy("funds"); setMsg(null);
    try {
      await wallet.fund().catch(() => undefined);
      const b = await getBalances(new Connection(DEVNET.rpc, "confirmed"), publicKey);
      if (b.usdc < STAKE) {
        const res = await fetch("/api/stake", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ wallet: publicKey.toBase58() }) });
        const j = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(j.error ?? `desk ${res.status}`);
        setMsg({ text: `The faucet was out, so the desk sent you ${j.amount} test mUSDC.`, url: `https://solscan.io/tx/${j.tx}?cluster=devnet` });
      }
      await refresh();
    } catch (e) { setMsg({ text: `No test funds right now: ${(e as Error).message.slice(0, 140)}` }); }
    setBusy("");
  };

  return (
    <div>
      <p className="num flex flex-wrap items-center gap-x-2 text-xs text-mute">
        <span className="text-paper">{wallet.label}</span>
        <a className="link" href={`https://solscan.io/account/${publicKey.toBase58()}?cluster=devnet`} target="_blank" rel="noreferrer">{short(publicKey.toBase58())}</a>
        <span>{balances ? `${balances.usdc.toFixed(0)} mUSDC · ${balances.sol.toFixed(3)} SOL` : "reading balances…"}</span>
        {wallet.disconnect && <button onClick={wallet.disconnect} className="link ml-auto text-dim">Disconnect</button>}
      </p>
      {status === "error" && error && lowFunds && <p className="mt-1 text-xs text-wash">Faucet: {error}. The desk can cover you instead.</p>}
      {lowFunds && balances && <button disabled={!!busy} onClick={getFunds} className="mt-2 rounded-lg border border-paper/60 px-3 py-1.5 text-xs hover:bg-paper hover:text-ink">{busy === "funds" ? "Getting test funds…" : "Get test funds"}</button>}

      <div className="mt-3">
        {copy && <CopyCard copy={copy} busy={busy === "copy"} onCopy={lowFunds ? undefined : () => buy(copy.marketPda, copy.side, copy)} cancel={onCopyDone} />}
      </div>
      <div className="space-y-3">
        {markets.map((m) => {
          const a = accts[m.pda];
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
                  <button key={r.side} disabled={!!busy || lowFunds} onClick={() => buy(m.pda, r.side)}
                    className="num rounded-lg border border-line px-3 py-1.5 text-xs hover:border-paper/60">
                    {busy === m.pda + r.side ? "Signing…" : `Buy ${r.side.toUpperCase()} · ${STAKE} mUSDC @ ${(r.avg * 100).toFixed(1)}c`}
                  </button>
                ))}
              </div>
            </div>
          );
        })}
      </div>
      {msg && <p className="mt-3 text-xs text-mute">{msg.text} {msg.url && <a className="link" href={msg.url} target="_blank" rel="noreferrer">View on Solscan</a>}</p>}
      <p className="mt-3 text-[11px] leading-relaxed text-dim">
        {wallet.kind === "browser" ? "The key lives in this browser only (localStorage). " : "Your wallet signs every trade; the desk never holds your key. "}
        Devnet play money: never send real funds.
      </p>
      {switchTo && <button onClick={switchTo.go} className="link mt-1 text-xs text-dim">{switchTo.label}</button>}
    </div>
  );
}
