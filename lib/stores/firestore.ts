import { createSign } from "node:crypto";
import { gunzip, gzip, versionOf } from "./codec";

/**
 * Durable storage on Firestore, over its REST API with a service account. No client library.
 *
 * A document is stored gzipped as a small head (version, chunk count) plus chunks under 1 MiB, which is
 * Firestore's limit per document. A write puts the new chunks, the head and the deletion of the old chunks
 * in one atomic commit, guarded by the head's last update time, so a stale writer cannot replace a newer
 * document and a reader never sees half of one.
 *
 * Only `get` and `set`: the writer lease lives in Redis (see tiered.ts).
 */
export interface Durable {
  readonly id: string;
  get(key: string): Promise<string | null>;
  set(key: string, value: string): Promise<void>;
}

export interface ServiceAccount { project_id: string; client_email: string; private_key: string; token_uri?: string }

export interface FirestoreOptions {
  collection?: string;
  /** "host:port" of the Firestore emulator: no credentials needed. */
  emulatorHost?: string;
  fetchImpl?: typeof fetch;
  /** Largest chunk, in bytes. Firestore allows 1 MiB per document including names, so stay well under it. */
  chunkBytes?: number;
}

/** Reads the service account from an env value holding its JSON, either as-is or base64-encoded. */
export function parseServiceAccount(raw: string): ServiceAccount {
  const text = raw.trim().startsWith("{") ? raw : Buffer.from(raw, "base64").toString("utf8");
  const sa = JSON.parse(text) as ServiceAccount;
  if (!sa.project_id || !sa.client_email || !sa.private_key) throw new Error("FIREBASE_SERVICE_ACCOUNT needs project_id, client_email and private_key");
  return { ...sa, private_key: sa.private_key.replace(/\\n/g, "\n") };
}

type Fields = Record<string, { stringValue?: string; integerValue?: string; bytesValue?: string; timestampValue?: string }>;
interface Doc { name: string; fields?: Fields; updateTime?: string }

const SCOPE = "https://www.googleapis.com/auth/datastore";
const b64url = (s: string | Buffer) => Buffer.from(s).toString("base64url");

export function firestoreStore(projectId: string, account: ServiceAccount | null, opts: FirestoreOptions = {}): Durable {
  const doFetch = opts.fetchImpl ?? fetch;
  const collection = opts.collection ?? "miokuri-desk";
  const chunkBytes = opts.chunkBytes ?? 900_000;
  const origin = opts.emulatorHost ? `http://${opts.emulatorHost}` : "https://firestore.googleapis.com";
  const root = `projects/${projectId}/databases/(default)/documents`;
  const api = `${origin}/v1/${root}`;
  const headName = (key: string) => `${root}/${collection}/${key}`;
  const chunkName = (key: string, version: string, i: number) => `${headName(key)}/chunks/${version}-${i}`;

  let token: { value: string; until: number } | null = null;
  async function bearer(): Promise<string> {
    if (opts.emulatorHost) return "owner";
    if (!account) throw new Error("Firestore needs a service account");
    if (token && token.until > Date.now()) return token.value;
    const now = Math.floor(Date.now() / 1000);
    const aud = account.token_uri || "https://oauth2.googleapis.com/token";
    const unsigned = `${b64url(JSON.stringify({ alg: "RS256", typ: "JWT" }))}.${b64url(JSON.stringify({ iss: account.client_email, scope: SCOPE, aud, iat: now, exp: now + 3600 }))}`;
    const signature = createSign("RSA-SHA256").update(unsigned).sign(account.private_key).toString("base64url");
    const res = await doFetch(aud, { method: "POST", headers: { "content-type": "application/x-www-form-urlencoded" }, body: new URLSearchParams({ grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer", assertion: `${unsigned}.${signature}` }), cache: "no-store", signal: AbortSignal.timeout(10_000) });
    if (!res.ok) throw new Error(`firestore auth ${res.status}`);
    const out = (await res.json()) as { access_token: string; expires_in?: number };
    token = { value: out.access_token, until: Date.now() + ((out.expires_in ?? 3600) - 120) * 1000 };
    return token.value;
  }

  async function call<T>(path: string, init: { method?: string; body?: unknown } = {}): Promise<{ status: number; data: T | null }> {
    const res = await doFetch(api + path, {
      method: init.method ?? "GET",
      headers: { authorization: `Bearer ${await bearer()}`, "content-type": "application/json" },
      body: init.body === undefined ? undefined : JSON.stringify(init.body),
      cache: "no-store",
      signal: AbortSignal.timeout(15_000),
    });
    if (res.status === 404) return { status: 404, data: null };
    if (!res.ok) {
      const detail = await res.text().catch(() => "");
      throw new Error(`firestore ${res.status}${detail ? `: ${detail.slice(0, 160)}` : ""}`);
    }
    return { status: res.status, data: (await res.json()) as T };
  }

  const readHead = async (key: string) => (await call<Doc>(`/${collection}/${encodeURIComponent(key)}`)).data;

  async function readOnce(key: string): Promise<{ value: string | null; torn: boolean }> {
    const head = await readHead(key);
    if (!head?.fields) return { value: null, torn: false };
    const version = head.fields.version?.stringValue ?? "";
    const count = Number(head.fields.chunks?.integerValue ?? 0);
    const names = Array.from({ length: count }, (_, i) => chunkName(key, version, i));
    const { data } = await call<{ found?: Doc; missing?: string }[]>(":batchGet", { method: "POST", body: { documents: names } });
    const byName = new Map<string, Buffer>();
    for (const r of data ?? []) if (r.found?.fields?.data?.bytesValue) byName.set(r.found.name, Buffer.from(r.found.fields.data.bytesValue, "base64"));
    // A writer replaced the document between the two reads: its chunks are gone. Read again.
    if (names.some((n) => !byName.has(n))) return { value: null, torn: true };
    const value = gunzip(Buffer.concat(names.map((n) => byName.get(n)!)));
    if (versionOf(value) !== version) throw new Error(`firestore: ${key} does not match its version`);
    return { value, torn: false };
  }

  return {
    id: "firestore",
    async get(key) {
      for (let attempt = 0; attempt < 3; attempt++) {
        const { value, torn } = await readOnce(key);
        if (!torn) return value;
      }
      throw new Error(`firestore: ${key} kept changing while it was read`);
    },
    async set(key, value) {
      const version = versionOf(value);
      const head = await readHead(key);
      const oldVersion = head?.fields?.version?.stringValue;
      if (oldVersion === version) return;
      const oldCount = Number(head?.fields?.chunks?.integerValue ?? 0);
      const bytes = gzip(value);
      const chunks: Buffer[] = [];
      for (let at = 0; at < bytes.length; at += chunkBytes) chunks.push(bytes.subarray(at, at + chunkBytes));
      if (chunks.length + oldCount + 1 > 500) throw new Error(`firestore: ${key} is too large (${bytes.length} bytes gzipped)`);
      const writes: unknown[] = chunks.map((c, i) => ({ update: { name: chunkName(key, version, i), fields: { data: { bytesValue: c.toString("base64") } } } }));
      writes.push({
        update: { name: headName(key), fields: { version: { stringValue: version }, chunks: { integerValue: String(chunks.length) }, bytes: { integerValue: String(bytes.length) }, updatedAt: { timestampValue: new Date().toISOString() } } },
        currentDocument: head?.updateTime ? { updateTime: head.updateTime } : { exists: false },
      });
      if (oldVersion) for (let i = 0; i < oldCount; i++) writes.push({ delete: chunkName(key, oldVersion, i) });
      await call(":commit", { method: "POST", body: { writes } });
    },
  };
}
