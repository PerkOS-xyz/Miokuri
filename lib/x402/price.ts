// The price of one call paid with x402, and where it goes. One number for the server, the page and the API's file.

/** Dollars per call (X402_PRICE_USD, between a tenth of a cent and 10 dollars). */
export const PRICE_USD = (() => { const n = Number(process.env.X402_PRICE_USD); return Number.isFinite(n) && n >= 0.001 && n <= 10 ? n : 0.05; })();
export const USDC_MAINNET = "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v";

/** PerkOS's treasury wallet on Solana mainnet. The address is public; its key is never on the server. */
const TREASURY_WALLET = "4uremahnJMbAiKJZV5zmftaYhjc78hX2jcGvtPqh2txv";
/** X402_TREASURY_WALLET points to another wallet. Set to anything that isn't an address ("off"), paying is off rather than going to a wrong place. */
export function treasuryWallet(): string | null {
  const a = (process.env.X402_TREASURY_WALLET ?? "").trim();
  return !a ? TREASURY_WALLET : /^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(a) ? a : null;
}
