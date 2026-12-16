import { snapshot } from "./desk";
import { handle } from "./http";

/**
 * The public desk as JSON, built at most once every few seconds per instance, so a crowd of visitors costs one
 * snapshot instead of one each. Used by /api/state and by Aun's chat.
 */
const g = globalThis as unknown as { __snap?: { at: number; body: string; status: number } };
const FRESH_MS = 4000;

export async function cachedState(): Promise<{ at: number; body: string; status: number }> {
  const now = Date.now();
  const hit = g.__snap && now - g.__snap.at < FRESH_MS ? g.__snap : null;
  if (hit) return hit;
  const res = await handle(snapshot);
  const made = { at: now, body: await res.text(), status: res.status };
  if (res.ok) g.__snap = made;
  return made;
}
