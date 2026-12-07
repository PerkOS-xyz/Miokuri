/** Who made a pasted call, read from its link. Today: posts on X. Add other networks here. */
export function callAuthor(url: string): { id: string; label: string; handle: string } {
  const handle = (url.match(/(?:x|twitter)\.com\/([A-Za-z0-9_]{1,15})\//)?.[1] ?? "pasted").toLowerCase();
  return { id: `x:${handle}`, label: `@${handle} on X`, handle };
}
