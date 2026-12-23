import crypto from 'node:crypto';
import { assignSeats } from './assign.js';
import { pool } from './db.js';
import { HttpError } from './http.js';
import { sendTicketEmailLater } from './mailer.js';

// Shared by every payment method (simulated, VNPay...): check the hold is still valid, mark as paid, issue tickets.

export const newTicketCode = () => crypto.randomBytes(16).toString('hex');

// Lock the order for payment (call inside a transaction)
export async function lockOrder(conn, orderId) {
  const [rows] = await conn.query(
    `SELECT id, order_code, user_id, kind, status, total_amount, event_id, expires_at > NOW() AS alive, holder_name, holder_id_number
     FROM orders WHERE id = ? FOR UPDATE`, [orderId]);
  return rows[0];
}

// Check that the seats are still held for this order. Returns true if still valid.
// strict = false: ignore the hold expiry (money already arrived from the gateway, the seats only need to not be sold to someone else).
export async function holdStillValid(conn, o, items, strict = true) {
  if (strict && !o.alive) return false;
  const timeCheck = strict ? ' AND held_until >= NOW()' : '';
  if (o.kind === 'resale') {
    const [[{ n }]] = await conn.query(
      `SELECT COUNT(*) AS n FROM resale_listings WHERE held_by_order_id = ? AND status = 'held'${timeCheck}`, [o.id]);
    return n === 1 && items.length === 1;
  }
  const [[{ n }]] = await conn.query(
    `SELECT COUNT(*) AS n FROM event_seats WHERE held_by_order_id = ? AND status = 'held'${timeCheck}`, [o.id]);
  return n === items.length;
}

// Mark the order as paid and issue tickets. paymentId: the pending payment (VNPay) to switch to succeeded.
export async function markPaid(conn, o, items, { method, providerRef, paymentId = null }) {
  if (paymentId) {
    await conn.query(`UPDATE payments SET status = 'succeeded', completed_at = NOW() WHERE id = ?`, [paymentId]);
  } else {
    await conn.query(
      `INSERT INTO payments (order_id, method, status, amount, provider_ref, completed_at)
       VALUES (?, ?, 'succeeded', ?, ?, NOW())`, [o.id, method, o.total_amount, providerRef]);
  }
  await conn.query(`UPDATE orders SET status = 'paid', paid_at = NOW() WHERE id = ?`, [o.id]);

  if (o.kind === 'resale') {
    // Resale: void the seller's old ticket (the old QR code stops working) and issue a NEW ticket in the buyer's name
    const item = items[0];
    const [[listing]] = await conn.query('SELECT id, ticket_id FROM resale_listings WHERE id = ? FOR UPDATE', [item.resale_listing_id]);
    const [old] = await conn.query(`UPDATE tickets SET status = 'resold' WHERE id = ? AND status = 'valid'`, [listing.ticket_id]);
    if (old.affectedRows !== 1) throw new HttpError(409, 'Vé này không còn hợp lệ để chuyển nhượng');
    await conn.query(`UPDATE resale_listings SET status = 'sold', sold_at = NOW(), held_until = NULL WHERE id = ?`, [listing.id]);
    await conn.query(
      `INSERT INTO tickets (order_id, order_item_id, user_id, event_id, seat_id, code, holder_name, holder_id_number)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      [o.id, item.id, o.user_id, o.event_id, item.seat_id, newTicketCode(), o.holder_name, o.holder_id_number]);
    return { kind: 'paid', resale: true, orderId: o.id, eventId: o.event_id };
  }

  // Random / payment-order sections: turn placeholder seats into real seats
  await assignSeats(conn, o.id, o.event_id);
  const [final] = await conn.query('SELECT id, seat_id FROM order_items WHERE order_id = ? ORDER BY id', [o.id]);
  await conn.query(`UPDATE event_seats SET status = 'sold', held_until = NULL WHERE held_by_order_id = ? AND status = 'held'`, [o.id]);
  // Issue tickets: each ticket gets an unguessable random code, used for the QR code
  await conn.query(
    `INSERT INTO tickets (order_id, order_item_id, user_id, event_id, seat_id, code, holder_name, holder_id_number) VALUES ?`,
    [final.map((i) => [o.id, i.id, o.user_id, o.event_id, i.seat_id, newTicketCode(), o.holder_name, o.holder_id_number])]);
  return { kind: 'paid', resale: false, orderId: o.id, eventId: o.event_id };
}

// After the payment transaction is done: update "sold out" and send the email
export async function afterPaid(result) {
  if (!result.resale) {
    await pool.query(
      `UPDATE events SET status = 'sold_out'
       WHERE id = ? AND status = 'on_sale'
         AND NOT EXISTS (SELECT 1 FROM event_seats WHERE event_id = ? AND status <> 'sold')`, [result.eventId, result.eventId]);
  }
  sendTicketEmailLater(result.orderId);
}
