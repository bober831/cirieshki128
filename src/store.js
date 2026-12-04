import fs from "node:fs/promises";
import path from "node:path";
import crypto from "node:crypto";
import { fileURLToPath } from "node:url";

const MODULE_DIR = path.dirname(fileURLToPath(import.meta.url));
const PROJECT_DIR = path.resolve(MODULE_DIR, "..");
const DATA_DIR = process.env.DATA_DIR
  ? path.resolve(process.env.DATA_DIR)
  : path.join(PROJECT_DIR, "data");
const STORE_FILE = path.join(DATA_DIR, "store.json");

let state = { admins: [], keys: [] };
let writeQueue = Promise.resolve();

const normalizeState = value => ({
  admins: Array.isArray(value?.admins) ? value.admins : [],
  keys: Array.isArray(value?.keys) ? value.keys : []
});

async function persist() {
  await fs.mkdir(DATA_DIR, { recursive: true });
  const temporary = `${STORE_FILE}.${process.pid}.${crypto.randomUUID()}.tmp`;
  const contents = JSON.stringify(state, null, 2);
  try {
    await fs.writeFile(temporary, contents, { encoding: "utf8", mode: 0o600 });
    await fs.rename(temporary, STORE_FILE);
  } catch (error) {
    await fs.rm(temporary, { force: true }).catch(() => {});
    throw error;
  }
}

async function readExistingStore() {
  const candidates = [
    STORE_FILE,
    path.join(PROJECT_DIR, "data", "store.json"),
    path.join(process.cwd(), "data", "store.json")
  ];
  const unique = [...new Set(candidates)];
  for (const candidate of unique) {
    try {
      const parsed = JSON.parse(await fs.readFile(candidate, "utf8"));
      return { data: normalizeState(parsed), source: candidate };
    } catch (error) {
      if (error.code !== "ENOENT") {
        throw new Error(`Не удалось прочитать хранилище ${candidate}: ${error.message}`);
      }
    }
  }
  return null;
}

export async function initStore() {
  await fs.mkdir(DATA_DIR, { recursive: true });
  const existing = await readExistingStore();
  if (existing) {
    state = existing.data;
    if (existing.source !== STORE_FILE) await persist();
  } else {
    state = { admins: [], keys: [] };
    await persist();
  }
  console.log(`Invite-key storage initialized: ${STORE_FILE}`);
}

export const digest = value => crypto.createHash("sha256").update(String(value)).digest("hex");

export function findAdmin(email) {
  const normalizedEmail = String(email || "").trim().toLowerCase();
  return state.admins.find(item => String(item.email || "").trim().toLowerCase() === normalizedEmail);
}

function enqueueWrite(change) {
  const operation = writeQueue.then(async () => {
    change();
    await persist();
  });
  writeQueue = operation.catch(error => {
    console.error("Store write failed:", error);
  });
  return operation;
}

export function addAdmin(admin) {
  return enqueueWrite(() => {
    const email = String(admin.email || "").trim().toLowerCase();
    if (state.admins.some(item => String(item.email || "").toLowerCase() === email)) return;
    state.admins.push({ ...admin, email });
  });
}

export function findKey(value) {
  const key = String(value ?? "").replace(/[\u200B-\u200D\uFEFF]/g, "").trim();
  if (!key) return undefined;
  const keyHash = digest(key);
  return state.keys.find(item => {
    // New keys are stored as SHA-256 hashes. The plain-key fallback supports
    // older local JSON stores without exposing stored hashes to the client.
    if (typeof item.hash === "string") return item.hash === keyHash;
    if (typeof item.key_hash === "string") return item.key_hash === keyHash;
    if (typeof item.key === "string") return item.key === key;
    return false;
  });
}

export function listKeys() {
  return state.keys.map(({ id, label, createdAt, created_at }) => ({
    id,
    label,
    created_at: createdAt || created_at || null
  }));
}

export async function addKey(label, key) {
  const item = {
    id: crypto.randomUUID(),
    label: String(label || "Приглашение").trim().slice(0, 80) || "Приглашение",
    hash: digest(String(key)),
    createdAt: new Date().toISOString()
  };
  await enqueueWrite(() => state.keys.push(item));
  return item;
}

export function deleteKey(id) {
  return enqueueWrite(() => {
    state.keys = state.keys.filter(item => String(item.id) !== String(id));
  });
}
