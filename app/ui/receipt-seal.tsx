"use client";

import { useEffect, useState } from "react";
import { useT } from "./i18n";
import { Scramble } from "./kit";

/**
 * The receipt sealing itself: its real SHA-256 fingerprint resolves out of noise, and the 見 hanko drops only when the
 * fingerprint is actually written on Solana (light is data: no stamp for a receipt that isn't anchored).
 */
export function ReceiptSeal({ root, anchored, kanji }: { root: string; anchored: boolean; kanji: string }) {
  const t = useT();
  const [go, setGo] = useState(false);
  useEffect(() => { const id = setTimeout(() => setGo(true), 150); return () => clearTimeout(id); }, []);
  return (
    <div className="flex items-start gap-4">
      <p className="num min-w-0 flex-1 break-all text-[12px] text-paper">SHA-256 {go ? <Scramble text={root} active /> : <span className="text-dim">{root.replace(/./g, "·")}</span>}</p>
      {anchored && (
        <span className="hanko grid h-14 w-14 shrink-0 place-items-center rounded-md border-2 font-display text-[26px] leading-none"
          style={{ borderColor: "var(--alert)", color: "var(--alert)", boxShadow: "0 0 18px -4px var(--alert)" }} title={t("Fingerprint written on Solana")}>
          {kanji}<span className="num block text-[7px] tracking-[0.2em]">SOLANA</span>
        </span>
      )}
    </div>
  );
}
