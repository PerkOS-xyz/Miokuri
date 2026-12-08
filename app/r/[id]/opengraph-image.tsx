import { NET } from "@/lib/network";
import { ImageResponse } from "next/og";
import { connection } from "next/server";
import { BRAND } from "@/lib/config";
import { receiptPage } from "@/lib/receipt-page";

/** The card X shows for one decision: the verdict, the question, the math and how it looks today. */
export const size = { width: 1200, height: 630 };
export const contentType = "image/png";
export const alt = "A Miokuri decision";

const SOL_PURPLE = "#9945FF", SOL_GREEN = "#14F195", WASH = "#A9A3C2", HOLD = "#03E1FF", INK = "#0B0A12", PAPER = "#F2EFF8", MUTE = "#A7A2B8";
const pts = (x: number) => `${(x * 100).toFixed(1)} pts`;

export default async function Image({ params }: { params: Promise<{ id: string }> }) {
  await connection();
  const p = await receiptPage((await params).id);
  // The big word is what Miokuri did; the side sits on its own line, so "NO" never reads as the verdict.
  const verdict = !p ? "DECISION" : p.verdict === "Said no" ? `${BRAND.kanji} LET GO` : p.word.toUpperCase();
  const color = p?.verdict === "Bought" ? SOL_GREEN : p?.verdict === "Said no" ? PAPER : p?.verdict === "Practice" ? HOLD : WASH;
  const sideLine = !p ? "" : p.verdict === "Said no" ? `Passed on ${p.side.toUpperCase()}${p.quote != null ? ` at ${Math.round(p.quote * 100)}¢` : ""}` : p.verdict === "Failed" ? `Tried ${p.side.toUpperCase()}` : `${p.side.toUpperCase()}${p.then != null ? ` at ${Math.round(p.then * 100)}¢ a share, costs included` : ""}`;
  const q = (p?.question ?? "").replace(/\?$/, "");
  const math = p ? (Number.isFinite(p.math.bar) ? `gap ${pts(p.math.gap)} − cost ${pts(p.math.cost)} = ${pts(p.math.net)} net · needs ${pts(p.math.bar)}` : `net edge ${pts(p.math.net)}`) : "";
  return new ImageResponse(
    (
      <div style={{ width: "100%", height: "100%", display: "flex", flexDirection: "column", background: INK, padding: 64, color: PAPER, fontFamily: "sans-serif" }}>
        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
          <div style={{ display: "flex", fontSize: 28, color: MUTE }}>{BRAND.kanji} {BRAND.name} · decision {p?.id ?? ""}</div>
          <div style={{ display: "flex", height: 10, width: 220, borderRadius: 5, background: `linear-gradient(90deg, ${SOL_PURPLE}, ${SOL_GREEN})` }} />
        </div>
        <div style={{ display: "flex", alignItems: "baseline", marginTop: 44 }}>
          <div style={{ display: "flex", fontSize: 68, fontWeight: 700, color }}>{verdict}</div>
          {sideLine && <div style={{ display: "flex", fontSize: 30, color: MUTE, marginLeft: 24 }}>{sideLine}</div>}
        </div>
        <div style={{ display: "flex", fontSize: 40, lineHeight: 1.2, marginTop: 16, maxWidth: 1060 }}>{q.length > 90 ? `${q.slice(0, 88)}…` : q}?</div>
        <div style={{ display: "flex", fontSize: 28, color: MUTE, marginTop: 28 }}>{math}</div>
        {p?.why && <div style={{ display: "flex", fontSize: 28, color: MUTE, marginTop: 8 }}>Because {p.why}.</div>}
        {p?.result && <div style={{ display: "flex", fontSize: 30, color: p.result.good ? SOL_GREEN : HOLD, marginTop: 18 }}>{p.result.text}.</div>}
        <div style={{ display: "flex", marginTop: "auto", fontSize: 24, color: MUTE }}>Hashed and anchored on Solana {NET.label} · @{BRAND.x}</div>
      </div>
    ),
    size,
  );
}
