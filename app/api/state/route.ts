import { allow, tooMany } from "@/lib/rate";
import { cachedState } from "@/lib/state-cache";

/**
 * The public desk, polled by every open page. It is the same for everyone, so it is cached: by the CDN for a few
 * seconds (served stale while a fresh one is built), and in memory on each instance (lib/state-cache.ts).
 */
export async function GET(req: Request) {
  if (!allow(req, "state", 120)) return tooMany();
  const hit = await cachedState();
  return new Response(hit.body, {
    status: hit.status,
    headers: { "content-type": "application/json", "cache-control": hit.status === 200 ? "public, max-age=0, s-maxage=4, stale-while-revalidate=30" : "no-store" },
  });
}
