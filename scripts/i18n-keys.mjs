#!/usr/bin/env node
// Every English text marked for translation in app/ and lib/, read from the syntax tree: t("…"), t.n(n, "…", "…") and msg("…").
//   node scripts/i18n-keys.mjs            → what each language lacks or no longer needs
//   node scripts/i18n-keys.mjs --missing es   → the missing texts as JSON, to translate
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import ts from "typescript";

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
export const LANGS = ["es", "pt", "ja"];
const files = (dir) => fs.readdirSync(path.join(ROOT, dir), { withFileTypes: true }).flatMap((f) => (f.isDirectory() ? files(`${dir}/${f.name}`) : /\.tsx?$/.test(f.name) ? [`${dir}/${f.name}`] : []));

/** text → the files that use it, plus the places where t() got something that can't be read here. */
export function keys() {
  const found = new Map(), bad = [];
  for (const f of [...files("app"), ...files("lib")]) {
    const src = ts.createSourceFile(f, fs.readFileSync(path.join(ROOT, f), "utf8"), ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
    const add = (node) => {
      if (ts.isStringLiteralLike(node)) return void found.set(node.text, [...(found.get(node.text) ?? []), f]);
      if (ts.isConditionalExpression(node)) { add(node.whenTrue); add(node.whenFalse); return; }
      if (ts.isParenthesizedExpression(node)) return add(node.expression);
      // `…${x}…` or "a" + b would never match a translation: values go in {braces}.
      if (ts.isTemplateExpression(node) || ts.isBinaryExpression(node)) bad.push(`${f}:${src.getLineAndCharacterOfPosition(node.getStart()).line + 1}`);
    };
    const visit = (node) => {
      if (ts.isCallExpression(node)) {
        const c = node.expression, a = node.arguments;
        if (ts.isIdentifier(c) && (c.text === "t" || c.text === "msg") && a[0]) add(a[0]);
        if (ts.isPropertyAccessExpression(c) && c.name.text === "n" && ts.isIdentifier(c.expression) && c.expression.text === "t" && a.length >= 3) { add(a[1]); add(a[2]); }
      }
      ts.forEachChild(node, visit);
    };
    visit(src);
  }
  return { found, bad };
}
export const dict = (lang) => JSON.parse(fs.readFileSync(path.join(ROOT, `lib/i18n/${lang}.json`), "utf8"));

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const { found, bad } = keys(), only = process.argv[process.argv.indexOf("--missing") + 1];
  if (process.argv.includes("--missing")) {
    const have = dict(only);
    console.log(JSON.stringify(Object.fromEntries([...found.keys()].filter((k) => !Object.hasOwn(have, k)).map((k) => [k, ""])), null, 1));
  } else {
    console.log(`${found.size} texts in the code`);
    for (const l of LANGS) { const d = dict(l); console.log(`${l}: ${[...found.keys()].filter((k) => !Object.hasOwn(d, k)).length} missing, ${Object.keys(d).filter((k) => !found.has(k)).length} unused`); }
    if (bad.length) console.log(`values must go in {braces}, not in the string:\n  ${bad.join("\n  ")}`);
  }
}
