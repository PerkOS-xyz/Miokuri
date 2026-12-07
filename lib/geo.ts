import { NET } from "./network";
/**
 * Where real-money trading would not be offered, and whether that is enforced on this deployment.
 *
 * Ready but OFF on devnet (test money only): GEOBLOCK=on enforces it. The list comes from the monetization research
 * (reports/Cómo gana dinero Miokuri.md): the US (CFTC: an agent trading in the user's wallet likely "directs
 * accounts"), the UK (Gambling Commission / FCA), the EU (ESMA: automatic copy trading is portfolio management),
 * Brazil and Argentina (prediction markets restricted). A lawyer's opinion replaces this list before real money.
 *
 * The country comes from the host's edge header (Vercel: x-vercel-ip-country). No header, no country: not blocked.
 */
const EU = ["AT", "BE", "BG", "HR", "CY", "CZ", "DK", "EE", "FI", "FR", "DE", "GR", "HU", "IE", "IT", "LV", "LT", "LU", "MT", "NL", "PL", "PT", "RO", "SK", "SI", "ES", "SE"];
export const REAL_MONEY_BLOCKED = new Set(["US", "GB", "BR", "AR", ...EU]);

export function geoOf(headers: Headers, env: { GEOBLOCK?: string; mainnet?: boolean } = { GEOBLOCK: process.env.GEOBLOCK, mainnet: NET.isMainnet }) {
  const raw = headers.get("x-vercel-ip-country") ?? headers.get("cf-ipcountry") ?? "";
  const country = /^[A-Z]{2}$/.test(raw.toUpperCase()) ? raw.toUpperCase() : null;
  const blocked = !!country && REAL_MONEY_BLOCKED.has(country);
  const enforced = env.GEOBLOCK ? env.GEOBLOCK === "on" : !!env.mainnet;
  return { country, blocked, enforced };
}
