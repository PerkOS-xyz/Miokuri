"use client";

import { NET } from "@/lib/network";

import { useEffect, useState } from "react";
import { PublicKey } from "@solana/web3.js";
import { CHAIN } from "@/lib/burner/burner";
import { memberMessage, type MemberPayload } from "@/lib/member";
import { sideWord } from "@/lib/explain";
import { href, msg, type T } from "@/lib/i18n";
import { SOCIAL, describeRules, linkUrl, socialMessage, splitPayment } from "@/lib/social";
import { subscribeIxs } from "@/lib/social-pay";
import { FEE, type Me } from "../visitor";
import type { PageWallet } from "../wallet-root";
import { ensureSignedIn } from "@/lib/wallets/page-wallet";
import { useHref, useT } from "./i18n";
import { type Any, ago } from "./kit";
import { Rich } from "./rich";

const signed = (x: number) => `${x > 0 ? "+" : x < 0 ? "−" : ""}$${Math.abs(x).toFixed(2)}`;
const short = (a: string) => `${a.slice(0, 4)}…${a.slice(-4)}`;
const nowMs = () => Date.now();
const LINK_LABEL: Record<string, string> = { x: "X", telegram: "Telegram", farcaster: "Farcaster", website: msg("Website") };
/** A creator's shareable page, and an X post that links to it, both in the sharer's language. */
const pageOf = (wallet: string, t: T) => `${typeof window !== "undefined" ? window.location.origin : ""}${href(t.lang, `/c/${wallet}`)}`;
const shareOnX = (wallet: string, own: boolean, t: T) =>
  `https://x.com/intent/tweet?text=${encodeURIComponent(own ? t("My strategies on {brand}: every yes and every no on Solana.", { brand: "Miokuri" }) : t("Strategies worth a look on Miokuri:"))}&url=${encodeURIComponent(pageOf(wallet, t))}`;
/** A strategy's rules in plain words, when they are public. */
const rulesText = (c: Any, t: T): string | null => (c.rules ? describeRules(c.rules, t) : c.describe ? t(c.describe) : null);
/** "Free" or "$5/mo". */
const priceText = (usd: number, t: T) => (usd ? t("${usd}/mo||price per month, short", { usd }) : t("Free||price: costs nothing"));
/** A recent pick of a strategy: its side, the price then and now, and when. */
const pickText = (p: Any, t: T) => t("{side} at {price} · now {now} · {ago}", { side: sideWord(p.side, t), price: `${Math.round(p.then * 100)}¢`, now: p.now == null ? "—" : `${Math.round(p.now * 100)}¢`, ago: ago(p.ts, t) });

/** One signed marketplace action (cannot move funds). */
async function act(wallet: PageWallet, action: string, payload: Record<string, unknown>) {
  const addr = wallet.publicKey!.toBase58();
  const ts = nowMs();
  const signature = await wallet.signMessage(socialMessage(addr, ts, action, payload));
  const r = await fetch("/api/social", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ wallet: addr, ts, action, payload, signature }) });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.error ?? `desk ${r.status}`);
  return j;
}

/** A paid follow: one transaction from the follower's wallet, the creator's share and Miokuri's, then recorded. */
async function subscribe(wallet: PageWallet, c: Any) {
  const me = wallet.publicKey!;
  // Signed in before paying: the desk only records a payment for the wallet that made it.
  await ensureSignedIn({ address: me.toBase58(), signMessage: (text) => wallet.signMessage(text) });
  const tx = await wallet.sendInstructions(subscribeIxs({ payer: me, creator: new PublicKey(c.owner), treasury: new PublicKey(FEE.wallet), mint: CHAIN.usdcMint, priceUsdc: c.priceUsdc }));
  const r = await fetch("/api/social", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ wallet: me.toBase58(), action: "subscribe", payload: { id: c.id }, tx }) });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.error ?? `desk ${r.status}`);
  return tx;
}

