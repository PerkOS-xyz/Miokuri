import { msg } from "./i18n";
import { NET } from "./network";
import { PRACTICE, templateById } from "./practice";
import type { AutopilotRules, MemberStrategy } from "./types";

/** What a visitor saves to "My desk". Each save is signed by the visitor's wallet, so nobody else can change it. */
export interface MemberPayload { favorites: string[]; strategy: MemberStrategy | null; autopilot?: AutopilotRules | null; practice?: { template: string; stakeUsdc: number } | null }

export const MEMBER_LIMITS = {
  favorites: 50, stakeMin: 1, stakeMax: 25, edgeMinBps: 100, edgeMaxBps: 1500, maxAgeMs: 10 * 60_000,
  /** Autopilot ceilings, small on purpose. With real money the daily cap (enforced on Solana) is also the most that
   *  could leave a visitor's autopilot wallet in a day if Miokuri's own key were ever stolen. */
  autoPerTradeMax: NET.isMainnet ? 5 : 10, autoPerDayMax: NET.isMainnet ? 10 : 50, autoTotalMax: NET.isMainnet ? 50 : 200,
};

export const DEFAULT_AUTOPILOT: AutopilotRules = { on: false, perTradeUsdc: 2, perDayUsdc: 10, totalUsdc: 25 };

/** Deterministic JSON (sorted keys), the same in the browser and on the server. */
function canonical(v: unknown): string {
  if (v === null || typeof v !== "object") return JSON.stringify(v ?? null);
  if (Array.isArray(v)) return "[" + v.map(canonical).join(",") + "]";
  const o = v as Record<string, unknown>;
  return "{" + Object.keys(o).filter((k) => o[k] !== undefined).sort().map((k) => JSON.stringify(k) + ":" + canonical(o[k])).join(",") + "}";
}

/** The exact text the wallet signs. Readable in the wallet's prompt: it says what is being saved, for which wallet, when. */
export function memberMessage(wallet: string, ts: number, payload: MemberPayload): string {
  const a = payload.autopilot;
  const what = a?.follow && a.follow !== "desk" ? `follow ${a.follow.replace("strategy:", "strategy ")}` : "copy Miokuri's buys";
  const auto = a?.on
    ? `\nAutopilot ON: ${what} from this wallet, at most ${a.perTradeUsdc} ${NET.isMainnet ? "USDC" : "test mUSDC"} a trade, ${a.perDayUsdc} a day, ${a.totalUsdc} in total.`
    : "";
  const pr = payload.practice ? templateById(payload.practice.template)?.name ?? payload.practice.template : null;
  const practice = pr ? `\nPractice: ${pr}, ${payload.practice!.stakeUsdc} pretend dollars a trade. No money moves.` : "";
  // Says plainly when the signature lets the autopilot spend, and names the site so a look-alike page's request stands out.
  const what2 = a?.on ? "This signature saves settings and lets the autopilot buy inside these limits from your autopilot wallet. It cannot touch your own wallet." : "This signature only saves settings. It cannot move funds.";
  return `Miokuri: save my desk\nsite: miokuri.xyz\nwallet: ${wallet}\ntime: ${ts}\n${what2}${auto}${practice}\n${canonical(payload)}`;
}

/** Autopilot limits, cleaned; throws on anything out of bounds. */
export function cleanAutopilot(p: unknown): AutopilotRules | null {
  if (!p) return null;
  const o = p as Record<string, unknown>;
  const r = (x: unknown) => Math.round(Number(x) * 100) / 100;
  const perTrade = r(o.perTradeUsdc), perDay = r(o.perDayUsdc), total = r(o.totalUsdc);
  const L = MEMBER_LIMITS;
  if (!(perTrade >= 1 && perTrade <= L.autoPerTradeMax)) throw new Error(`autopilot: 1 to ${L.autoPerTradeMax} a trade`);
  if (!(perDay >= perTrade && perDay <= L.autoPerDayMax)) throw new Error(`autopilot: a day must be at least one trade and at most ${L.autoPerDayMax}`);
  if (!(total >= perDay && total <= L.autoTotalMax)) throw new Error(`autopilot: the total must be at least a day and at most ${L.autoTotalMax}`);
  const follow = o.follow == null || o.follow === "desk" ? undefined : String(o.follow);
  if (follow && !/^strategy:s\d{1,6}$/.test(follow)) throw new Error(msg("autopilot: unknown thing to follow"));
  return { on: o.on === true, perTradeUsdc: perTrade, perDayUsdc: perDay, totalUsdc: total, ...(follow ? { follow } : {}) };
}

/** A practice choice, cleaned; throws on an unknown template or a stake that isn't offered. */
export function cleanPractice(p: unknown): { template: string; stakeUsdc: number } | null {
  if (!p) return null;
  const o = p as Record<string, unknown>;
  const template = String(o.template), stake = Number(o.stakeUsdc);
  if (!templateById(template) && !/^strategy:s\d{1,6}$/.test(template)) throw new Error(msg("unknown practice strategy"));
  if (!(PRACTICE.stakes as readonly number[]).includes(stake)) throw new Error(`practice amount must be one of ${PRACTICE.stakes.join(", ")}`);
  return { template, stakeUsdc: stake };
}

/** Clean a payload into the shape the desk stores; throws on anything out of bounds. */
export function cleanPayload(p: unknown, knownSources: Set<string>): MemberPayload {
  const o = (p ?? {}) as Record<string, unknown>;
  const favs = Array.isArray(o.favorites) ? [...new Set(o.favorites.map(String))].filter((id) => knownSources.has(id)) : [];
  if (favs.length > MEMBER_LIMITS.favorites) throw new Error(`at most ${MEMBER_LIMITS.favorites} favorites`);
  let strategy: MemberStrategy | null = null;
  if (o.strategy) {
    const s = o.strategy as Record<string, unknown>;
    const stake = Number(s.stakeUsdc), edge = Math.round(Number(s.minEdgeBps));
    if (!(stake >= MEMBER_LIMITS.stakeMin && stake <= MEMBER_LIMITS.stakeMax)) throw new Error(`stake must be ${MEMBER_LIMITS.stakeMin} to ${MEMBER_LIMITS.stakeMax}`);
    if (!(edge >= MEMBER_LIMITS.edgeMinBps && edge <= MEMBER_LIMITS.edgeMaxBps)) throw new Error(msg("minimum edge must be 1 to 15 pts"));
    strategy = { stakeUsdc: Math.round(stake * 100) / 100, minEdgeBps: edge, onlyFavorites: s.onlyFavorites === true };
  }
  return { favorites: favs, strategy, autopilot: cleanAutopilot(o.autopilot), practice: cleanPractice(o.practice) };
}
