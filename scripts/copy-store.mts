/**
 * Copies the desk's state document from one store to another, e.g. from Postgres (Neon) to Redis + Firestore.
 * A dry run unless --write is given. It never overwrites a different document at the target without
 * --overwrite, and after writing it reads the document back from the target (and from Firestore directly)
 * to check that it is byte-for-byte the same. Prints sizes, counts and versions only, never credentials.
 *
 *   node --env-file=.env.local --env-file=.env.migrate --import ./tests/reg.mjs --experimental-strip-types \
 *     --no-warnings scripts/copy-store.mts --from postgres --to tiered [--key K]... [--list] [--write] [--overwrite]
 *
 * Stores and the env they read:
 *   postgres  DATABASE_URL (or POSTGRES_URL)
 *   redis     KV_REST_API_URL + KV_REST_API_TOKEN (or UPSTASH_REDIS_REST_URL/TOKEN)
 *   tiered    the Redis variables + FIREBASE_SERVICE_ACCOUNT (or FIRESTORE_EMULATOR_HOST), FIRESTORE_COLLECTION
 *   file      .data/desk.json in this folder
 * Without --key it copies DESK_KEY (default perkos-agent:desk:v1) and its mainnet twin, skipping any that are empty.
 */
import { neon } from "@neondatabase/serverless";
import type { StateStore } from "../lib/ports.ts";
import { fileStore } from "../lib/stores/file.ts";
import { postgresStore } from "../lib/stores/postgres.ts";
import { redisClient, redisStore } from "../lib/stores/redis.ts";
import { firestoreStore, parseServiceAccount, type Durable } from "../lib/stores/firestore.ts";
import { tieredStore } from "../lib/stores/tiered.ts";
import { versionOf } from "../lib/stores/codec.ts";

const argv = process.argv.slice(2);
const flag = (name: string) => argv.includes(`--${name}`);
const opt = (name: string) => { const i = argv.indexOf(`--${name}`); return i >= 0 ? argv[i + 1] : undefined; };
const keysArg = argv.flatMap((a, i) => (a === "--key" && argv[i + 1] ? [argv[i + 1]] : []));
const e = (...names: string[]) => names.map((n) => process.env[n]).find(Boolean) ?? "";

function durable(): Durable {
  const emulator = e("FIRESTORE_EMULATOR_HOST");
  const raw = e("FIREBASE_SERVICE_ACCOUNT");
  if (!emulator && !raw) throw new Error("tiered needs FIREBASE_SERVICE_ACCOUNT (or FIRESTORE_EMULATOR_HOST)");
  const account = raw ? parseServiceAccount(raw) : null;
  return firestoreStore(e("FIREBASE_PROJECT_ID") || account?.project_id || "demo-miokuri", account, { collection: e("FIRESTORE_COLLECTION") || undefined, emulatorHost: emulator || undefined });
}
function redisEnv(): [string, string] {
  const url = e("KV_REST_API_URL", "UPSTASH_REDIS_REST_URL"), token = e("KV_REST_API_TOKEN", "UPSTASH_REDIS_REST_TOKEN");
  if (!url || !token) throw new Error("needs KV_REST_API_URL and KV_REST_API_TOKEN");
  return [url, token];
}
function open(kind: string | undefined): { store: StateStore; durable?: Durable } {
  switch (kind) {
    case "postgres": { const url = e("DATABASE_URL", "POSTGRES_URL"); if (!url) throw new Error("postgres needs DATABASE_URL"); return { store: postgresStore(url) }; }
    case "redis": return { store: redisStore(...redisEnv()) };
    case "tiered": { const d = durable(); return { store: tieredStore(redisClient(...redisEnv()), d), durable: d }; }
    case "file": return { store: fileStore };
    default: throw new Error(`unknown store "${kind}": postgres | redis | tiered | file`);
  }
}

/** What a desk document holds, in a line, so the copy can be checked by eye. */
function describe(value: string): string {
  try {
    const d = JSON.parse(value) as { turn?: number; receipts?: unknown[]; archive?: unknown[]; events?: unknown[] };
    return `${(value.length / 1024).toFixed(1)} KB, turn ${d.turn ?? "?"}, ${d.receipts?.length ?? 0} receipts, ${d.archive?.length ?? 0} archived, version ${versionOf(value)}`;
  } catch { return `${value.length} bytes, NOT valid JSON`; }
}

if (flag("list")) {
  const url = e("DATABASE_URL", "POSTGRES_URL");
  if (!url) throw new Error("--list reads Postgres: needs DATABASE_URL");
  const rows = (await neon(url)`SELECT key, length(value) AS bytes, updated_at FROM desk_state ORDER BY key`) as { key: string; bytes: number; updated_at: string }[];
  for (const r of rows) console.log(`  ${r.key}  ${(r.bytes / 1024).toFixed(1)} KB  updated ${new Date(r.updated_at).toISOString()}`);
  process.exit(0);
}

const from = opt("from"), to = opt("to");
if (!from || !to || from === to) throw new Error("usage: --from <store> --to <store> (different stores)");
const src = open(from), dst = open(to);
const base = process.env.DESK_KEY || "perkos-agent:desk:v1";
const keys = keysArg.length ? keysArg : [base, `${base.replace(/:v1$/, "")}:mainnet:v1`];
const write = flag("write");
console.log(`${write ? "COPY" : "DRY RUN"}: ${src.store.id} → ${dst.store.id}`);

let problems = 0;
for (const key of keys) {
  const value = await src.store.get(key);
  if (value == null) { console.log(`- ${key}: empty at the source, skipped`); continue; }
  try { JSON.parse(value); } catch { console.log(`✕ ${key}: the source is not valid JSON, not copied`); problems++; continue; }
  console.log(`- ${key}\n    source: ${describe(value)}`);
  const there = await dst.store.get(key);
  if (there != null) console.log(`    target: ${describe(there)}`);
  if (there === value) { console.log("    already identical at the target"); continue; }
  if (there != null && !flag("overwrite")) { console.log("    ✕ the target holds a different document: not touched (pass --overwrite to replace it)"); problems++; continue; }
  if (!write) { console.log("    would copy (run with --write)"); continue; }

  const lease = `copy-${process.pid}-${Date.now()}`;
  if (!(await dst.store.lock(key, 60, lease))) { console.log("    ✕ the target's writer lease is held (a turn is running?): try again in a minute"); problems++; continue; }
  try { await dst.store.set(key, value); } finally { await dst.store.unlock(key, lease); }

  const back = await open(to).store.get(key); // a fresh instance, so nothing comes from memory
  const ok = back === value;
  console.log(`    ${ok ? "✓" : "✕"} read back from ${dst.store.id}: ${ok ? "identical" : "DIFFERENT"}`);
  if (!ok) problems++;
  if (dst.durable) {
    const fromFirestore = await dst.durable.get(key);
    const same = fromFirestore === value;
    console.log(`    ${same ? "✓" : "✕"} read back from Firestore directly: ${same ? "identical" : "DIFFERENT or missing"}`);
    if (!same) problems++;
  }
}
console.log(problems ? `${problems} problem(s): see above` : "done");
process.exit(problems ? 1 : 0);
