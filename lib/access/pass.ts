// The pass of a person who read more pages than one connection usually does (an office or a phone company can have many
// people behind one address): one click gives a day more. It says nothing about who they are: a random number, until when
// it is good, and the server's signature. Knows nothing about the app, like door.ts.
import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";

export const PASS_SECONDS = 86_400;
const sign = (secret: string, body: string) => createHmac("sha256", createHmac("sha256", secret).update("person-pass").digest()).update(body).digest("base64url");

export function newPass(secret: string, now = Date.now()): string {
  const body = `${randomBytes(12).toString("hex")}.${Math.floor(now / 1000) + PASS_SECONDS}`;
  return `${body}.${sign(secret, body)}`;
}

/** The pass's number if the server signed it and it is still good, or null. */
export function readPass(secret: string, value: string | null | undefined, now = Date.now()): string | null {
  const [id, until, mac] = (value ?? "").split(".");
  if (!id || !until || !mac || !(Number(until) * 1000 > now)) return null;
  const good = Buffer.from(sign(secret, `${id}.${until}`)), got = Buffer.from(mac);
  return good.length === got.length && timingSafeEqual(good, got) ? id : null;
}

/** True for a request made from one of this site's own pages. A browser writes Sec-Fetch-Site by itself, and no web page can change it. */
export function fromOwnPages(h: Headers): boolean {
  const site = h.get("sec-fetch-site");
  if (site) return site === "same-origin";
  // Old browsers don't send it.
  try { return new URL(h.get("referer") ?? "").host === h.get("host"); } catch { return false; }
}
