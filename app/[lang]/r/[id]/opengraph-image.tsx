import { NET } from "@/lib/network";
import { connection } from "next/server";
import { BRAND } from "@/lib/config";
import { sideWord } from "@/lib/explain";
import { asLang } from "@/lib/i18n";
import { getT } from "@/lib/i18n/dict";
import { ogResponse } from "@/lib/og";
import { receiptPage, signedPts as pts } from "@/lib/receipt-page";

/** The card X shows for one decision: the verdict, the question, the math and how it looks today. */
export const size = { width: 1200, height: 630 };
export const contentType = "image/png";
export const alt = "A Miokuri decision";

const SOL_PURPLE = "#9945FF", SOL_GREEN = "#14F195", WASH = "#A9A3C2", HOLD = "#03E1FF", INK = "#0B0A12", PAPER = "#F2EFF8", MUTE = "#A7A2B8";

export default async function Image({ params }: { params: Promise<{ lang: string; id: string }> }) {
  await connection();
  const { lang, id } = await params, t = getT(asLang(lang));
  const p = await receiptPage(id, t);
  // The big word is what Miokuri did; the side sits on its own line, so "NO" never reads as the verdict.
  const verdict = !p ? t("DECISION") : `${p.verdict === "Said no" ? `${BRAND.kanji} ` : ""}${p.word.toUpperCase()}`;
  const color = p?.verdict === "Bought" ? SOL_GREEN : p?.verdict === "Said no" ? PAPER : p?.verdict === "Practice" ? HOLD : WASH;
  const side = p ? sideWord(p.side, t) : "", at = (x: number) => `${Math.round(x * 100)}¢`;
  const sideLine = !p ? ""
    : p.verdict === "Said no" ? (p.quote != null ? t("Passed on {side} at {price}", { side, price: at(p.quote) }) : t("Passed on {side}", { side }))
    : p.verdict === "Failed" ? t("Tried {side}", { side })
    : p.then != null ? t("{side} at {price} a share, costs included", { side, price: at(p.then) }) : side;
  const q = (p?.question ?? "").replace(/\?$/, "");
  const math = p ? (Number.isFinite(p.math.bar)
    ? t("gap {gap} − cost {cost} = {net} net · needs {bar}", { gap: pts(p.math.gap, t), cost: pts(p.math.cost, t), net: pts(p.math.net, t), bar: pts(p.math.bar, t) })
    : t("net edge {net}", { net: pts(p.math.net, t) })) : "";
  return ogResponse(
    lang,
    (
      <div style={{ width: "100%", height: "100%", display: "flex", flexDirection: "column", background: INK, padding: 64, color: PAPER, fontFamily: "sans-serif" }}>
        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
          <div style={{ display: "flex", fontSize: 28, color: MUTE }}>{`${BRAND.kanji} ${BRAND.name} · ${t("decision {id}", { id: p?.id ?? "" })}`}</div>
          <div style={{ display: "flex", height: 10, width: 220, borderRadius: 5, background: `linear-gradient(90deg, ${SOL_PURPLE}, ${SOL_GREEN})` }} />
        </div>
        <div style={{ display: "flex", alignItems: "baseline", marginTop: 44 }}>
          <div style={{ display: "flex", fontSize: 68, fontWeight: 700, color }}>{verdict}</div>
          {sideLine && <div style={{ display: "flex", fontSize: 30, color: MUTE, marginLeft: 24 }}>{sideLine}</div>}
        </div>
        <div style={{ display: "flex", fontSize: 40, lineHeight: 1.2, marginTop: 16, maxWidth: 1060 }}>{q.length > 90 ? `${q.slice(0, 88)}…` : q}?</div>
        <div style={{ display: "flex", fontSize: 28, color: MUTE, marginTop: 28 }}>{math}</div>
        {p?.why && <div style={{ display: "flex", fontSize: 28, color: MUTE, marginTop: 8 }}>{t("Because {why}.", { why: p.why })}</div>}
        {p?.result && <div style={{ display: "flex", fontSize: 30, color: p.result.good ? SOL_GREEN : HOLD, marginTop: 18 }}>{p.result.text}</div>}
        <div style={{ display: "flex", marginTop: "auto", fontSize: 24, color: MUTE }}>{`${t("Hashed and anchored on Solana {net}", { net: NET.label })} · @${BRAND.x}`}</div>
      </div>
    ),
    size,
  );
}
