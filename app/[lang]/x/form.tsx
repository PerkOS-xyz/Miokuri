"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { useHref, useT } from "@/app/ui/i18n";
import { sideWord } from "@/lib/explain";
import { msg } from "@/lib/i18n";

const AMOUNTS = [10, 100, 1000];

/** Paste a Polymarket link, pick a side and an amount, optionally what the trader you'd copy paid: get the check. */
export function XrayForm() {
  const router = useRouter();
  const t = useT(), h = useHref();
  const [url, setUrl] = useState("");
  // "Check it again now" links here with ?url=…: start from that market.
  useEffect(() => {
    const u = new URLSearchParams(window.location.search).get("url");
    if (u) { const id = setTimeout(() => setUrl(u.slice(0, 400)), 0); return () => clearTimeout(id); }
  }, []);
  const [side, setSide] = useState<"yes" | "no">("yes");
  const [usdc, setUsdc] = useState(100);
  const [paid, setPaid] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const [choose, setChoose] = useState<{ slug: string; question: string; pYes: number }[] | null>(null);
  const [total, setTotal] = useState(0);

  const run = async (market?: string) => {
    setBusy(true); setErr("");
    try {
      const cents = paid.trim() === "" ? null : Number(paid) / 100;
      const r = await fetch("/api/xray", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ url, side, usdc, theirPrice: cents, market }) });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(j.error ?? msg("could not check that link"));
      if (j.choose) { setChoose(j.choose); setTotal(j.total ?? j.choose.length); setBusy(false); return; }
      router.push(h(`/x/${j.id}`));
    } catch (e) { setErr(t((e as Error).message)); setBusy(false); }
  };

  return (
    <form onSubmit={(e) => { e.preventDefault(); setChoose(null); void run(); }} className="mt-6 rounded-2xl border border-line p-5">
      <label className="text-[13px] text-mute" htmlFor="xray-url">{t("Polymarket link")}</label>
      <input id="xray-url" value={url} onChange={(e) => setUrl(e.target.value)} required placeholder="https://polymarket.com/event/…"
        className="mt-1.5 w-full rounded-lg border border-line bg-transparent px-3 py-2.5 text-[14px] text-paper outline-none focus:border-paper/60" />
      <div className="mt-4 grid gap-4 sm:grid-cols-3">
        <div>
          <p className="text-[13px] text-mute">{t("Side you'd copy")}</p>
          <div className="mt-1.5 grid grid-cols-2 gap-2" role="group" aria-label={t("Side||YES or NO of a market")}>
            {(["yes", "no"] as const).map((k) => (
              <button type="button" key={k} onClick={() => setSide(k)} aria-pressed={side === k}
                className={`rounded-lg border py-2 text-[14px] ${side === k ? "border-paper bg-paper font-medium text-ink" : "border-line text-mute hover:text-paper"}`}>{sideWord(k, t)}</button>
            ))}
          </div>
        </div>
        <div>
          <p className="text-[13px] text-mute">{t("Amount")}</p>
          <div className="mt-1.5 flex gap-2" role="group" aria-label={t("Amount")}>
            {AMOUNTS.map((v) => (
              <button type="button" key={v} onClick={() => setUsdc(v)} aria-pressed={usdc === v}
                className={`num flex-1 rounded-lg border py-2 text-[13px] ${usdc === v ? "border-paper text-paper" : "border-line text-mute hover:text-paper"}`}>${v.toLocaleString("en-US")}</button>
            ))}
          </div>
        </div>
        <div>
          <label className="text-[13px] text-mute" htmlFor="xray-paid">{t("They paid (¢, optional)")}</label>
          <input id="xray-paid" value={paid} onChange={(e) => setPaid(e.target.value.replace(/[^\d.]/g, ""))} inputMode="decimal" placeholder={t("e.g. 42")}
            className="num mt-1.5 w-full rounded-lg border border-line bg-transparent px-3 py-2 text-[14px] text-paper outline-none focus:border-paper/60" />
        </div>
      </div>
      <button disabled={busy || !url.trim()} className="mt-5 w-full rounded-xl bg-paper py-3 text-[15px] font-medium text-ink disabled:opacity-60">{busy ? t("Reading the order book…") : t("X-ray it")}</button>
      {err && <p role="alert" className="mt-3 text-[13px] text-alert">{err}</p>}
      {choose && (
        <div className="mt-4">
          <p className="text-[13px] text-mute">{t("That link holds {total} markets. Which one?", { total })}{total > choose.length ? ` ${t("The {n} most traded are below; for another, paste that market's own link.", { n: choose.length })}` : ""}</p>
          <ul className="mt-2 space-y-1.5">
            {choose.map((c) => (
              <li key={c.slug}>
                <button type="button" disabled={busy} onClick={() => void run(c.slug)} className="flex w-full items-center justify-between gap-3 rounded-lg border border-line px-3 py-2 text-left text-[13.5px] hover:border-paper/50">
                  <span className="min-w-0 truncate text-paper">{c.question}</span><span className="num shrink-0 text-mute">{sideWord("yes", t)} {Math.round(c.pYes * 100)}%</span>
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}
    </form>
  );
}
