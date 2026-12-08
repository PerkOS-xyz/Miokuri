"use client";

import { NET } from "@/lib/network";
import { useState } from "react";
import { Buffer } from "buffer";
import { PublicKey, TransactionInstruction } from "@solana/web3.js";
import { DEFAULT_AUTOPILOT, memberMessage, type MemberPayload } from "@/lib/member";
import type { AutopilotRules } from "@/lib/types";
import type { PlainIx } from "@/lib/ports";
import { autopilotAddresses, checkPrepared } from "@/lib/agent-wallets/check";
import { FEE, type Me } from "../visitor";
import type { PageWallet } from "../wallet-root";
import { ago } from "./kit";

const usd = (x: number) => `$${x.toFixed(2)}`;
const solscan = (k: "tx" | "account", v: string) => `https://solscan.io/${k}/${v}${NET.explorerSuffix}`;
const real = (p: PlainIx) => new TransactionInstruction({
  programId: new PublicKey(p.programId),
  keys: p.keys.map((k) => ({ pubkey: new PublicKey(k.pubkey), isSigner: k.isSigner, isWritable: k.isWritable })),
  data: Buffer.from(p.data, "base64"),
});
const nowMs = () => Date.now();
// Real money starts small: at most $10 a day can leave the autopilot wallet, even if Miokuri's own key were stolen.
const PER_TRADE = [1, 2, 5], PER_DAY = NET.isMainnet ? [5, 10] : [5, 10, 20], TOTAL = [10, 25, 50];
/** When one limit pushes another up, it lands on the next choice shown, so every limit always has a button lit. */
const atLeast = (choices: number[], v: number) => choices.find((c) => c >= v) ?? v;

async function api<T>(url: string, body: unknown): Promise<T> {
  const r = await fetch(url, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.error ?? `desk ${r.status}`);
  return j as T;
}

/**
 * Autopilot: the visitor lets Miokuri copy its own buys for them, from a smart wallet they own, inside limits they
 * sign. The daily cap and the program allowlist live on Solana (Swig); the per-trade and total limits are checked by
 * the desk. Every buy and every "no" shows up in the log below, each buy with its transaction.
 */
