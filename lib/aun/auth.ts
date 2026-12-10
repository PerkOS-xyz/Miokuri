import { timingSafeEqual } from "node:crypto";

/**
 * Read access to Aun's log (GET /api/aun) with its own token, AUN_LOG_TOKEN, so the owner can read the dry run
 * without the scheduler's secret. Read-only: only the log route checks it; it never authorizes /api/cron/* or
 * anything that acts. Closed when the token is not configured.
 */
export function bearerMatches(header: string | null, secret: string | undefined): boolean {
  if (!secret) return false;
  const given = Buffer.from(header ?? ""), want = Buffer.from(`Bearer ${secret}`);
  return given.length === want.length && timingSafeEqual(given, want);
}

export function aunLogAuthorized(req: Request, env: Record<string, string | undefined> = process.env): boolean {
  return bearerMatches(req.headers.get("authorization"), env.AUN_LOG_TOKEN);
}