/** Sets the visitor's practice to a strategy (signed like the rest of the desk settings). */
async function practiceThis(wallet: PageWallet, me: Me, id: string) {
  const addr = wallet.publicKey!.toBase58();
  const payload: MemberPayload = { favorites: me.member.favorites, strategy: me.member.strategy, practice: { template: `strategy:${id}`, stakeUsdc: 5 } };
  const ts = nowMs();
  const signature = await wallet.signMessage(memberMessage(addr, ts, payload));
  const r = await fetch("/api/me", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ wallet: addr, ts, payload, signature }) });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.error ?? `desk ${r.status}`);
}

function Links({ links }: { links: Any }) {
  const t = useT();
  const entries = Object.entries(links ?? {}) as [string, string][];
  if (!entries.length) return null;
  return (
    <span className="flex flex-wrap gap-x-3 gap-y-1 text-[12px]">
      {entries.map(([k, v]) => <a key={k} className="link text-mute" href={linkUrl(k as "x", v)} target="_blank" rel="noreferrer nofollow">{t(LINK_LABEL[k])}{k !== "website" ? ` @${v}` : ""} ↗</a>)}
    </span>
  );
}

function Record({ r }: { r: Any }) {
  const t = useT();
  return (
    <span className="num text-[12px] text-mute">
      {r.priced >= 3 && r.returnPct != null
        ? <Rich text={t("<r>{result}%</r> after costs · {n} trades", { result: `${r.returnPct > 0 ? "+" : ""}${r.returnPct}`, n: r.priced })} tags={{ r: (x) => <span className={r.returnPct > 0 ? "text-go" : r.returnPct < 0 ? "text-alert" : ""}>{x}</span> }} />
        : t.n(r.trades, "{n} trade so far · ranked at 3", "{n} trades so far · ranked at 3")}
    </span>
  );
}

const FOLLOWING = msg("Following.||done: you now follow this strategy"), SUBSCRIBED = msg("Subscribed for 30 days.");
/** The current value of a slider, inside its label. */
const value = (c: string) => <span className="num text-paper">{c}</span>;

/**
 * Strategies from creators: anyone can read the cards and the records; a connected visitor can follow free ones,
 * subscribe to paid ones, practice them, and open a creator's profile.
 */
