import { ImageResponse } from "next/og";
import { connection } from "next/server";
import { BRAND } from "@/lib/config";
import { getCheck } from "@/lib/xray";
import { LINK_WORDS } from "@/lib/xray-math";

/** The card X shows for one Copy X-ray: the verdict on the cost of copying, the question, and the numbers. */
export const size = { width: 1200, height: 630 };
export const contentType = "image/png";
export const alt = "A Miokuri Copy X-ray";

const SOL_PURPLE = "#9945FF", SOL_GREEN = "#14F195", INK = "#0B0A12", PAPER = "#F2EFF8", MUTE = "#A7A2B8";
const c1 = (x: number) => `${(x * 100).toFixed(1)}¢`;

export default async function Image({ params }: { params: Promise<{ id: string }> }) {
  await connection();
  const x = await getCheck((await params).id);
  const k = x?.check;
  const w = k ? LINK_WORDS[k.verdict] : null;
  const word = w ? `${w.seal ? BRAND.kanji + " " : ""}${w.word.toUpperCase()}` : "COPY X-RAY";
  const q = (k?.question ?? "").replace(/\?$/, "");
  const S = k?.side.toUpperCase() ?? "";
  const math = !k || k.avg == null ? "" : `${S} all in ${c1(k.avg)} · crowd ${c1(k.mid)} · ${(k.cost ?? 0) < 0 ? "below the crowd's price" : `gone on entry ${(((k.share ?? (Math.max(0, k.cost ?? 0) / k.avg)) * 100)).toFixed(1)}%`}${k.theirPrice != null ? ` · they paid ${c1(k.theirPrice)}` : ""}`;
  return new ImageResponse(
    (
      <div style={{ width: "100%", height: "100%", display: "flex", flexDirection: "column", background: INK, padding: 64, color: PAPER, fontFamily: "sans-serif" }}>
        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
          <div style={{ display: "flex", fontSize: 28, color: MUTE }}>{BRAND.kanji} {BRAND.name} · Copy X-ray</div>
          <div style={{ display: "flex", height: 10, width: 220, borderRadius: 5, background: `linear-gradient(90deg, ${SOL_PURPLE}, ${SOL_GREEN})` }} />
        </div>
        <div style={{ display: "flex", alignItems: "baseline", marginTop: 44 }}>
          <div style={{ display: "flex", fontSize: 68, fontWeight: 700, color: w?.good ? SOL_GREEN : PAPER }}>{word}</div>
          {k && <div style={{ display: "flex", fontSize: 30, color: MUTE, marginLeft: 24 }}>copying {S} with ${k.usdc.toLocaleString("en-US")}</div>}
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
              {row(`The crowd says ${S}`, crowd, SOL_GREEN)}
              {row(`The ${k.perp.asset} perp implies`, perp, SOL_PURPLE)}
            </div>
          );
        })()}
        <div style={{ display: "flex", marginTop: "auto", fontSize: 24, color: MUTE }}>Paste any Polymarket link · miokuri.xyz/x · @{BRAND.x}</div>
      </div>
    ),
    size,
  );
}
