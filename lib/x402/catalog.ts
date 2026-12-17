// How Miokuri's paid calls describe themselves to the catalogs where agents look for services (the "bazaar" extension of
// x402 v2). It travels inside the 402; a client that pays sends it back, and the facilitator lists the call. Pure: no I/O.

/** Names and tags: 32 characters at most, five tags. */
export const SERVICE = { serviceName: "Miokuri", tags: ["solana", "perps", "prediction markets", "risk alerts", "positions"], iconUrl: "https://www.miokuri.xyz/icon.svg" };

const WALLET = "CsVdJ8WH8Q9eHSTRpwtwN3TYApm24QnLKYUMNxJ3DaED";
const text = (description: string) => ({ type: "string", description });
interface Call { description: string; query: Record<string, unknown>; props: Record<string, object>; required?: string[]; example: Record<string, unknown> }

export const CALLS: Record<string, Call> = {
  "/api/positions": {
    description: "A Solana wallet's open perps (Jupiter, Jupiter Beta markets, Phoenix, Pacifica) and prediction positions (Jupiter Prediction) in one answer: distance to liquidation, what closing costs now, and which market rules changed since it was opened. Read-only.",
    query: { wallet: WALLET }, props: { wallet: text("A Solana wallet address."), lang: { type: "string", enum: ["en", "es", "pt", "ja"], description: "Language of the plain-words notes." } }, required: ["wallet"],
    example: { wallet: WALLET, count: 1, positions: [{ kind: "perp", venue: "phoenix", symbol: "NVDA", side: "long", toLiquidation: 0.08, notes: [{ code: "liquidation", text: "The price is 8% away from its liquidation price" }] }] },
  },
  "/api/rules": {
    description: "What changed in the rules of perps and prediction markets on Solana since a date: highest leverage, fees, margin, market status, delistings, and edits to the text that decides a prediction's payout. Read hourly.",
    query: { since: "2026-12-17" }, props: { since: text("ISO date or time. Default: 30 days ago."), venue: { type: "string", enum: ["jupiter", "gum", "phoenix", "pacifica", "jupiter-predict"], description: "Only this market place." }, market: text("Only this market: NVDA, or POLY-701504 for a prediction."), lang: { type: "string", enum: ["en", "es", "pt", "ja"], description: "Language of the plain-words sentence." } },
    example: { count: 1, changes: [{ venue: "phoenix", market: "NVDA", field: "maxLeverage", from: 20, to: 10, text: "Highest leverage: from 20x to 10x" }] },
  },
};

const DIALECT = "https://json-schema.org/draft/2020-12/schema";
/** What a paid call says about itself, or null for a path that isn't one. */
export function catalogEntry(pathname: string): { description: string; extensions: { bazaar: object } } | null {
  const c = Object.hasOwn(CALLS, pathname) ? CALLS[pathname] : null;
  if (!c) return null;
  const input = { type: { type: "string", const: "http" }, method: { type: "string", enum: ["GET"] }, queryParams: { type: "object", properties: c.props, ...(c.required ? { required: c.required } : {}) } };
  return {
    description: c.description,
    extensions: {
      bazaar: {
        info: { input: { type: "http", method: "GET", queryParams: c.query }, output: { type: "json", example: c.example } },
        schema: { $schema: DIALECT, type: "object", properties: { input: { type: "object", properties: input, required: ["type", "method"], additionalProperties: false }, output: { type: "object", properties: { type: { type: "string" }, example: { type: "object" } }, required: ["type"] } }, required: ["input"] },
      },
    },
  };
}
