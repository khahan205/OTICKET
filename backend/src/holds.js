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

// Clean up expired holds and orders of one event
export async function releaseExpired(conn, eventId) {
  await conn.query(
    `UPDATE event_seats SET status = 'available', held_by_order_id = NULL, held_until = NULL
     WHERE event_id = ? AND status = 'held' AND held_until < NOW()`, [eventId]);
  await conn.query(
    `UPDATE resale_listings SET status = 'active', held_by_order_id = NULL, held_until = NULL
     WHERE event_id = ? AND status = 'held' AND held_until < NOW()`, [eventId]);
  await conn.query(
    `UPDATE orders SET status = 'expired' WHERE event_id = ? AND status = 'pending' AND expires_at < NOW()`, [eventId]);
}
