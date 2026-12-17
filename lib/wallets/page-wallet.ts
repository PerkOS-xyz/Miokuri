import { useSyncExternalStore } from "react";
import { msg } from "../i18n";

/**
 * The home page's wallet, for what sits outside that page (Aun's chat is on every page; the wallet connection is only
 * mounted on the home). Home publishes it here; elsewhere it is null and the sign-in cookie is all there is.
 */
export interface SharedWallet {
  address: string;
  signMessage(text: string): Promise<string>;
  connect(): void;
}
let now: SharedWallet | null = null;
const listeners = new Set<() => void>();
export function shareWallet(w: SharedWallet | null) { now = w; for (const l of listeners) l(); }
const subscribe = (l: () => void) => { listeners.add(l); return () => void listeners.delete(l); };
export const useSharedWallet = () => useSyncExternalStore(subscribe, () => now, () => null);

/** Sent on window when this browser signs in or out, so every part of the page follows. */
export const SESSION_EVENT = "miokuri:session";
export const sessionChanged = () => window.dispatchEvent(new Event(SESSION_EVENT));

/** Signs in with the wallet: one message that proves it, and a week-long cookie. Throws when it didn't work. */
export async function signInWith(w: Pick<SharedWallet, "address" | "signMessage">): Promise<void> {
  const g = await fetch(`/api/session?wallet=${w.address}`, { cache: "no-store" }).then((r) => r.json());
  if (!g?.message) throw new Error(msg("Sign-in isn't available on this deployment."));
  const signature = await w.signMessage(g.message);
  const r = await fetch("/api/session", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ wallet: w.address, ts: g.ts, nonce: g.nonce, signature }) });
  if (!r.ok) throw new Error((await r.json().catch(() => ({})))?.error ?? msg("sign-in failed"));
  sessionChanged();
}

/** Signs in only when this browser isn't already signed in as that wallet. */
export async function ensureSignedIn(w: Pick<SharedWallet, "address" | "signMessage">): Promise<void> {
  const now = await fetch(`/api/session?wallet=${w.address}`, { cache: "no-store" }).then((r) => r.json());
  if (now?.on === false || now?.wallet === w.address) return;
  await signInWith(w);
}
