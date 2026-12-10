import { countEvent } from "../funnel";
import { defaultCheckers } from "./checkers";
import { runAun, type AunConfig, type AunLogEntry } from "./run";
import { aunStore } from "./store";
import { xFromEnv } from "./x";

/**
 * Aun wired from the environment. The starting state is a dry run: AUN_DRY_RUN is on unless set to "off", and
 * AUN_ENABLED is off unless set to "on". Real replies need both AUN_ENABLED=on and AUN_DRY_RUN=off, plus the five
 * X keys (lib/aun/x.ts). Turning AUN_ENABLED off (or removing the keys) is the kill switch.
 */
const on = (v: string | undefined) => /^(1|on|true|yes)$/i.test(v ?? "");
const off = (v: string | undefined) => /^(0|off|false|no)$/i.test(v ?? "");

export function aunConfig(env: Record<string, string | undefined> = process.env): AunConfig & { mode: "off" | "dry" | "live" } {
  const enabled = on(env.AUN_ENABLED);
  const dryRun = !off(env.AUN_DRY_RUN);
  const num = (v: string | undefined) => (v && Number.isFinite(Number(v)) && Number(v) > 0 ? Math.floor(Number(v)) : undefined);
  return { enabled, dryRun, selfId: env.AUN_X_USER_ID, perUser: num(env.AUN_PER_USER), perDay: num(env.AUN_PER_DAY), mode: enabled && !dryRun ? "live" : dryRun ? "dry" : "off" };
}

export async function runAunFromEnv() {
  const config = aunConfig();
  const x = xFromEnv();
  const out = await runAun({
    source: x?.source ?? null,
    poster: x?.poster ?? null,
    checkers: defaultCheckers(),
    store: aunStore(),
    config,
    onEvent: (e) => { if (!e.dry && e.checker === "miokuri-xray") void countEvent("xray_mention"); },
  });
  return { mode: config.mode, xKeys: !!x, ...out };
}

/** What Aun did lately (newest first): the dry run's would-be replies are read here. */
export async function aunLog(n = 50): Promise<{ mode: string; xKeys: boolean; entries: AunLogEntry[] }> {
  const rows = await aunStore().readLog("aun:log", Math.min(Math.max(n, 1), 300));
  return { mode: aunConfig().mode, xKeys: !!xFromEnv(), entries: rows.map((r) => JSON.parse(r) as AunLogEntry) };
}
