import { NET } from "@/lib/network";
import { connection } from "next/server";
import { BRAND } from "@/lib/config";
import { creatorPage } from "@/lib/creator-page";
import { asLang } from "@/lib/i18n";
import { getT } from "@/lib/i18n/dict";
import { ogResponse } from "@/lib/og";

/** The card X shows when a creator posts their page: name, handle, strategies and how they're doing. */
export const size = { width: 1200, height: 630 };
export const contentType = "image/png";
export const alt = "A creator's strategies on Miokuri";

const SOL_PURPLE = "#9945FF", SOL_GREEN = "#14F195", INK = "#0B0A12", PAPER = "#F2EFF8", MUTE = "#A7A2B8";

export default async function Image({ params }: { params: Promise<{ lang: string; wallet: string }> }) {
  await connection();
  const { lang, wallet } = await params, t = getT(asLang(lang));
  const c = await creatorPage(wallet);
  const name = c?.profile.name ?? t("Creator||a person who publishes strategies");
  const handle = c?.profile.links.x ? `@${c.profile.links.x}` : c ? `${c.wallet.slice(0, 4)}…${c.wallet.slice(-4)}` : "";
  const rows = (c?.strategies ?? []).slice(0, 3);
  return ogResponse(
    lang,
    (
      <div style={{ width: "100%", height: "100%", display: "flex", flexDirection: "column", background: INK, padding: 64, color: PAPER, fontFamily: "sans-serif" }}>
        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
          <div style={{ display: "flex", fontSize: 28, color: MUTE }}>{`${BRAND.kanji} ${BRAND.name} · ${t("creators")}`}</div>
          <div style={{ display: "flex", height: 10, width: 220, borderRadius: 5, background: `linear-gradient(90deg, ${SOL_PURPLE}, ${SOL_GREEN})` }} />
        </div>
        <div style={{ display: "flex", flexDirection: "column", marginTop: 56 }}>
          <div style={{ display: "flex", fontSize: 76, fontWeight: 700, lineHeight: 1.05 }}>{name}</div>
          <div style={{ display: "flex", fontSize: 32, color: SOL_GREEN, marginTop: 12 }}>{handle}</div>
        </div>
        <div style={{ display: "flex", flexDirection: "column", marginTop: 44, gap: 14 }}>
          {rows.length === 0 ? (
            <div style={{ display: "flex", fontSize: 30, color: MUTE }}>{t("Strategies coming soon")}</div>
          ) : rows.map((s) => (
            <div key={s.id} style={{ display: "flex", justifyContent: "space-between", fontSize: 30, borderTop: "1px solid #2A2738", paddingTop: 14 }}>
              <div style={{ display: "flex" }}>{s.name}</div>
              <div style={{ display: "flex", color: s.record.priced >= 3 && (s.record.returnPct ?? 0) > 0 ? SOL_GREEN : MUTE }}>
                {s.record.priced >= 3 && s.record.returnPct != null ? t("{result}% after costs", { result: `${s.record.returnPct > 0 ? "+" : ""}${s.record.returnPct}` }) : t.n(s.record.trades, "{n} trade so far", "{n} trades so far")}
                {`  ·  ${s.priceUsdc ? t("${usd}/mo||price per month, short", { usd: s.priceUsdc }) : t("free||price: costs nothing")}`}
              </div>
            </div>
          ))}
        </div>
        <div style={{ display: "flex", marginTop: "auto", fontSize: 24, color: MUTE }}>{t("Every yes and every no on Solana · forward-only records · Solana {net}", { net: NET.label })}</div>
      </div>
    ),
    size,
  );
}
