import { snapshot } from "@/lib/desk";
import { handle } from "@/lib/http";
import { allow, tooMany } from "@/lib/rate";

/**
 * The public desk, polled by every open page. It is the same for everyone, so it is cached: by the CDN for a few
 * seconds (served stale while a fresh one is built), and in memory on each instance, so a crowd of visitors costs
 * one snapshot every few seconds instead of one per visitor.
 */
const g = globalThis as unknown as { __snap?: { at: number; body: string; status: number } };
const FRESH_MS = 4000;

export async function GET(req: Request) {
  if (!allow(req, "state", 120)) return tooMany();
  const now = Date.now();
  let hit = g.__snap && now - g.__snap.at < FRESH_MS ? g.__snap : null;
  if (!hit) {
    const res = await handle(snapshot);
    hit = { at: now, body: await res.text(), status: res.status };
    if (res.ok) g.__snap = hit;
  }
  return new Response(hit.body, {
    status: hit.status,
    headers: { "content-type": "application/json", "cache-control": hit.status === 200 ? "public, max-age=0, s-maxage=4, stale-while-revalidate=30" : "no-store" },
  });
}
