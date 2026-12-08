import type { DeskData } from "./types";
import type { VenueMarket } from "./ports";
import { venue } from "./wiring";

/**
 * What selling shares back into a mirror's pool would pay now, fees included: the price every record is valued at
 * (the crowd's price is only a reference, since the desk buys because the pool is under it). Pools are read once and
 * cached for 15 s. Null for a market that can't be read or sold.
 */
export type ExitFn = (marketPda: string, side: "yes" | "no", shares: number) => number | null;

const g = globalThis as unknown as { __exitAccts?: { at: number; key: string; accts: (VenueMarket | null)[] } };

export async function exitFn(d: Pick<DeskData, "markets">): Promise<ExitFn> {
  const v = venue();
  const pdas = d.markets.map((m) => m.pda);
  const key = pdas.join(",");
  let accts: (VenueMarket | null)[] = [];
  const hit = g.__exitAccts;
  if (hit && hit.key === key && Date.now() - hit.at < 15_000) accts = hit.accts;
  else {
    try { accts = await v.readMarkets(pdas); g.__exitAccts = { at: Date.now(), key, accts }; } catch { accts = []; }
  }
  return (pda, side, shares) => {
    const i = pdas.indexOf(pda), a = i >= 0 ? accts[i] : null;
    return a && v.quoteSell ? v.quoteSell(a, side, shares) : null;
  };
}
