import crypto from "node:crypto";
import bcrypt from "bcryptjs";
import { findAdmin, addAdmin } from "./store.js";

export function requireUser(req, res, next) {
  if (!req.session?.user) return res.status(401).json({ error: "Нужен ключ доступа" });
  next();
}
export function requireAdmin(req, res, next) {
  if (!req.session?.user?.admin) return res.status(403).json({ error: "Только администратор" });
  next();
}
export async function ensureAdmin() {
  const email = process.env.ADMIN_EMAIL?.toLowerCase().trim();
  const password = process.env.ADMIN_PASSWORD;
  if (!email || !password || findAdmin(email)) return;
  await addAdmin({ id: crypto.randomUUID(), email, password_hash: await bcrypt.hash(password, 12) });
  console.log("Initial admin created. Remove ADMIN_PASSWORD from Railway variables after first admin login.");
}