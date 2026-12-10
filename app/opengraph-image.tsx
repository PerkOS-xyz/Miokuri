import { ImageResponse } from "next/og";
import { BRAND } from "@/lib/config";

/** The card link previews show for the site: what Miokuri is, the two markets, and the promise of a receipt for every decision. */
export const size = { width: 1200, height: 630 };
export const contentType = "image/png";
export const alt = "Miokuri: AI copy trading for prediction markets and perps on Solana";

const SOL_PURPLE = "#9945FF", SOL_GREEN = "#14F195", HOLD = "#03E1FF", INK = "#0B0A12", PAPER = "#F2EFF8", MUTE = "#A7A2B8";

export default function Image() {
  return new ImageResponse(
    (
      <div style={{ width: "100%", height: "100%", display: "flex", flexDirection: "column", background: INK, padding: 64, color: PAPER, fontFamily: "sans-serif" }}>
        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
          <div style={{ display: "flex", fontSize: 30, color: MUTE }}>{BRAND.kanji} {BRAND.name} · {BRAND.builtBy}</div>
          <div style={{ display: "flex", height: 10, width: 220, borderRadius: 5, background: `linear-gradient(90deg, ${SOL_PURPLE}, ${SOL_GREEN})` }} />
        </div>
        <div style={{ display: "flex", fontSize: 30, color: SOL_GREEN, marginTop: 56, letterSpacing: 2 }}>AI COPY TRADING ON SOLANA</div>
        <div style={{ display: "flex", fontSize: 72, fontWeight: 700, lineHeight: 1.1, marginTop: 14, maxWidth: 1060 }}>The copy trader that knows when to say no.</div>
        <div style={{ display: "flex", gap: 18, marginTop: 40 }}>
          <div style={{ display: "flex", fontSize: 28, padding: "10px 22px", borderRadius: 999, border: `2px solid ${SOL_GREEN}`, color: SOL_GREEN }}>Prediction markets · live</div>
          <div style={{ display: "flex", fontSize: 28, padding: "10px 22px", borderRadius: 999, border: `2px solid ${HOLD}`, color: HOLD }}>Perps · second opinion</div>
        </div>
        <div style={{ display: "flex", marginTop: "auto", fontSize: 28, color: MUTE }}>A receipt on Solana for every yes and every no · www.miokuri.xyz</div>
      </div>
    ),
    size,
  );
}
