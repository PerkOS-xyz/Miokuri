"use client";

import { createContext, use, useContext, useMemo, type ReactNode } from "react";
import { EN, href, makeT, type Lang, type T } from "@/lib/i18n";
import { clientDict } from "@/lib/i18n/client";

const Ctx = createContext<T>(EN);

/** Gives every client component below it the page's language. The server's HTML is already translated while the browser fetches the file. */
export function LangProvider({ lang, children }: { lang: Lang; children: ReactNode }) {
  const dict = use(clientDict(lang));
  const t = useMemo(() => makeT(lang, dict), [lang, dict]);
  return <Ctx.Provider value={t}>{children}</Ctx.Provider>;
}
export const useT = (): T => useContext(Ctx);
/** Builds an address in the page's language: h("/x") → "/es/x". */
export const useHref = (): ((path: string) => string) => { const { lang } = useT(); return (path) => href(lang, path); };
