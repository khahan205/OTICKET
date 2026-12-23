import jwt from 'jsonwebtoken';
import { config } from './config.js';
import { pool } from './db.js';

const COOKIE = 'token';

// Columns that are safe to return to the browser (password_hash is NOT included)
export const USER_COLUMNS =
  'id, email, phone, full_name, avatar_url, role, is_active, preferred_lang, preferred_theme';

export function publicUser(row) {
  const { is_active, ...rest } = row;
  return rest;
}

// Store the login token in an httpOnly cookie: page JavaScript cannot read it, so it is hard to steal
export function setAuthCookie(res, userId) {
  const token = jwt.sign({ sub: userId }, config.jwtSecret, { expiresIn: `${config.jwtDays}d` });
  res.cookie(COOKIE, token, {
    httpOnly: true,
    sameSite: 'lax',
    secure: config.isProd,
    maxAge: config.jwtDays * 24 * 60 * 60 * 1000,
  });
}

export function clearAuthCookie(res) {
  res.clearCookie(COOKIE, { httpOnly: true, sameSite: 'lax', secure: config.isProd });
}

// Read the cookie and look up the user in the DB. Returns null if not logged in or the account is disabled.
async function loadUser(req) {
  const token = req.cookies?.[COOKIE];
  if (!token) return null;
  try {
    const { sub } = jwt.verify(token, config.jwtSecret);
    const [rows] = await pool.query(`SELECT ${USER_COLUMNS} FROM users WHERE id = ?`, [sub]);
    return rows[0] && rows[0].is_active ? rows[0] : null;
  } catch {
    return null; // token expired or tampered with
  }
}

// Attach req.user if logged in; optional
export async function optionalAuth(req, _res, next) {
  req.user = await loadUser(req);
  next();
}

// Login required, otherwise 401
export async function requireAuth(req, res, next) {
  req.user = await loadUser(req);
  if (!req.user) return res.status(401).json({ error: 'Bạn cần đăng nhập' });
  next();
}

// Role required: requireRole('admin'), requireRole('customer', 'admin')
export const requireRole = (...roles) => (req, res, next) =>
  roles.includes(req.user?.role) ? next() : res.status(403).json({ error: 'Bạn không có quyền thực hiện thao tác này' });
