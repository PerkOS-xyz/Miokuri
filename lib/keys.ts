import fs from "node:fs";
import os from "node:os";
import path from "node:path";

/**
 * Where local key files live. Real-money (mainnet) keys belong OUTSIDE the repository folder, so no `git add -f`,
 * archive or copy of the checkout can carry them: by default ~/.config/miokuri/keys (or MIOKURI_KEYS_DIR).
 * Test (devnet) keys may stay in the repo's ignored .keys/ folder, which is still searched last.
 * On a deployed host keys come from environment variables instead (AGENT_SECRET_KEY, AUTOPILOT_SECRET_KEY).
 */
export const KEYS_DIR = process.env.MIOKURI_KEYS_DIR || path.join(os.homedir(), ".config", "miokuri", "keys");

export function keyFile(name: string): string | null {
  const real = /mainnet/.test(name);
  const dirs = real ? [KEYS_DIR] : [KEYS_DIR, path.join(process.cwd(), ".keys")];
  for (const d of dirs) { const f = path.join(d, name); if (fs.existsSync(f)) return f; }
  return null;
}
