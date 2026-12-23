import crypto from 'node:crypto';
import { Router } from 'express';
import { requireAuth } from '../auth.js';
import { pool } from '../db.js';
import { releaseOrder } from '../holds.js';
import { afterPaid, holdStillValid, lockOrder, markPaid } from '../payment.js';
import { simulationDisabled } from './payments.js';
import { decryptId, encryptId } from '../idcrypt.js';
import { HttpError, handle, withTx } from '../http.js';
import { EMAIL_RE, ID_NUMBER_RE, isValidBirthDate, normalizePhone, str } from '../validate.js';

const router = Router();

async function loadOrder(conn, code, userId, lock = false) {
  const [rows] = await conn.query(
    `SELECT o.id, o.order_code, o.kind, o.status, o.total_amount, o.expires_at, o.created_at, o.paid_at,
            o.holder_name, o.holder_dob, o.holder_id_number, o.holder_email, o.holder_phone,
            GREATEST(TIMESTAMPDIFF(SECOND, NOW(), o.expires_at), 0) AS seconds_left,
            e.id AS event_id, e.title AS event_title, e.slug AS event_slug, e.starts_at, v.name AS venue_name
     FROM orders o JOIN events e ON e.id = o.event_id JOIN venues v ON v.id = e.venue_id
     WHERE o.order_code = ? AND o.user_id = ?${lock ? ' FOR UPDATE OF o' : ''}`, [code, userId]);
  return rows[0];
}

const holderOf = (o) => (o.holder_name
  ? { full_name: o.holder_name, dob: o.holder_dob, id_number: decryptId(o.holder_id_number), email: o.holder_email, phone: o.holder_phone }
  : null);

// GET /api/orders/:code -> one of your own orders
router.get('/:code', requireAuth, handle(async (req, res) => {
  const order = await withTx(async (conn) => {
    let o = await loadOrder(conn, req.params.code, req.user.id, true);
    if (!o) throw new HttpError(404, 'Không tìm thấy đơn hàng');
    // Pending order past its hold time: mark it expired and release the seats
    if (o.status === 'pending' && o.seconds_left <= 0) {
      await conn.query(`UPDATE orders SET status = 'expired' WHERE id = ?`, [o.id]);
      await releaseOrder(conn, o.id);
      o = { ...o, status: 'expired' };
    }
    const [items] = await conn.query(
      `SELECT seat_id, tier_name, zone_name, seat_label, unit_price FROM order_items WHERE order_id = ? ORDER BY id`, [o.id]);

    // Ticket holder info not filled in yet: suggest it from the latest order, or from the account
    let holderSuggest = null;
    if (!o.holder_name && o.status === 'pending') {
      const [[last]] = await conn.query(
        `SELECT holder_name, holder_dob, holder_id_number, holder_email, holder_phone FROM orders
         WHERE user_id = ? AND holder_name IS NOT NULL ORDER BY id DESC LIMIT 1`, [req.user.id]);
      holderSuggest = last
        ? holderOf(last)
        : { full_name: req.user.full_name, dob: '', id_number: '', email: req.user.email, phone: req.user.phone || '' };
    }

    const { id, holder_name, holder_dob, holder_id_number, holder_email, holder_phone, ...rest } = o;
    return { ...rest, holder: holderOf(o), holder_suggest: holderSuggest, items };
  });
  res.json(order);
}));

// POST /api/orders/:code/holder  { full_name, dob, id_number, email, phone }
// Ticket holder info (named tickets). The name is printed on the ticket; it can be checked against the ID at the gate.
router.post('/:code/holder', requireAuth, handle(async (req, res) => {
  const body = req.body ?? {};
  const fullName = str(body.full_name).replace(/\s+/g, ' ');
  const dob = str(body.dob);
  const idNumber = str(body.id_number).replace(/\s/g, '');
  const email = str(body.email).toLowerCase();
  const phone = normalizePhone(body.phone);

  if (fullName.length < 2 || fullName.length > 100) throw new HttpError(400, 'Họ tên cần từ 2 đến 100 ký tự');
  if (!isValidBirthDate(dob)) throw new HttpError(400, 'Ngày sinh không hợp lệ');
  if (!ID_NUMBER_RE.test(idNumber)) throw new HttpError(400, 'Số CCCD gồm đúng 12 chữ số');
  if (!EMAIL_RE.test(email) || email.length > 255) throw new HttpError(400, 'Email không hợp lệ');
  if (!phone) throw new HttpError(400, 'Số điện thoại không hợp lệ');

  await withTx(async (conn) => {
    const o = await loadOrder(conn, req.params.code, req.user.id, true);
    if (!o) throw new HttpError(404, 'Không tìm thấy đơn hàng');
    if (o.status !== 'pending' || o.seconds_left <= 0) throw new HttpError(400, 'Đơn hàng này không còn chỉnh sửa được');
    await conn.query(
      `UPDATE orders SET holder_name = ?, holder_dob = ?, holder_id_number = ?, holder_email = ?, holder_phone = ?
       WHERE id = ?`, [fullName, dob, encryptId(idNumber), email, phone, o.id]);
  });
  res.json({ ok: true });
}));

