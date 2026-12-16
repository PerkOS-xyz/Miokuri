import { connection } from "next/server";
import { BRAND } from "@/lib/config";
import { sideWord } from "@/lib/explain";
import { asLang } from "@/lib/i18n";
import { getT } from "@/lib/i18n/dict";
import { ogResponse } from "@/lib/og";
import { getCheck } from "@/lib/xray";
import { LINK_WORDS } from "@/lib/xray-math";

/** The card X shows for one Copy X-ray: the verdict on the cost of copying, the question, and the numbers. */
export const size = { width: 1200, height: 630 };
export const contentType = "image/png";
export const alt = "A Miokuri Copy X-ray";

const SOL_PURPLE = "#9945FF", SOL_GREEN = "#14F195", INK = "#0B0A12", PAPER = "#F2EFF8", MUTE = "#A7A2B8";
const c1 = (x: number) => `${(x * 100).toFixed(1)}¢`;

export default async function Image({ params }: { params: Promise<{ lang: string; id: string }> }) {
  await connection();
  const { lang, id } = await params, t = getT(asLang(lang));
  const x = await getCheck(id);
  const k = x?.check;
  const w = k ? LINK_WORDS[k.verdict] : null;
  const word = w ? `${w.seal ? BRAND.kanji + " " : ""}${t(w.word).toUpperCase()}` : "COPY X-RAY";
  const q = (k?.question ?? "").replace(/\?$/, "");
  const S = k ? sideWord(k.side, t) : "";
  const math = !k || k.avg == null ? "" : [
    t("{side} all in {price}||what one share costs, fees included", { side: S, price: c1(k.avg) }), t("crowd {price}||the crowd's price for a share", { price: c1(k.mid) }),
    (k.cost ?? 0) < 0 ? t("below the crowd's price") : t("gone on entry {share}%||share of the money lost to costs when buying", { share: ((k.share ?? (Math.max(0, k.cost ?? 0) / k.avg)) * 100).toFixed(1) }),
    ...(k.theirPrice != null ? [t("they paid {price}", { price: c1(k.theirPrice) })] : []),
  ].join(" · ");
  return ogResponse(
    lang,
    (
      <div style={{ width: "100%", height: "100%", display: "flex", flexDirection: "column", background: INK, padding: 64, color: PAPER, fontFamily: "sans-serif" }}>
        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
          <div style={{ display: "flex", fontSize: 28, color: MUTE }}>{`${BRAND.kanji} ${BRAND.name} · Copy X-ray`}</div>
          <div style={{ display: "flex", height: 10, width: 220, borderRadius: 5, background: `linear-gradient(90deg, ${SOL_PURPLE}, ${SOL_GREEN})` }} />
        </div>
        <div style={{ display: "flex", alignItems: "baseline", marginTop: 44 }}>
          <div style={{ display: "flex", fontSize: 68, fontWeight: 700, color: w?.good ? SOL_GREEN : PAPER }}>{word}</div>
          {k && <div style={{ display: "flex", fontSize: 30, color: MUTE, marginLeft: 24 }}>{t("copying {side} with {usd}", { side: S, usd: `$${k.usdc.toLocaleString("en-US")}` })}</div>}
        </div>
        <div style={{ display: "flex", fontSize: 40, lineHeight: 1.2, marginTop: 16, maxWidth: 1060 }}>{q.length > 90 ? `${q.slice(0, 88)}…` : q}?</div>
        <div style={{ display: "flex", fontSize: 28, color: MUTE, marginTop: 28 }}>{math}</div>
        {k?.perp && (() => {
          const perp = k.side === "yes" ? k.perp.perpYes : 1 - k.perp.perpYes, crowd = k.mid;
          const row = (label: string, p: number, color: string) => (
            <div style={{ display: "flex", alignItems: "center", marginTop: 10 }}>
              <div style={{ display: "flex", width: 330, fontSize: 24, color: MUTE }}>{label}</div>
              <div style={{ display: "flex", width: 560, height: 16, borderRadius: 8, background: "#1E1B2B" }}><div style={{ display: "flex", width: Math.max(6, Math.round(p * 560)), height: 16, borderRadius: 8, background: color }} /></div>
              <div style={{ display: "flex", marginLeft: 18, fontSize: 26, color: PAPER }}>{Math.round(p * 100)}%</div>
            </div>
          );
          return (
            <div style={{ display: "flex", flexDirection: "column", marginTop: 18 }}>
              {row(t("The crowd says {side}||a chance in % follows", { side: S }), crowd, SOL_GREEN)}
              {row(t("The {asset} perp implies||a chance in % follows", { asset: k.perp.asset }), perp, SOL_PURPLE)}
            </div>
          );
        })()}
        <div style={{ display: "flex", marginTop: "auto", fontSize: 24, color: MUTE }}>{`${t("Paste any Polymarket link")} · miokuri.xyz/x · @${BRAND.x}`}</div>
      </div>
    ),
    size,
  );
}
