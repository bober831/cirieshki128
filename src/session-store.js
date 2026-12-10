import session from "express-session";
import fs from "node:fs/promises";
import path from "node:path";
import crypto from "node:crypto";
import { DATA_DIR } from "./store.js";

const FILE = path.join(DATA_DIR, "sessions.json");
const Store = session.Store;
let sessions = {};
let queue = Promise.resolve();
async function persist() {
  await fs.mkdir(DATA_DIR, { recursive: true });
  const tmp = FILE + "." + crypto.randomUUID() + ".tmp";
  try {
    await fs.writeFile(tmp, JSON.stringify(sessions), { encoding: "utf8", mode: 0o600 });
    await fs.rename(tmp, FILE);
  } catch (error) {
    await fs.rm(tmp, { force: true }).catch(() => {});
    throw error;
  }
}
function serial(change) {
  const job = queue.then(async () => { change(); await persist(); });
  queue = job.catch(error => console.error("Session store write failed:", error));
  return job;
}
export class PersistentSessionStore extends Store {
  async init() {
    await fs.mkdir(DATA_DIR, { recursive: true });
    try {
      const parsed = JSON.parse(await fs.readFile(FILE, "utf8"));
      sessions = parsed && typeof parsed === "object" && !Array.isArray(parsed) ? parsed : {};
    } catch (error) {
      if (error.code !== "ENOENT") throw error;
      sessions = {};
      await persist();
    }
    const now = Date.now();
    for (const [id, value] of Object.entries(sessions)) {
      if (!value?.cookie?.expires || new Date(value.cookie.expires).getTime() <= now) delete sessions[id];
    }
    await persist();
  }
  get(id, callback) {
    const value = sessions[id];
    if (!value) return callback(null, null);
    if (value.cookie?.expires && new Date(value.cookie.expires).getTime() <= Date.now()) {
      serial(() => { delete sessions[id]; }).catch(() => {});
      return callback(null, null);
    }
    callback(null, structuredClone(value));
  }
  set(id, value, callback = () => {}) {
    serial(() => { sessions[id] = structuredClone(value); }).then(() => callback(null), callback);
  }
  destroy(id, callback = () => {}) {
    serial(() => { delete sessions[id]; }).then(() => callback(null), callback);
  }
  touch(id, value, callback = () => {}) {
    serial(() => { if (sessions[id]) sessions[id].cookie = value.cookie; }).then(() => callback(null), callback);
  }
}