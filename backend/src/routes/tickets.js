import bcrypt from 'bcryptjs';
import { Router } from 'express';
import { rateLimit } from 'express-rate-limit';
import { requireAuth } from '../auth.js';
import { pool } from '../db.js';
import { HttpError, handle } from '../http.js';
import { maskIdNumber } from '../validate.js';
import { decryptId } from '../idcrypt.js';
import { maxResalePrice } from './resale.js';

const router = Router();
const PIN_RE = /^\d{6}$/;

// Limit wrong attempts: at most 5 per 15 minutes per account (only failures count).
// 6 digits only have 1 million combinations, so guessing must be blocked.
const pinLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 5,
  skipSuccessfulRequests: true,
  keyGenerator: (req) => `user-${req.user.id}`,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'Bạn nhập sai quá nhiều lần. Hãy thử lại sau 15 phút.' },
});

// Order status shown to customers: success | processing | cancelled
const ORDER_STATE = `CASE WHEN o.status = 'paid' THEN 'success'
                          WHEN o.status = 'pending' AND o.expires_at > NOW() THEN 'processing'
                          ELSE 'cancelled' END`;

// GET /api/tickets -> ORDER LIST of the logged-in user (outer info only).
// Ticket details (seat, holder, QR code) are only returned by POST /unlock after entering the correct PIN.
router.get('/', requireAuth, handle(async (req, res) => {
  const [[{ now }]] = await pool.query('SELECT NOW() AS now');
  const [[me]] = await pool.query('SELECT ticket_pin_hash IS NOT NULL AS has_pin FROM users WHERE id = ?', [req.user.id]);
  const [orders] = await pool.query(
    `SELECT o.order_code, o.kind, ${ORDER_STATE} AS state, o.total_amount, o.created_at, o.paid_at,
            e.title AS event_title, e.slug AS event_slug, e.starts_at, e.ends_at, e.poster_url, e.status AS event_status,
            v.name AS venue_name, v.address_line AS venue_address, v.city AS venue_city,
            (SELECT COUNT(*) FROM order_items oi WHERE oi.order_id = o.id) AS item_count,
            (SELECT COUNT(*) FROM tickets t WHERE t.order_id = o.id AND t.user_id = o.user_id) AS ticket_count,
            (SELECT COUNT(*) FROM tickets t WHERE t.order_id = o.id AND t.user_id = o.user_id AND t.status = 'resold') AS resold_count,
            (SELECT COUNT(*) FROM tickets t WHERE t.order_id = o.id AND t.user_id = o.user_id AND t.status = 'used') AS used_count
     FROM orders o
     JOIN events e ON e.id = o.event_id
     JOIN venues v ON v.id = e.venue_id
     WHERE o.user_id = ?
     ORDER BY e.starts_at, o.id`, [req.user.id]);
  res.json({ now, has_pin: Boolean(me.has_pin), orders });
}));

// Tickets of an order (full details, with the ticket code to draw the QR if the ticket is still valid)
async function ticketsOfOrder(userId, orderId) {
  const [rows] = await pool.query(
    `SELECT t.id, t.code, t.status, t.issued_at, t.checked_in_at, t.holder_name, t.holder_id_number,
            e.title AS event_title, e.slug AS event_slug, e.starts_at, e.doors_open_at, e.poster_url, e.status AS event_status,
            e.resale_max_price_pct,
            (e.allow_resale = 1 AND e.status IN ('on_sale','sold_out') AND e.starts_at > NOW()) AS resale_open,
            v.name AS venue_name, v.city AS venue_city,
            oi.seat_id, oi.seat_label, oi.zone_name, oi.tier_name, oi.unit_price, tt.price AS face_price, o.order_code,
            rl.id AS listing_id, rl.price AS listing_price,
            IF(rl.status = 'held' AND rl.held_until < NOW(), 'active', rl.status) AS listing_status
     FROM tickets t
     JOIN events e ON e.id = t.event_id
     JOIN venues v ON v.id = e.venue_id
     JOIN order_items oi ON oi.id = t.order_item_id
     JOIN ticket_tiers tt ON tt.id = oi.tier_id
     JOIN orders o ON o.id = t.order_id
     LEFT JOIN resale_listings rl ON rl.ticket_id = t.id AND rl.status IN ('active','held','sold')
     WHERE t.user_id = ? AND t.order_id = ? ORDER BY t.id`, [userId, orderId]);

  return rows.map(({ code, holder_id_number, resale_open, resale_max_price_pct, face_price, listing_id, listing_price, listing_status, ...t }) => {
    // A buyer's expired hold means the ticket is still listed as usual
    const listed = listing_id && (listing_status === 'active' || listing_status === 'held');
    return {
      ...t,
      // The QR code exists only when the ticket is valid and not listed for resale
      code: t.status === 'valid' && !listed ? code : null,
      holder_id_masked: maskIdNumber(decryptId(holder_id_number)),
      listing: listing_id ? { price: listing_price, status: listing_status } : null,
      resale: resale_open && t.status === 'valid'
        ? { face_price, max_price: maxResalePrice(face_price, resale_max_price_pct), max_price_pct: resale_max_price_pct }
        : null,
    };
  });
}

