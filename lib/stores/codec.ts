import { createHash } from "node:crypto";
import { gunzipSync, gzipSync } from "node:zlib";

/**
 * The desk is one JSON document that compresses about ten to one. Storing it gzipped keeps every read
 * and write small, which is what hosted Redis and Firestore bill for (bandwidth, request and document size).
 */
const PREFIX = "gz1:";

export const pack = (value: string): string => PREFIX + gzipSync(value).toString("base64");

/** Reads both packed values and plain JSON written before packing existed, so old data keeps loading. */
export const unpack = (stored: string): string => (stored.startsWith(PREFIX) ? gunzipSync(Buffer.from(stored.slice(PREFIX.length), "base64")).toString("utf8") : stored);

export const gzip = (value: string): Buffer => gzipSync(value);
export const gunzip = (bytes: Buffer): string => gunzipSync(bytes).toString("utf8");

/** A short fingerprint of a value: equal fingerprints mean the same document, so nothing needs to move. */
export const versionOf = (value: string): string => createHash("sha256").update(value).digest("base64url").slice(0, 22);
