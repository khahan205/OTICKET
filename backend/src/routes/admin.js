import { Router } from 'express';
import { requireAuth, requireRole } from '../auth.js';
import { pool } from '../db.js';
import { HttpError, handle } from '../http.js';
import { SLUG_RE, slugify, str } from '../validate.js';
import { BLOG_CATEGORIES } from './blog.js';
import { planOut } from './memberships.js';

// ADMIN PAGE: manage blog posts and membership plans. Only accounts with role = 'admin'.
const router = Router();
router.use(requireAuth, requireRole('admin'));

const dup = (err, what) => {
  if (err.code === 'ER_DUP_ENTRY') throw new HttpError(409, `Đường dẫn (slug) của ${what} đã được dùng, hãy đổi slug khác`);
  throw err;
};
const intOrNull = (v) => (v === '' || v == null ? null : Number.isInteger(Number(v)) ? Number(v) : NaN);

// GET /api/admin/options -> lists for form dropdowns (events, organizers, artists)
router.get('/options', handle(async (_req, res) => {
  const [events] = await pool.query("SELECT id, title, starts_at FROM events WHERE parent_id IS NULL AND status <> 'draft' ORDER BY starts_at DESC");
  const [organizers] = await pool.query('SELECT id, name FROM organizers ORDER BY name');
  const [artists] = await pool.query('SELECT id, name FROM artists ORDER BY name');
  res.json({ events, organizers, artists, blog_categories: BLOG_CATEGORIES });
}));

// ---------- Blog ----------
function blogInput(b) {
  const title = str(b.title);
  const slug = str(b.slug) || slugify(title);
  const out = {
    title, slug,
    category: BLOG_CATEGORIES.some((c) => c.code === b.category) ? b.category : 'news',
    excerpt: str(b.excerpt) || null,
    body: typeof b.body === 'string' ? b.body.replace(/\r\n/g, '\n').trim() : '',
    cover_url: str(b.cover_url) || null,
    event_id: intOrNull(b.event_id),
    author: str(b.author) || 'OTICKET',
    status: b.status === 'published' ? 'published' : 'draft',
  };
  if (title.length < 5 || title.length > 200) throw new HttpError(400, 'Tiêu đề cần từ 5 đến 200 ký tự');
  if (!SLUG_RE.test(slug)) throw new HttpError(400, 'Slug chỉ gồm chữ thường không dấu, số và dấu gạch ngang');
  if (out.body.length < 20) throw new HttpError(400, 'Nội dung bài viết quá ngắn');
  if (out.excerpt && out.excerpt.length > 400) throw new HttpError(400, 'Đoạn tóm tắt tối đa 400 ký tự');
  if (Number.isNaN(out.event_id)) throw new HttpError(400, 'Sự kiện liên quan không hợp lệ');
  return out;
}

router.get('/blog', handle(async (_req, res) => {
  const [rows] = await pool.query('SELECT * FROM blog_posts ORDER BY COALESCE(published_at, created_at) DESC');
  res.json(rows);
}));

router.post('/blog', handle(async (req, res) => {
  const b = blogInput(req.body ?? {});
  try {
    const [r] = await pool.query(
      `INSERT INTO blog_posts (slug, title, category, excerpt, body, cover_url, event_id, author, status, published_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, IF(? = 'published', NOW(), NULL))`,
      [b.slug, b.title, b.category, b.excerpt, b.body, b.cover_url, b.event_id, b.author, b.status, b.status]);
    res.status(201).json({ id: r.insertId });
  } catch (err) { dup(err, 'bài viết'); }
}));

router.put('/blog/:id', handle(async (req, res) => {
  const b = blogInput(req.body ?? {});
  try {
    const [r] = await pool.query(
      `UPDATE blog_posts SET slug = ?, title = ?, category = ?, excerpt = ?, body = ?, cover_url = ?, event_id = ?, author = ?,
         published_at = IF(? = 'published', COALESCE(published_at, NOW()), published_at), status = ?
       WHERE id = ?`,
      [b.slug, b.title, b.category, b.excerpt, b.body, b.cover_url, b.event_id, b.author, b.status, b.status, Number(req.params.id)]);
    if (!r.affectedRows) throw new HttpError(404, 'Không tìm thấy bài viết');
    res.json({ ok: true });
  } catch (err) { if (err instanceof HttpError) throw err; dup(err, 'bài viết'); }
}));

router.delete('/blog/:id', handle(async (req, res) => {
  await pool.query('DELETE FROM blog_posts WHERE id = ?', [Number(req.params.id)]);
  res.json({ ok: true });
}));

