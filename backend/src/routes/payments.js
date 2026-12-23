import crypto from 'node:crypto';
import { Router } from 'express';
import { requireAuth } from '../auth.js';
import { pool } from '../db.js';
import { HttpError, handle, withTx } from '../http.js';
import { afterPaid, holdStillValid, lockOrder, markPaid } from '../payment.js';

// VNPAY PAYMENT GATEWAY (API version 2.1.0).
// Register a free test (sandbox) account at https://sandbox.vnpayment.vn/devreg/ to get
// VNP_TMN_CODE and VNP_HASH_SECRET, then put them in backend/.env. Without these two values the VNPay button is hidden.
//
// Flow: browser -> POST /vnpay/create -> redirect to VNPay -> customer pays ->
//   (1) VNPay calls the IPN (server to server) GET /api/payments/vnpay/ipn  -> confirms the order
//   (2) VNPay sends the customer back to VNP_RETURN_URL (the site's /thanh-toan/vnpay page) -> the page calls GET /vnpay/return for the result
// On a local machine VNPay cannot call the IPN on localhost, so /vnpay/return also confirms the order (signature checked,
// safe to run several times). In production, register the IPN URL in the VNPay merchant portal.

const router = Router();

const APP_URL = (process.env.APP_URL || process.env.CLIENT_ORIGIN || 'http://localhost:5173').replace(/\/$/, '');
const VNP = {
  tmnCode: process.env.VNP_TMN_CODE || '',
  secret: process.env.VNP_HASH_SECRET || '',
  url: process.env.VNP_URL || 'https://sandbox.vnpayment.vn/paymentv2/vpcpay.html',
  returnUrl: process.env.VNP_RETURN_URL || `${APP_URL}/thanh-toan/vnpay`,
};
export const vnpayEnabled = () => Boolean(VNP.tmnCode && VNP.secret);
// PAYMENT_SIMULATION=off: hide the simulated payment buttons (should be off in production)
export const simulationDisabled = () => process.env.PAYMENT_SIMULATION === 'off';