export function Autopilot({ wallet, me, reloadMe }: { wallet: PageWallet; me: Me; reloadMe: () => void }) {
  const ap = me.autopilot;
  const saved = me.member.autopilot ?? null;
  const [draft, setDraft] = useState<AutopilotRules>(() => ({ ...(saved ?? DEFAULT_AUTOPILOT), on: true }));
  const [busy, setBusy] = useState("");
  const [msg, setMsg] = useState<{ text: string; tx?: string } | null>(null);
  const [fundAmt, setFundAmt] = useState(10);
  const addr = wallet.publicKey?.toBase58() ?? "";
  if (!ap?.available || !addr) return null;
  const on = !!saved?.on && ap.granted;
  const followable = [
    { id: "desk", label: "Miokuri's own buys" },
    ...(me.social?.following ?? []).filter((f) => f.active).map((f) => ({ id: `strategy:${f.id}`, label: `${f.name} by ${f.creator?.name ?? "a creator"}` })),
    ...(me.social?.strategies ?? []).map((f) => ({ id: `strategy:${f.id}`, label: `${f.name} (yours)` })),
  ].filter((x, i, all) => all.findIndex((y) => y.id === x.id) === i);
  const followingNow = followable.find((x) => x.id === (saved?.follow ?? "desk"))?.label ?? "Miokuri's own buys";
  const changeFollow = (id: string) => run("Follow", async () => {
    await saveRules({ ...(saved ?? draft), follow: id === "desk" ? undefined : id });
    return { text: `Now following: ${followable.find((x) => x.id === id)?.label}.` };
  });

  const run = async (label: string, fn: () => Promise<{ text: string; tx?: string } | void>) => {
    setBusy(label); setMsg(null);
    try { const out = await fn(); if (out) setMsg(out); reloadMe(); }
    catch (e) { setMsg({ text: `${label}: ${(e as Error).message.split("\n")[0].slice(0, 160)}` }); }
    setBusy("");
  };
  /** Signs the limits as part of the desk's settings (same signed save as favorites and rules). */
  const saveRules = async (rules: AutopilotRules) => {
    const payload: MemberPayload = { favorites: me.member.favorites, strategy: me.member.strategy, autopilot: rules };
    const ts = nowMs();
    const signature = await wallet.signMessage(memberMessage(addr, ts, payload));
    await api("/api/me", { wallet: addr, ts, payload, signature });
  };
  /**
   * Asks the desk to prepare, checks every instruction in this page (the right autopilot wallet, no transfer to
   * anyone else, only the expected programs), then signs and sends each transaction in the visitor's wallet.
   */
  const signAll = async (action: "grant" | "fund" | "revoke" | "withdraw", extra: { amount?: number } = {}) => {
    let last = "";
    const own = await autopilotAddresses(addr, ap.slot ?? 0);
    if (ap.account && ap.account !== own.wallet) throw new Error("the desk named an autopilot wallet that is not yours. Nothing was sent");
    for (let round = 0; round < 5; round++) {
      const { txs } = await api<{ txs: PlainIx[][] }>("/api/autopilot/prepare", { wallet: addr, action, ...extra });
      if (!txs.length) break;
      for (const t of txs) checkPrepared(t, { action, owner: addr, config: own.config, wallet: own.wallet, quoteMint: NET.quoteMint, agent: ap.agentKey ?? undefined, fundRaw: extra.amount != null ? BigInt(Math.round(extra.amount * 1e6)) : undefined });
      for (const t of txs) last = await wallet.sendInstructions(t.map(real));
      if (action !== "grant" && action !== "withdraw") break; // grant is up to four steps (create, buy role, fee role, pool role); withdraw goes a few tokens at a time
    }
    return last;
  };

  const turnOn = () => run("Turn on", async () => {
    setBusy("Sign your limits…"); await saveRules({ ...draft, on: true });
    setBusy("Approve in your wallet…"); const tx = await signAll("grant");
    return { text: `Autopilot is on. Its daily cap of ${usd(draft.perDayUsdc)} is now enforced on Solana. Add ${NET.money} to it to start.`, tx };
  });
  const fund = () => run("Add money", async () => ({ text: `Moved ${usd(fundAmt)} into your autopilot wallet.`, tx: await signAll("fund", { amount: fundAmt }) }));
  const pause = () => run("Pause", async () => { await saveRules({ ...(saved ?? draft), on: false }); return { text: "Paused. Nothing new will be bought. Your role stays granted until you revoke it." }; });
  const resume = () => run("Resume", async () => { await saveRules({ ...(saved ?? draft), on: true }); return { text: "Resumed." }; });
  const revoke = () => run("Revoke", async () => {
    const tx = await signAll("revoke");
    await saveRules({ ...(saved ?? draft), on: false });
    return { text: "Revoked on Solana: the autopilot can no longer act in your wallet.", tx };
  });
  const withdraw = () => run("Withdraw", async () => ({ text: `Moved your ${NET.money} and shares back to your own wallet.`, tx: await signAll("withdraw") }));
  const checkNow = () => run("Check now", async () => {
    const r = await api<{ notes?: { text: string; tx?: string }[]; reason?: string }>("/api/autopilot", { wallet: addr });
    const n = r.notes?.[0];
    return { text: n?.text ?? r.reason ?? "Checked.", tx: n?.tx };
  });

  return (
    <section className="mt-6 rounded-2xl border border-line p-5" aria-label="Autopilot">
      <div className="flex items-center justify-between gap-3">
        <h2 className="font-display text-[22px]">Autopilot</h2>
        <span className={`rounded-full px-2.5 py-0.5 text-[11.5px] ${on ? "bg-go/15 text-go" : saved?.on === false && ap.granted ? "bg-hold/15 text-hold" : "border border-line text-mute"}`}>
          {on ? "On" : saved?.on === false && ap.granted ? "Paused" : "Off"}
        </span>
      </div>

      {(ap.taken ?? 0) > 0 && (
        <p className="mt-2 rounded-lg border border-hold/40 px-3 py-2 text-[12.5px] leading-relaxed text-hold">Someone else created a wallet at your usual autopilot address. Miokuri ignores it and uses another address that only your wallet controls. Never send money to an autopilot address this page didn&apos;t show you.</p>
      )}

      {!ap.granted ? (
        <>
          <p className="mt-2 text-[14px] leading-relaxed text-mute">Let Miokuri copy its own buys for you, from a wallet you own, inside limits you choose.</p>
          <div className="mt-3 grid grid-cols-2 gap-3 text-[12.5px]">
            <div><p className="text-go">It can</p><ul className="mt-1 space-y-0.5 text-mute"><li>· Copy Miokuri&apos;s buys</li><li>· Spend up to your daily cap</li><li>· Only use pm-AMM</li></ul></div>
            <div><p className="text-wash">It can&apos;t</p><ul className="mt-1 space-y-0.5 text-mute"><li>· Touch your own wallet</li><li>· Spend over the daily cap</li><li>· Use any app but pm-AMM</li></ul></div>
          </div>
          <Pick label="Most per trade" values={PER_TRADE} value={draft.perTradeUsdc} set={(v) => { const day = atLeast(PER_DAY, Math.max(draft.perDayUsdc, v)); setDraft({ ...draft, perTradeUsdc: v, perDayUsdc: day, totalUsdc: atLeast(TOTAL, Math.max(draft.totalUsdc, day)) }); }} />
          <Pick label="Most per day (on Solana)" values={PER_DAY} value={draft.perDayUsdc} set={(v) => setDraft({ ...draft, perDayUsdc: v, perTradeUsdc: Math.min(draft.perTradeUsdc, v), totalUsdc: atLeast(TOTAL, Math.max(draft.totalUsdc, v)) })} />
          <Pick label="Most in total" values={TOTAL} value={draft.totalUsdc} set={(v) => setDraft({ ...draft, totalUsdc: v, perDayUsdc: Math.min(draft.perDayUsdc, v), perTradeUsdc: Math.min(draft.perTradeUsdc, v) })} />
          {followable.length > 1 && (
            <label className="mt-3 block text-[12.5px] text-mute">What it copies
              <select value={draft.follow ?? "desk"} onChange={(e) => setDraft({ ...draft, follow: e.target.value === "desk" ? undefined : e.target.value })}
                className="mt-1 block w-full rounded-lg border border-line bg-ink-3 px-3 py-2 text-[13px] text-paper">
                {followable.map((x) => <option key={x.id} value={x.id}>{x.label}</option>)}
              </select>
            </label>
          )}
          <Safety rows={[
            ["Worst case", `only money you move into its wallet is ever at risk; your limits stop it at ${usd(draft.totalUsdc)} in total`],
            ["In one day", `at most ${usd(draft.perDayUsdc)} can leave it, enforced by Solana, even if Miokuri's key were stolen`],
            ["Never", "your own wallet, or any app but pm-AMM"],
            ["Miokuri fee", `${(FEE.bps / 100).toFixed(1)}% of each copied trade, in the same transaction, only to Miokuri's fee account`],
            ["Stop it", "Revoke on Solana, one signature, any time"],
          ]} />
          <button onClick={turnOn} disabled={!!busy} className="mt-4 w-full rounded-xl bg-paper py-2.5 text-[14px] font-medium text-ink disabled:opacity-60">{busy || "Turn on autopilot"}</button>
          <p className="mt-2 text-[12px] leading-relaxed text-dim">You sign up to five times: your limits, then up to four Solana transactions that create your autopilot wallet (you own it), give Miokuri a limited role to buy inside it, a role that can only pay its fee, and one that can only send the fee&apos;s pool half back into the market&apos;s liquidity. Limits are enforced by code and by Solana, not by the AI. Revoke any time.</p>
          {ap.exists && (
            <div className="mt-4 border-t border-line pt-4">
              <p className="text-[12.5px] leading-relaxed text-mute">
                Your {ap.account && <a className="link" href={solscan("account", ap.account)} target="_blank" rel="noreferrer">autopilot wallet ↗</a>} is still yours, and the autopilot can&apos;t use it.
                {ap.balance > 0 ? ` It holds ${usd(ap.balance)}.` : ""} If anything is left in it, take it back:
              </p>
              <div className="mt-2 sm:w-1/2">
                <Action title="Withdraw all" hint="Money and shares go back to your wallet." busy={busy === "Withdraw"} disabled={!!busy} onClick={withdraw} />
              </div>
            </div>
          )}
        </>
      ) : (
        <>
          <div className="num mt-3 grid grid-cols-3 gap-3 text-center">
            <Stat k="In its wallet" v={usd(ap.balance)} />
            <Stat k="Spent today" v={`${usd(ap.spent.day)} / ${usd(saved?.perDayUsdc ?? 0)}`} />
            <Stat k="Spent in total" v={`${usd(ap.spent.total)} / ${usd(saved?.totalUsdc ?? 0)}`} />
          </div>
          {(() => {
            const total = saved?.totalUsdc ?? 0, day = saved?.perDayUsdc ?? 0;
            const leftTotal = Math.max(0, Math.min(ap.balance, total - ap.spent.total));
            const leftToday = Math.max(0, Math.min(leftTotal, day - ap.spent.day));
            const worst = Math.min(total, ap.spent.total + ap.balance);
            return (
              <Safety rows={[
                ["Worst case", `${usd(worst)}: the ${usd(ap.spent.total)} already in trades could end at $0, plus the most it can still spend`],
                ["Can still spend", `${usd(leftToday)} today, ${usd(leftTotal)} in total`],
                ["Never", "your own wallet, or any app but pm-AMM. Even with Miokuri's key, at most the daily cap can leave this wallet in a day"],
                ["Stop it", "Pause here, or Revoke on Solana below: one signature"],
              ]} />
            );
          })()}
          <p className="mt-3 text-[12.5px] text-mute">
            Following <span className="text-paper">{followingNow}</span>.{" "}
            Up to {usd(saved?.perTradeUsdc ?? 0)} a trade. The daily cap and &ldquo;pm-AMM only&rdquo; are enforced by Solana in{" "}
            {ap.account && <a className="link" href={solscan("account", ap.account)} target="_blank" rel="noreferrer">your autopilot wallet ↗</a>}.
          </p>
          <div className="mt-3 flex items-center gap-2">
            <select value={fundAmt} onChange={(e) => setFundAmt(Number(e.target.value))} className="num rounded-lg border border-line bg-ink-3 px-2 py-1.5 text-[13px]" aria-label="Amount to add">
              {[5, 10, 25].map((v) => <option key={v} value={v}>${v}</option>)}
            </select>
            <button onClick={fund} disabled={!!busy} className="flex-1 rounded-lg bg-paper py-1.5 text-[13px] font-medium text-ink disabled:opacity-60">{busy === "Add money" ? "Approve in your wallet…" : NET.testMoney ? "Add test money" : "Add USDC"}</button>
            <button onClick={checkNow} disabled={!!busy || !on} className="rounded-lg border border-line px-3 py-1.5 text-[13px] text-mute hover:text-paper disabled:opacity-50">{busy === "Check now" ? "Checking…" : "Check now"}</button>
          </div>
          {followable.length > 1 && (
            <label className="mt-4 block text-[12.5px] text-mute">What it copies
              <select value={saved?.follow ?? "desk"} disabled={!!busy} onChange={(e) => changeFollow(e.target.value)}
                className="mt-1 block w-full rounded-lg border border-line bg-ink-3 px-3 py-2 text-[13px] text-paper disabled:opacity-60">
                {followable.map((x) => <option key={x.id} value={x.id}>{x.label}</option>)}
              </select>
              <span className="mt-1 block text-[11.5px] text-dim">Changing it asks for one signature. A strategy&apos;s picks are bought within 30 minutes, never above what the strategy would pay.</span>
            </label>
          )}
          <p className="mt-5 text-[12.5px] text-mute">You&apos;re in control</p>
          <div className="mt-2 grid gap-2 sm:grid-cols-3">
            {on
              ? <Action title="Pause" hint="Stop new buys. Resume any time." busy={busy === "Pause"} disabled={!!busy} onClick={pause} />
              : <Action title="Resume" hint="Start copying Miokuri's buys again." busy={busy === "Resume"} disabled={!!busy} onClick={resume} />}
            <Action title="Withdraw all" hint="Money and shares go back to your wallet." busy={busy === "Withdraw"} disabled={!!busy} onClick={withdraw} />
            <Action title="Revoke on Solana" hint="Take away the autopilot's access for good." busy={busy === "Revoke"} disabled={!!busy} onClick={revoke} danger />
          </div>
          {ap.log.length > 0 && (
            <ol className="mt-4 space-y-2 border-t border-line pt-3" aria-label="What the autopilot did">
              {ap.log.slice(0, 6).map((n, i) => (
                <li key={i} className="text-[12.5px] leading-snug">
                  <span className={n.kind === "bought" ? "text-go" : n.kind === "failed" ? "text-wash" : "text-mute"}>{n.kind === "bought" ? "✓ Bought" : n.kind === "failed" ? "✕ Failed" : "– Waited"}</span>
                  <span className="text-dim"> · {ago(n.ts)}</span>
                  <span className="block text-mute">{n.text} {n.tx && <a className="link" href={solscan("tx", n.tx)} target="_blank" rel="noreferrer">tx ↗</a>}</span>
                </li>
              ))}
            </ol>
          )}
        </>
      )}
      {msg && <p className="mt-3 text-[12.5px] text-mute">{msg.text} {msg.tx && <a className="link" href={solscan("tx", msg.tx)} target="_blank" rel="noreferrer">See it on Solana ↗</a>}</p>}
    </section>
  );
}

