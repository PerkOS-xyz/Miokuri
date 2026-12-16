"use client";

import { NET } from "@/lib/network";

import { FEE, type Me } from "../visitor";
import { useT } from "./i18n";
import { Rich } from "./rich";

/**
 * What a visitor pays: their own moves are free, copies cost a small fee (already charged here in test money). Plus a
 * plain note when the visitor's country is on the list where real-money trading would not be offered.
 */
export function ProPlan({ me }: { me: Me; wallet?: string; reloadMe?: () => void }) {
  const t = useT();
  const geo = me.geo;
  const b = (c: string) => <span className="text-paper">{c}</span>;
  return (
    <section className="mt-6 rounded-2xl border border-line p-5" aria-label={t("Pricing")}>
      <h2 className="font-display text-[22px]">{t("What it costs")}</h2>
      <ul className="mt-3 space-y-2 text-[13.5px] leading-relaxed text-mute">
        <li><Rich text={t("<b>Your own moves: free.</b> The crew checks them at no charge.")} tags={{ b }} /></li>
        <li><Rich text={t("<b>Copying Miokuri: {pct}% of each copied trade</b>, paid from your wallet in the same transaction.", { pct: (FEE.bps / 100).toFixed(1) })} tags={{ b }} /> {t(NET.isMainnet ? "Live on mainnet." : "Already on here, in test money.")}</li>
        <li>{t("The market itself also charges a fee and the price moves a little as you buy. Each copy shows all of it as one cost before you sign.")}</li>
      </ul>
      {geo?.blocked && (
        <p className="mt-4 border-t border-line pt-3 text-[12.5px] leading-relaxed text-mute">
          {t("Heads up: real-money trading wouldn't be offered in your country ({country}) at first, because of local rules on prediction markets and automated trading.", { country: geo.country ?? "" })} {NET.isMainnet ? "" : t("Practicing with test money here is fine.")}
        </p>
      )}
    </section>
  );
}
