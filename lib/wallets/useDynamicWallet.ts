"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { Connection, PublicKey, type Transaction, type TransactionInstruction, type VersionedTransaction } from "@solana/web3.js";
import { AnchorProvider } from "@anchor-lang/core";
import { PmAmmClient } from "@pm-amm/sdk";
import { useDynamicContext } from "@dynamic-labs/sdk-react-core";
import { isSolanaWallet } from "@dynamic-labs/solana";
import { msg } from "../i18n";
import { CHAIN, assertNetworkConnection, ensureFunded, getBalances, sendInstructionsWith, type Balances } from "../burner/burner";
import type { VisitorWallet } from "./types";

/**
 * Adapter: the visitor's own Solana wallet (Phantom, Solflare, Backpack...) or an email wallet, through Dynamic.
 * Everything Dynamic-specific stays in this file and in `DynamicShell`. The desk keeps its own devnet RPC and
 * checks the genesis hash before every signature, whatever network the wallet thinks it is on.
 */
export function useDynamicWallet(): VisitorWallet {
  const { primaryWallet, setShowAuthFlow, handleLogOut, sdkHasLoaded } = useDynamicContext();
  const connection = useMemo(() => new Connection(CHAIN.rpc, "confirmed"), []);
  const sol = primaryWallet && isSolanaWallet(primaryWallet) ? primaryWallet : null;
  const address = sol?.address ?? null;
  const publicKey = useMemo(() => (address ? new PublicKey(address) : null), [address]);
  const [balances, setBalances] = useState<Balances | null>(null);
  const [status, setStatus] = useState<VisitorWallet["status"]>("loading");
  const [error, setError] = useState<string | null>(null);

  const client = useMemo(() => {
    if (!sol || !publicKey) return null;
    const signOne = async <T extends Transaction | VersionedTransaction>(tx: T): Promise<T> => {
      await assertNetworkConnection(connection);
      return (await sol.getSigner()).signTransaction(tx);
    };
    const wallet = {
      publicKey,
      signTransaction: signOne,
      signAllTransactions: async <T extends Transaction | VersionedTransaction>(txs: T[]) => { const out: T[] = []; for (const t of txs) out.push(await signOne(t)); return out; },
    };
    return PmAmmClient.fromProvider(new AnchorProvider(connection, wallet as never, { commitment: "confirmed" }), CHAIN.programId, CHAIN.usdcMint);
  }, [sol, publicKey, connection]);

  const refresh = useCallback(async () => { if (publicKey) setBalances(await getBalances(connection, publicKey)); }, [connection, publicKey]);

  // On connect: read balances and top up from the faucet when the wallet has no test funds yet.
  useEffect(() => {
    let cancelled = false;
    const run = async () => {
      if (!sdkHasLoaded) { setStatus("loading"); return; }
      if (!publicKey) { setStatus("idle"); setBalances(null); return; }
      setStatus("funding"); setError(null);
      try {
        const { balances: b, fund } = await ensureFunded(connection, publicKey);
        if (cancelled) return;
        setBalances(b);
        if (fund && !fund.funded && (b.usdc === 0 || b.sol === 0)) { setError(fund.reason); setStatus("error"); } else setStatus("ready");
      } catch (e) { if (!cancelled) { setError((e as Error).message.slice(0, 140)); setStatus("error"); } }
    };
    run();
    return () => { cancelled = true; };
  }, [sdkHasLoaded, publicKey, connection]);

  const fund = useCallback(async () => { if (publicKey) { await ensureFunded(connection, publicKey); await refresh(); } }, [connection, publicKey, refresh]);

  return {
    kind: "dynamic", label: primaryWallet?.connector?.name ?? msg("Your wallet"),
    status, error, publicKey, client, balances, refresh, fund,
    signMessage: async (text: string) => {
      if (!sol) throw new Error(msg("connect a wallet first"));
      const sig = await sol.signMessage(text);
      if (!sig) throw new Error(msg("the wallet did not sign"));
      return sig;
    },
    sendInstructions: async (ixs: TransactionInstruction[]) => {
      if (!sol || !publicKey) throw new Error(msg("connect a wallet first"));
      // The signer first (it can wait on the wallet's own sign-in), then the blockhash, so the clock starts when signing can.
      const signer = await sol.getSigner();
      return sendInstructionsWith(connection, publicKey, ixs, async (tx) => signer.signTransaction(tx) as Promise<Transaction>);
    },
    connect: () => setShowAuthFlow(true),
    disconnect: () => { void handleLogOut(); },
  };
}
