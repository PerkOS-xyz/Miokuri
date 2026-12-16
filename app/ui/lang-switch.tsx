"use client";

import { usePathname } from "next/navigation";
import { LANGS, LANG_NAME, bare, href } from "@/lib/i18n";
import { useT } from "./i18n";

/** EN · ES · PT · JA: the same page in another language, remembered for the next visit. Keeps ?view= and the like. */
export function LangSwitch() {
  const t = useT();
  const path = bare(usePathname() ?? "/");
  return (
    <nav className="flex shrink-0 rounded-lg border border-line p-0.5 text-[11px]" aria-label={t("Language")}>
      {LANGS.map((l) => (
        // A full load on purpose: the whole document changes language, and the server picks it from the cookie.
        <a key={l} href={href(l, path)} lang={l} hrefLang={l} title={LANG_NAME[l]} aria-current={l === t.lang ? "true" : undefined}
          onClick={(e) => { document.cookie = `lang=${l}; path=/; max-age=31536000; samesite=lax`; e.preventDefault(); window.location.assign(href(l, path) + window.location.search); }}
          className={`rounded-md px-2 py-1 uppercase tracking-wider ${l === t.lang ? "bg-paper text-ink" : "text-mute hover:text-paper"}`}>{l}</a>
      ))}
    </nav>
  );
}
