import { neon } from "@neondatabase/serverless";
import type { StateStore } from "../ports";

/**
 * State-store adapter: Postgres. Two tiny tables and plain SQL, so any Postgres works; the driver used
 * here talks to Neon over HTTP, which suits serverless hosts. To use another Postgres host, swap the
 * driver in this file only. The state is kept as text so every number comes back exactly as it was hashed.
 */
export function postgresStore(url: string): StateStore {
  const sql = () => neon(url, { fetchOptions: { cache: "no-store" } });
  let ready = false;
  async function ensure(): Promise<void> {
    if (ready) return;
    await sql()`CREATE TABLE IF NOT EXISTS desk_state (key text PRIMARY KEY, value text NOT NULL, updated_at timestamptz NOT NULL DEFAULT now())`;
    await sql()`CREATE TABLE IF NOT EXISTS desk_lock (key text PRIMARY KEY, expires_at timestamptz NOT NULL)`;
    // Who holds the lease. Nullable, so a table created before this column existed keeps working.
    await sql()`ALTER TABLE desk_lock ADD COLUMN IF NOT EXISTS owner text`;
    ready = true;
  }
  return {
    id: "postgres",
    shared: true,
    async get(key) {
      await ensure();
      const rows = (await sql()`SELECT value FROM desk_state WHERE key = ${key}`) as { value: string }[];
      return rows[0]?.value ?? null;
    },
    async set(key, value) {
      await ensure();
      await sql()`INSERT INTO desk_state (key, value) VALUES (${key}, ${value}) ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = now()`;
    },
    async lock(key, ttlSec, owner) {
      await ensure();
      const rows = (await sql()`INSERT INTO desk_lock (key, expires_at, owner) VALUES (${key}, now() + make_interval(secs => ${ttlSec}::int), ${owner})
        ON CONFLICT (key) DO UPDATE SET expires_at = EXCLUDED.expires_at, owner = EXCLUDED.owner WHERE desk_lock.expires_at < now() RETURNING key`) as unknown[];
      return rows.length > 0;
    },
    // Only the holder releases: a writer whose lease ran out must not delete the next writer's.
    async unlock(key, owner) { await sql()`DELETE FROM desk_lock WHERE key = ${key} AND owner = ${owner}`; },
  };
}
