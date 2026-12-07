"use client";

import { NET } from "@/lib/network";

import { useState } from "react";
import { FEE, type Me } from "../visitor";

/**
 * What a visitor would pay once real money opens, shown now: copies cost a small fee (already charged here in test
 * money), and an optional Pro plan has a visible price and a waitlist. Plus a plain note when the visitor's country
 * is on the list where real-money trading would not be offered (informational on devnet).
 */
export function ProPlan({ me, wallet, reloadMe }: { me: Me; wallet: string; reloadMe: () => void }) {
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const pro = me.pro, geo = me.geo;
  if (!pro) return null;
  const join = async () => {
    setBusy(true); setErr("");
    try {
      const r = await fetch("/api/waitlist", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ wallet }) });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(j.error ?? "could not join");
      reloadMe();
    } catch (e) { setErr((e as Error).message); }
    setBusy(false);
  };
  return (
    <section className="mt-6 rounded-2xl border border-line p-5" aria-label="Pricing">
      <h2 className="font-display text-[22px]">What it will cost</h2>
      <ul className="mt-3 space-y-2 text-[13.5px] leading-relaxed text-mute">
        <li><span className="text-paper">Your own moves: free.</span> The crew checks them at no charge.</li>
        <li><span className="text-paper">Copying Miokuri: {(FEE.bps / 100).toFixed(1)}% of each copied trade</span>, paid from your wallet in the same transaction. {NET.isMainnet ? "Live on mainnet." : "Already on here, in test money."}</li>
        <li><span className="text-paper">Pro, optional: ${pro.usdPerMonth} a month</span> when real money opens, for more markets, more sources and alerts. Nothing to pay now.</li>
      </ul>
      <div className="mt-4 flex flex-wrap items-center gap-3">
        {pro.joined
          ? <span className="rounded-xl border border-go/40 px-4 py-2 text-[13px] text-go">✓ You&apos;re on the Pro waitlist</span>
          : <button onClick={join} disabled={busy} className="rounded-xl border border-paper/40 px-4 py-2 text-[13px] text-paper hover:bg-paper hover:text-ink disabled:opacity-60">{busy ? "Joining…" : "Join the Pro waitlist"}</button>}
        <span className="text-[12px] text-dim">{pro.count} on the list · we only keep your wallet address</span>
      </div>
      {err && <p className="mt-2 text-[12.5px] text-alert">{err}</p>}
      {geo?.blocked && (
        <p className="mt-4 border-t border-line pt-3 text-[12.5px] leading-relaxed text-mute">
          Heads up: real-money trading wouldn&apos;t be offered in your country ({geo.country}) at first, because of local rules on prediction markets and automated trading. {NET.isMainnet ? "" : "Practicing with test money here is fine."}
        </p>
      )}
    </section>
  );
}
