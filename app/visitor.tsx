"use client";

import { useCallback, useEffect, useState } from "react";
import { PublicKey } from "@solana/web3.js";
import type { MarketAccount } from "@pm-amm/sdk";
import { useBurnerWallet } from "@/lib/burner/useBurnerWallet";
import { fetchMarkets, marketState, minOutput, quoteSwap } from "@/lib/solana/pm-amm-helpers";

interface Mk { pda: string; name: string; pSource: number | null }
const STAKE = 5;
const short = (a: string) => `${a.slice(0, 4)}…${a.slice(-4)}`;

/** A visitor trades the mirror markets from a wallet created in this browser, and sees what the agent would say first. */
export default function Visitor({ markets, onTrade }: { markets: Mk[]; onTrade: () => void }) {
  const { client, publicKey, balances, status, error, refresh } = useBurnerWallet({ storageKey: "perkos-agent-visitor" });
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
    } catch { /* public RPC rate limit: try again on the next tick */ }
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

  if (status === "loading" || status === "funding") return <p className="text-sm text-mute">Creating a devnet wallet in your browser and asking the faucet for test funds…</p>;
  if (!publicKey || !client) return <p className="text-sm text-mute">{error ?? "Wallet unavailable."}</p>;

  const buy = async (m: Mk, side: "yes" | "no") => {
    const acct = accts[m.pda];
    if (!acct || busy) return;
    setBusy(m.pda + side); setMsg(null);
    try {
      const [fresh] = await fetchMarkets(client, [new PublicKey(m.pda)]);
      const dir = side === "yes" ? "usdcToYes" : "usdcToNo";
      const q = quoteSwap(fresh ?? acct, dir, STAKE * 1e6);
      const tx = await client.send.swap(new PublicKey(m.pda), dir, STAKE * 1e6, minOutput(q, 150));
      setMsg({ text: `Bought ${(q.out / 1e6).toFixed(2)} ${side.toUpperCase()} for ${STAKE} mUSDC.`, url: `https://solscan.io/tx/${tx}?cluster=devnet` });
      await fetch("/api/visit", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ wallet: publicKey.toBase58(), tx, side, usdc: STAKE, marketPda: m.pda }) }).catch(() => undefined);
      await Promise.all([refresh(), read()]);
      onTrade();
    } catch (e) { setMsg({ text: `Trade failed: ${(e as Error).message.split("\n")[0].slice(0, 140)}` }); }
    setBusy("");
  };

  return (
    <div>
      <p className="num text-xs text-mute">
        <a className="link" href={`https://solscan.io/account/${publicKey.toBase58()}?cluster=devnet`} target="_blank" rel="noreferrer">{short(publicKey.toBase58())}</a>
        {" · "}{balances ? `${balances.usdc.toFixed(0)} mUSDC · ${balances.sol.toFixed(3)} SOL` : "reading balances…"}
        {status === "error" && error ? ` · faucet: ${error}` : ""}
      </p>
      <div className="mt-3 space-y-3">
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
                  <button key={r.side} disabled={!!busy || (balances?.usdc ?? 0) < STAKE || (balances?.sol ?? 0) < 0.003} onClick={() => buy(m, r.side)}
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
      <p className="mt-3 text-[11px] leading-relaxed text-dim">The key lives in this browser only (localStorage). Devnet play money: never send real funds to it.</p>
    </div>
  );
}
