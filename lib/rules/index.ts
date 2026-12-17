import { redisFromEnv } from "../stores/redis";
import { SEED_QUESTIONS } from "./seed";
import { runRules } from "./run";
import { PERP_RULES } from "./sources";
import { ruleStore, type Pass, type RuleStore } from "./store";
import type { RuleChange } from "./types";

/** The watch as deployed. Null when this deployment has no Redis: there is nowhere to remember the last reading. */
export function rulesFromEnv(): RuleStore | null { const r = redisFromEnv(); return r && ruleStore(r); }

export async function runRulesFromEnv() {
  const store = rulesFromEnv();
  if (!store) throw new Error("the watch needs a Redis store");
  return runRules({ sources: PERP_RULES, store, seed: SEED_QUESTIONS });
}

interface View { changes: RuleChange[]; since: string | null; last: Pass | null }
const g = globalThis as unknown as { __rules?: { at: number; view: View } };

/** The recorded changes, newest first, kept a minute in memory. Throws when the store doesn't answer: "no changes" must mean that. */
export async function recorded(): Promise<View> {
  if (g.__rules && Date.now() - g.__rules.at < 60_000) return g.__rules.view;
  const store = rulesFromEnv();
  if (!store) return { changes: [], since: null, last: null };
  const [all, times] = await Promise.all([store.changes(1000), store.times()]);
  // A pass that was cut short records the same change again the next hour: once is enough.
  const seen = new Set<string>(), changes: RuleChange[] = [];
  for (const c of all.reverse()) { const k = JSON.stringify([c.venue, c.id, c.field, c.from, c.to, c.at.slice(0, 10)]); if (!seen.has(k)) { seen.add(k); changes.push(c); } }
  const view = { changes: changes.reverse(), ...times };
  g.__rules = { at: Date.now(), view };
  return view;
}
export interface Ask { since?: Date | null; venue?: string | null; market?: string | null; major?: boolean; limit?: number }
export const pick = (all: RuleChange[], o: Ask) => all.filter((c) => (!o.since || Date.parse(c.at) >= o.since.getTime()) && (!o.venue || c.venue === o.venue) && (!o.market || c.id.toLowerCase() === o.market.toLowerCase()) && (!o.major || c.major)).slice(0, o.limit ?? 200);
