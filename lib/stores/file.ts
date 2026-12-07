import fs from "node:fs";
import path from "node:path";
import type { StateStore } from "../ports";

/** State-store adapter: one JSON file on local disk. For a single long-running server or local development. */
const FILE = path.join(process.cwd(), ".data", "desk.json");
// One desk per working directory and network: a mainnet desk never reads or overwrites the devnet file.
const fileOf = (key: string) => (key.includes(":mainnet:") ? path.join(process.cwd(), ".data", "desk-mainnet.json") : FILE);

export const fileStore: StateStore = {
  id: "file",
  shared: false,
  getSync(key) { try { return fs.readFileSync(fileOf(key), "utf8"); } catch { return null; } },
  setSync(key, value) {
    const file = fileOf(key);
    try {
      fs.mkdirSync(path.dirname(file), { recursive: true });
      fs.writeFileSync(file + ".tmp", value);
      fs.renameSync(file + ".tmp", file);
    } catch { /* read-only filesystem */ }
  },
  async get(key) { return this.getSync!(key); },
  async set(key, value) { this.setSync!(key, value); },
  async lock() { return true; },
  async unlock() { /* one process: the in-memory queue is enough, so there is no lease to own */ },
};
