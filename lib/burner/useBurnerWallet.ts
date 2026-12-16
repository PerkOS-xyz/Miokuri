"use client";
/* eslint-disable react-hooks/set-state-in-effect -- file copied as-is from the pm-AMM burner kit */
/**
 * React hook: a funded devnet burner wallet + a signing pm-AMM client.
 *
 *   const { client, publicKey, balances, status, error, refresh } = useBurnerWallet();
 *   await client?.send.swap(market, "usdcToYes", 5_000_000, minOut);
 *   refresh();
 *
 * See burner.ts for the CHAIN-ONLY caveat.
 */
import { useCallback, useEffect, useMemo, useState } from "react";
import { Connection, Keypair, type TransactionInstruction } from "@solana/web3.js";
import nacl from "tweetnacl";
import type { PmAmmClient } from "@pm-amm/sdk";
import { msg } from "../i18n";
import {
  CHAIN,
  type Balances,
  createBurnerClient,
  ensureFunded,
  exportBurner,
  getBalances,
  importBurner,
  sendInstructionsWith,
  loadOrCreateBurner,
  resetBurner,
} from "./burner";

export type BurnerStatus = "loading" | "funding" | "ready" | "error";

export function useBurnerWallet(opts: { storageKey?: string; rpc?: string; enabled?: boolean } = {}) {
  const { storageKey, rpc = CHAIN.rpc, enabled = true } = opts;
  const connection = useMemo(() => new Connection(rpc, "confirmed"), [rpc]);
  const [keypair, setKeypair] = useState<Keypair | null>(null);
  const [balances, setBalances] = useState<Balances | null>(null);
  const [status, setStatus] = useState<BurnerStatus>("loading");
  const [error, setError] = useState<string | null>(null);

  // localStorage only exists in the browser: create/load after mount (SSR-safe).
  // Nothing is created (or funded) until the visitor chooses this wallet.
  useEffect(() => { if (enabled) setKeypair(loadOrCreateBurner(storageKey)); }, [storageKey, enabled]);

  const client: PmAmmClient | null = useMemo(
    () => (keypair ? createBurnerClient(connection, keypair) : null),
    [connection, keypair],
  );

  // Fund on first load (and whenever the wallet changes), if it is low.
  useEffect(() => {
    if (!keypair) return;
    let cancelled = false;
    setStatus("funding");
    ensureFunded(connection, keypair.publicKey).then(({ balances, fund }) => {
      if (cancelled) return;
      setBalances(balances);
      const empty = balances.sol === 0 || balances.usdc === 0;
      if (fund && !fund.funded && empty) {
        setError(fund.reason);
        setStatus("error");
      } else {
        setError(null);
        setStatus("ready");
      }
    });
    return () => {
      cancelled = true;
    };
  }, [connection, keypair]);

  /** Re-read balances (call after a trade). */
  const refresh = useCallback(async () => {
    if (keypair) setBalances(await getBalances(connection, keypair.publicKey));
  }, [connection, keypair]);

  // Keypair.publicKey is a getter that returns a NEW PublicKey on every access:
  // returning it raw would re-run every effect that depends on it on every
  // render (an endless RPC loop). Memoize it on the keypair.
  const publicKey = useMemo(() => keypair?.publicKey ?? null, [keypair]);

  return {
    publicKey,
    client,
    connection,
    balances,
    status,
    error,
    refresh,
    /** Sign a text message with the browser key (base64 signature). */
    signMessage: async (text: string) => {
      if (!keypair) throw new Error(msg("no wallet yet"));
      return btoa(String.fromCharCode(...nacl.sign.detached(new TextEncoder().encode(text), keypair.secretKey)));
    },
    /** Sign with the browser key and send. */
    sendInstructions: async (ixs: TransactionInstruction[]) => {
      if (!keypair) throw new Error(msg("no wallet yet"));
      return sendInstructionsWith(connection, keypair.publicKey, ixs, async (tx) => { tx.partialSign(keypair); return tx; });
    },
    /** Base58 secret, e.g. for a "copy my wallet" button. */
    exportKey: () => exportBurner(storageKey),
    /** Switch to an exported wallet (e.g. the same user on another device). */
    importKey: (secret: string) => setKeypair(importBurner(secret, storageKey)),
    /** Drop this wallet and start over with a new, freshly funded one. */
    reset: () => {
      resetBurner(storageKey);
      setKeypair(loadOrCreateBurner(storageKey));
    },
  };
}
