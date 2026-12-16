"use client";

import { useCallback } from "react";
import { msg } from "../i18n";
import { ensureFunded } from "../burner/burner";
import { useBurnerWallet } from "../burner/useBurnerWallet";
import type { VisitorWallet } from "./types";

/** Adapter: a devnet key kept in this browser, funded by the faucet on first load. No account, no popups. */
export function useBrowserWallet(enabled: boolean): VisitorWallet {
  const w = useBurnerWallet({ storageKey: "perkos-agent-visitor", enabled });
  const fund = useCallback(async () => {
    if (!w.publicKey) return;
    await ensureFunded(w.connection, w.publicKey);
    await w.refresh();
  }, [w]);
  return {
    kind: "browser", label: msg("Browser wallet"),
    status: enabled ? w.status : "idle", error: w.error, publicKey: enabled ? w.publicKey : null, client: enabled ? w.client : null,
    balances: w.balances, refresh: w.refresh, fund, signMessage: w.signMessage, sendInstructions: w.sendInstructions,
  };
}
