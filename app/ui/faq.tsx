"use client";

import { faq } from "@/lib/faq";
import { useT } from "./i18n";

/**
 * Questions people search for, answered on the page, with the matching FAQPage structured data in the same language.
 * The server renders it too (what crawlers and AI assistants read before any JavaScript runs).
 */
export function Faq({ className = "mt-14" }: { className?: string }) {
  const t = useT();
  const items = faq(t);
  const ld = { "@context": "https://schema.org", "@type": "FAQPage", inLanguage: t.lang, mainEntity: items.map((f) => ({ "@type": "Question", name: f.q, acceptedAnswer: { "@type": "Answer", text: f.a } })) };
  return (
    <section className={className} aria-label={t("Questions")} id="faq">
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(ld).replace(/</g, "\\u003c") }} />
      <h2 className="font-display text-[clamp(1.5rem,3vw,2rem)] leading-tight">{t("Questions")}</h2>
      <div className="mt-4 divide-y divide-line rounded-2xl border border-line">
        {items.map((f) => (
          <details key={f.q} className="group px-5 py-4">
            <summary className="cursor-pointer list-none text-[15px] text-paper marker:hidden">
              <span className="mr-2 text-dim group-open:hidden">+</span><span className="mr-2 hidden text-dim group-open:inline">−</span>{f.q}
            </summary>
            <p className="mt-2 text-[14px] leading-relaxed text-mute">{f.a}</p>
          </details>
        ))}
      </div>
    </section>
  );
}
