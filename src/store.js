import fs from "node:fs/promises";
import path from "node:path";
import crypto from "node:crypto";

const dir = process.env.DATA_DIR || "./data";
const file = path.join(dir, "store.json");
let state = { admins: [], keys: [] };
let queue = Promise.resolve();

async function persist() {
  await fs.mkdir(dir, { recursive: true });
  const temp = `${file}.tmp`;
  await fs.writeFile(temp, JSON.stringify(state, null, 2), { mode: 0o600 });
  await fs.rename(temp, file);
}
export async function initStore() {
  await fs.mkdir(dir, { recursive: true });
  try { state = JSON.parse(await fs.readFile(file, "utf8")); }
  catch (e) { if (e.code !== "ENOENT") throw e; await persist(); }
}
export const digest = value => crypto.createHash("sha256").update(value).digest("hex");
export function findAdmin(email) { return state.admins.find(x => x.email === email); }
export function addAdmin(admin) {
  queue = queue.then(async () => { state.admins.push(admin); await persist(); });
  return queue;
}
export function findKey(key) { return state.keys.find(x => x.hash === digest(key)); }
export function listKeys() { return state.keys.map(({ id, label, createdAt }) => ({ id, label, created_at: createdAt })); }
export function addKey(label, key) {
  const item = { id: crypto.randomUUID(), label, hash: digest(key), createdAt: new Date().toISOString() };
  queue = queue.then(async () => { state.keys.push(item); await persist(); });
  return queue.then(() => item);
}
export function deleteKey(id) {
  queue = queue.then(async () => { state.keys = state.keys.filter(x => x.id !== id); await persist(); });
  return queue;
}