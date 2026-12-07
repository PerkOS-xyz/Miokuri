"use client";

import { NET } from "@/lib/network";

import { useEffect, useRef, useState } from "react";
import { DynamicContextProvider } from "@dynamic-labs/sdk-react-core";
import { SolanaWalletConnectors } from "@dynamic-labs/solana";
import { useBrowserWallet } from "@/lib/wallets/useBrowserWallet";
import { useDynamicWallet } from "@/lib/wallets/useDynamicWallet";
import type { VisitorWallet } from "@/lib/wallets/types";

const DYNAMIC_ENV = process.env.NEXT_PUBLIC_DYNAMIC_ENV_ID || "";
const KIND_KEY = "perkos-agent-wallet-kind";

/** The page's one wallet: the visitor's own (through Dynamic) or a throwaway one in this browser. */
export type PageWallet = VisitorWallet & {
  /** Which kind the visitor is using; "none" until it picks one. */
  using: "own" | "browser" | "none";
  useBrowser(): void;
  useOwn(): void;
  /** Wallet connect is available (a Dynamic environment is set). */
  canConnectOwn: boolean;
};

/**
 * Mounted once for the whole page. Renders nothing visible: it owns the wallet connection and reports a snapshot to
 * the page whenever something the page shows changes (status, address, balances). Methods always call the latest hook.
 */
export default function WalletRoot({ onWallet }: { onWallet: (w: PageWallet) => void }) {
  if (!DYNAMIC_ENV) return <Bridge onWallet={onWallet} dyn={null} />;
  return (
    <DynamicContextProvider settings={{ environmentId: DYNAMIC_ENV, walletConnectors: [SolanaWalletConnectors], appName: "Miokuri", initialAuthenticationMode: "connect-only" }}>
      <WithDynamic onWallet={onWallet} />
    </DynamicContextProvider>
  );
}

function WithDynamic({ onWallet }: { onWallet: (w: PageWallet) => void }) {
  return <Bridge onWallet={onWallet} dyn={useDynamicWallet()} />;
}

function Bridge({ onWallet, dyn }: { onWallet: (w: PageWallet) => void; dyn: VisitorWallet | null }) {
  // On mainnet only the visitor's own wallet: a throwaway key kept in the browser is for test money only.
  const [kind, setKindState] = useState<"own" | "browser" | "none">(() => {
    try { const k = localStorage.getItem(KIND_KEY); return k === "browser" && NET.testMoney ? "browser" : dyn ? "own" : "none"; } catch { return dyn ? "own" : "none"; }
  });
  const setKind = (k: "own" | "browser") => {
    if (k === "browser" && !NET.testMoney) return;
    try { localStorage.setItem(KIND_KEY, k); } catch { /* private mode */ } setKindState(k);
  };
  const local = useBrowserWallet(kind === "browser");
  const w: VisitorWallet = kind === "browser" || !dyn ? local : dyn;
  const using: PageWallet["using"] = kind === "browser" ? "browser" : dyn && dyn.status !== "idle" && dyn.status !== "loading" ? "own" : "none";

  const latest = useRef(w);
  useEffect(() => { latest.current = w; });
  const addr = w.publicKey?.toBase58() ?? "";
  const status = kind !== "browser" && !dyn ? "idle" : w.status;
  useEffect(() => {
    const live = latest.current;
    onWallet({
      kind: live.kind, label: live.label, status, error: live.error, publicKey: live.publicKey, client: live.client, balances: live.balances,
      refresh: () => latest.current.refresh(),
      fund: () => latest.current.fund(),
      signMessage: (t) => latest.current.signMessage(t),
      sendInstructions: (ixs) => latest.current.sendInstructions(ixs),
      connect: () => { if (dyn) { setKind("own"); dyn.connect?.(); } else setKind("browser"); },
      disconnect: () => { if (kind === "browser") { try { localStorage.removeItem(KIND_KEY); } catch { /* */ } setKindState(dyn ? "own" : "none"); } else latest.current.disconnect?.(); },
      using, canConnectOwn: !!dyn,
      useBrowser: () => setKind("browser"),
      useOwn: () => { setKind("own"); dyn?.connect?.(); },
    });
    // Only what the page displays triggers a new snapshot; the methods always read the latest hook through the ref.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [status, addr, w.balances?.usdc, w.balances?.sol, w.error, w.label, w.kind, w.client, using, kind]);
  return null;
}
