import { NET } from "@/lib/network";
import type { Metadata } from "next";
import { headers } from "next/headers";
import Link from "next/link";
import { notFound } from "next/navigation";
import { connection } from "next/server";
import { BRAND } from "@/lib/config";
import { creatorPage, creatorSummary } from "@/lib/creator-page";
import { linkUrl } from "@/lib/social";

/** Rendered per request with the desk's live data (what X fetches when the link is shared), so it may block. */
export const instant = false;

type Props = { params: Promise<{ wallet: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  await connection(); // live desk data: rendered per request
  const c = await creatorPage((await params).wallet);
  if (!c) return { title: `${BRAND.name} · creator not found` };
  const title = `${c.profile.name} on ${BRAND.name}`;
  const description = creatorSummary(c);
  // The preview image comes from ./opengraph-image.tsx (Next attaches it).
  const path = `/c/${(await params).wallet}`;
  return { title, description, alternates: { canonical: path }, openGraph: { title, description, url: path }, twitter: { card: "summary_large_image", title, description, site: `@${BRAND.x}`, ...(c.profile.links.x ? { creator: `@${c.profile.links.x}` } : {}) } };
}

const LABEL: Record<string, string> = { x: "X", telegram: "Telegram", farcaster: "Farcaster", website: "Website" };
const ago = (ts: number) => { const d = Math.max(0, Date.now() - ts), h = d / 3_600_000; return h < 1 ? `${Math.round(d / 60_000)}m ago` : h < 48 ? `${Math.round(h)}h ago` : `${Math.round(h / 24)}d ago`; };

/**
 * A creator's shareable page: what an influencer posts on X. Read-only and server-rendered (fast, and the preview card
 * matches it); following happens in the app, which opens on this creator's profile.
 */
export default async function CreatorPageView({ params }: Props) {
  await connection();
  const c = await creatorPage((await params).wallet);
  if (!c) notFound();
  const links = Object.entries(c.profile.links) as [keyof typeof c.profile.links, string][];
  // X needs an absolute link: the canonical site when set, otherwise the host this page was served from.
  const h = await headers();
  const host = h.get("x-forwarded-host") ?? h.get("host") ?? "";
  const origin = BRAND.site || (host ? `${host.startsWith("localhost") ? "http" : "https"}://${host}` : "");
  const share = `https://x.com/intent/tweet?text=${encodeURIComponent(`My strategies on ${BRAND.name}: every yes and every no on Solana.`)}&url=${encodeURIComponent(`${origin}/c/${c.wallet}`)}`;
  return (
    <main className="mx-auto max-w-[880px] px-5 pb-24 pt-10">
      <Link href="/" className="text-[13px] text-mute hover:text-paper">← {BRAND.name} · {BRAND.descriptor}</Link>
      <header className="mt-8">
        <p className="text-[12.5px] uppercase tracking-[0.14em] text-sol">Creator on {BRAND.name}</p>
        <h1 className="mt-2 font-display text-[40px] leading-tight">{c.profile.name}</h1>
        <p className="num mt-1 text-[12px] text-dim">{c.wallet.slice(0, 4)}…{c.wallet.slice(-4)}</p>
        {c.profile.bio && <p className="mt-4 max-w-2xl text-[16px] leading-relaxed text-mute">{c.profile.bio}</p>}
        {links.length > 0 && (
          <p className="mt-3 flex flex-wrap gap-x-4 gap-y-1 text-[13px]">
            {links.map(([k, v]) => <a key={k} className="link text-mute" href={linkUrl(k, v)} target="_blank" rel="noreferrer nofollow">{LABEL[k]}{k !== "website" ? ` @${v}` : ""} ↗</a>)}
          </p>
        )}
        <div className="mt-6 flex flex-wrap items-center gap-3">
          <a href={`/?creator=${c.wallet}#strategies`} className="rounded-xl bg-paper px-5 py-2.5 text-[14px] font-medium text-ink hover:opacity-90">Follow on {BRAND.name}</a>
          <a href={share} target="_blank" rel="noreferrer" className="rounded-xl border border-line px-4 py-2.5 text-[13.5px] text-paper hover:border-paper/60">Share on X</a>
          <span className="text-[12.5px] text-dim">{c.followers} follower{c.followers === 1 ? "" : "s"} · {c.strategies.length} strateg{c.strategies.length === 1 ? "y" : "ies"}</span>
        </div>
      </header>

      <section className="mt-10">
        <h2 className="font-display text-[24px]">Strategies</h2>
        {c.strategies.length === 0 ? (
          <p className="mt-4 rounded-2xl border border-line px-5 py-4 text-[14px] text-mute">Nothing published yet.</p>
        ) : (
          <ul className="mt-4 space-y-3">
            {c.strategies.map((s) => (
              <li key={s.id} className="rounded-2xl border border-line p-5">
                <div className="flex items-start justify-between gap-3">
                  <p className="text-[17px] text-paper">{s.name}</p>
                  <span className={`shrink-0 rounded-full px-2.5 py-0.5 text-[11.5px] ${s.priceUsdc ? "bg-sol/15 text-sol" : "border border-line text-mute"}`}>{s.priceUsdc ? `$${s.priceUsdc} a month` : "Free"}</span>
                </div>
                {s.description && <p className="mt-2 text-[14px] leading-relaxed text-mute">{s.description}</p>}
                <p className="mt-2 text-[13px] text-dim">{s.describe ?? "Rules and picks are visible to subscribers."}</p>
                <p className="num mt-3 text-[13px] text-mute">
                  {s.record.priced >= 3 && s.record.returnPct != null
                    ? <><span className={s.record.returnPct > 0 ? "text-go" : s.record.returnPct < 0 ? "text-alert" : ""}>{s.record.returnPct > 0 ? "+" : ""}{s.record.returnPct}%</span> after costs · {s.record.priced} trades</>
                    : <>{s.record.trades} trade{s.record.trades === 1 ? "" : "s"} so far · ranked at 3</>}
                  {" · "}started {ago(s.createdAt)} · {s.followers} follower{s.followers === 1 ? "" : "s"}
                </p>
              </li>
            ))}
          </ul>
        )}
      </section>

      <footer className="mt-12 border-t border-line pt-5 text-[12px] leading-relaxed text-dim">
        Each strategy runs on {BRAND.name}&apos;s real decisions from the day it was created, with costs and fees, so its record can&apos;t be picked after the fact. Creators set their own rules and prices; {BRAND.name} doesn&apos;t review or endorse them, and none of this is advice. {NET.isMainnet ? "Payments are real USDC on Solana mainnet." : "Pretend and test money on Solana devnet."}
      </footer>
    </main>
  );
}