function Pick({ label, values, value, set }: { label: string; values: number[]; value: number; set: (v: number) => void }) {
  return (
    <div className="mt-3">
      <p className="text-[12.5px] text-mute">{label}</p>
      <div className="mt-1 flex gap-2" role="group" aria-label={label}>
        {values.map((v) => (
          <button key={v} onClick={() => set(v)} aria-pressed={value === v}
            className={`num flex-1 rounded-lg border py-1.5 text-[13px] ${value === v ? "border-paper text-paper" : "border-line text-mute hover:text-paper"}`}>${v}</button>
        ))}
      </div>
    </div>
  );
}

/** The worst case in dollars and what the autopilot can never do, in plain words, before and after turning it on. */
function Safety({ rows }: { rows: [string, string][] }) {
  return (
    <dl className="mt-4 rounded-xl border border-go/30 bg-go/5 px-4 py-3 text-[12.5px]" aria-label="Safety">
      {rows.map(([k, v]) => (
        <div key={k} className="grid grid-cols-[110px_1fr] gap-2 py-1">
          <dt className={k === "Worst case" ? "font-medium text-paper" : "text-mute"}>{k}</dt>
          <dd className={k === "Worst case" ? "text-paper" : "text-mute"}>{v}</dd>
        </div>
      ))}
    </dl>
  );
}

/** A control the visitor can't miss: a bordered button with a plain-language line saying what it does. */
function Action({ title, hint, onClick, disabled, busy, danger }: { title: string; hint: string; onClick: () => void; disabled?: boolean; busy?: boolean; danger?: boolean }) {
  return (
    <button onClick={onClick} disabled={disabled}
      className={`w-full rounded-xl border px-3 py-2.5 text-left transition-colors disabled:opacity-50 ${danger ? "border-wash/50 hover:bg-wash/10" : "border-line hover:border-paper/60 hover:bg-ink-2"}`}>
      <span className={`block text-[13.5px] font-medium ${danger ? "text-wash" : "text-paper"}`}>{busy ? "Approve in your wallet…" : title}</span>
      <span className="mt-0.5 block text-[11.5px] leading-snug text-dim">{hint}</span>
    </button>
  );
}

function Stat({ k, v }: { k: string; v: string }) {
  return <div className="rounded-lg bg-ink-2 px-2 py-2"><div className="text-[14px] text-paper">{v}</div><div className="mt-0.5 font-sans text-[11px] text-dim">{k}</div></div>;
}
