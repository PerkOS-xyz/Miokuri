/**
 * What counts as healthy, as plain rules (no network here, so they can be tested). Each check has a level:
 *   ok    working
 *   warn  working, but someone should look: it will stop if nobody does, or it could not be read just now
 *   down  not working: /api/health answers 503 so an uptime monitor catches it
 */
export type Level = "ok" | "warn" | "down";
export interface Check { level: Level; code: string }

/** The desk decides every 5 minutes. Three turns missed in a row is worth a look; an hour without one is an outage. */
export function turnCheck(a: { lastTurnAt: number | null | undefined; killSwitch?: boolean; now?: number }): Check {
  if (a.killSwitch) return { level: "warn", code: "kill-switch-on" };
  if (!a.lastTurnAt) return { level: "warn", code: "no-turns-yet" };
  const min = ((a.now ?? Date.now()) - a.lastTurnAt) / 60_000;
  if (min > 60) return { level: "down", code: "stopped" };
  if (min > 16) return { level: "warn", code: "late" };
  return { level: "ok", code: "running" };
}

/** SOL left in the wallet that pays for the anchors. Null: the balance could not be read, which is not the same as empty. */
export function anchorCheck(sol: number | null): Check {
  if (sol == null) return { level: "warn", code: "unread" };
  if (sol < 0.0001) return { level: "down", code: "empty" };
  if (sol < 0.01) return { level: "warn", code: "low" };
  return { level: "ok", code: "funded" };
}

export const overall = (checks: Record<string, Check>): Level => {
  const levels = Object.values(checks).map((c) => c.level);
  return levels.includes("down") ? "down" : levels.includes("warn") ? "warn" : "ok";
};
