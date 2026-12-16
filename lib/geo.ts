import { NET } from "./network";
/**
 * Where real-money trading would not be offered, and whether that is enforced on this deployment.
 *
 * Ready but OFF on devnet (test money only): GEOBLOCK=on enforces it. Two lists, kept apart because they change for
 * different reasons:
 *  - OWN: from the monetization research (reports/Cómo gana dinero Miokuri.md): the US (CFTC: an agent trading in the
 *    user's wallet likely "directs accounts"), the UK (Gambling Commission / FCA), the EU (ESMA: automatic copy trading
 *    is portfolio management), Brazil and Argentina (prediction markets restricted).
 *  - VENUE: where Jupiter Predict itself refuses buys (`unsupported_region`): the US, South Korea and Australia.
 *
 * The country comes from the host's edge header (Vercel: x-vercel-ip-country). Where the block is enforced, a request
 * with no country is blocked too: "we don't know" is never read as "allowed".
 */
const EU = ["AT", "BE", "BG", "HR", "CY", "CZ", "DK", "EE", "FI", "FR", "DE", "GR", "HU", "IE", "IT", "LV", "LT", "LU", "MT", "NL", "PL", "PT", "RO", "SK", "SI", "ES", "SE"];
const OWN = ["US", "GB", "BR", "AR", ...EU];
const VENUE = ["US", "KR", "AU"];
export const REAL_MONEY_BLOCKED = new Set([...OWN, ...VENUE]);

export function geoOf(headers: Headers, env: { GEOBLOCK?: string; mainnet?: boolean } = { GEOBLOCK: process.env.GEOBLOCK, mainnet: NET.isMainnet }) {
  const raw = headers.get("x-vercel-ip-country") ?? headers.get("cf-ipcountry") ?? "";
  const country = /^[A-Z]{2}$/.test(raw.toUpperCase()) ? raw.toUpperCase() : null;
  const enforced = env.GEOBLOCK ? env.GEOBLOCK === "on" : !!env.mainnet;
  const blocked = country ? REAL_MONEY_BLOCKED.has(country) : enforced;
  return { country, blocked, enforced };
}
