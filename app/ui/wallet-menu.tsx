"use client";

import { NET } from "@/lib/network";
import { useEffect, useRef, useState } from "react";
import type { PageWallet } from "../wallet-root";
import { useT } from "./i18n";

const short = (a: string) => `${a.slice(0, 4)}…${a.slice(-4)}`;

/** The visitor's wallet in the header: a chip that opens a menu (address, Solscan, My desk, Disconnect). */
export function WalletMenu({ wallet, active, onOpenDesk, onConnect }: { wallet: PageWallet | null; active?: boolean; onOpenDesk?: () => void; onConnect: () => void }) {
  const t = useT();
  const [open, setOpen] = useState(false);
  const [copied, setCopied] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent) => { if (box.current && !box.current.contains(e.target as Node)) setOpen(false); };
    const esc = (e: KeyboardEvent) => { if (e.key === "Escape") setOpen(false); };
    document.addEventListener("mousedown", close); document.addEventListener("keydown", esc);
    return () => { document.removeEventListener("mousedown", close); document.removeEventListener("keydown", esc); };
  }, [open]);

  const addr = wallet?.publicKey?.toBase58() ?? "";
  const connected = !!addr && !!wallet && (wallet.status === "ready" || wallet.status === "error");
  if (!connected) {
    return (
      <button disabled={!wallet || wallet.status === "loading"} onClick={onConnect}
        className="rounded-lg border border-paper/60 px-3.5 py-1.5 text-xs font-medium text-paper hover:bg-paper hover:text-ink disabled:opacity-60">
        {!wallet || wallet.status === "loading" ? t("Loading…") : wallet.status === "funding" ? t(NET.testMoney ? "Getting test funds…" : "Checking your balance…") : t(wallet.canConnectOwn ? "Connect wallet" : "Create a wallet")}
      </button>
    );
  }
  return (
    <div ref={box} className="relative">
      <button onClick={() => setOpen(!open)} aria-haspopup="menu" aria-expanded={open}
        className={`num flex items-center gap-2 whitespace-nowrap rounded-lg border px-3 py-1.5 text-xs ${active ? "border-go ring-2 ring-go/25" : "border-line hover:border-paper/50"}`}>
        <span className="grid h-5 w-5 place-items-center rounded-full bg-go/20 text-[10px] text-go">{addr.slice(0, 1)}</span>
        <span className="text-paper">{short(addr)}</span>
        <span className="hidden text-mute sm:inline">{(wallet.balances?.usdc ?? 0).toFixed(2)} {NET.unit}</span>
        <span className="text-dim">▾</span>
      </button>
      {open && (
        <div role="menu" className="absolute right-0 top-full z-50 mt-1.5 w-64 rounded-xl border border-line bg-ink-2 p-1.5 text-[12.5px] shadow-2xl">
          <div className="px-2.5 py-2">
            <p className="text-[10.5px] uppercase tracking-wider text-dim">{t(wallet.label)} · {NET.label}</p>
            <p className="num mt-0.5 break-all text-[11.5px] text-paper">{addr}</p>
            <p className="num mt-1 text-[11.5px] text-mute">{(wallet.balances?.usdc ?? 0).toFixed(2)} {NET.unit} · {(wallet.balances?.sol ?? 0).toFixed(3)} SOL</p>
          </div>
          <div className="my-1 h-px bg-line" />
          {onOpenDesk && <Item onClick={() => { setOpen(false); onOpenDesk(); }}>{t("Open My desk")}</Item>}
          <Item onClick={async () => { try { await navigator.clipboard.writeText(addr); setCopied(true); setTimeout(() => setCopied(false), 1200); } catch { /* no clipboard */ } }}>{t(copied ? "Address copied" : "Copy address")}</Item>
          <a role="menuitem" className="block rounded-lg px-2.5 py-2 text-mute hover:bg-ink-3 hover:text-paper" href={`https://solscan.io/account/${addr}${NET.explorerSuffix}`} target="_blank" rel="noreferrer">{t("View on Solscan ↗")}</a>
          <div className="my-1 h-px bg-line" />
          {/* On the throwaway test wallet: switch to the visitor's own wallet in one step, no disconnect first. */}
          {wallet.using === "browser" && wallet.canConnectOwn && <Item onClick={() => { setOpen(false); wallet.useOwn(); }}>{t("Use Phantom / Solflare instead")}</Item>}
          <Item onClick={() => { setOpen(false); wallet.disconnect?.(); }} danger>{t("Disconnect")}</Item>
        </div>
      )}
    </div>
  );
}

function Item({ children, onClick, danger }: { children: React.ReactNode; onClick: () => void; danger?: boolean }) {
  return <button role="menuitem" onClick={onClick} className={`block w-full rounded-lg px-2.5 py-2 text-left hover:bg-ink-3 ${danger ? "text-alert" : "text-mute hover:text-paper"}`}>{children}</button>;
}
