import { Router } from 'express';
import { optionalAuth, requireAuth } from '../auth.js';
import { pool } from '../db.js';
import { PLACEHOLDER_LABEL, STANDING_LABEL, PLACEHOLDER_ORDER } from '../assign.js';
import { holdExpiry, insertOrder, releaseExpired } from '../holds.js';
import { presaleFor } from '../presale.js';
import { HttpError, handle, withTx } from '../http.js';
import { saleState } from './events.js';

const router = Router();

function parseJson(v) {
  if (v && typeof v === 'object') return v;
  try { return JSON.parse(v); } catch { return null; }
}

const EVENT_COLUMNS = `e.id, e.parent_id, e.title, e.slug, e.status, e.starts_at, e.sale_starts_at, e.sale_ends_at,
  e.max_tickets_per_order, e.accent_color, e.stage_layout, NOW() AS server_now, v.name AS venue_name, v.venue_type, v.stage_config`;

// Find a show by slug/id. For a multi-show root event: pick the nearest show on sale (otherwise the first show).
async function findEvent(conn, key) {
  const id = /^\d+$/.test(key) ? Number(key) : -1;
  const [rows] = await conn.query(
    `SELECT ${EVENT_COLUMNS} FROM events e JOIN venues v ON v.id = e.venue_id
     WHERE (e.slug = ? OR e.id = ?) AND e.status <> 'draft'`, [key, id]);
  const ev = rows[0];
  if (!ev) return undefined;
  const [shows] = await conn.query(
    `SELECT ${EVENT_COLUMNS} FROM events e JOIN venues v ON v.id = e.venue_id
     WHERE e.parent_id = ? AND e.status <> 'draft'
     ORDER BY (e.status = 'on_sale' AND e.starts_at > NOW()) DESC, e.starts_at LIMIT 1`, [ev.id]);
  return shows[0] || ev;
}

// GET /api/events/:key/seats -> seatmap by zone, with the status of every seat
router.get('/:key/seats', optionalAuth, handle(async (req, res) => {
  const ev = await findEvent(pool, req.params.key);
  if (!ev) throw new HttpError(404, 'Không tìm thấy sự kiện');
  await releaseExpired(pool, ev.id);

  const [zones] = await pool.query(
    `SELECT es.section_id, es.zone_code, es.zone_name, vs.kind, es.seat_assignment AS assignment, vs.layout, t.id AS tier_id, t.name AS tier_name, t.color, t.price
     FROM event_sections es
     JOIN venue_sections vs ON vs.id = es.section_id
     JOIN ticket_tiers t ON t.id = es.tier_id
     WHERE es.event_id = ? ORDER BY es.sort_order`, [ev.id]);
  const [seats] = await pool.query(
    `SELECT evs.seat_id, evs.seat_label, evs.status, evs.held_by_order_id, s.section_id, s.x, s.y, s.z
     FROM event_seats evs JOIN seats s ON s.id = evs.seat_id
     WHERE evs.event_id = ? ORDER BY s.section_id, s.y, s.x`, [ev.id]);

  let myOrder = null;
  if (req.user) {
    const [mine] = await pool.query(
      `SELECT id, order_code, TIMESTAMPDIFF(SECOND, NOW(), expires_at) AS seconds_left FROM orders
       WHERE user_id = ? AND event_id = ? AND kind = 'primary' AND status = 'pending' AND expires_at > NOW() LIMIT 1`, [req.user.id, ev.id]);
    myOrder = mine[0] || null;
  }

  // Each seat: [id, seat label, x, y, status, z]; status 0 = free, 1 = taken, 2 = held by you.
  // Coordinates in meters: origin at the middle of the stage front edge, x to the right, y away from the stage, z is height.
  const bySection = new Map(zones.map((z) => [z.section_id, []]));
  const mySeatIds = [];
  for (const s of seats) {
    const mineSeat = myOrder && s.held_by_order_id === myOrder.id;
    if (mineSeat) mySeatIds.push(s.seat_id);
    const st = mineSeat ? 2 : s.status === 'available' ? 0 : 1;
    bySection.get(s.section_id)?.push([s.seat_id, s.seat_label, s.x, s.y, st, s.z]);
  }

  // Stage: the event's own config (events.stage_layout), otherwise the venue's default
  const cfg = parseJson(ev.stage_layout) || parseJson(ev.stage_config) || {};
  const stage = { x: 0, width: 24, depth: 10, height: 1.5, ...(cfg.stage || {}) };
  // Card member whose presale has started: treat the event as on sale for this person
  let state = saleState(ev, ev.server_now);
  let presale = false;
  if (state === 'upcoming' && (await presaleFor(pool, req.user?.id, ev.id))?.open) { state = 'on_sale'; presale = true; }
  res.json({
    event: {
      id: ev.id, title: ev.title, slug: ev.slug, starts_at: ev.starts_at, accent_color: ev.accent_color,
      max_tickets_per_order: ev.max_tickets_per_order, sale_state: state, member_presale: presale,
    },
    venue: {
      name: ev.venue_name, type: ev.venue_type, stage,
      runways: cfg.runways || [], platforms: cfg.platforms || [], features: cfg.features || [],
      screen: cfg.screen || null, lighting: cfg.lighting || ev.venue_type, set: cfg.set || null,
      map: cfg.map || null,
    },
    // outline: zone polygon (meters), facing: direction seats face. Older zones without them get null (the UI computes them).
    zones: zones.map(({ section_id, layout, ...z }) => {
      const l = parseJson(layout) || {};
      return { ...z, outline: l.outline || null, facing: l.facing || null, seats: bySection.get(section_id) };
    }),
    my_order: myOrder && { order_code: myOrder.order_code, seconds_left: myOrder.seconds_left, seat_ids: mySeatIds },
  });
}));

