import crypto from 'node:crypto';
import { Router } from 'express';
import { optionalAuth, requireAuth } from '../auth.js';
import { pool } from '../db.js';
import { HttpError, handle, withTx } from '../http.js';
import { CARD_COLUMNS, FROM, LISTED, UPCOMING, card } from './events.js';

// MEMBERSHIPS: membership plans of artists / organizers. Buying a card = simulated payment; cards last a number of months.
// Real benefit in the system: presale (presale_hours) for that artist's / organizer's events (see presale.js).
const router = Router();

const parseJson = (v) => { if (v && typeof v === 'object') return v; try { return JSON.parse(v); } catch { return null; } };

const PLAN_COLUMNS = `p.id, p.slug, p.name, p.owner_name, p.organizer_id, p.artist_id, p.description, p.benefits, p.price,
  p.duration_months, p.presale_hours, p.cover_url, p.color, p.is_active, p.sort_order,
  o.name AS organizer_name, o.slug AS organizer_slug, a.name AS artist_name, a.slug AS artist_slug,
  (SELECT COUNT(*) FROM memberships m WHERE m.plan_id = p.id AND m.expires_at > NOW()) AS member_count`;
const PLAN_FROM = 'FROM membership_plans p LEFT JOIN organizers o ON o.id = p.organizer_id LEFT JOIN artists a ON a.id = p.artist_id';

export const planOut = (p, mine = null) => ({
  ...p, benefits: parseJson(p.benefits) || [], is_active: Boolean(p.is_active), member_count: Number(p.member_count ?? 0),
  mine: mine && { member_code: mine.member_code, started_at: mine.started_at, expires_at: mine.expires_at, active: Boolean(mine.active) },
});

async function myMemberships(userId) {
  if (!userId) return new Map();
  const [rows] = await pool.query(
    'SELECT plan_id, member_code, started_at, expires_at, expires_at > NOW() AS active FROM memberships WHERE user_id = ?', [userId]);
  return new Map(rows.map((r) => [r.plan_id, r]));
}

// GET /api/memberships -> plans currently on sale
router.get('/memberships', optionalAuth, handle(async (req, res) => {
  const [plans] = await pool.query(`SELECT ${PLAN_COLUMNS} ${PLAN_FROM} WHERE p.is_active = 1 ORDER BY p.sort_order, p.id`);
  const mine = await myMemberships(req.user?.id);
  res.json(plans.map((p) => planOut(p, mine.get(p.id))));
}));

// GET /api/me/memberships -> my cards (including expired ones)
router.get('/me/memberships', requireAuth, handle(async (req, res) => {
  const [plans] = await pool.query(
    `SELECT ${PLAN_COLUMNS} ${PLAN_FROM} JOIN memberships m ON m.plan_id = p.id AND m.user_id = ? ORDER BY m.expires_at DESC`, [req.user.id]);
  const mine = await myMemberships(req.user.id);
  res.json(plans.map((p) => planOut(p, mine.get(p.id))));
}));

// GET /api/memberships/:slug -> plan details + events with presale
router.get('/memberships/:slug', optionalAuth, handle(async (req, res) => {
  const [[p]] = await pool.query(`SELECT ${PLAN_COLUMNS} ${PLAN_FROM} WHERE p.slug = ?`, [req.params.slug]);
  const mine = await myMemberships(req.user?.id);
  // A plan taken off sale is only visible to people who hold a card
  if (!p || (!p.is_active && !mine.has(p.id))) throw new HttpError(404, 'Không tìm thấy thẻ thành viên');
  // Events of this artist / organizer: on sale or opening soon
  const [events] = await pool.query(
    `SELECT ${CARD_COLUMNS} ${FROM}
     WHERE ((${LISTED}) OR (${UPCOMING})) AND (e.organizer_id = ? OR EXISTS (
       SELECT 1 FROM event_artists ea WHERE ea.event_id = e.id AND ea.artist_id = ?))
     ORDER BY e.starts_at LIMIT 8`, [p.organizer_id ?? -1, p.artist_id ?? -1]);
  res.json({ ...planOut(p, mine.get(p.id)), events: events.map(card) });
}));

const METHODS = ['card', 'ewallet', 'bank_transfer'];
const memberCode = () => crypto.randomBytes(8).toString('base64').replace(/[^A-Z0-9]/gi, '').toUpperCase().padEnd(10, '7').slice(0, 10);

// POST /api/memberships/:slug/join { method, outcome } -> buy / renew a card (SIMULATED PAYMENT)
// Already holding a valid card: extend from the current expiry date.
router.post('/memberships/:slug/join', requireAuth, handle(async (req, res) => {
  const method = req.body?.method;
  if (!METHODS.includes(method)) throw new HttpError(400, 'Phương thức thanh toán không hợp lệ');
  if (req.body?.outcome === 'fail') throw new HttpError(402, 'Thanh toán thất bại (mô phỏng). Bạn có thể thử lại.');

  const result = await withTx(async (conn) => {
    const [[p]] = await conn.query('SELECT id, price, duration_months FROM membership_plans WHERE slug = ? AND is_active = 1', [req.params.slug]);
    if (!p) throw new HttpError(404, 'Thẻ thành viên này không còn mở bán');
    const [[m]] = await conn.query('SELECT id FROM memberships WHERE user_id = ? AND plan_id = ? FOR UPDATE', [req.user.id, p.id]);
    let membershipId;
    if (m) {
      await conn.query(
        `UPDATE memberships SET
           started_at = IF(expires_at > NOW(), started_at, NOW()),
           expires_at = DATE_ADD(GREATEST(expires_at, NOW()), INTERVAL ? MONTH) WHERE id = ?`, [p.duration_months, m.id]);
      membershipId = m.id;
    } else {
      for (let i = 0; ; i += 1) {
        try {
          const [r] = await conn.query(
            'INSERT INTO memberships (user_id, plan_id, member_code, expires_at) VALUES (?, ?, ?, DATE_ADD(NOW(), INTERVAL ? MONTH))',
            [req.user.id, p.id, memberCode(), p.duration_months]);
          membershipId = r.insertId;
          break;
        } catch (err) {
          if (err.code !== 'ER_DUP_ENTRY' || i > 4) throw err;
        }
      }
    }
    await conn.query(
      'INSERT INTO membership_payments (membership_id, amount, months, method, provider_ref) VALUES (?, ?, ?, ?, ?)',
      [membershipId, p.price, p.duration_months, method, `SIM-${crypto.randomBytes(5).toString('hex').toUpperCase()}`]);
    const [[out]] = await conn.query('SELECT member_code, started_at, expires_at FROM memberships WHERE id = ?', [membershipId]);
    return out;
  });
  res.json({ ok: true, membership: result });
}));

export default router;