// ---------- Membership plans ----------
function planInput(b) {
  const name = str(b.name);
  const slug = str(b.slug) || slugify(name);
  const benefits = (Array.isArray(b.benefits) ? b.benefits : String(b.benefits ?? '').split('\n'))
    .map((x) => String(x).trim()).filter(Boolean).slice(0, 12);
  const out = {
    name, slug, benefits,
    owner_name: str(b.owner_name),
    organizer_id: intOrNull(b.organizer_id),
    artist_id: intOrNull(b.artist_id),
    description: str(b.description) || null,
    price: Number(b.price),
    duration_months: Number(b.duration_months),
    presale_hours: Number(b.presale_hours || 0),
    cover_url: str(b.cover_url) || null,
    color: /^#[0-9a-fA-F]{6}$/.test(str(b.color)) ? str(b.color) : '#FA0980',
    is_active: b.is_active === false || b.is_active === 0 ? 0 : 1,
    sort_order: Number(b.sort_order || 0),
  };
  if (name.length < 2 || name.length > 120) throw new HttpError(400, 'Tên thẻ cần từ 2 đến 120 ký tự');
  if (!out.owner_name) throw new HttpError(400, 'Cần tên chủ thẻ (nghệ sĩ / ban tổ chức / cộng đồng)');
  if (!SLUG_RE.test(slug)) throw new HttpError(400, 'Slug chỉ gồm chữ thường không dấu, số và dấu gạch ngang');
  if (!Number.isInteger(out.price) || out.price < 0 || out.price > 100000000) throw new HttpError(400, 'Giá không hợp lệ');
  if (!Number.isInteger(out.duration_months) || out.duration_months < 1 || out.duration_months > 60) throw new HttpError(400, 'Thời hạn từ 1 đến 60 tháng');
  if (!Number.isInteger(out.presale_hours) || out.presale_hours < 0 || out.presale_hours > 720) throw new HttpError(400, 'Số giờ mua sớm từ 0 đến 720');
  if (Number.isNaN(out.organizer_id) || Number.isNaN(out.artist_id)) throw new HttpError(400, 'Ban tổ chức / nghệ sĩ không hợp lệ');
  return out;
}
const PLAN_FIELDS = ['slug', 'name', 'owner_name', 'organizer_id', 'artist_id', 'description', 'benefits', 'price',
  'duration_months', 'presale_hours', 'cover_url', 'color', 'is_active', 'sort_order'];
const planValues = (p) => PLAN_FIELDS.map((f) => (f === 'benefits' ? JSON.stringify(p.benefits) : p[f]));

router.get('/plans', handle(async (_req, res) => {
  const [rows] = await pool.query(
    `SELECT p.*, (SELECT COUNT(*) FROM memberships m WHERE m.plan_id = p.id AND m.expires_at > NOW()) AS member_count
     FROM membership_plans p ORDER BY p.sort_order, p.id`);
  res.json(rows.map((p) => planOut(p)));
}));

router.post('/plans', handle(async (req, res) => {
  const p = planInput(req.body ?? {});
  try {
    const [r] = await pool.query(
      `INSERT INTO membership_plans (${PLAN_FIELDS.join(', ')}) VALUES (${PLAN_FIELDS.map(() => '?').join(', ')})`, planValues(p));
    res.status(201).json({ id: r.insertId });
  } catch (err) { dup(err, 'thẻ thành viên'); }
}));

router.put('/plans/:id', handle(async (req, res) => {
  const p = planInput(req.body ?? {});
  try {
    const [r] = await pool.query(
      `UPDATE membership_plans SET ${PLAN_FIELDS.map((f) => `${f} = ?`).join(', ')} WHERE id = ?`, [...planValues(p), Number(req.params.id)]);
    if (!r.affectedRows) throw new HttpError(404, 'Không tìm thấy thẻ thành viên');
    res.json({ ok: true });
  } catch (err) { if (err instanceof HttpError) throw err; dup(err, 'thẻ thành viên'); }
}));

// Delete: a plan that has buyers is only taken off sale (members keep their cards); a plan with no buyers is deleted
router.delete('/plans/:id', handle(async (req, res) => {
  const id = Number(req.params.id);
  const [[{ n }]] = await pool.query('SELECT COUNT(*) AS n FROM memberships WHERE plan_id = ?', [id]);
  if (n > 0) {
    await pool.query('UPDATE membership_plans SET is_active = 0 WHERE id = ?', [id]);
    return res.json({ ok: true, deactivated: true });
  }
  await pool.query('DELETE FROM membership_plans WHERE id = ?', [id]);
  res.json({ ok: true, deleted: true });
}));

// ---------- Check-in staff ----------
// GET /api/admin/staff -> accounts allowed to check tickets
router.get('/staff', handle(async (_req, res) => {
  const [rows] = await pool.query(
    `SELECT u.id, u.email, u.full_name, u.role,
            (SELECT COUNT(*) FROM tickets t WHERE t.checked_in_by = u.id) AS checked_in
     FROM users u WHERE u.role IN ('staff','admin') ORDER BY u.role DESC, u.full_name`);
  res.json(rows);
}));

// POST /api/admin/staff { email } -> grant check-in access to a registered account
router.post('/staff', handle(async (req, res) => {
  const email = str(req.body?.email).toLowerCase();
  const [[u]] = await pool.query('SELECT id, role FROM users WHERE email = ?', [email]);
  if (!u) throw new HttpError(404, 'Không có tài khoản nào dùng email này. Người đó cần đăng ký tài khoản trước.');
  if (u.role === 'admin') throw new HttpError(400, 'Tài khoản này là quản trị viên, đã có quyền soát vé');
  await pool.query(`UPDATE users SET role = 'staff' WHERE id = ?`, [u.id]);
  res.json({ ok: true });
}));

// DELETE /api/admin/staff/:id -> revoke check-in access (back to a regular customer account)
router.delete('/staff/:id', handle(async (req, res) => {
  const [r] = await pool.query(`UPDATE users SET role = 'customer' WHERE id = ? AND role = 'staff'`, [Number(req.params.id) || 0]);
  if (!r.affectedRows) throw new HttpError(404, 'Không tìm thấy nhân viên');
  res.json({ ok: true });
}));

export default router;
