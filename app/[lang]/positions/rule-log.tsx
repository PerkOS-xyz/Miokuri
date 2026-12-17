import { connection } from "next/server";
import type { Lang } from "@/lib/i18n";
import { getT } from "@/lib/i18n/dict";
import { recorded } from "@/lib/rules";
import type { RuleChange } from "@/lib/rules/types";
import { changeWord, dayWord, VENUES } from "@/lib/rules/words";

const SHOWN = 25;
const SNDK = "https://docs.jup.ag/user-docs/trade/perps/beta-markets#sndk-delisting-and-relisting";

/** What changed in the rules of the markets since Miokuri records them. Read every hour by /api/cron/rules. */
export async function RuleLog({ lang }: { lang: Lang }) {
  await connection();
  const t = getT(lang), r = await recorded().catch(() => null);
  const all = r?.changes.filter((c) => c.major) ?? [], list = all.slice(0, SHOWN);
  return (
    <section className="mt-14" id="rules">
      <h2 className="font-display text-[24px] text-paper">{t("What changed in the rules")}</h2>
      <p className="mt-3 text-[14px] leading-relaxed text-mute">{t("A market can change its terms while you are in it: less leverage, more margin, a higher fee, a closing date, or the text that decides who gets paid. {brand} reads them every hour and writes down each change.", { brand: "Miokuri" })}</p>
      {!r ? <p className="mt-4 text-[13.5px] text-hold">{t("The record can't be read right now. Try again in a minute.")}</p>
        : !r.since || !r.last ? <p className="mt-4 text-[13.5px] text-mute">{t("The first reading hasn't been made yet.")}</p>
        : <p className="num mt-4 text-[12.5px] text-dim">{t("Recording since {since}. Last reading: {last}, {perps} perps markets and {questions} prediction markets.", { since: dayWord(r.since, t, true), last: dayWord(r.last.at, t, true), perps: r.last.perps, questions: r.last.questions })}</p>}
      {r?.since && !list.length && <p className="mt-4 rounded-2xl border border-line p-5 text-[14px] text-paper">{t("No changes of terms since then.")}</p>}
      {list.length > 0 && <ul className="mt-4 divide-y divide-line rounded-2xl border border-line">{list.map((c, i) => <Change key={i} c={c} lang={lang} />)}</ul>}
      {all.length > SHOWN && <p className="mt-3 text-[12.5px] text-dim">{t("The {n} latest of {total}.", { n: SHOWN, total: all.length })}</p>}
      <div className="mt-4 rounded-2xl border border-line bg-ink-2/60 p-5">
        <p className="text-[12px] text-dim">{t("An example, from before this record began")}</p>
        <p className="mt-1.5 text-[14px] leading-relaxed text-paper">{t("In November 2026 Jupiter's SanDisk perp (SNDK) stopped taking new positions on the 16th and was delisted on the 19th. Positions still open were closed at $808.37. It was listed again on the 27th.")}</p>
        <a href={SNDK} target="_blank" rel="noreferrer" className="mt-2 inline-block text-[13px] text-sol hover:underline">{t("Read it at Jupiter ↗")}</a>
      </div>
    </section>
  );
}

function Change({ c, lang }: { c: RuleChange; lang: Lang }) {
  const t = getT(lang);
  return (
    <li className="p-4">
      <p className="text-[12px] text-dim">{VENUES[c.venue] ?? c.venue} · {dayWord(c.at, t)}</p>
      <p className="mt-1 text-[14px] text-paper"><span className="font-medium">{c.name}</span> · {changeWord(c, t)}</p>
      {c.field === "rules" && (
        <dl className="mt-2 grid gap-2 text-[12.5px] leading-relaxed text-mute sm:grid-cols-2">
          <div><dt className="text-dim">{t("Before")}</dt><dd className="break-words">{String(c.from)}</dd></div>
          <div><dt className="text-dim">{t("Now||the text as it is today")}</dt><dd className="break-words">{String(c.to)}</dd></div>
        </dl>
      )}
    </li>
  );
}
