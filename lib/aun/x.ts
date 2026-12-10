import { createHmac, randomBytes } from "node:crypto";
import type { Mention, MentionSource, ReplyPoster } from "./types";

/**
 * X adapters for Aun: read the posts that tag @PerkOS_Aun and reply to one. Everything X-specific stays here.
 * Auth is OAuth 1.0a user context with the bot's own access token (it does not expire). The keys live only in the
 * deployment's environment, set by the owner:
 *   AUN_X_API_KEY, AUN_X_API_SECRET, AUN_X_ACCESS_TOKEN, AUN_X_ACCESS_SECRET, AUN_X_USER_ID
 * Without all five, xFromEnv() returns null and Aun has nothing to read or post (it stays a dry run).
 */
const API = "https://api.x.com/2";

interface Keys { apiKey: string; apiSecret: string; token: string; tokenSecret: string; userId: string }

const enc = (s: string) => encodeURIComponent(s).replace(/[!'()*]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`);

/** The OAuth 1.0a Authorization header for one request (HMAC-SHA1; query parameters are signed, a JSON body is not). */
export function oauthHeader(k: Pick<Keys, "apiKey" | "apiSecret" | "token" | "tokenSecret">, method: string, url: string, nonce = randomBytes(16).toString("hex"), ts = Math.floor(Date.now() / 1000), formBody: Record<string, string> = {}): string {
  const u = new URL(url);
  const oauth: Record<string, string> = {
    oauth_consumer_key: k.apiKey, oauth_nonce: nonce, oauth_signature_method: "HMAC-SHA1",
    oauth_timestamp: String(ts), oauth_token: k.token, oauth_version: "1.0",
  };
  const params = [...u.searchParams.entries(), ...Object.entries(formBody), ...Object.entries(oauth)].map(([a, b]) => [enc(a), enc(b)] as const).sort((x, y) => (x[0] === y[0] ? (x[1] < y[1] ? -1 : 1) : x[0] < y[0] ? -1 : 1));
  const base = [method.toUpperCase(), enc(`${u.origin}${u.pathname}`), enc(params.map(([a, b]) => `${a}=${b}`).join("&"))].join("&");
  const signature = createHmac("sha1", `${enc(k.apiSecret)}&${enc(k.tokenSecret)}`).update(base).digest("base64");
  return "OAuth " + Object.entries({ ...oauth, oauth_signature: signature }).map(([a, b]) => `${enc(a)}="${enc(b)}"`).join(", ");
}

interface XUser { id: string; username: string; protected?: boolean }
interface XPost { id: string; text: string; author_id?: string; entities?: { urls?: { expanded_url?: string; unwound_url?: string }[] }; referenced_tweets?: { type: string; id: string }[] }

const urlsOf = (p: XPost) => (p.entities?.urls ?? []).map((u) => u.unwound_url || u.expanded_url || "").filter(Boolean);

export function xMentions(k: Keys, fetcher: typeof fetch = fetch): MentionSource {
  return {
    id: "x",
    async fetchSince(sinceId, max) {
      const q = new URLSearchParams({
        max_results: String(Math.min(Math.max(max, 5), 100)),
        expansions: "author_id,referenced_tweets.id",
        "tweet.fields": "entities,author_id,referenced_tweets",
        "user.fields": "username,protected",
      });
      if (sinceId) q.set("since_id", sinceId);
      const url = `${API}/users/${k.userId}/mentions?${q.toString()}`;
      const res = await fetcher(url, { headers: { authorization: oauthHeader(k, "GET", url) }, signal: AbortSignal.timeout(15_000) });
      if (!res.ok) throw new Error(`X mentions ${res.status}`);
      const j = (await res.json()) as { data?: XPost[]; includes?: { users?: XUser[]; tweets?: XPost[] }; meta?: { newest_id?: string } };
      const users = new Map((j.includes?.users ?? []).map((u) => [u.id, u]));
      const posts = new Map((j.includes?.tweets ?? []).map((t) => [t.id, t]));
      const mentions: Mention[] = (j.data ?? []).map((p) => {
        const ref = p.referenced_tweets?.find((r) => r.type === "replied_to" || r.type === "quoted");
        const parent = ref ? posts.get(ref.id) : undefined;
        const author = p.author_id ? users.get(p.author_id) : undefined;
        return {
          id: p.id, text: p.text, authorId: p.author_id ?? "", authorHandle: author?.username ?? "", urls: urlsOf(p),
          parent: parent ? { id: parent.id, text: parent.text, urls: urlsOf(parent) } : null, protectedAuthor: !!author?.protected,
        };
      }).reverse();
      return { mentions: mentions.slice(0, max), newestId: j.meta?.newest_id ?? null };
    },
  };
}

export function xReplies(k: Keys, fetcher: typeof fetch = fetch): ReplyPoster {
  return {
    id: "x",
    async reply(toPostId, text) {
      const url = `${API}/tweets`;
      const res = await fetcher(url, {
        method: "POST",
        headers: { authorization: oauthHeader(k, "POST", url), "content-type": "application/json" },
        body: JSON.stringify({ text, reply: { in_reply_to_tweet_id: toPostId } }),
        signal: AbortSignal.timeout(15_000),
      });
      if (!res.ok) throw new Error(`X reply ${res.status}`);
      const j = (await res.json()) as { data?: { id?: string } };
      return { id: j.data?.id ?? "" };
    },
  };
}

/** The X adapters when all five keys are set in the environment; otherwise null (nothing is read or posted). */
export function xFromEnv(env: Record<string, string | undefined> = process.env): { source: MentionSource; poster: ReplyPoster; userId: string } | null {
  const k: Keys = { apiKey: env.AUN_X_API_KEY ?? "", apiSecret: env.AUN_X_API_SECRET ?? "", token: env.AUN_X_ACCESS_TOKEN ?? "", tokenSecret: env.AUN_X_ACCESS_SECRET ?? "", userId: env.AUN_X_USER_ID ?? "" };
  if (!k.apiKey || !k.apiSecret || !k.token || !k.tokenSecret || !k.userId) return null;
  return { source: xMentions(k), poster: xReplies(k), userId: k.userId };
}
