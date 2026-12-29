import crypto from 'node:crypto';

// Holds shared by first-hand purchases (holding seats) and resale purchases (holding listings)
export const HOLD_MINUTES = 10;
const CODE_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; // skip easily confused characters: I, O, 0, 1

const newOrderCode = () =>
  `OT-${Array.from({ length: 8 }, () => CODE_CHARS[crypto.randomInt(CODE_CHARS.length)]).join('')}`;

// Hold expiry time, based on the MySQL clock
export async function holdExpiry(conn) {
  const [[{ exp }]] = await conn.query('SELECT NOW() + INTERVAL ? MINUTE AS exp', [HOLD_MINUTES]);
  return exp;
}

// Create a pending order with a random code (retry if the code collides)
export async function insertOrder(conn, { userId, eventId, kind, total, expiresAt }) {
  for (let attempt = 0; attempt < 5; attempt += 1) {
    const code = newOrderCode();
    try {
      const [r] = await conn.query(
        `INSERT INTO orders (order_code, user_id, event_id, kind, status, total_amount, expires_at)
         VALUES (?, ?, ?, ?, 'pending', ?, ?)`, [code, userId, eventId, kind, total, expiresAt]);
      return { orderId: r.insertId, code };
    } catch (err) {
      if (err.code !== 'ER_DUP_ENTRY') throw err;
    }
  }
  throw new Error('Không tạo được mã đơn hàng');
}

// Release everything an order is holding: seats (first-hand) and listings (resale)
export async function releaseOrder(conn, orderId) {
  await conn.query(
    `UPDATE event_seats SET status = 'available', held_by_order_id = NULL, held_until = NULL
     WHERE held_by_order_id = ? AND status = 'held'`, [orderId]);
  await conn.query(
    `UPDATE resale_listings SET status = 'active', held_by_order_id = NULL, held_until = NULL
     WHERE held_by_order_id = ? AND status = 'held'`, [orderId]);
}

// Clean up expired holds and orders of one event.
// Runs at the start of every seat hold, so it must not lock much: a plain UPDATE ... WHERE status = 'held'
// locks the whole "held" index range of the event (even when nothing has expired), and under a ticket rush
// those range locks deadlock with the transactions that are holding seats (found by the Java load test).
// So: find expired rows with a non-locking read first (usually none), then update only those rows by key,
// in key order, re-checking the condition in case another request released them in the meantime.
export async function releaseExpired(conn, eventId) {
  const [seats] = await conn.query(
    `SELECT seat_id FROM event_seats WHERE event_id = ? AND status = 'held' AND held_until < NOW() ORDER BY seat_id`, [eventId]);
  if (seats.length) {
    await conn.query(
      `UPDATE event_seats SET status = 'available', held_by_order_id = NULL, held_until = NULL
       WHERE event_id = ? AND seat_id IN (?) AND status = 'held' AND held_until < NOW()`, [eventId, seats.map((r) => r.seat_id)]);
  }
  const [listings] = await conn.query(
    `SELECT id FROM resale_listings WHERE event_id = ? AND status = 'held' AND held_until < NOW() ORDER BY id`, [eventId]);
  if (listings.length) {
    await conn.query(
      `UPDATE resale_listings SET status = 'active', held_by_order_id = NULL, held_until = NULL
       WHERE id IN (?) AND status = 'held' AND held_until < NOW()`, [listings.map((r) => r.id)]);
  }
  const [orders] = await conn.query(
    `SELECT id FROM orders WHERE event_id = ? AND status = 'pending' AND expires_at < NOW() ORDER BY id`, [eventId]);
  if (orders.length) {
    await conn.query(
      `UPDATE orders SET status = 'expired' WHERE id IN (?) AND status = 'pending' AND expires_at < NOW()`, [orders.map((r) => r.id)]);
  }
}
