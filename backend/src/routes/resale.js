import { Router } from 'express';
import { optionalAuth, requireAuth } from '../auth.js';
import { pool } from '../db.js';
import { holdExpiry, insertOrder, releaseExpired, releaseOrder } from '../holds.js';
import { HttpError, handle, withTx } from '../http.js';

// TICKET RESALE. Only events with events.allow_resale = 1 can be resold.
// - Max resale price = the tier's original price x resale_max_price_pct / 100 (stops scalpers from inflating prices).
// - While listed, the seller CANNOT see the QR code (no selling and using at the same time).
// - Once sold: the old ticket becomes 'resold' (old QR code is void), the buyer gets a new ticket with a new code in the buyer's name.
const router = Router();
const MIN_PRICE = 10000;
const PRICE_STEP = 1000;

// Event still open for resale: enabled, on sale or sold out, and not happened yet
const RESALE_OPEN = `e.allow_resale = 1 AND e.status IN ('on_sale','sold_out') AND e.starts_at > NOW()`;

export const maxResalePrice = (facePrice, pct) => Math.floor((facePrice * pct) / 100 / PRICE_STEP) * PRICE_STEP;

// GET /api/events/:key/resale -> tickets listed for resale for the event (across all shows of the root event)
router.get('/events/:key/resale', optionalAuth, handle(async (req, res) => {
  const key = req.params.key;
  const id = /^\d+$/.test(key) ? Number(key) : -1;
  const [[root]] = await pool.query(
    `SELECT COALESCE(e.parent_id, e.id) AS id FROM events e WHERE (e.slug = ? OR e.id = ?) AND e.status <> 'draft'`, [key, id]);
  if (!root) throw new HttpError(404, 'Không tìm thấy sự kiện');
  // The shows (or the event itself if single-show), only those still open for resale
  const [shows] = await pool.query(
    `SELECT e.id, e.resale_max_price_pct FROM events e
     WHERE (e.parent_id = ? OR (e.id = ? AND NOT EXISTS (SELECT 1 FROM events k WHERE k.parent_id = e.id)))
       AND ${RESALE_OPEN}`, [root.id, root.id]);
  if (!shows.length) return res.json({ open: false, listings: [] });

  for (const s of shows) await releaseExpired(pool, s.id);
  const [rows] = await pool.query(
    `SELECT rl.id, rl.price, rl.seller_id, oi.seat_id, oi.seat_label, oi.zone_name, oi.tier_name,
            tt.price AS face_price, tt.color, e.title AS show_title, e.starts_at AS show_starts_at
     FROM resale_listings rl
     JOIN events e ON e.id = rl.event_id
     JOIN tickets t ON t.id = rl.ticket_id
     JOIN order_items oi ON oi.id = t.order_item_id
     JOIN ticket_tiers tt ON tt.id = oi.tier_id
     WHERE rl.event_id IN (?) AND rl.status = 'active'
     ORDER BY e.starts_at, rl.price, rl.id`, [shows.map((s) => s.id)]);
  res.json({
    open: true,
    max_price_pct: Math.max(...shows.map((s) => s.resale_max_price_pct)),
    listings: rows.map(({ seller_id, ...r }) => ({ ...r, mine: req.user?.id === seller_id })),
  });
}));

// POST /api/tickets/:id/resell  { price } -> list one of your tickets for resale
router.post('/tickets/:id/resell', requireAuth, handle(async (req, res) => {
  const ticketId = Number(req.params.id);
  const price = Number(req.body?.price);
  if (!Number.isInteger(ticketId)) throw new HttpError(404, 'Không tìm thấy vé');

  await withTx(async (conn) => {
    const [[t]] = await conn.query(
      `SELECT t.id, t.status, t.event_id, e.resale_max_price_pct, ${RESALE_OPEN} AS open, tt.price AS face_price
       FROM tickets t
       JOIN events e ON e.id = t.event_id
       JOIN order_items oi ON oi.id = t.order_item_id
       JOIN ticket_tiers tt ON tt.id = oi.tier_id
       WHERE t.id = ? AND t.user_id = ? FOR UPDATE OF t`, [ticketId, req.user.id]);
    if (!t) throw new HttpError(404, 'Không tìm thấy vé');
    if (t.status !== 'valid') throw new HttpError(400, 'Chỉ bán lại được vé còn hợp lệ');
    if (!t.open) throw new HttpError(400, 'Sự kiện này không cho phép bán lại vé');

    const [existing] = await conn.query(
      `SELECT id FROM resale_listings WHERE ticket_id = ? AND status IN ('active','held') FOR UPDATE`, [t.id]);
    if (existing.length) throw new HttpError(400, 'Vé này đang được rao bán');

    const max = maxResalePrice(t.face_price, t.resale_max_price_pct);
    if (!Number.isInteger(price) || price < MIN_PRICE || price % PRICE_STEP !== 0) {
      throw new HttpError(400, `Giá bán cần là số tròn nghìn, tối thiểu ${MIN_PRICE.toLocaleString('vi-VN')}đ`);
    }
    if (price > max) throw new HttpError(400, `Giá bán lại tối đa của vé này là ${max.toLocaleString('vi-VN')}đ`);

    await conn.query(
      'INSERT INTO resale_listings (ticket_id, seller_id, event_id, price) VALUES (?, ?, ?, ?)',
      [t.id, req.user.id, t.event_id, price]);
  });
  res.status(201).json({ ok: true });
}));

