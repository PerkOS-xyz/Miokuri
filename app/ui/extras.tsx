"use client";

import { useRef, useState } from "react";
import { LOCALE, msg, type T } from "@/lib/i18n";
import { publicRpcOf } from "@/lib/network";
import { checkOnSolana, sha256Hex, type ChainCheck } from "@/lib/verify";
import { useT } from "./i18n";
import { type Any } from "./kit";

/**
 * Checks a receipt in this browser, in two steps shown apart: the hash of its exact text is its root, and that root is
 * in the Memo transaction, read from a public Solana node (not from Miokuri). A node that doesn't answer is said as
 * such: it is never shown as "not there".
 */
export function Verify({ id, root, anchorUrl }: { id: string; root: string; anchorUrl: string | null }) {
  const t = useT();
  const [st, setSt] = useState<"idle" | "busy" | "ok" | "bad" | "err">("idle");
  const [chain, setChain] = useState<ChainCheck | "busy" | null>(null);
  const tx = useRef<{ sig: string; rpc: string } | null>(null);
  const readChain = async () => {
    if (!tx.current) return;
    setChain("busy");
    setChain(await checkOnSolana(tx.current.rpc, tx.current.sig, root));
  };
  const run = async () => {
    setSt("busy");
    try {
      const j = await fetch(`/api/receipt/${id}`, { cache: "no-store" }).then((r) => r.json());
      if (typeof j.canonical !== "string") throw new Error("no receipt");
      const hex = await sha256Hex(j.canonical);
      if (hex !== root || hex !== j.root) { setSt("bad"); return; }
      tx.current = j.anchor?.tx ? { sig: j.anchor.tx, rpc: publicRpcOf(j.anchor.network) } : null;
      setSt("ok");
      await readChain();
    } catch { setSt("err"); }
  };
  if (st === "bad") return <span className="text-alert">{t("✕ the recomputed hash does not match this root")}</span>;
  if (st !== "ok") return <button onClick={run} disabled={st === "busy"} className="rounded-md border border-line px-2 py-1 text-paper hover:border-go">{st === "busy" ? t("Hashing…") : st === "err" ? t("Could not fetch, retry") : t("Verify in your browser")}</button>;
  const open = anchorUrl ? <> · <a className="link" href={anchorUrl} target="_blank" rel="noreferrer">{t("open the transaction")}</a></> : null;
  return (
    <span className="inline-block" role="status">
      <span className="block text-go">{t("✓ its text gives this exact fingerprint (calculated in your browser)")}</span>
      <span className="mt-1 block">
        {chain === "busy" ? <span className="text-mute">{t("Reading Solana…")}</span>
          : chain === null ? <span className="text-mute">{t("Its fingerprint isn't on Solana.")}</span>
          : chain.state === "match" ? <span className="text-go">{chain.at ? t("✓ the same fingerprint is on Solana since {date}", { date: new Date(chain.at).toLocaleString(LOCALE[t.lang], { dateStyle: "medium", timeStyle: "short" }) }) : t("✓ the same fingerprint is on Solana")}{open}</span>
          : chain.state === "mismatch" ? <span className="text-alert">{t("✕ that Solana transaction doesn't carry this fingerprint")}{open}</span>
          : <span className="text-wash">{t("The public Solana node didn't answer. That says nothing about the receipt.")} <button onClick={() => void readChain()} className="underline underline-offset-4">{t("Try again")}</button>{open}</span>}
      </span>
    </span>
  );
}

/**
 * Hindsight for a signal the desk let go: what copying it would be worth now, per share, after the costs it was quoted.
 * Unrealised and marked at the source's current price. Positive means letting go has cost so far: that goes on the record too.
 */
export function hindsight(r: Any, pSourceNow: number | null | undefined): number | null {
  if (r.outcome !== "NOT_COPIED" || pSourceNow == null || r.risk?.pAmm == null) return null;
  const yes = r.signal.side === "yes";
  const entry = yes ? r.risk.pAmm : 1 - r.risk.pAmm;
  const mark = yes ? pSourceNow : 1 - pSourceNow;
  return mark - entry - (r.risk.costs?.totalCost ?? 0);
}

/** The marked text for a key, or the key itself when it has none. */
const wordFor = (table: Record<string, string>, key: string, other = key) => table[key] ?? other;
const SHORT: Record<string, string> = {
  freshness: msg("fresh||step of a funnel: signals recent enough"), edge: msg("edge clears cost||step of a funnel"), sizing: msg("size fits||step of a funnel"),
  exposure: msg("inside caps||step of a funnel"), mandate: msg("mandate allows||step of a funnel"),
};

