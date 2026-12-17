export async function resolve(spec, ctx, next) {
  if ((spec.startsWith("./") || spec.startsWith("../")) && !/\.[mc]?[jt]s$/.test(spec)) {
    try { return await next(spec + ".ts", ctx); } catch {}
    try { return await next(spec + "/index.ts", ctx); } catch {}
  }
  return next(spec, ctx);
}
/** The app's bundler reads a .json import on its own; Node wants it marked. */
export async function load(url, ctx, next) {
  if (!url.startsWith("file:") || !url.endsWith(".json")) return next(url, ctx);
  const { readFile } = await import("node:fs/promises");
  return { format: "module", shortCircuit: true, source: `export default ${await readFile(new URL(url), "utf8")}` };
}
