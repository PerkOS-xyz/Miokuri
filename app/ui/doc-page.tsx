import type { Metadata } from "next";
import Link from "next/link";
import { BRAND } from "@/lib/config";
import { docOf, type DocLink, type DocSlug } from "@/lib/content/pages";
import { LOCALE, alternates, asLang, href, type Lang } from "@/lib/i18n";
import { getT } from "@/lib/i18n/dict";

export function docMetadata(slug: DocSlug, raw: string): Metadata {
  const lang = asLang(raw), d = docOf(slug, getT(lang));
  const title = `${d.title} · ${BRAND.name}`;
  return { title, description: d.description, alternates: alternates(lang, `/${slug}`), openGraph: { title, description: d.description, url: href(lang, `/${slug}`) }, twitter: { card: "summary_large_image", title, description: d.description } };
}

function Go({ to, lang, className }: { to: DocLink; lang: Lang; className: string }) {
  if (to.href.startsWith("/")) return <Link href={href(lang, to.href)} className={className}>{to.label} →</Link>;
  return <a href={to.href} className={className} {...(to.href.startsWith("http") ? { target: "_blank", rel: "noreferrer" } : {})}>{to.label}{to.href.startsWith("http") ? " ↗" : ""}</a>;
}

/** A long page to read: How it works, Contact, Terms. The words live in lib/content/pages.ts. */
export function DocPage({ slug, raw }: { slug: DocSlug; raw: string }) {
  const lang = asLang(raw), t = getT(lang), d = docOf(slug, t);
  return (
    <main className="mx-auto max-w-[1080px] px-5 pb-20 pt-8">
      <header className="flex items-center gap-3">
        <Link href={href(lang, "/")} className="flex items-center gap-3">
          <span className="seal grid h-9 w-9 place-items-center font-display text-xl" aria-hidden>{BRAND.seal}</span>
          <span className="font-display text-[19px]">{BRAND.name}</span>
        </Link>
      </header>
      <div className="mt-12 max-w-3xl">
        <p className="text-[12.5px] uppercase tracking-[0.14em] text-sol">{d.kicker}</p>
        <h1 className="mt-3 font-display text-[32px] leading-[1.2] sm:text-[42px]">{d.heading}</h1>
        <p className="mt-5 text-[16px] leading-relaxed text-mute">{d.lead}</p>
        {d.updated && <p className="mt-3 text-[13px] text-dim">{t("Last changed: {date}", { date: new Date(`${d.updated}T12:00:00Z`).toLocaleDateString(LOCALE[lang], { year: "numeric", month: "long", day: "numeric", timeZone: "UTC" }) })}</p>}
        {d.cta && <Go to={d.cta} lang={lang} className="btn-sol mt-6 inline-block rounded-xl px-5 py-3 text-[15px] font-semibold" />}
      </div>
      <div className="mt-12 gap-12 lg:grid lg:grid-cols-[220px_1fr]">
        {d.sections.length > 5 && (
          <nav aria-label={t("On this page")} className="mb-10 lg:sticky lg:top-8 lg:mb-0 lg:self-start">
            <p className="label">{t("On this page")}</p>
            <ul className="mt-3 space-y-2 text-[13.5px]">{d.sections.map((s) => <li key={s.id}><a href={`#${s.id}`} className="text-mute hover:text-paper">{s.title}</a></li>)}</ul>
          </nav>
        )}
        <div className={`max-w-2xl space-y-12 ${d.sections.length > 5 ? "" : "lg:col-span-2"}`}>
          {d.sections.map((s) => (
            <section key={s.id} id={s.id} className="scroll-mt-8">
              <h2 className="font-display text-[24px] leading-snug">{s.title}</h2>
              {s.body?.map((p) => <p key={p} className="mt-3 text-[15.5px] leading-relaxed text-mute">{p}</p>)}
              {s.items && <dl className="mt-4 divide-y divide-line border-y border-line">{s.items.map((x) => (
                <div key={x.term} className="py-3.5 sm:grid sm:grid-cols-[190px_1fr] sm:gap-5"><dt className="text-[15px] text-paper">{x.term}</dt><dd className="mt-1 text-[15px] leading-relaxed text-mute sm:mt-0">{x.body}</dd></div>
              ))}</dl>}
              {s.list && <ul className="mt-4 list-disc space-y-2.5 pl-5 text-[15.5px] leading-relaxed text-mute marker:text-dim">{s.list.map((x) => <li key={x}>{x}</li>)}</ul>}
              {s.note && <p className="mt-4 border-l-2 border-line pl-4 text-[14.5px] leading-relaxed text-mute">{s.note}</p>}
              {s.links && <p className="mt-4 flex flex-wrap gap-x-6 gap-y-2 text-[15px]">{s.links.map((l) => <Go key={l.href} to={l} lang={lang} className="text-go hover:underline" />)}</p>}
            </section>
          ))}
        </div>
      </div>
    </main>
  );
}
