import crypto from "node:crypto";
import bcrypt from "bcryptjs";
import { pool } from "./db.js";

export const hashKey = (value) => crypto.createHash("sha256").update(value).digest("hex");
export function requireUser(req, res, next) {
  if (!req.session?.user) return res.status(401).json({ error: "Нужен ключ доступа" });
  next();
}
export function requireAdmin(req, res, next) {
  if (!req.session?.user?.admin) return res.status(403).json({ error: "Только администратор" });
  next();
}
export async function ensureAdmin() {
  const email = process.env.ADMIN_EMAIL;
  const password = process.env.ADMIN_PASSWORD;
  if (!email || !password) return;
  const exists = await pool.query("SELECT id FROM admins WHERE email=$1", [email.toLowerCase()]);
  if (!exists.rowCount) {
    const password_hash = await bcrypt.hash(password, 12);
    await pool.query("INSERT INTO admins(email,password_hash) VALUES($1,$2)", [email.toLowerCase(), password_hash]);
    console.log("Initial admin created. Remove ADMIN_PASSWORD from Railway variables after login.");
  }
}