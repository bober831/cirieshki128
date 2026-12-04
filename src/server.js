import "dotenv/config";
import express from "express";
import session from "express-session";
import pgSession from "connect-pg-simple";
import bcrypt from "bcryptjs";
import helmet from "helmet";
import rateLimit from "express-rate-limit";
import crypto from "node:crypto";
import { pool, initDb } from "./db.js";
import { ensureAdmin, hashKey, requireUser, requireAdmin } from "./auth.js";
import { answerWithConsensus } from "./ai.js";

const app = express();
const PgStore = pgSession(session);
app.set("trust proxy", 1);
app.use(helmet());
app.use(express.json({ limit: "20kb" }));
app.use(session({
  store: new PgStore({ pool, tableName: "sessions", createTableIfMissing: false }),
  secret: process.env.SESSION_SECRET || "development-only-change-me",
  resave: false, saveUninitialized: false,
  cookie: { httpOnly: true, secure: process.env.NODE_ENV === "production", sameSite: "lax", maxAge: 7 * 86400000 }
}));
app.use(express.static("public"));
const loginLimit = rateLimit({ windowMs: 15 * 60 * 1000, limit: 20, standardHeaders: true, legacyHeaders: false });
const aiLimit = rateLimit({ windowMs: 60 * 1000, limit: 8, standardHeaders: true, legacyHeaders: false });

app.get("/health", (_req, res) => res.json({ ok: true }));
app.get("/api/me", (req, res) => res.json({ authenticated: !!req.session.user, admin: !!req.session.user?.admin }));

app.post("/api/login", loginLimit, async (req, res) => {
  const key = String(req.body?.key || "").trim();
  if (!key || key.length > 200) return res.status(400).json({ error: "Введите приглашённый ключ" });
  const result = await pool.query("SELECT id FROM invite_keys WHERE key_hash=$1", [hashKey(key)]);
  if (result.rowCount) {
    req.session.user = { admin: false, inviteId: result.rows[0].id };
    return res.json({ ok: true });
  }
  return res.status(401).json({ error: "Неверный ключ доступа" });
});

app.post("/api/admin/login", loginLimit, async (req, res) => {
  const email = String(req.body?.email || "").toLowerCase().trim();
  const password = String(req.body?.password || "");
  const result = await pool.query("SELECT * FROM admins WHERE email=$1", [email]);
  if (!result.rowCount || !(await bcrypt.compare(password, result.rows[0].password_hash))) {
    return res.status(401).json({ error: "Неверный email или пароль" });
  }
  req.session.user = { admin: true, adminId: result.rows[0].id };
  res.json({ ok: true });
});
app.post("/api/logout", (req, res) => req.session.destroy(() => res.json({ ok: true })));

app.get("/api/keys", requireUser, requireAdmin, async (_req, res) => {
  const r = await pool.query("SELECT id,label,created_at FROM invite_keys ORDER BY id DESC");
  res.json(r.rows);
});
app.post("/api/keys", requireUser, requireAdmin, async (req, res) => {
  const label = String(req.body?.label || "Приглашение").trim().slice(0, 80);
  const key = crypto.randomBytes(18).toString("base64url");
  await pool.query("INSERT INTO invite_keys(label,key_hash) VALUES($1,$2)", [label, hashKey(key)]);
  res.json({ key, label });
});
app.delete("/api/keys/:id", requireUser, requireAdmin, async (req, res) => {
  await pool.query("DELETE FROM invite_keys WHERE id=$1", [Number(req.params.id)]);
  res.json({ ok: true });
});

app.post("/api/chat", requireUser, aiLimit, async (req, res) => {
  const prompt = String(req.body?.prompt || "").trim();
  if (!prompt || prompt.length > 6000) return res.status(400).json({ error: "Запрос должен быть от 1 до 6000 символов" });
  try {
    res.json(await answerWithConsensus(prompt));
  } catch (e) {
    console.error("AI error:", e.message);
    res.status(502).json({ error: e.message || "Ошибка AI-провайдера" });
  }
});

app.get("/admin", (_req, res) => res.sendFile(process.cwd() + "/public/admin.html"));
app.get("*", (_req, res) => res.sendFile(process.cwd() + "/public/index.html"));

const port = Number(process.env.PORT || 3000);
await initDb();
await ensureAdmin();
app.listen(port, "0.0.0.0", () => console.log(`Server listening on ${port}`));