const METHODS = ['card', 'ewallet', 'bank_transfer'];

// POST /api/orders/:code/pay  { method, outcome }
// SIMULATED PAYMENT: no real money and no card numbers. "outcome" = 'success' | 'fail' to try both cases.
// Real payments go through VNPay (routes/payments.js); both share markPaid() in payment.js.
router.post('/:code/pay', requireAuth, handle(async (req, res) => {
  const method = req.body?.method;
  const outcome = req.body?.outcome === 'fail' ? 'fail' : 'success';
  if (!METHODS.includes(method)) throw new HttpError(400, 'Phương thức thanh toán không hợp lệ');
  if (simulationDisabled()) throw new HttpError(403, 'Thanh toán giả lập đã tắt. Vui lòng thanh toán qua VNPay.');

  const result = await withTx(async (conn) => {
    const [[ref]] = await conn.query('SELECT id FROM orders WHERE order_code = ? AND user_id = ?', [req.params.code, req.user.id]);
    const o = ref && await lockOrder(conn, ref.id);
    if (!o) throw new HttpError(404, 'Không tìm thấy đơn hàng');
    if (o.status === 'paid') throw new HttpError(400, 'Đơn hàng này đã được thanh toán');
    if (o.status !== 'pending') throw new HttpError(400, 'Đơn hàng này không còn thanh toán được');
    if (!o.holder_name) throw new HttpError(400, 'Bạn chưa điền thông tin người nhận vé', { holder_missing: true });

    const [items] = await conn.query(
      'SELECT id, seat_id, resale_listing_id FROM order_items WHERE order_id = ? ORDER BY id', [o.id]);
    if (!(await holdStillValid(conn, o, items))) {
      await conn.query(`UPDATE orders SET status = 'expired' WHERE id = ?`, [o.id]);
      await releaseOrder(conn, o.id);
      return { kind: 'expired' };
    }

    const providerRef = `SIM-${crypto.randomBytes(5).toString('hex').toUpperCase()}`;
    if (outcome === 'fail') {
      await conn.query(
        `INSERT INTO payments (order_id, method, status, amount, provider_ref, failure_reason, completed_at)
         VALUES (?, ?, 'failed', ?, ?, ?, NOW())`,
        [o.id, method, o.total_amount, providerRef, 'Giao dịch bị từ chối (mô phỏng)']);
      return { kind: 'failed' };
    }
    return markPaid(conn, o, items, { method, providerRef });
  });

  if (result.kind === 'expired') throw new HttpError(410, 'Đã hết thời gian giữ chỗ. Vui lòng chọn lại.');
  if (result.kind === 'failed') throw new HttpError(402, 'Thanh toán thất bại (mô phỏng). Bạn có thể thử lại.');
  await afterPaid(result);
  res.json({ ok: true, status: 'paid' });
}));

// POST /api/orders/:code/cancel -> cancel the hold, return seats / listings to available
router.post('/:code/cancel', requireAuth, handle(async (req, res) => {
  await withTx(async (conn) => {
    const o = await loadOrder(conn, req.params.code, req.user.id, true);
    if (!o) throw new HttpError(404, 'Không tìm thấy đơn hàng');
    if (o.status !== 'pending') throw new HttpError(400, 'Chỉ hủy được đơn đang chờ thanh toán');
    await conn.query(`UPDATE orders SET status = 'cancelled' WHERE id = ?`, [o.id]);
    await releaseOrder(conn, o.id);
  });
  res.json({ ok: true });
}));

export default router;