/** Where signals stop: how many of the decisions on record got past each fixed gate, in order. Zeros are shown, not hidden. */
export function Funnel({ receipts }: { receipts: Any[] }) {
  const t = useT();
  if (!receipts.length) return null;
  const gates: Any[] = receipts[0].risk.gates;
  const steps: { k: string; n: number }[] = [{ k: t("signals read||step of a funnel"), n: receipts.length }];
  gates.forEach((g, i) => steps.push({ k: t(wordFor(SHORT, g.id, g.label)), n: receipts.filter((r) => r.risk.gates.slice(0, i + 1).every((x: Any) => x.pass)).length }));
  steps.push({ k: t("copied on-chain||step of a funnel"), n: receipts.filter((r) => r.outcome === "COPIED").length });
  const max = Math.max(receipts.length, 1);
  return (
    <div className="grid gap-x-3 gap-y-1.5 sm:grid-cols-7">
      {steps.map((s, i) => (
        <div key={s.k} className="min-w-0">
          <div className="flex items-baseline justify-between gap-2 sm:block">
            <div className="num text-[19px] leading-none">{s.n}</div>
            <div className="mt-1 truncate text-[10px] uppercase tracking-[0.1em] text-dim" title={s.k}>{s.k}</div>
          </div>
          <div className="mt-1.5 h-1 overflow-hidden rounded bg-ink-3"><div className={`h-full rounded ${i === steps.length - 1 ? "bg-go" : "rail-fill"}`} style={{ width: `${(s.n / max) * 100}%`, transition: "width 0.9s ease-out" }} /></div>
        </div>
      ))}
    </div>
  );
}

const KIND: Record<string, string> = { tighten: "border-alert/60 text-alert", demote: "border-alert/60 text-alert", relax: "border-go/50 text-go", promote: "border-go/50 text-go" };
const LESSON: Record<string, string> = {
  tighten: msg("tighten||a lesson: ask for more before trading"), demote: msg("demote||a lesson: a source goes back to paper"),
  relax: msg("relax||a lesson: ask for less before trading"), promote: msg("promote||a lesson: a source may use real money"),
};
const MODE: Record<string, string> = { execute: msg("execute||a source's mode: trades for real"), paper: msg("paper||a paper copy, no real money") };
const FIELD: Record<string, (v: Any, t: T) => string> = {
  minEdgeBps: (v, t) => t("{n} pts||percentage points, short", { n: (Number(v) / 100).toFixed(2) }),
  weight: (v) => `${Number(v).toFixed(2)}×`,
  mode: (v, t) => t(wordFor(MODE, String(v))),
};
const shown = (field: string, v: Any, t: T) => (FIELD[field] ?? String)(v, t);
const NAME: Record<string, string> = { minEdgeBps: msg("edge bar||a setting: the least edge a trade needs"), weight: msg("size||a setting: how much to put in"), mode: msg("mode||a setting: real or paper") };

/** Autolearning: every change the desk made to itself, with its evidence, hashed and anchored like a receipt. */
const LESSONS_PAGE = 2;

export function Learned({ learning }: { learning: Any }) {
  const t = useT();
  const lessons: Any[] = learning?.lessons ?? [];
  const [all, setAll] = useState(false);
  return (
    <section className="panel px-4 py-4 sm:px-5">
      <div className="flex items-center justify-between gap-3">
        <h2 className="font-display text-lg">{t("What it learned")}</h2>
        <span className={`label ${learning?.on ? "text-go" : "text-dim"}`}>{learning?.on ? t("autolearning on") : t("learning paused")}</span>
      </div>
      <p className="mt-1.5 text-[12.5px] leading-relaxed text-mute">
        {t("Learning can only make the desk more careful now: a higher bar, a smaller size, or a source back to paper. Earlier lessons that asked for less edge or promoted a source learned from a record marked at the crowd's price, which counted the buying discount as skill; they stay here on the record but no longer apply. Risk never learns.")}
      </p>
      {lessons.length === 0 ? (
        <p className="mt-3 text-[12.5px] text-dim">{t("No lesson yet: no source has a clear enough record. A move needs at least three decisions, each ten minutes old, pointing the same way.")}</p>
      ) : lessons.slice(0, all ? lessons.length : LESSONS_PAGE).map((l) => (
        <div key={l.id} className="mt-3 border-t border-line pt-3">
          <div className="flex items-center gap-2 text-[11px]">
            <span className={`rounded border px-1.5 py-0.5 uppercase tracking-wider ${KIND[l.kind] ?? "border-line text-mute"}`}>{t(wordFor(LESSON, l.kind))}</span>
            <span className="truncate text-mute">{l.sourceLabel}</span>
            <span className="num ml-auto shrink-0 text-dim">{l.id}</span>
          </div>
          <p className="num mt-1.5 text-xs text-paper">
            {l.changes.map((c: Any) => `${t(wordFor(NAME, c.field))} ${shown(c.field, c.from, t)} → ${shown(c.field, c.to, t)}`).join(" · ")}
          </p>
          <p className="mt-1 text-[12.5px] leading-relaxed text-paper/85">{l.why}</p>
          <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-dim">
            <span>{t("evidence: {ids}", { ids: `${l.evidence.slice(-4).join(", ")}${l.evidence.length > 4 ? ` +${l.evidence.length - 4}` : ""}` })}</span>
            <Verify id={l.id} root={l.root} anchorUrl={l.anchorUrl} />
          </div>
        </div>
      ))}
      {lessons.length > LESSONS_PAGE && (
        <button onClick={() => setAll(!all)} className="mt-3 w-full rounded-lg border border-line px-3 py-1.5 text-xs text-mute hover:text-paper">
          {all ? t("Show the latest only") : t.n(lessons.length - LESSONS_PAGE, "Show {n} earlier lesson", "Show {n} earlier lessons")}
        </button>
      )}
    </section>
  );
}
