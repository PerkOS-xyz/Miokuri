"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { browserEars, browserVoice } from "@/lib/chat/voice";
import { bare, LOCALE } from "@/lib/i18n";
import { SESSION_EVENT, signInWith, useSharedWallet } from "@/lib/wallets/page-wallet";
import { useHref, useT } from "./i18n";

type Line = { who: "you" | "aun"; text: string; go?: string | null };

/**
 * Aun, the guardian of the Risk seat, as a chat on every page: ask about a decision, a market, your desk, or what a
 * pasted Polymarket link costs to copy. For a wallet that signed in (the same one signature as "My desk"). It only
 * reads; it never trades, signs or advises (lib/chat).
 */
export function Aun() {
  const t = useT(), h = useHref();
  const path = bare(usePathname() ?? "/");
  const wallet = useSharedWallet();
  const [open, setOpen] = useState(false);
  // undefined while asking the server; null when nobody is signed in.
  const [session, setSession] = useState<string | null | undefined>(undefined);
  const [lines, setLines] = useState<Line[]>([]);
  const [draft, setDraft] = useState("");
  const [busy, setBusy] = useState(false);
  const [mouth, setMouth] = useState(false);
  const [note, setNote] = useState("");
  // Talking instead of typing: the browser's own speech, where it has it. An answer is read aloud only to a spoken question.
  const ears = useMemo(() => browserEars(), []), voice = useMemo(() => browserVoice(), []);
  const canHear = useSyncExternalStore(() => () => undefined, () => ears.supported, () => false);
  const [hearing, setHearing] = useState(false);
  const quiet = useRef<() => void>(() => undefined);
  useEffect(() => () => quiet.current(), []);
  const end = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const opener = useRef<HTMLButtonElement>(null);

  const readSession = useCallback(() => {
    fetch("/api/session", { cache: "no-store" }).then((r) => r.json()).then((d) => setSession(d?.wallet ?? null)).catch(() => setSession(null));
  }, []);
  useEffect(() => {
    if (!open) return;
    readSession();
    window.addEventListener(SESSION_EVENT, readSession);
    return () => window.removeEventListener(SESSION_EVENT, readSession);
  }, [open, readSession]);
  useEffect(() => { if (open) end.current?.scrollIntoView({ block: "nearest" }); }, [lines, open, busy]);
  useEffect(() => {
    if (!open) return;
    const esc = (e: KeyboardEvent) => { if (e.key === "Escape") { quiet.current(); setHearing(false); setOpen(false); opener.current?.focus(); } };
    document.addEventListener("keydown", esc);
    return () => document.removeEventListener("keydown", esc);
  }, [open]);
  // The stone mouth opens while an answer arrives: "A" and "Un", the guardian pair.
  useEffect(() => {
    if (!mouth) return;
    const id = setTimeout(() => setMouth(false), 900);
    return () => clearTimeout(id);
  }, [mouth]);

  // With a wallet on the page, the session must be that wallet's. On other pages the cookie alone is enough.
  const gate: "wait" | "connect" | "sign" | null =
    session === undefined ? "wait" : wallet?.address ? (session === wallet.address ? null : "sign") : session ? null : "connect";

  const signIn = async () => {
    if (!wallet?.address) return;
    setBusy(true); setNote("");
    try { await signInWith(wallet); } catch { setNote(t("That didn't work. Try again and approve the message in your wallet.")); }
    setBusy(false);
  };

  const ask = async (text: string, aloud = false) => {
    const q = text.trim();
    if (!q || busy) return;
    const history = lines.slice(-6).map(({ who, text }) => ({ who, text }));
    setLines((l) => [...l, { who: "you", text: q }]); setDraft(""); setBusy(true);
    const res = await fetch("/api/chat", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ text: q, lang: t.lang, page: path, history }) }).catch(() => null);
    const r = await res?.json().catch(() => null);
    setBusy(false);
    if (res?.status === 401) { setSession(null); return; }
    const reply = res?.ok && r?.text ? r.text
      : res?.status === 429 ? t("That's a lot of questions for now. Come back in a little while.")
      : t("I can't answer right now. Try again in a minute.");
    setMouth(true);
    setLines((l) => [...l, { who: "aun", text: reply, go: res?.ok ? r?.go : null }]);
    if (aloud && voice.supported) quiet.current = voice.speak(reply, LOCALE[t.lang], () => undefined, () => undefined);
    else input.current?.focus();
  };

  const shut = () => { quiet.current(); setHearing(false); setOpen(false); };
  const listen = () => {
    quiet.current();
    if (hearing) { setHearing(false); return; }
    setHearing(true); setDraft("");
    let last = "", done = false;
    const finish = () => { if (done) return; done = true; setHearing(false); if (last.trim()) void ask(last, true); };
    quiet.current = ears.listen(LOCALE[t.lang], (text, final) => { last = text.slice(0, 500); setDraft(last); if (final) finish(); }, finish);
  };

  const examples = path === "/positions" ? [t("Is there something to look at in my open positions?"), t("Which markets changed their rules lately?"), t("What is a liquidation?")] : [t("What did the crew decide last, and why?"), t("What does it cost to copy a trade?"), t("How does Autopilot keep my money safe?")];
  const raised = !!wallet?.address && session !== wallet.address; // the home's "sign in" bar sits at the bottom
  return (
    <div className="print:hidden">
      <button ref={opener} type="button" onClick={() => (open ? shut() : setOpen(true))} aria-expanded={open} aria-controls="aun-chat" aria-label={t("Ask Aun")}
        className={`fixed right-4 z-40 flex items-center gap-2 rounded-full border border-go/40 bg-ink/90 p-1.5 shadow-[0_10px_30px_rgb(0_0_0/0.5)] backdrop-blur hover:border-go sm:pr-4 ${raised ? "bottom-36 sm:bottom-24" : "bottom-4"}`}>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src="/brand/aun/aun-un.jpg" alt="" width={36} height={36} className="h-9 w-9 rounded-full" />
        <span className="hidden text-[13.5px] font-medium text-paper sm:inline">{t("Ask Aun")}</span>
      </button>

      {open && (
        <section id="aun-chat" role="dialog" aria-label={t("Chat with Aun")}
          className="fixed inset-x-3 bottom-3 z-[60] flex max-h-[min(620px,85dvh)] flex-col overflow-hidden rounded-2xl border border-line bg-ink-2 shadow-[0_24px_60px_rgb(0_0_0/0.6)] sm:inset-x-auto sm:right-4 sm:w-[400px]">
          <header className="flex items-center gap-3 border-b border-line p-3">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={mouth ? "/brand/aun/aun-a.jpg" : "/brand/aun/aun-un.jpg"} alt="" width={48} height={48} className="h-12 w-12 rounded-xl border border-line" />
            <div className="min-w-0 flex-1">
              <p className="font-display text-[17px] leading-tight">Aun <span className="text-mute">· {t("guardian of the Risk seat")}</span></p>
              <p className="mt-0.5 text-[12px] text-mute">{busy && !gate ? t("Reading the desk…") : t("Answers from what Miokuri recorded.")}</p>
            </div>
            <button type="button" onClick={() => { shut(); opener.current?.focus(); }} aria-label={t("Close||verb: close this panel")} className="self-start rounded-lg px-2.5 py-1 text-[18px] leading-none text-mute hover:text-paper">×</button>
          </header>

          {gate ? (
            <div className="space-y-3 p-4 text-[14px]" aria-live="polite">
              {gate === "wait" ? <p className="text-mute">{t("One moment…")}</p>
                : gate === "connect" ? (<>
                  <p>{t("Connect your wallet to talk to Aun. It can only read: it never trades, signs or moves your money.")}</p>
                  {wallet ? <button type="button" onClick={() => { setOpen(false); wallet.connect(); }} className="btn-sol w-full rounded-xl px-4 py-2.5 font-semibold">{t("Connect your wallet")}</button>
                    : <Link href={h("/?view=me")} onClick={() => setOpen(false)} className="btn-sol block w-full rounded-xl px-4 py-2.5 text-center font-semibold">{t("Connect your wallet")}</Link>}
                </>) : (<>
                  <p>{t("One signature proves this wallet is yours. It can't move funds or change settings.")}</p>
                  <button type="button" onClick={() => void signIn()} disabled={busy} className="btn-sol w-full rounded-xl px-4 py-2.5 font-semibold disabled:opacity-60">{busy ? t("Check your wallet…") : t("Sign in")}</button>
                </>)}
              {note && <p className="text-[12.5px] text-wash">{note}</p>}
            </div>
          ) : (<>
            <div className="min-h-0 flex-1 space-y-3 overflow-y-auto p-3 text-[14px] leading-relaxed" aria-live="polite">
              <p className="mr-6 text-mute">{t("I guard the five checks every trade must pass. Ask me about a decision, a market or your desk, about what your wallet has open on Solana, or paste a Polymarket link and I'll tell you what copying it costs.")}</p>
              {lines.length === 0 && <div className="flex flex-col items-start gap-1.5">
                {examples.map((x) => <button key={x} type="button" onClick={() => void ask(x)} className="rounded-xl border border-line px-3 py-2 text-left text-[13px] text-paper hover:border-paper/50">{x}</button>)}
              </div>}
              {lines.map((l, i) => l.who === "you"
                ? <p key={i} className="ml-8 whitespace-pre-wrap break-words rounded-xl bg-ink-3 px-3 py-2">{l.text}</p>
                : <div key={i} className="mr-6 rounded-xl border border-line px-3 py-2">
                    <p className="whitespace-pre-wrap break-words">{l.text}</p>
                    {l.go && l.go !== path && <Link href={h(l.go)} onClick={() => setOpen(false)} className="mt-1.5 inline-block text-[13px] text-go hover:underline">{t("See it")} →</Link>}
                  </div>)}
              {busy && <p className="mr-6 text-mute" role="status">{t("Reading the desk…")}</p>}
              <div ref={end} />
            </div>
            <form onSubmit={(e) => { e.preventDefault(); quiet.current(); void ask(draft); }} className="flex items-center gap-2 border-t border-line p-3">
              {canHear && <button type="button" onClick={listen} disabled={busy} aria-pressed={hearing} aria-label={hearing ? t("Stop listening") : t("Ask by voice")} title={t("Ask by voice")}
                className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-full border disabled:opacity-50 ${hearing ? "border-go bg-go text-ink" : "border-line text-paper hover:border-go"}`}>
                {hearing ? <span aria-hidden className="h-3.5 w-3.5 rounded-[3px] bg-ink" />
                  : <svg aria-hidden width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round"><rect x="9" y="3" width="6" height="11" rx="3" /><path d="M5 11a7 7 0 0 0 14 0M12 18v3" /></svg>}
              </button>}
              <input ref={input} value={draft} onChange={(e) => setDraft(e.target.value)} maxLength={500} aria-label={t("Your question")} placeholder={hearing ? t("Listening…") : t("Ask, or paste a Polymarket link")}
                className="min-w-0 flex-1 rounded-xl border border-line bg-ink px-3 py-2.5 text-[16px] placeholder:text-dim sm:text-[14px]" />
              <button type="submit" disabled={!draft.trim() || busy} aria-label={t("Send")} className="rounded-xl border border-line px-3.5 py-2.5 text-paper hover:border-paper/60 disabled:opacity-50">→</button>
            </form>
          </>)}
          <p className="border-t border-line px-3 py-2 text-[11.5px] leading-snug text-dim">{t("An AI model puts the answers in words; it can be wrong. Not financial advice. Don't paste keys or passwords.")}{canHear && !gate ? ` ${t("The microphone uses your browser's own speech service.")}` : ""}</p>
        </section>
      )}
    </div>
  );
}