export function Marketplace({ s, wallet, me, reloadMe, onConnect }: { s: Any; wallet?: PageWallet | null; me?: Me | null; reloadMe?: () => void; onConnect?: () => void }) {
  const t = useT(), h = useHref();
  const m = s.market;
  // A shared link (/c/<wallet> → "Follow") lands here with ?creator=<wallet>: open that profile.
  const [creator, setCreator] = useState<string | null>(() => (typeof window !== "undefined" ? new URLSearchParams(window.location.search).get("creator") : null));
  useEffect(() => {
    if (creator && typeof window !== "undefined" && new URLSearchParams(window.location.search).get("creator") === creator) {
      document.getElementById("strategies")?.scrollIntoView({ behavior: "smooth", block: "start" });
    }
  }, [creator]);
  const [busy, setBusy] = useState("");
  const [note, setNote] = useState<{ id: string; text: string } | null>(null);
  if (!m) return null;
  const conn = !!wallet?.publicKey && !!me;
  const following = new Map<string, Any>((me?.social?.following ?? []).map((f: Any) => [f.id, f]));
  // `label` is what to say once it is done; it also names the button that is working.
  const run = async (id: string, label: string, fn: () => Promise<unknown>) => {
    setBusy(id + label); setNote(null);
    try { await fn(); reloadMe?.(); setNote({ id, text: t(label) }); } catch (e) { setNote({ id, text: t("Not done: {why}", { why: t((e as Error).message).slice(0, 140) }) }); }
    setBusy("");
  };
  const list: Any[] = m.strategies;
  const prof = creator ? list.find((c) => c.owner === creator)?.creator : null;

  return (
    <section className="mt-14" aria-label={t("Strategies from creators")} id="strategies">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 className="font-display text-[28px]">{t("Strategies from creators")}</h2>
        <span className="text-[12.5px] text-dim">{t.n(m.creators, "{n} creator", "{n} creators")} · {t.n(m.follows, "{n} follow||how many times people followed a strategy", "{n} follows||how many times people followed a strategy")} · {t(NET.money)}</span>
      </div>
      <p className="mt-3 max-w-2xl text-[14px] leading-relaxed text-mute">{t("Creators publish their own rules. Each one runs on Miokuri's real decisions from the day it was made, with costs and fees, so the record can't be picked after the fact. Follow free ones, or subscribe to paid ones: {share}% goes to the creator.", { share: Math.round(SOCIAL.creatorShare * 100) })}</p>

      {list.length === 0 ? (
        <p className="mt-5 rounded-2xl border border-line px-5 py-4 text-[13.5px] text-mute">{t("No strategies published yet. Be the first: build one in My desk.")}</p>
      ) : (
        <ul className="mt-5 grid gap-4 lg:grid-cols-2">
          {list.map((c) => {
            const f = following.get(c.id), mineOwn = c.owner === wallet?.publicKey?.toBase58();
            return (
              <li key={c.id} className="rounded-2xl border border-line p-5">
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <p className="text-[16px] text-paper">{c.name}</p>
                    <button onClick={() => setCreator(c.owner)} className="mt-0.5 text-[12.5px] text-mute hover:text-paper"><Rich text={t("by <x/>||the creator's name follows")} tags={{ x: () => <span className="underline underline-offset-2">{c.creator?.name ?? short(c.owner)}</span> }} /></button>
                  </div>
                  <span className={`shrink-0 rounded-full px-2.5 py-0.5 text-[11.5px] ${c.priceUsdc ? "bg-sol/15 text-sol" : "border border-line text-mute"}`}>{c.priceUsdc ? t("${usd} a month", { usd: c.priceUsdc }) : t("Free||price: costs nothing")}</span>
                </div>
                {c.description && <p className="mt-2 text-[13px] leading-relaxed text-mute">{c.description}</p>}
                <p className="mt-2 text-[12.5px] text-dim">{rulesText(c, t) ?? t("Rules and picks are visible to subscribers.")} {t("Started {ago}", { ago: ago(c.createdAt, t) })} · {t.n(c.followers, "{n} follower", "{n} followers")}</p>
                <div className="mt-2"><Record r={c.record} /></div>
                {c.record.recent?.length > 0 && (
                  <ul className="num mt-2 space-y-0.5 text-[11.5px] text-dim">
                    {c.record.recent.slice(0, 3).map((p: Any) => <li key={p.receiptId}>{pickText(p, t)}</li>)}
                  </ul>
                )}
                <div className="mt-4 flex flex-wrap gap-2 text-[13px]">
                  {!conn ? (
                    <button onClick={onConnect} className="rounded-lg border border-line px-3 py-1.5 text-paper hover:border-paper/60">{t("Connect to follow")}</button>
                  ) : mineOwn ? (
                    <span className="rounded-lg border border-line px-3 py-1.5 text-mute">{t("Your strategy")}</span>
                  ) : f?.active ? (
                    <>
                      <span className="rounded-lg border border-go/40 px-3 py-1.5 text-go">{f.paidUntil ? t("✓ Following · until {date}", { date: new Date(f.paidUntil).toLocaleDateString() }) : t("✓ Following")}</span>
                      <button disabled={!!busy} onClick={() => run(c.id, msg("Now practicing it."), () => practiceThis(wallet!, me!, c.id))} className="rounded-lg border border-line px-3 py-1.5 text-paper hover:border-paper/60">{t("Practice it")}</button>
                      {!c.priceUsdc && <button disabled={!!busy} onClick={() => run(c.id, msg("Unfollowed."), () => act(wallet!, "unfollow", { id: c.id }))} className="rounded-lg px-2 py-1.5 text-mute hover:text-paper">{t("Unfollow")}</button>}
                    </>
                  ) : c.priceUsdc ? (
                    <button disabled={!!busy} onClick={() => run(c.id, SUBSCRIBED, () => subscribe(wallet!, c))} className="rounded-lg bg-paper px-3 py-1.5 font-medium text-ink disabled:opacity-60">
                      {busy === c.id + SUBSCRIBED ? t("Approve in your wallet…") : t("Subscribe · ${usd} for 30 days", { usd: c.priceUsdc })}
                    </button>
                  ) : (
                    <button disabled={!!busy} onClick={() => run(c.id, FOLLOWING, () => act(wallet!, "follow", { id: c.id }))} className="rounded-lg bg-paper px-3 py-1.5 font-medium text-ink disabled:opacity-60">{busy === c.id + FOLLOWING ? t("Sign in your wallet…") : t("Follow")}</button>
                  )}
                </div>
                {note && note.id === c.id && <p className="mt-2 text-[12px] text-mute">{note.text}</p>}
              </li>
            );
          })}
        </ul>
      )}
      <p className="mt-3 text-[12px] leading-relaxed text-dim">{t("Creators set their own rules and prices. Miokuri doesn't review or endorse them, and none of this is advice.")} {NET.isMainnet ? t("Payments are real USDC on Solana mainnet; follow and subscribe only with money you can afford to lose.") : t("Pretend and test money on Solana devnet. Strategies can't be paid for with real money today.")}</p>

      {creator && (
        <div className="fixed inset-0 z-50 grid place-items-center bg-ink/80 p-4" role="dialog" aria-label={t("Creator profile")} onClick={() => setCreator(null)}>
          <div className="max-h-[85vh] w-full max-w-lg overflow-y-auto rounded-2xl border border-line bg-ink-2 p-6" onClick={(e) => e.stopPropagation()}>
            <div className="flex items-start justify-between gap-3">
              <div>
                <p className="font-display text-[24px]">{prof?.name ?? short(creator)}</p>
                <p className="num text-[11.5px] text-dim">{short(creator)}</p>
              </div>
              <button onClick={() => setCreator(null)} className="text-mute hover:text-paper" aria-label={t("Close||verb: close this panel")}>✕</button>
            </div>
            {prof?.bio && <p className="mt-3 text-[13.5px] leading-relaxed text-mute">{prof.bio}</p>}
            <div className="mt-3"><Links links={prof?.links} /></div>
            <p className="mt-3 flex gap-4 text-[12.5px]">
              <a className="link text-mute" href={h(`/c/${creator}`)}>{t("Their page ↗")}</a>
              <a className="link text-mute" href={shareOnX(creator, creator === wallet?.publicKey?.toBase58(), t)} target="_blank" rel="noreferrer">{t("Share on X ↗")}</a>
            </p>
            <p className="mt-4 text-[12.5px] text-dim">{t.n(list.filter((c) => c.owner === creator).reduce((a, c) => a + c.followers, 0), "{n} follower across their strategies", "{n} followers across their strategies")}</p>
            <ul className="mt-3 space-y-2">
              {list.filter((c) => c.owner === creator).map((c) => (
                <li key={c.id} className="rounded-xl border border-line px-3 py-2.5">
                  <p className="flex justify-between gap-2 text-[13.5px] text-paper"><span>{c.name}</span><span className="text-[12px] text-mute">{priceText(c.priceUsdc, t)}</span></p>
                  <Record r={c.record} />
                </li>
              ))}
            </ul>
          </div>
        </div>
      )}
    </section>
  );
}

