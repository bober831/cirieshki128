import "dotenv/config";
import express from "express";
import session from "express-session";
import bcrypt from "bcryptjs";
import helmet from "helmet";
import rateLimit from "express-rate-limit";
import multer from "multer";
import crypto from "node:crypto";
import path from "node:path";
import { dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { existsSync } from "node:fs";
import { initStore, findAdmin, findKey, listKeys, addKey, deleteKey, isMaintenanceEnabled, setMaintenanceEnabled } from "./store.js";
import { ensureAdmin, requireUser, requireAdmin } from "./auth.js";
import { PersistentSessionStore } from "./session-store.js";
import { answerWithConsensus } from "./ai.js";
import communityRouter from "./community.js";

const SERVER_DIR = dirname(fileURLToPath(import.meta.url));
const PUBLIC_DIR = path.resolve(SERVER_DIR, "../public");
const INDEX_FILE = path.join(PUBLIC_DIR, "index.html");
const ADMIN_FILE = path.join(PUBLIC_DIR, "admin.html");
if (!process.env.SESSION_SECRET || process.env.SESSION_SECRET.length < 16) throw new Error("SESSION_SECRET обязателен и должен содержать минимум 16 символов");
if (!existsSync(INDEX_FILE) || !existsSync(ADMIN_FILE)) throw new Error("Не найдена папка public: " + PUBLIC_DIR);

const app = express();
app.disable("x-powered-by");
app.set("trust proxy", 1);
app.use(helmet({ crossOriginEmbedderPolicy: false, contentSecurityPolicy: { directives: { styleSrc: ["'self'", "'unsafe-inline'"] } } }));
app.use(express.json({ limit: "1mb" }));
const persistentSessions = new PersistentSessionStore();
await persistentSessions.init();
app.use(session({
  name: "echo_sid", secret: process.env.SESSION_SECRET, store: persistentSessions,
  resave: false, saveUninitialized: false, rolling: true,
  cookie: { httpOnly: true, secure: process.env.NODE_ENV === "production", sameSite: "strict", maxAge: 7 * 86400000, path: "/" }
}));

app.use((req, res, next) => {
  if (!["POST", "PUT", "PATCH", "DELETE"].includes(req.method)) return next();
  const origin = req.get("origin");
  if (origin && origin !== `${req.protocol}://${req.get("host")}`) return res.status(403).json({ error: "Запрос отклонён политикой безопасности" });
  next();
});

app.use((req, res, next) => {
  if (!isMaintenanceEnabled()) return next();
  const allowed = req.path === "/admin" || req.path === "/admin.js" || req.path === "/style.css" ||
    req.path === "/api/admin/login" || req.path === "/api/me" || req.path === "/api/logout" || req.path === "/api/keys" || req.path.startsWith("/api/keys/") || req.path === "/api/maintenance/status" ||
    req.path === "/api/maintenance/unlock" || req.path === "/api/maintenance/lock" || req.path === "/health";
  if (allowed) return next();
  if (req.path.startsWith("/api/")) return res.status(503).json({ error: "Сайт временно закрыт администратором. Для восстановления требуется вход администратора." });
  res.status(503).type("html").send(`<!doctype html><html lang="ru"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Echo AI — временно закрыт</title><body style="margin:0;min-height:100vh;display:grid;place-items:center;background:#10151d;color:#d9e0e8;font:16px system-ui"><main style="max-width:480px;padding:32px;text-align:center"><h1>Сайт временно закрыт</h1><p>Доступ приостановлен администратором. Для восстановления требуется подтверждение администратора.</p><a style="color:#9dbcf2" href="/admin">Вход администратора</a></main></body></html>`);
});

app.use(express.static(PUBLIC_DIR, { index: false, maxAge: "1h" }));
app.use("/api", communityRouter);
const upload = multer({
  storage: multer.memoryStorage(),
  limits: { files: 50, fileSize: 5 * 1024 * 1024, fieldSize: 6000, fields: 5 },
  fileFilter: (_req, file, cb) => {
    const ok = /^(image\/(jpeg|png|webp|gif)|text\/plain|text\/markdown)$/i.test(file.mimetype);
    cb(ok ? null : new Error("Поддерживаются только JPG, PNG, WEBP, GIF, TXT и MD"), ok);
  }
});
const loginLimit = rateLimit({ windowMs: 15 * 60 * 1000, limit: 12, standardHeaders: true, legacyHeaders: false });
const aiLimit = rateLimit({ windowMs: 60 * 1000, limit: 4, standardHeaders: true, legacyHeaders: false });

app.get("/health", (_req, res) => res.json({ ok: true }));
app.get("/api/maintenance/status", (_req, res) => res.json({ maintenance: isMaintenanceEnabled() }));
app.get("/api/me", (req, res) => res.json({ authenticated: !!req.session.user, admin: !!req.session.user?.admin }));
app.post("/api/login", loginLimit, async (req, res, next) => {
  try {
    const key = String(req.body?.key ?? "").replace(/[\u200B-\u200D\uFEFF]/g, "").trim().toUpperCase();
    if (!key || key.length > 200) return res.status(400).json({ error: "Введите корректный ключ доступа" });
    const found = findKey(key);
    if (!found) return res.status(401).json({ error: "Ключ не найден или удалён" });
    req.session.regenerate(err => {
      if (err) return next(err);
      req.session.user = { admin: false, inviteId: found.id };
      req.session.save(saveError => saveError ? next(saveError) : res.json({ ok: true }));
    });
  } catch (e) { next(e); }
});
app.post("/api/admin/login", loginLimit, async (req, res, next) => {
  try {
    const email = String(req.body?.email || "").trim().toLowerCase();
    const password = String(req.body?.password || "");
    const admin = findAdmin(email);
    if (!admin || !(await bcrypt.compare(password, admin.password_hash))) return res.status(401).json({ error: "Неверный email или пароль" });
    req.session.regenerate(err => {
      if (err) return next(err);
      req.session.user = { admin: true, adminId: admin.id, authenticatedAt: Date.now() };
      req.session.save(saveError => saveError ? next(saveError) : res.json({ ok: true }));
    });
  } catch (e) { next(e); }
});
app.post("/api/maintenance/lock", requireUser, requireAdmin, async (_req, res, next) => {
  try { await setMaintenanceEnabled(true); res.json({ ok: true, maintenance: true }); } catch (e) { next(e); }
});
app.post("/api/maintenance/unlock", requireUser, requireAdmin, async (_req, res, next) => {
  try { await setMaintenanceEnabled(false); res.json({ ok: true, maintenance: false }); } catch (e) { next(e); }
});
app.post("/api/logout", (req, res) => req.session.destroy(err => {
  if (err) return res.status(500).json({ error: "Не удалось завершить сессию" });
  res.clearCookie("echo_sid", { httpOnly: true, sameSite: "strict", secure: process.env.NODE_ENV === "production", path: "/" });
  res.json({ ok: true });
}));
app.get("/api/keys", requireUser, requireAdmin, (_req, res) => res.json(listKeys()));
app.post("/api/keys", requireUser, requireAdmin, async (req, res, next) => {
  try {
    const label = String(req.body?.label || "Участник").trim().slice(0, 60) || "Участник";
    const alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
    let key;
    do { key = Array.from({ length: 8 }, () => alphabet[crypto.randomInt(0, alphabet.length)]).join(""); } while (findKey(key));
    await addKey(label, key); res.json({ key, label });
  } catch (e) { next(e); }
});
app.delete("/api/keys/:id", requireUser, requireAdmin, async (req, res, next) => {
  try { await deleteKey(req.params.id); res.json({ ok: true }); } catch (e) { next(e); }
});
app.post("/api/chat", requireUser, aiLimit, upload.array("files", 50), async (req, res) => {
  const prompt = String(req.body?.prompt || "").trim();
  const files = req.files || [];
  if (!prompt && !files.length) return res.status(400).json({ error: "Добавьте текст или файлы" });
  if (prompt.length > 6000) return res.status(400).json({ error: "Запрос максимум 6000 символов" });
  if (files.reduce((sum, f) => sum + f.size, 0) > 20 * 1024 * 1024) return res.status(413).json({ error: "Общий размер файлов не должен превышать 20 МБ" });
  res.status(200);
  res.set({ "Content-Type": "text/event-stream; charset=utf-8", "Cache-Control": "no-cache, no-transform", Connection: "keep-alive", "X-Accel-Buffering": "no" });
  res.flushHeaders();
  const send = (event, data) => { if (!res.writableEnded) res.write("event: " + event + "\ndata: " + JSON.stringify(data) + "\n\n"); };
  try {
    send("progress", { type: "start", message: "Запрос принят. Подготавливаю модели…" });
    const result = await answerWithConsensus(prompt || "Проанализируй приложенные файлы.", files, item => send("progress", item));
    send("result", result);
  } catch (error) {
    console.error("AI error:", error); send("failure", { error: "Не удалось обработать запрос. Проверьте доступность AI-провайдера." });
  } finally { if (!res.writableEnded) res.end(); }
});
app.get("/admin", (_req, res) => res.sendFile(ADMIN_FILE));
app.get("/", (_req, res) => res.sendFile(INDEX_FILE));
app.use((_req, res) => res.status(404).json({ error: "Страница или API-маршрут не найдены" }));
app.use((error, _req, res, _next) => {
  console.error("Request error:", error);
  if (res.headersSent) { if (!res.writableEnded) res.end(); return; }
  if (error instanceof multer.MulterError) return res.status(413).json({
    error: error.code === "LIMIT_FILE_SIZE" ? "Один файл больше 5 МБ" : error.code === "LIMIT_FILE_COUNT" ? "Можно прикрепить максимум 50 файлов" : "Не удалось принять вложения. Проверьте ограничения файлов."
  });
  res.status(400).json({ error: error.message || "Ошибка запроса" });
});
await initStore();
await ensureAdmin();
const port = Number(process.env.PORT || 3000);
app.listen(port, "0.0.0.0", () => console.log("Server listening on " + port));
