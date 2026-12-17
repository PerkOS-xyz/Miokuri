import type { Flag } from "../positions/flags";
import type { Position } from "../positions/types";

/** What is worth a message. A wide gap to sell, or nobody buying, is shown on the page: it comes and goes all day. */
const TOLD = new Set<Flag["code"]>(["liquidation", "status", "dispute", "rule", "claim", "closes", "earnings"]);
/** The price nearing liquidation is told at each of these distances (percent). It is told again only after moving away by a fifth more. */
export const STEPS = [10, 5, 2];
const AWAY = 1.2;
const DAY = 86_400_000;

export interface Held { position: Position; flags: Flag[] }
export interface News { position: Position; flag: Flag; keys: string[] }

const market = (p: Position) => `${p.venue}|${p.kind === "perp" ? p.symbol : p.marketId}`;
/** Two accounts of one wallet can hold the same market: each is nearing its own liquidation. */
const own = (p: Position) => `${market(p)}|${p.side}|${p.kind === "perp" ? p.entry.toPrecision(5) : ""}`;

function keysOf(p: Position, f: Flag): string[] {
  switch (f.code) {
    case "liquidation": return STEPS.filter((s) => f.pct < s).map((s) => `${own(p)}|liquidation|${s}`);
    case "status": return [`${market(p)}|status|${f.status}`];
    case "rule": return [`${market(p)}|rule|${f.change.field}|${f.change.at}`];
    case "closes": return [`${market(p)}|closes|${f.at.slice(0, 10)}`];
    case "earnings": return [`${market(p)}|earnings|${f.date}`];
    default: return [`${market(p)}|${f.code}`];
  }
}

/** What this person has not been told yet. */
export function news(held: Held[], sent: Record<string, number>): News[] {
  const out: News[] = [], seen = new Set(Object.keys(sent));
  for (const { position, flags } of held) for (const flag of flags) {
    if (!TOLD.has(flag.code)) continue;
    const keys = keysOf(position, flag);
    if (keys.every((k) => seen.has(k))) continue;
    keys.forEach((k) => seen.add(k));
    out.push({ position, flag, keys });
  }
  return out;
}

/**
 * Forgets what is over, so it can be told again if it comes back. Only for markets that were read in full now: one that
 * didn't answer says nothing. The price moving away from liquidation counts at once; the rest, after a day.
 */
export function forget(held: Held[], sent: Record<string, number>, read: Set<string>, now: number): Record<string, number> {
  const live = new Set(held.flatMap(({ position, flags }) => flags.flatMap((f) => keysOf(position, f))));
  const left = new Map(held.map(({ position: p }) => [own(p), p.kind === "perp" ? p.toLiquidation : null]));
  return Object.fromEntries(Object.entries(sent).filter(([k, at]) => {
    if (!read.has(k.split("|")[0]) || live.has(k)) return true;
    const near = k.match(/^(.*)\|liquidation\|(\d+)$/);
    if (near) { const d = left.get(near[1]); return d != null && d * 100 < Number(near[2]) * AWAY; }
    return now - at < DAY;
  }));
}
