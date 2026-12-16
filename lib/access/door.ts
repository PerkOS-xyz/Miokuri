// Who may read how many pages a day for free, and what happens after. Nobody is blocked: everybody starts again each
// day (UTC), a person goes on with one click, and a program is told the price.
//
// This file knows nothing about the app it runs in: no imports from it, and the counter and the hash come from outside.
// PerkOS products copy it as it is and wire it in their own proxy.ts (here, lib/door.ts).
export type Visitor = "person" | "search" | "program";

/** Search engines, AI assistants that answer a person's question with a link, and link previews: they bring people. */
const SEARCH = /googlebot|googleother|google-inspectiontool|bingbot|applebot(?!-extended)|duckduckbot|duckassistbot|oai-searchbot|chatgpt-user|perplexitybot|perplexity-user|claude-user|claude-searchbot|mistralai-user|yandexbot|baiduspider|facebookexternalhit|twitterbot|linkedinbot|slackbot|telegrambot|whatsapp|discordbot|redditbot|pinterestbot/i;
/** Clients that say they are a program. */
const PROGRAM = /bot\b|bot\/|crawl|spider|slurp|scan|monitor|sitewatch|uptime|headless|phantomjs|puppeteer|playwright|selenium|curl|wget|python|httpx|aiohttp|scrapy|okhttp|go-http|java\/|axios|node|undici|libwww|ruby|perl|postman|insomnia|rize-catches/i;

/** What a visitor says it is. Anyone can lie here: that is why a "person" has a limit too. */
export function visitorKind(userAgent: string | null): Visitor {
  if (!userAgent || userAgent.length < 20) return userAgent && SEARCH.test(userAgent) ? "search" : "program";
  return SEARCH.test(userAgent) ? "search" : PROGRAM.test(userAgent) ? "program" : "person";
}

export interface Limits {
  /** Pages a day for a client that says it is a program. */
  program: number;
  /** For one browser on one connection. Whoever goes past it and is a person goes on with a pass. */
  person: number;
  /** For everything that comes from one connection looking like browsers, whatever they call themselves. */
  address: number;
  /** For each address of a search engine or assistant. */
  search: number;
}

export interface Door {
  /**
   * Counts this page and says whether it is past the day's free ones. `later` keeps work going after the answer is
   * sent: a person is never made to wait for the count, so theirs takes effect from the next page on.
   *
   * `byThePage`: the page asked for this, not the person: a link it gets ready in case it is pressed. Those are many
   * for each page read, so they have a count of their own, five times the address's. Anyone can claim it, so it ends too.
   */
  ask(v: { address: string; userAgent: string | null; pass?: string | null; byThePage?: boolean }, later: (work: Promise<unknown>) => void): Promise<{ over: boolean; kind: Visitor }>;
}

export const endOfDay = (now: Date) => new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + 1));
export const secondsToTomorrow = (now: Date) => Math.max(1, Math.ceil((endOfDay(now).getTime() - now.getTime()) / 1000));

export function createDoor(o: {
  /** Adds one to a counter that is shared by every server and forgets itself after `ttlSeconds`; returns the new value. */
  count: (key: string, ttlSeconds: number) => Promise<number>;
  /** One way: an address is never kept as it is. */
  hash: (s: string) => string;
  limits: () => Limits;
  now?: () => Date;
}): Door {
  // Who is already past the limit today, as this server knows it: no need to count them again.
  let day = "";
  const full = new Set<string>();
  return {
    async ask(v, later) {
      const now = o.now?.() ?? new Date();
      const today = now.toISOString().slice(0, 10);
      if (today !== day || full.size > 5000) { full.clear(); day = today; }
      const kind = visitorKind(v.userAgent);
      const max = o.limits();
      const buckets: [string, number][] =
        kind !== "person" ? [[`${kind}:${o.hash(v.address)}`, max[kind]]]
        : v.byThePage ? [[`links:${o.hash(v.address)}`, max.address * 5]]
        : v.pass ? [[`pass:${v.pass}`, max.person]]
        : [[`person:${o.hash(`${v.address} ${v.userAgent}`)}`, max.person], [`address:${o.hash(v.address)}`, max.address]];
      if (buckets.some(([k]) => full.has(k))) return { over: true, kind };
      const ttl = secondsToTomorrow(now) + 60;
      // If the count can't be kept, the page is served.
      const work = Promise.all(buckets.map(async ([k, m]) => { if ((await o.count(`${k}:${today}`, ttl)) > m) full.add(k); })).catch(() => {});
      if (kind === "person") { later(work); return { over: false, kind }; }
      await work;
      return { over: buckets.some(([k]) => full.has(k)), kind };
    },
  };
}
