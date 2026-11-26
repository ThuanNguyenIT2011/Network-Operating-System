// SQLite: tài khoản nhân viên, nhật ký thao tác (F9), lô voucher đã in.
import { DatabaseSync } from 'node:sqlite';
import crypto from 'node:crypto';
import path from 'node:path';

const file = process.env.DB_FILE || path.join(import.meta.dirname, 'data.sqlite');
export const db = new DatabaseSync(file);
db.exec(`
CREATE TABLE IF NOT EXISTS users (
  username TEXT PRIMARY KEY, fullname TEXT NOT NULL, role TEXT NOT NULL CHECK (role IN ('staff','manager')),
  salt TEXT NOT NULL, hash TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS audit (
  id INTEGER PRIMARY KEY AUTOINCREMENT, ts TEXT NOT NULL, username TEXT NOT NULL,
  action TEXT NOT NULL, detail TEXT, ok INTEGER NOT NULL, ms INTEGER);
CREATE TABLE IF NOT EXISTS batches (
  grp TEXT PRIMARY KEY, created TEXT NOT NULL, username TEXT NOT NULL, validity INTEGER NOT NULL,
  vouchers TEXT NOT NULL);
`);

export function hashPassword(pw, salt = crypto.randomBytes(16).toString('hex')) {
  return { salt, hash: crypto.scryptSync(pw, salt, 32).toString('hex') };
}

export function checkPassword(username, pw) {
  const u = db.prepare('SELECT * FROM users WHERE username = ?').get(username);
  if (!u) return null;
  const { hash } = hashPassword(pw, u.salt);
  return crypto.timingSafeEqual(Buffer.from(hash, 'hex'), Buffer.from(u.hash, 'hex')) ? u : null;
}

export function upsertUser(username, fullname, role, pw) {
  const { salt, hash } = hashPassword(pw);
  db.prepare(`INSERT INTO users (username, fullname, role, salt, hash) VALUES (?,?,?,?,?)
    ON CONFLICT(username) DO UPDATE SET fullname=excluded.fullname, role=excluded.role, salt=excluded.salt, hash=excluded.hash`)
    .run(username, fullname, role, salt, hash);
}

export function audit(username, action, detail, ok, ms) {
  db.prepare('INSERT INTO audit (ts, username, action, detail, ok, ms) VALUES (?,?,?,?,?,?)')
    .run(new Date().toISOString(), username, action, detail ? JSON.stringify(detail) : null, ok ? 1 : 0, ms ?? null);
}
