import { gumPerps } from "./gum";
import { jupiterPerps } from "./jupiter";
import { jupiterPredictions } from "./jupiter-predict";
import { pacificaPerps } from "./pacifica";
import { phoenixPerps } from "./phoenix";
import type { PositionSource, WalletCheck } from "./types";

/** The markets read today. To add one: implement PositionSource in this folder and add it here. */
export const SOURCES: PositionSource[] = [jupiterPerps, gumPerps, phoenixPerps, pacificaPerps, jupiterPredictions];

const sizeOf = (p: WalletCheck["positions"][number]) => (p.kind === "perp" ? p.sizeUsd : p.valueUsd + p.claimUsd);

/** Reads every market at once. One that doesn't answer is tried again, and then named as unread: never shown as "nothing there". */
export async function readWallet(wallet: string, sources: PositionSource[] = SOURCES, now = new Date()): Promise<WalletCheck> {
  const read = await Promise.all(sources.map(async (s) => {
    const positions = await s.read(wallet).catch(() => s.read(wallet)).catch(() => null);
    return { id: s.id, name: s.name, ok: positions !== null, positions: positions ?? [] };
  }));
  return {
    wallet, at: now.toISOString(),
    positions: read.flatMap((r) => r.positions).sort((a, b) => sizeOf(b) - sizeOf(a)),
    sources: read.map(({ id, name, ok }) => ({ id, name, ok })),
  };
}

const ALPHABET = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/;
export const isWallet = (a: unknown): a is string => typeof a === "string" && ALPHABET.test(a);