const PRESET = (p: Any) => ({ sources: p.sources === "any" ? ["market_prob", "wallet", "x_call"] : p.sources, minEdge: p.minEdge, minPrice: p.minPrice, maxPrice: p.maxPrice, perDay: p.perDay, onlyDeskYes: !!p.onlyDeskYes });

/** My desk: the creator's profile, building and publishing strategies, and what they follow. */
export function CreatorStudio({ s, me, wallet, reloadMe }: { s: Any; me: Me; wallet: PageWallet; reloadMe: () => void }) {
  const t = useT(), h = useHref();
  const social = me.social;
  const prof = social?.profile ?? null;
  const templates: Any[] = s.practice?.templates ?? [];
  const [editProfile, setEditProfile] = useState(false);
  const [pf, setPf] = useState({ name: prof?.name ?? "", bio: prof?.bio ?? "", x: prof?.links.x ?? "", telegram: prof?.links.telegram ?? "", farcaster: prof?.links.farcaster ?? "", website: prof?.links.website ?? "" });
  const [building, setBuilding] = useState(false);
  const [base, setBase] = useState("careful");
  const [rules, setRules] = useState(() => PRESET(templates.find((x) => x.id === "careful") ?? templates[0] ?? {}));
  const [form, setForm] = useState({ name: "", description: "", priceUsdc: 0 });
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState("");
  if (!social) return null;
  const run = async (fn: () => Promise<unknown>, ok: string) => {
    setBusy(true); setNote("");
    try { await fn(); setNote(ok); reloadMe(); return true; } catch (e) { setNote(t("Not saved: {why}", { why: t((e as Error).message).slice(0, 160) })); return false; } finally { setBusy(false); }
  };
  const input = "w-full rounded-lg border border-line bg-ink-3 px-3 py-2 text-[13px] text-paper placeholder:text-dim";
  const toggleSrc = (k: string) => setRules({ ...rules, sources: rules.sources.includes(k) ? rules.sources.filter((x: string) => x !== k) : [...rules.sources, k] });

  return (
    <section className="mt-6 rounded-2xl border border-line p-5" aria-label={t("Creator studio")}>
      <h2 className="font-display text-[22px]">{t("Publish a strategy")}</h2>
      <p className="mt-1 text-[13px] leading-relaxed text-mute">{t("Build your own rules, publish them free or paid, and let people follow you. Your record only counts from the day you create a strategy.")}</p>

      {/* Profile */}
      <div className="mt-4 rounded-xl border border-line p-4">
        {!prof || editProfile ? (
          <>
            <p className="text-[13.5px] text-paper">{prof ? t("Edit your profile") : t("1. Your public profile")}</p>
            <div className="mt-2 grid gap-2">
              <input className={input} placeholder={t("Name people will see")} value={pf.name} onChange={(e) => setPf({ ...pf, name: e.target.value })} maxLength={SOCIAL.nameMax} />
              <textarea className={input} placeholder={t("Short bio: how you trade, what you watch")} value={pf.bio} onChange={(e) => setPf({ ...pf, bio: e.target.value })} maxLength={SOCIAL.bioMax} rows={2} />
              <div className="grid grid-cols-2 gap-2">
                <input className={input} placeholder={t("X handle")} value={pf.x} onChange={(e) => setPf({ ...pf, x: e.target.value })} />
                <input className={input} placeholder="Telegram" value={pf.telegram} onChange={(e) => setPf({ ...pf, telegram: e.target.value })} />
                <input className={input} placeholder="Farcaster" value={pf.farcaster} onChange={(e) => setPf({ ...pf, farcaster: e.target.value })} />
                <input className={input} placeholder={t("Website (https)")} value={pf.website} onChange={(e) => setPf({ ...pf, website: e.target.value })} />
              </div>
            </div>
            <div className="mt-3 flex gap-2">
              <button disabled={busy} onClick={async () => { if (await run(() => act(wallet, "profile", { name: pf.name, bio: pf.bio, links: { x: pf.x, telegram: pf.telegram, farcaster: pf.farcaster, website: pf.website } }), t("Profile saved."))) setEditProfile(false); }}
                className="rounded-lg bg-paper px-4 py-2 text-[13px] font-medium text-ink disabled:opacity-60">{busy ? t("Sign in your wallet…") : t("Save profile")}</button>
              {prof && <button onClick={() => setEditProfile(false)} className="rounded-lg px-3 text-[13px] text-mute hover:text-paper">{t("Cancel")}</button>}
            </div>
          </>
        ) : (
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0">
              <p className="text-[14px] text-paper">{prof.name}</p>
              {prof.bio && <p className="mt-0.5 text-[12.5px] text-mute">{prof.bio}</p>}
              <div className="mt-1.5"><Links links={prof.links} /></div>
              <p className="mt-2 flex gap-4 text-[12.5px]">
                <a className="link text-paper" href={h(`/c/${wallet.publicKey!.toBase58()}`)} target="_blank" rel="noreferrer">{t("Your public page ↗")}</a>
                <a className="link text-paper" href={shareOnX(wallet.publicKey!.toBase58(), true, t)} target="_blank" rel="noreferrer">{t("Share on X ↗")}</a>
              </p>
            </div>
            <button onClick={() => setEditProfile(true)} className="shrink-0 text-[12.5px] text-mute hover:text-paper">{t("Edit")}</button>
          </div>
        )}
      </div>

      {/* Own strategies */}
      {prof && social.strategies.length > 0 && (
        <ul className="mt-4 space-y-2">
          {social.strategies.map((c: Any) => (
            <li key={c.id} className="rounded-xl border border-line px-4 py-3">
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <p className="text-[13.5px] text-paper">{c.name} <span className="text-[12px] text-mute">· {priceText(c.priceUsdc, t)} · {t.n(c.followers, "{n} follower", "{n} followers")}</span></p>
                  <p className="text-[12px] text-dim">{rulesText(c, t)}</p>
                  <Record r={c.record} />
                </div>
                <button disabled={busy} onClick={() => run(() => act(wallet, c.publishedAt ? "unpublish" : "publish", { id: c.id }), c.publishedAt ? t("Taken down.") : t("Published."))}
                  className={`shrink-0 rounded-lg px-3 py-1.5 text-[12.5px] ${c.publishedAt ? "border border-line text-mute hover:text-paper" : "bg-go font-medium text-ink"}`}>{c.publishedAt ? t("Unpublish") : t("Publish")}</button>
              </div>
            </li>
          ))}
        </ul>
      )}

      {/* Builder */}
      {prof && (building ? (
        <div className="mt-4 rounded-xl border border-line p-4">
          <p className="text-[13.5px] text-paper">{t("New strategy")}</p>
          <p className="mt-2 text-[12px] text-dim">{t("Start from||pick a template to begin with")}</p>
          <div className="mt-1 flex flex-wrap gap-1.5">
            {templates.map((x) => (
              <button key={x.id} onClick={() => { setBase(x.id); setRules(PRESET(x)); }} aria-pressed={base === x.id}
                className={`rounded-full border px-2.5 py-1 text-[12px] ${base === x.id ? "border-paper text-paper" : "border-line text-mute hover:text-paper"}`}>{t(x.name)}</button>
            ))}
          </div>
          <div className="mt-3 grid gap-3 text-[12.5px] text-mute sm:grid-cols-2">
            <label className="block"><Rich text={t("Edge after costs, at least <v>{edge}</v>", { edge: t("{n} pts||percentage points, short", { n: (rules.minEdge * 100).toFixed(1) }) })} tags={{ v: value }} />
              <input type="range" min={0} max={0.08} step={0.0025} value={rules.minEdge} onChange={(e) => setRules({ ...rules, minEdge: Number(e.target.value) })} className="mt-1 w-full" disabled={rules.onlyDeskYes} /></label>
            <label className="block"><Rich text={t("Trades a day, at most <v>{n}</v>", { n: rules.perDay })} tags={{ v: value }} />
              <input type="range" min={1} max={10} step={1} value={rules.perDay} onChange={(e) => setRules({ ...rules, perDay: Number(e.target.value) })} className="mt-1 w-full" /></label>
            <label className="block"><Rich text={t("Cheapest price <v>{price}</v>", { price: `${Math.round(rules.minPrice * 100)}¢` })} tags={{ v: value }} />
              <input type="range" min={0} max={0.5} step={0.05} value={rules.minPrice} onChange={(e) => setRules({ ...rules, minPrice: Number(e.target.value) })} className="mt-1 w-full" /></label>
            <label className="block"><Rich text={t("Most expensive price <v>{price}</v>", { price: `${Math.round(rules.maxPrice * 100)}¢` })} tags={{ v: value }} />
              <input type="range" min={0.5} max={1} step={0.05} value={rules.maxPrice} onChange={(e) => setRules({ ...rules, maxPrice: Number(e.target.value) })} className="mt-1 w-full" /></label>
          </div>
          <div className="mt-3 flex flex-wrap gap-x-4 gap-y-1 text-[12.5px] text-mute">
            {[["market_prob", t("Polymarket prices")], ["wallet", t("Tracked wallets")], ["x_call", t("Calls on X")]].map(([k, l]) => (
              <label key={k} className="flex items-center gap-1.5"><input type="checkbox" checked={rules.sources.includes(k)} onChange={() => toggleSrc(k)} />{l}</label>
            ))}
            <label className="flex items-center gap-1.5"><input type="checkbox" checked={rules.onlyDeskYes} onChange={(e) => setRules({ ...rules, onlyDeskYes: e.target.checked })} />{t("Only when Miokuri buys")}</label>
          </div>
          <div className="mt-3 grid gap-2">
            <input className={input} placeholder={t("Strategy name")} value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} maxLength={SOCIAL.nameMax} />
            <textarea className={input} placeholder={t("What it does, in your words")} value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} maxLength={SOCIAL.descMax} rows={2} />
          </div>
          <div className="mt-3 flex flex-wrap items-center gap-2 text-[12.5px] text-mute">
            <span>{t("Price")}</span>
            {!SOCIAL.paid && <span className="text-dim">{t("Free for now: paid strategies open later.")}</span>}
            {SOCIAL.paid && SOCIAL.prices.map((v) => (
              <button key={v} onClick={() => setForm({ ...form, priceUsdc: v })} aria-pressed={form.priceUsdc === v}
                className={`num rounded-lg border px-3 py-1 ${form.priceUsdc === v ? "border-paper text-paper" : "border-line hover:text-paper"}`}>{priceText(v, t)}</button>
            ))}
            {form.priceUsdc > 0 && <span className="text-dim">{t("you get ${usd} per subscriber a month", { usd: splitPayment(form.priceUsdc).creator })}</span>}
          </div>
          <div className="mt-4 flex gap-2">
            <button disabled={busy || rules.sources.length === 0} onClick={async () => { if (await run(() => act(wallet, "create", { name: form.name, description: form.description, priceUsdc: form.priceUsdc, base, rules }), t("Created. Publish it when you're ready: its record starts now."))) { setBuilding(false); setForm({ name: "", description: "", priceUsdc: 0 }); } }}
              className="flex-1 rounded-xl bg-paper py-2.5 text-[14px] font-medium text-ink disabled:opacity-60">{busy ? t("Sign in your wallet…") : t("Create strategy")}</button>
            <button onClick={() => setBuilding(false)} className="rounded-xl border border-line px-4 text-[13px] text-mute hover:text-paper">{t("Cancel")}</button>
          </div>
        </div>
      ) : (
        <button onClick={() => setBuilding(true)} className="mt-4 w-full rounded-xl border border-dashed border-line py-2.5 text-[13.5px] text-paper hover:border-paper/60">{t("+ New strategy")}</button>
      ))}

      {/* Following */}
      {social.following.length > 0 && (
        <div className="mt-5 border-t border-line pt-4">
          <p className="text-[13.5px] text-paper">{t("You follow||heading: the strategies you follow")}</p>
          <ul className="mt-2 space-y-2">
            {social.following.map((c: Any) => (
              <li key={c.id} className="rounded-xl border border-line px-4 py-3">
                <p className="text-[13.5px] text-paper">{c.name} <span className="text-[12px] text-mute"><Rich text={t("by <x/>||the creator's name follows")} tags={{ x: () => c.creator?.name ?? short(c.owner) }} /> · {c.active ? (c.paidUntil ? t("until {date}", { date: new Date(c.paidUntil).toLocaleDateString() }) : t("free||price: costs nothing")) : t("expired||a paid subscription that ended")}</span></p>
                {c.describe && <p className="text-[12px] text-dim">{rulesText(c, t)}</p>}
                <Record r={c.record} />
                {c.record.recent?.length > 0 && (
                  <ul className="num mt-1.5 space-y-0.5 text-[11.5px] text-dim">
                    {c.record.recent.map((p: Any) => <li key={p.receiptId}>{t("Pick: {pick} ({result})||pick is one line: side, price then, price now, when", { pick: pickText(p, t), result: signed(p.now == null ? 0 : p.shares * p.now - p.usdc) })}</li>)}
                  </ul>
                )}
              </li>
            ))}
          </ul>
        </div>
      )}
      {note && <p className="mt-3 text-[12.5px] text-mute">{note}</p>}
    </section>
  );
}
