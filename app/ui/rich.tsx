import { Fragment, type ReactNode } from "react";

/**
 * A translated sentence with markup inside: <Rich text={t("Read <b>this</b> first")} tags={{ b: (c) => <strong>{c}</strong> }} />.
 * <x/> places an element that has no text of its own. Tags don't nest. Unknown tags show their text. Works on the
 * server and in the browser.
 */
export function Rich({ text, tags }: { text: string; tags: Record<string, (children: string) => ReactNode> }) {
  const out: ReactNode[] = [];
  const re = /<(\w+)\/>|<(\w+)>([\s\S]*?)<\/\2>/g;
  let at = 0;
  for (const m of text.matchAll(re)) {
    if (m.index > at) out.push(text.slice(at, m.index));
    const name = m[1] ?? m[2], inner = m[3] ?? "";
    out.push(<Fragment key={m.index}>{Object.hasOwn(tags, name) ? tags[name](inner) : inner}</Fragment>);
    at = m.index + m[0].length;
  }
  if (at < text.length) out.push(text.slice(at));
  return <>{out}</>;
}