// POST /api/events/:key/hold  { seat_ids: [..], standing: [{ zone_code, quantity }] }
// seat_ids: seats picked by the customer; standing: zones chosen by quantity (standing zones, random / payment-order seated zones)
// Hold seats for 10 minutes and create a pending order
router.post('/:key/hold', requireAuth, handle(async (req, res) => {
  const body = req.body ?? {};
  const seatIds = Array.isArray(body.seat_ids) ? body.seat_ids.map(Number) : [];
  const standingReq = Array.isArray(body.standing) ? body.standing : [];
  if (!seatIds.every((n) => Number.isInteger(n) && n > 0) || new Set(seatIds).size !== seatIds.length) {
    throw new HttpError(400, 'Danh sách ghế không hợp lệ');
  }
  const standing = new Map();
  for (const item of standingReq) {
    const q = Number(item?.quantity);
    if (typeof item?.zone_code !== 'string' || !Number.isInteger(q) || q < 1) throw new HttpError(400, 'Số lượng vé đứng không hợp lệ');
    standing.set(item.zone_code, (standing.get(item.zone_code) || 0) + q);
  }

  const order = await withTx(async (conn) => {
    const ev = await findEvent(conn, req.params.key);
    if (!ev) throw new HttpError(404, 'Không tìm thấy sự kiện');
    const state = saleState(ev, ev.server_now);
    const presaleOpen = state === 'upcoming' && (await presaleFor(conn, req.user.id, ev.id))?.open;
    if (state !== 'on_sale' && !presaleOpen) throw new HttpError(400, 'Sự kiện này hiện không mở bán vé');

    const total = seatIds.length + [...standing.values()].reduce((a, b) => a + b, 0);
    if (total < 1) throw new HttpError(400, 'Bạn chưa chọn ghế nào');
    if (total > ev.max_tickets_per_order) {
      throw new HttpError(400, `Mỗi đơn hàng được mua tối đa ${ev.max_tickets_per_order} vé`);
    }

    await releaseExpired(conn, ev.id);

    // 1) Cancel this person's previous seat hold for this event (to start over).
    //    First-hand orders only; resale orders are not affected.
    //    Locking the buyer's own user row keeps two clicks of the same person in order. A locking read on orders
    //    instead would take gap locks when the buyer has no order yet, and in a ticket rush every new buyer then
    //    shares the same gap and deadlocks on the INSERT below (found by the Java load test).
    await conn.query('SELECT id FROM users WHERE id = ? FOR UPDATE', [req.user.id]);
    const [old] = await conn.query(
      `SELECT id FROM orders WHERE user_id = ? AND event_id = ? AND kind = 'primary' AND status = 'pending'`,
      [req.user.id, ev.id]);
    if (old.length) {
      const oldIds = old.map((o) => o.id);
      await conn.query(
        `UPDATE event_seats SET status = 'available', held_by_order_id = NULL, held_until = NULL
         WHERE event_id = ? AND held_by_order_id IN (?)`, [ev.id, oldIds]);
      await conn.query(`UPDATE orders SET status = 'cancelled' WHERE id IN (?)`, [oldIds]);
    }

    // 2) Seats picked by the customer: must belong to a seated zone of this event that allows picking seats
    if (seatIds.length) {
      const [ok] = await conn.query(
        `SELECT evs.seat_id FROM event_seats evs JOIN seats s ON s.id = evs.seat_id
         JOIN venue_sections vs ON vs.id = s.section_id
         JOIN event_sections es ON es.event_id = evs.event_id AND es.section_id = s.section_id
         WHERE evs.event_id = ? AND vs.kind = 'seated' AND es.seat_assignment = 'pick' AND evs.seat_id IN (?)`, [ev.id, seatIds]);
      if (ok.length !== seatIds.length) throw new HttpError(400, 'Có ghế không hợp lệ hoặc không thuộc sự kiện này');
    }

    // 3) Zones chosen by quantity:
    //    - standing zones: the system picks free spots, preferring close to the stage and to the middle
    //    - random / payment-order seated zones: temporarily hold seats at the end of the zone, assign real seats on payment (see assign.js)
    //    SKIP LOCKED: two people holding at the same time get different spots instead of fighting over the same one.
    const allSeatIds = [...seatIds];
    const placeholders = new Set();
    const standingIds = new Set(); // standing spots: tickets show the zone only, no spot number
    for (const [zoneCode, qty] of standing) {
      const [[zone]] = await conn.query(
        `SELECT es.section_id, es.seat_assignment, vs.kind FROM event_sections es JOIN venue_sections vs ON vs.id = es.section_id
         WHERE es.event_id = ? AND es.zone_code = ?`, [ev.id, zoneCode]);
      if (!zone) throw new HttpError(400, `Không có khu ${zoneCode} trong sự kiện này`);
      const byQuantity = zone.kind === 'standing' || zone.seat_assignment !== 'pick';
      if (!byQuantity) throw new HttpError(400, `Khu ${zoneCode} cần chọn ghế cụ thể trên sơ đồ`);
      const order = zone.kind === 'standing' ? 's.y, ABS(s.x), s.x' : PLACEHOLDER_ORDER;
      const [free] = await conn.query(
        `SELECT evs.seat_id FROM event_seats evs JOIN seats s ON s.id = evs.seat_id
         WHERE evs.event_id = ? AND s.section_id = ? AND evs.status = 'available'
         ORDER BY ${order} LIMIT ? FOR UPDATE SKIP LOCKED`, [ev.id, zone.section_id, qty]);
      if (free.length < qty) throw new HttpError(409, `Khu ${zoneCode} không còn đủ ${qty} chỗ`);
      allSeatIds.push(...free.map((r) => r.seat_id));
      if (zone.kind === 'seated') for (const r of free) placeholders.add(r.seat_id);
      else for (const r of free) standingIds.add(r.seat_id);
    }

    // 4) Get prices and names (tier, zone, seat) to store in the order
    const [details] = await conn.query(
      `SELECT evs.seat_id, evs.seat_label, evs.tier_id, t.name AS tier_name, t.price, es.zone_name
       FROM event_seats evs JOIN seats s ON s.id = evs.seat_id
       JOIN event_sections es ON es.event_id = evs.event_id AND es.section_id = s.section_id
       JOIN ticket_tiers t ON t.id = evs.tier_id
       WHERE evs.event_id = ? AND evs.seat_id IN (?)`, [ev.id, allSeatIds]);
    const totalAmount = details.reduce((sum, d) => sum + d.price, 0);

    // 5) Create the pending order
    const exp = await holdExpiry(conn);
    const { orderId, code } = await insertOrder(conn, {
      userId: req.user.id, eventId: ev.id, kind: 'primary', total: totalAmount, expiresAt: exp,
    });

    // 6) Hold the seats: only succeeds for free seats. If any seat is missing, roll back the whole transaction.
    const [claim] = await conn.query(
      `UPDATE event_seats SET status = 'held', held_by_order_id = ?, held_until = ?
       WHERE event_id = ? AND seat_id IN (?) AND status = 'available'`, [orderId, exp, ev.id, allSeatIds]);
    if (claim.affectedRows !== allSeatIds.length) {
      const [taken] = await conn.query(
        `SELECT seat_id FROM event_seats WHERE event_id = ? AND seat_id IN (?)
         AND (held_by_order_id IS NULL OR held_by_order_id <> ?)`, [ev.id, allSeatIds, orderId]);
      throw new HttpError(409, 'Một số ghế vừa có người khác chọn. Vui lòng chọn lại.',
        { conflict_seat_ids: taken.map((t) => t.seat_id) });
    }

    await conn.query(
      `INSERT INTO order_items (order_id, seat_id, tier_id, unit_price, tier_name, zone_name, seat_label) VALUES ?`,
      [details.map((d) => [orderId, d.seat_id, d.tier_id, d.price, d.tier_name, d.zone_name,
        placeholders.has(d.seat_id) ? `${d.zone_name} · ${PLACEHOLDER_LABEL}`
          : standingIds.has(d.seat_id) ? `${d.zone_name} · ${STANDING_LABEL}` : d.seat_label])]);
    return { order_code: code };
  });

  res.status(201).json(order);
}));

export default router;