async function checkPin(userId, pin) {
  const [[u]] = await pool.query('SELECT ticket_pin_hash FROM users WHERE id = ?', [userId]);
  if (!u.ticket_pin_hash) throw new HttpError(400, 'Bạn chưa tạo mã PIN', { pin_not_set: true });
  if (typeof pin !== 'string' || !(await bcrypt.compare(pin, u.ticket_pin_hash))) throw new HttpError(403, 'Mã PIN không đúng');
}

// POST /api/tickets/unlock  { order_code, pin } -> order details + tickets (with QR codes) if the PIN is correct
router.post('/unlock', requireAuth, pinLimiter, handle(async (req, res) => {
  const { order_code: code, pin } = req.body ?? {};
  const [[o]] = await pool.query(
    `SELECT o.id, o.order_code, o.kind, o.status, o.total_amount, o.created_at, o.paid_at,
            o.holder_name, o.holder_email, o.holder_phone, o.holder_id_number,
            u.full_name AS buyer_name, u.email AS buyer_email, u.phone AS buyer_phone,
            (SELECT p.method FROM payments p WHERE p.order_id = o.id AND p.status = 'succeeded' ORDER BY p.id DESC LIMIT 1) AS payment_method,
            e.title AS event_title, e.slug AS event_slug, e.starts_at, e.ends_at, e.doors_open_at, e.status AS event_status,
            v.name AS venue_name, v.address_line AS venue_address, v.city AS venue_city
     FROM orders o JOIN users u ON u.id = o.user_id
     JOIN events e ON e.id = o.event_id JOIN venues v ON v.id = e.venue_id
     WHERE o.order_code = ? AND o.user_id = ?`, [typeof code === 'string' ? code : '', req.user.id]);
  if (!o) throw new HttpError(404, 'Không tìm thấy đơn hàng');
  if (o.status !== 'paid') throw new HttpError(400, 'Đơn hàng này chưa thanh toán thành công');
  await checkPin(req.user.id, pin);
  const [[{ now }]] = await pool.query('SELECT NOW() AS now');
  // Order summary table: grouped by ticket tier
  const [items] = await pool.query(
    `SELECT tier_name, unit_price, COUNT(*) AS quantity, SUM(unit_price) AS amount
     FROM order_items WHERE order_id = ? GROUP BY tier_name, unit_price ORDER BY MIN(id)`, [o.id]);
  const { id, holder_id_number, ...order } = o;
  res.json({
    now,
    order: { ...order, holder_id_masked: maskIdNumber(decryptId(holder_id_number)) },
    items,
    tickets: await ticketsOfOrder(req.user.id, id),
  });
}));

// POST /api/tickets/pin  { pin, password? }
// Create the PIN for the first time, or reset it (resetting needs the account password to prove ownership).
router.post('/pin', requireAuth, pinLimiter, handle(async (req, res) => {
  const { pin, password } = req.body ?? {};
  if (typeof pin !== 'string' || !PIN_RE.test(pin)) throw new HttpError(400, 'Mã PIN gồm đúng 6 chữ số');
  const [[u]] = await pool.query('SELECT ticket_pin_hash, password_hash FROM users WHERE id = ?', [req.user.id]);
  if (u.ticket_pin_hash) {
    const okPassword = typeof password === 'string' && (await bcrypt.compare(password, u.password_hash));
    if (!okPassword) throw new HttpError(403, 'Mật khẩu tài khoản không đúng');
  }
  await pool.query('UPDATE users SET ticket_pin_hash = ? WHERE id = ?', [await bcrypt.hash(pin, 10), req.user.id]);
  res.json({ ok: true });
}));

// POST /api/tickets/:id/reveal  { pin } -> return the ticket code (used to draw the QR code) if the PIN is correct
router.post('/:id/reveal', requireAuth, pinLimiter, handle(async (req, res) => {
  const id = Number(req.params.id);
  const [rows] = await pool.query('SELECT code, status FROM tickets WHERE id = ? AND user_id = ?', [Number.isInteger(id) ? id : -1, req.user.id]);
  if (!rows[0]) throw new HttpError(404, 'Không tìm thấy vé');
  if (rows[0].status === 'cancelled') throw new HttpError(400, 'Vé này đã bị hủy');
  if (rows[0].status === 'resold') throw new HttpError(400, 'Vé này đã được bán lại cho người khác');
  const [listed] = await pool.query(
    `SELECT 1 FROM resale_listings WHERE ticket_id = ? AND status IN ('active','held')`, [id]);
  if (listed.length) throw new HttpError(400, 'Vé đang được rao bán lại. Hãy ngừng rao bán để xem mã QR.');

  await checkPin(req.user.id, req.body?.pin);
  res.json({ code: rows[0].code });
}));

export default router;
