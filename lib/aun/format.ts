/**
 * The reply, inside X's 280 characters. X counts every link as 23 characters. The line is tried longest first; the
 * link and the disclaimer are never cut; Aun's "A." goes last and is the first thing dropped.
 */
export const X_MAX = 280;
export const X_LINK = 23;

/** X's weighted count: Latin and common punctuation weigh 1, everything else (CJK like 見送り, emoji) weighs 2. */
const light = (cp: number) => cp <= 4351 || (cp >= 8192 && cp <= 8205) || (cp >= 8208 && cp <= 8223) || (cp >= 8242 && cp <= 8247);

/** Length as X counts it: every http(s) link is 23, heavy characters are 2. */
export function xLength(text: string): number {
  let n = 0;
  for (const ch of text.replace(/https?:\/\/\S+/g, "x".repeat(X_LINK))) n += light(ch.codePointAt(0)!) ? 1 : 2;
  return n;
}

export function composeReply(a: { lines: string[]; url: string; disclaimer: string }): string {
  const tries = a.lines.filter(Boolean);
  for (const sign of [" A.", ""]) {
    for (const line of tries) {
      const t = `${line} ${a.url} · ${a.disclaimer}${sign}`;
      if (xLength(t) <= X_MAX) return t;
    }
  }
  // Nothing fits (should not happen): the link and the disclaimer alone, never cut.
  return `${a.url} · ${a.disclaimer}`;
}
