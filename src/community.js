import express from "express";
import fs from "node:fs/promises";
import path from "node:path";
import crypto from "node:crypto";
import { fileURLToPath } from "node:url";
import { requireUser } from "./auth.js";
import { findKeyById } from "./store.js";

const router = express.Router();
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const DIR = process.env.DATA_DIR ? path.resolve(process.env.DATA_DIR) : path.join(ROOT, "data");
const FILE = path.join(DIR, "community.json");
let state = { answers: [], messages: [] };
let queue = Promise.resolve();

async function persist() {
  await fs.mkdir(DIR, { recursive: true });
  const tmp = FILE + "." + crypto.randomUUID() + ".tmp";
  await fs.writeFile(tmp, JSON.stringify(state, null, 2), { mode: 0o600 });
  await fs.rename(tmp, FILE);
}
async function init() {
  await fs.mkdir(DIR, { recursive: true });
  try {
    const parsed = JSON.parse(await fs.readFile(FILE, "utf8"));
    state = {
      answers: Array.isArray(parsed.answers) ? parsed.answers : [],
      messages: Array.isArray(parsed.messages) ? parsed.messages : []
    };
  } catch (e) {
    if (e.code !== "ENOENT") throw e;
    await persist();
  }
}
function write(change) {
  const job = queue.then(async () => { change(); await persist(); });
  queue = job.catch(err => console.error("Community storage error:", err));
  return job;
}
function nameOf(req) {
  if (req.session.user?.admin) return "Администратор";
  return String(findKeyById(req.session.user?.inviteId)?.label || "Участник").trim().slice(0, 60) || "Участник";
}

router.get("/community/state", requireUser, (req, res) => {
  const invite = findKeyById(req.session.user?.inviteId);
  res.json({ participantName: req.session.user?.admin ? "Администратор" : (invite?.label || "Участник"), answers: state.answers.slice(-1000).reverse(), messages: state.messages.slice(-300) });
});
router.post("/tasks/answers", requireUser, async (req, res, next) => {
  try {
    const type = String(req.body?.type || "");
    const taskNumber = String(req.body?.taskNumber || "").trim().slice(0, 30);
    const answer = String(req.body?.answer || "").trim().slice(0, 2000);
    if (!["correct", "incorrect"].includes(type)) return res.status(400).json({ error: "Выберите тип ответа" });
    if (!taskNumber || !answer) return res.status(400).json({ error: "Укажите номер задания и ответ" });
    const item = { id: crypto.randomUUID(), type, taskNumber, answer, authorName: nameOf(req), createdAt: new Date().toISOString() };
    await write(() => state.answers.push(item));
    res.json({ ok: true, item });
  } catch (e) { next(e); }
});
router.post("/group-chat/messages", requireUser, async (req, res, next) => {
  try {
    const text = String(req.body?.text || "").trim();
    if (!text) return res.status(400).json({ error: "Напишите сообщение" });
    if (text.length > 1000) return res.status(400).json({ error: "Максимум 1000 символов" });
    const item = { id: crypto.randomUUID(), text, authorName: nameOf(req), createdAt: new Date().toISOString() };
    await write(() => { state.messages.push(item); if (state.messages.length > 300) state.messages = state.messages.slice(-300); });
    res.json({ ok: true, item });
  } catch (e) { next(e); }
});

await init();
export default router;
