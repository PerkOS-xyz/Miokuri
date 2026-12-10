import type { ExecQuote, ExecReference } from "../ports";

/**
 * Executable-reference adapter: Jupiter Predict, which fills Polymarket questions on Solana. Its public market
 * endpoint needs no key but allows about 0.5 requests a second, so calls are spaced and cached. Everything
 * Jupiter-specific stays in this file. Read-only: nothing here trades.
 */
const BASE = process.env.JUPITER_PREDICT_URL || "https://api.jup.ag/prediction/v1";
const TTL_MS = 120_000;
const GAP_MS = 2_100;
const g = globalThis as unknown as { __jupRef?: { cache: Map<string, { at: number; q: ExecQuote | null }>; next: number } };
const st = () => (g.__jupRef ??= { cache: new Map(), next: 0 });

/** Polymarket market ids map one to one: Jupiter names them "POLY-<id>". */
const jupId = (sourceId: string, id: string) => (sourceId === "polymarket" ? `POLY-${id}` : null);

export const jupiterPredictRef: ExecReference = {
  id: "jupiter-predict",
  name: "Jupiter Predict",
  async quote(sourceId, sourceMarketId) {
    const id = jupId(sourceId, sourceMarketId);
    if (!id) return null;
    const s = st(), hit = s.cache.get(id);
    if (hit && Date.now() - hit.at < TTL_MS) return hit.q;
    // Space calls across concurrent callers: each reserves the next free slot.
    const wait = Math.max(s.next - Date.now(), 0);
    s.next = Date.now() + wait + GAP_MS;
    if (wait) await new Promise((r) => setTimeout(r, wait));
    let q: ExecQuote | null = null;
    try {
      const res = await fetch(`${BASE}/markets/${id}`, { cache: "no-store", signal: AbortSignal.timeout(8_000) });
      if (res.ok) {
        const m = (await res.json()) as { status?: string; eventId?: string; pricing?: Record<string, number> };
        const p = m.pricing ?? {};
        const u = (k: string) => (typeof p[k] === "number" && p[k] > 0 ? p[k] / 1e6 : NaN);
        const vals = { buyYes: u("buyYesPriceUsd"), sellYes: u("sellYesPriceUsd"), buyNo: u("buyNoPriceUsd"), sellNo: u("sellNoPriceUsd") };
        if (m.status === "open" && Object.values(vals).every((x) => x > 0 && x < 1)) {
          // Jupiter's pages are per event ("POLY-<event id>"); a market id alone opens a 404.
          const page = typeof m.eventId === "string" && /^[A-Za-z]+-\d+$/.test(m.eventId) ? m.eventId : null;
          q = { venue: "Jupiter Predict", ...vals, at: Date.now(), url: page ? `https://jup.ag/prediction/${page}` : "https://jup.ag/prediction" };
        }
      }
    } catch { /* evidence only: a miss leaves the receipt without it */ }
    s.cache.set(id, { at: Date.now(), q });
    return q;
  },
};
