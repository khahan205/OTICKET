import { Router } from 'express';
import bcrypt from 'bcryptjs';
import { rateLimit } from 'express-rate-limit';
import { pool } from '../db.js';
import { USER_COLUMNS, clearAuthCookie, optionalAuth, publicUser, setAuthCookie } from '../auth.js';
import { EMAIL_RE, normalizePhone, str } from '../validate.js';

const router = Router();

// Rate limit against password guessing: at most 20 attempts per 15 minutes per IP address
const limiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 20,
  skipSuccessfulRequests: true, // only count failures (wrong password, invalid data...)
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'Bạn thử quá nhiều lần. Hãy đợi vài phút rồi thử lại.' },
});


// Dummy hash so logging in with a non-existent email takes as long as with a real one
const DUMMY_HASH = bcrypt.hashSync('khong-phai-mat-khau-that', 10);

router.post('/register', limiter, async (req, res) => {
  const body = req.body ?? {};
  const email = str(body.email).toLowerCase();
  const fullName = str(body.full_name);
  const password = typeof body.password === 'string' ? body.password : '';
  const rawPhone = str(body.phone);
  const phone = rawPhone ? normalizePhone(rawPhone) : '';

  if (!EMAIL_RE.test(email) || email.length > 255) return res.status(400).json({ error: 'Email không hợp lệ' });
  if (fullName.length < 2 || fullName.length > 100) return res.status(400).json({ error: 'Họ tên cần từ 2 đến 100 ký tự' });
  if (password.length < 8) return res.status(400).json({ error: 'Mật khẩu cần ít nhất 8 ký tự' });
  if (Buffer.byteLength(password) > 72) return res.status(400).json({ error: 'Mật khẩu quá dài (tối đa 72 ký tự)' });
  if (phone === null) return res.status(400).json({ error: 'Số điện thoại không hợp lệ' });

  const hash = await bcrypt.hash(password, 10);
  try {
    const [result] = await pool.query(
      'INSERT INTO users (email, phone, password_hash, full_name, role) VALUES (?, ?, ?, ?, ?)',
      [email, phone || null, hash, fullName, 'customer'],
    );
    const [rows] = await pool.query(`SELECT ${USER_COLUMNS} FROM users WHERE id = ?`, [result.insertId]);
    setAuthCookie(res, result.insertId);
    res.status(201).json({ user: publicUser(rows[0]) });
  } catch (err) {
    if (err.code === 'ER_DUP_ENTRY') {
      const field = String(err.sqlMessage).includes('phone') ? 'Số điện thoại' : 'Email';
      return res.status(409).json({ error: `${field} này đã được đăng ký` });
    }
    throw err;
  }
});

router.post('/login', limiter, async (req, res) => {
  const body = req.body ?? {};
  const email = str(body.email).toLowerCase();
  const password = typeof body.password === 'string' ? body.password : '';

  const [rows] = await pool.query(`SELECT ${USER_COLUMNS}, password_hash FROM users WHERE email = ?`, [email]);
  const row = rows[0];

  let ok = false;
  try {
    ok = await bcrypt.compare(password, row ? row.password_hash : DUMMY_HASH);
  } catch {
    ok = false; // hash in the DB has an invalid format (e.g. demo accounts)
  }

  // Same message for "wrong email" and "wrong password" so registered emails are not revealed
  if (!row || !ok) return res.status(401).json({ error: 'Email hoặc mật khẩu không đúng' });
  if (!row.is_active) return res.status(403).json({ error: 'Tài khoản đã bị khóa' });

  setAuthCookie(res, row.id);
  const { password_hash, ...user } = row;
  res.json({ user: publicUser(user) });
});

router.post('/logout', (_req, res) => {
  clearAuthCookie(res);
  res.json({ ok: true });
});

// Guests get { user: null } (status 200) so the browser does not show a red error
router.get('/me', optionalAuth, (req, res) => {
  res.json({ user: req.user ? publicUser(req.user) : null });
});

export default router;