// POST /api/tickets/:id/resell/cancel -> stop listing
router.post('/tickets/:id/resell/cancel', requireAuth, handle(async (req, res) => {
  const ticketId = Number(req.params.id);
  if (!Number.isInteger(ticketId)) throw new HttpError(404, 'Không tìm thấy vé');

  await withTx(async (conn) => {
    const [[l]] = await conn.query(
      `SELECT id, event_id FROM resale_listings
       WHERE ticket_id = ? AND seller_id = ? AND status IN ('active','held')`, [ticketId, req.user.id]);
    if (!l) throw new HttpError(404, 'Vé này không được rao bán');
    await releaseExpired(conn, l.event_id); // a buyer's hold that has expired counts as not held
    const [[cur]] = await conn.query('SELECT status FROM resale_listings WHERE id = ? FOR UPDATE', [l.id]);
    if (cur.status === 'held') throw new HttpError(409, 'Đang có người mua giữ vé này để thanh toán. Hãy thử lại sau ít phút.');
    if (cur.status !== 'active') throw new HttpError(400, 'Vé này không còn được rao bán');
    await conn.query(`UPDATE resale_listings SET status = 'cancelled' WHERE id = ?`, [l.id]);
  });
  res.json({ ok: true });
}));

// POST /api/resale/:id/buy -> hold the resale ticket for 10 minutes and create a pending order
router.post('/resale/:id/buy', requireAuth, handle(async (req, res) => {
  const listingId = Number(req.params.id);
  if (!Number.isInteger(listingId)) throw new HttpError(404, 'Không tìm thấy vé bán lại');

  const order = await withTx(async (conn) => {
    const [[found]] = await conn.query('SELECT event_id FROM resale_listings WHERE id = ?', [listingId]);
    if (!found) throw new HttpError(404, 'Không tìm thấy vé bán lại');
    await releaseExpired(conn, found.event_id);

    const [[l]] = await conn.query(
      `SELECT rl.id, rl.status, rl.price, rl.seller_id, rl.event_id, rl.ticket_id, ${RESALE_OPEN} AS open
       FROM resale_listings rl JOIN events e ON e.id = rl.event_id
       WHERE rl.id = ? FOR UPDATE OF rl`, [listingId]);
    if (l.status !== 'active') throw new HttpError(409, 'Vé này vừa có người khác mua hoặc đã ngừng bán');
    if (!l.open) throw new HttpError(400, 'Sự kiện này hiện không cho phép mua vé bán lại');
    if (l.seller_id === req.user.id) throw new HttpError(400, 'Đây là vé bạn đang rao bán');

    // Each person can hold only one resale ticket per event at a time (prevents bulk holding)
    // Lock the buyer's own row rather than a range of orders (see the seat hold in seats.js: gap locks deadlock)
    await conn.query('SELECT id FROM users WHERE id = ? FOR UPDATE', [req.user.id]);
    const [old] = await conn.query(
      `SELECT id FROM orders WHERE user_id = ? AND event_id = ? AND kind = 'resale' AND status = 'pending'`,
      [req.user.id, l.event_id]);
    for (const o of old) {
      await conn.query(`UPDATE orders SET status = 'cancelled' WHERE id = ?`, [o.id]);
      await releaseOrder(conn, o.id);
    }

    const exp = await holdExpiry(conn);
    const { orderId, code } = await insertOrder(conn, {
      userId: req.user.id, eventId: l.event_id, kind: 'resale', total: l.price, expiresAt: exp,
    });
    // Copy the seat info from the original ticket; the price is the resale price
    await conn.query(
      `INSERT INTO order_items (order_id, seat_id, tier_id, unit_price, tier_name, zone_name, seat_label, resale_listing_id)
       SELECT ?, oi.seat_id, oi.tier_id, ?, oi.tier_name, oi.zone_name, oi.seat_label, ?
       FROM tickets t JOIN order_items oi ON oi.id = t.order_item_id WHERE t.id = ?`,
      [orderId, l.price, l.id, l.ticket_id]);
    await conn.query(
      `UPDATE resale_listings SET status = 'held', held_by_order_id = ?, held_until = ? WHERE id = ?`, [orderId, exp, l.id]);
    return { order_code: code };
  });
  res.status(201).json(order);
}));

export default router;
