
import "dotenv/config";
import express from "express";
import session from "express-session";
import bcrypt from "bcryptjs";
import helmet from "helmet";
import rateLimit from "express-rate-limit";
import multer from "multer";
import crypto from "node:crypto";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { initStore, findAdmin, findKey, listKeys, addKey, deleteKey } from "./store.js";
import { ensureAdmin, requireUser, requireAdmin } from "./auth.js";
import { answerWithConsensus } from "./ai.js";

if (!process.env.SESSION_SECRET) throw new Error("SESSION_SECRET is required");

const app = express();
const PUBLIC_DIR = fileURLToPath(new URL("../Public/", import.meta.url));

app.set("trust proxy", 1);
app.use(helmet());
app.use(express.static(PUBLIC_DIR));
app.use(express.json({ limit: "1mb" }));

app.use(session({
  name: "ai_gateway_sid",
  secret: process.env.SESSION_SECRET,
  resave: false,
  saveUninitialized: false,
  cookie: {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    maxAge: 7 * 86400000
  }
}));

const upload = multer({
  storage: multer.memoryStorage(),
  limits: {
    files: 50,
    fileSize: 5 * 1024 * 1024,
    fieldSize: 6000,
    fields: 5
  },
  fileFilter: (_req, file, cb) => {
    const allowed = /^(image\/(jpeg|png|webp|gif)|text\/plain|text\/markdown)$/i.test(file.mimetype);
    if (!allowed) return cb(new Error("Поддерживаются только JPG, PNG, WEBP, GIF, TXT и MD"));
    cb(null, true);
  }
});

const loginLimit = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 20,
  standardHeaders: true,
  legacyHeaders: false
});

const aiLimit = rateLimit({
  windowMs: 60 * 1000,
  limit: 4,
  standardHeaders: true,
  legacyHeaders: false
});

app.get("/health", (_req, res) => res.json({ ok: true }));

app.get("/api/me", (req, res) => res.json({
  authenticated: !!req.session.user,
  admin: !!req.session.user?.admin
}));

app.post("/api/login", loginLimit, (req, res) => {
  const key = String(req.body?.key || "").trim();
  if (!key || key.length > 200) {
    return res.status(400).json({ error: "Введите приглашённый ключ" });
  }
  const found = findKey(key);
  if (!found) return res.status(401).json({ error: "Неверный ключ доступа" });
  req.session.user = { admin: false, inviteId: found.id };
  res.json({ ok: true });
});

app.post("/api/admin/login", loginLimit, async (req, res) => {
  const email = String(req.body?.email || "").toLowerCase().trim();
  const password = String(req.body?.password || "");
  const admin = findAdmin(email);
  if (!admin || !(await bcrypt.compare(password, admin.password_hash))) {
    return res.status(401).json({ error: "Неверный email или пароль" });
  }
  req.session.user = { admin: true, adminId: admin.id };
  res.json({ ok: true });
});

app.post("/api/logout", (req, res) => {
  req.session.destroy(() => res.json({ ok: true }));
});

app.get("/api/keys", requireUser, requireAdmin, (_req, res) => res.json(listKeys()));

app.post("/api/keys", requireUser, requireAdmin, async (req, res) => {
  const label = String(req.body?.label || "Приглашение").trim().slice(0, 80);
  const key = crypto.randomBytes(18).toString("base64url");
  await addKey(label, key);
  res.json({ key, label });
});

app.delete("/api/keys/:id", requireUser, requireAdmin, async (req, res) => {
  await deleteKey(req.params.id);
  res.json({ ok: true });
});

app.post("/api/chat", requireUser, aiLimit, upload.array("files", 50), async (req, res) => {
  const prompt = String(req.body?.prompt || "").trim();
  const files = req.files || [];

  if (!prompt && !files.length) {
    return res.status(400).json({ error: "Добавьте текст или файлы" });
  }
  if (prompt.length > 6000) {
    return res.status(400).json({ error: "Запрос максимум 6000 символов" });
  }

  const total = files.reduce((sum, file) => sum + file.size, 0);
  if (total > 20 * 1024 * 1024) {
    return res.status(413).json({ error: "Общий размер файлов не должен превышать 20 МБ" });
  }

  try {
    res.json(await answerWithConsensus(prompt || "Проанализируй приложенные файлы.", files));
  } catch (e) {
    console.error("AI error:", e.message);
    res.status(502).json({ error: e.message || "Ошибка AI-провайдера" });
  }
});

app.get("/admin", (_req, res) => {
  res.sendFile(path.join(PUBLIC_DIR, "admin.html"));
});

app.get("*", (_req, res) => {
  res.sendFile(path.join(PUBLIC_DIR, "index.html"));
});

app.use((err, _req, res, _next) => {
  if (err instanceof multer.MulterError) {
    return res.status(413).json({
      error: err.code === "LIMIT_FILE_SIZE"
        ? "Один файл больше 5 МБ"
        : "Можно прикрепить максимум 50 файлов"
    });
  }
  res.status(400).json({ error: err.message || "Ошибка запроса" });
});

await initStore();
await ensureAdmin();

const port = Number(process.env.PORT || 3000);
app.listen(port, "0.0.0.0", () => console.log(`Server listening on ${port}`));