// Encoding identical to VNPay's sample code: sorted keys, encodeURIComponent, spaces become "+"
const enc = (v) => encodeURIComponent(String(v)).replace(/%20/g, '+');
function signedQuery(params) {
  const data = Object.keys(params).filter((k) => params[k] !== '' && params[k] != null).sort()
    .map((k) => `${enc(k)}=${enc(params[k])}`).join('&');
  const hash = crypto.createHmac('sha512', VNP.secret).update(Buffer.from(data, 'utf8')).digest('hex');
  return { data, hash };
}
function verify(query) {
  const { vnp_SecureHash: given, vnp_SecureHashType: _t, ...rest } = query;
  const vnp = Object.fromEntries(Object.entries(rest).filter(([k]) => k.startsWith('vnp_')));
  if (typeof given !== 'string') return false;
  const { hash } = signedQuery(vnp);
  const a = Buffer.from(hash.toLowerCase());
  const b = Buffer.from(given.toLowerCase());
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

// Vietnam time as yyyyMMddHHmmss (VNPay requires GMT+7)
function vnTime(date) {
  const d = new Date(date.getTime() + 7 * 3600 * 1000);
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getUTCFullYear()}${p(d.getUTCMonth() + 1)}${p(d.getUTCDate())}${p(d.getUTCHours())}${p(d.getUTCMinutes())}${p(d.getUTCSeconds())}`;
}

// GET /api/payments/config -> tells the checkout page which buttons to show
router.get('/config', (_req, res) => res.json({ vnpay: vnpayEnabled(), simulation: !simulationDisabled() }));

// POST /api/payments/vnpay/create  { order_code } -> { url } to send the customer to VNPay's payment page
router.post('/vnpay/create', requireAuth, handle(async (req, res) => {
  if (!vnpayEnabled()) throw new HttpError(503, 'Chưa cấu hình cổng thanh toán VNPay');
  const code = typeof req.body?.order_code === 'string' ? req.body.order_code : '';
  const out = await withTx(async (conn) => {
    const [[ref]] = await conn.query(
      'SELECT id, GREATEST(TIMESTAMPDIFF(SECOND, NOW(), expires_at), 0) AS seconds_left FROM orders WHERE order_code = ? AND user_id = ?',
      [code, req.user.id]);
    const o = ref && await lockOrder(conn, ref.id);
    if (!o) throw new HttpError(404, 'Không tìm thấy đơn hàng');
    if (o.status !== 'pending') throw new HttpError(400, 'Đơn hàng này không còn thanh toán được');
    if (!o.holder_name) throw new HttpError(400, 'Bạn chưa điền thông tin người nhận vé', { holder_missing: true });
    const [items] = await conn.query('SELECT id, seat_id, resale_listing_id FROM order_items WHERE order_id = ?', [o.id]);
    if (!(await holdStillValid(conn, o, items))) throw new HttpError(410, 'Đã hết thời gian giữ chỗ. Vui lòng chọn lại.');

    // Every payment attempt gets a new transaction code (VNPay rejects duplicate codes within a day)
    const txnRef = `${o.order_code.replace(/[^A-Z0-9]/gi, '')}${Date.now().toString(36).toUpperCase()}`;
    await conn.query(
      `INSERT INTO payments (order_id, method, status, amount, provider_ref) VALUES (?, 'vnpay', 'pending', ?, ?)`,
      [o.id, o.total_amount, txnRef]);
    return { o, txnRef, secondsLeft: ref.seconds_left };
  });

  const now = new Date();
  const params = {
    vnp_Version: '2.1.0',
    vnp_Command: 'pay',
    vnp_TmnCode: VNP.tmnCode,
    vnp_Amount: out.o.total_amount * 100, // VNPay amounts are in 1/100 dong
    vnp_CurrCode: 'VND',
    vnp_TxnRef: out.txnRef,
    vnp_OrderInfo: `Thanh toan don ve ${out.o.order_code}`,
    vnp_OrderType: 'other',
    vnp_Locale: 'vn',
    vnp_ReturnUrl: VNP.returnUrl,
    vnp_IpAddr: (req.ip || '127.0.0.1').replace('::ffff:', '').replace('::1', '127.0.0.1'),
    vnp_CreateDate: vnTime(now),
    vnp_ExpireDate: vnTime(new Date(now.getTime() + out.secondsLeft * 1000)),
  };
  if (['VNBANK', 'INTCARD', 'VNPAYQR'].includes(req.body?.bank_code)) params.vnp_BankCode = req.body.bank_code;
  const { data, hash } = signedQuery(params);
  res.json({ url: `${VNP.url}?${data}&vnp_SecureHash=${hash}` });
}));

// Handle the result sent back by VNPay (shared by the IPN and the return page). Returns codes following VNPay's IPN convention.
async function processResult(q) {
  if (!verify(q)) return { RspCode: '97', Message: 'Invalid signature' };
  const txnRef = String(q.vnp_TxnRef || '');
  const ok = q.vnp_ResponseCode === '00' && q.vnp_TransactionStatus === '00';
  let paidResult = null;

  const out = await withTx(async (conn) => {
    const [[p]] = await conn.query(
      `SELECT p.id, p.status, p.amount, p.order_id, o.order_code FROM payments p JOIN orders o ON o.id = p.order_id
       WHERE p.provider_ref = ? AND p.method = 'vnpay' FOR UPDATE`, [txnRef]);
    if (!p) return { RspCode: '01', Message: 'Order not found' };
    const base = { order_code: p.order_code };
    if (Number(q.vnp_Amount) !== p.amount * 100) return { ...base, RspCode: '04', Message: 'Invalid amount' };
    if (p.status !== 'pending') {
      const [[o]] = await conn.query('SELECT status FROM orders WHERE id = ?', [p.order_id]);
      return { ...base, RspCode: '02', Message: 'Order already confirmed', paid: o.status === 'paid' };
    }
    const bankRef = [q.vnp_TransactionNo, q.vnp_BankCode].filter(Boolean).join(' · ');

    if (!ok) {
      await conn.query(`UPDATE payments SET status = 'failed', failure_reason = ?, completed_at = NOW() WHERE id = ?`,
        [`VNPay từ chối (mã ${q.vnp_ResponseCode})`, p.id]);
      return { ...base, RspCode: '00', Message: 'Confirm Success', paid: false, reason: q.vnp_ResponseCode };
    }

    const o = await lockOrder(conn, p.order_id);
    if (o.status === 'paid') {
      // Customer already paid through another attempt: record it for a manual refund
      await conn.query(`UPDATE payments SET status = 'succeeded', failure_reason = ?, completed_at = NOW() WHERE id = ?`,
        [`Đơn đã được thanh toán trước đó, cần hoàn tiền (GD ${bankRef})`, p.id]);
      return { ...base, RspCode: '00', Message: 'Confirm Success', paid: true };
    }
    const [items] = await conn.query('SELECT id, seat_id, resale_listing_id FROM order_items WHERE order_id = ? ORDER BY id', [o.id]);
    // Money has arrived: the seats only need to still be held for this order (hold expiry ignored)
    const stillOurs = ['pending', 'expired'].includes(o.status) && (await holdStillValid(conn, o, items, false));
    if (!stillOurs) {
      await conn.query(`UPDATE payments SET status = 'failed', failure_reason = ?, completed_at = NOW() WHERE id = ?`,
        [`Đã nhận tiền nhưng chỗ đã hết hạn, CẦN HOÀN TIỀN (GD ${bankRef})`, p.id]);
      return { ...base, RspCode: '00', Message: 'Confirm Success', paid: false, refund: true };
    }
    paidResult = await markPaid(conn, o, items, { paymentId: p.id });
    return { ...base, RspCode: '00', Message: 'Confirm Success', paid: true };
  });
  if (paidResult) await afterPaid(paidResult);
  return out;
}

// GET /api/payments/vnpay/ipn -> called by VNPay (no login cookie). Must return JSON { RspCode, Message }.
router.get('/vnpay/ipn', async (req, res) => {
  try {
    const r = await processResult(req.query);
    res.json({ RspCode: r.RspCode, Message: r.Message });
  } catch (err) {
    console.error('[vnpay ipn]', err);
    res.json({ RspCode: '99', Message: 'Unknown error' });
  }
});

// GET /api/payments/vnpay/return?vnp_... -> called by the /thanh-toan/vnpay page to get the result
router.get('/vnpay/return', handle(async (req, res) => {
  const r = await processResult(req.query);
  if (r.RspCode === '97') throw new HttpError(400, 'Chữ ký kết quả thanh toán không hợp lệ');
  if (r.RspCode === '01') throw new HttpError(404, 'Không tìm thấy giao dịch');
  if (r.RspCode === '04') throw new HttpError(400, 'Số tiền giao dịch không khớp');
  let message = r.paid ? 'Thanh toán thành công' : 'Thanh toán không thành công';
  if (r.reason === '24') message = 'Bạn đã hủy giao dịch trên VNPay';
  if (r.refund) message = 'VNPay đã nhận tiền nhưng chỗ của bạn đã hết hạn giữ. OTICKET sẽ hoàn tiền cho bạn.';
  res.json({ order_code: r.order_code, paid: Boolean(r.paid), message });
}));

export default router;
