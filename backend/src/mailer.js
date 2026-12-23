import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import nodemailer from 'nodemailer';
import { pool } from './db.js';

// SENDING EMAIL. With SMTP_HOST in .env, mail is really sent over SMTP (Gmail, Mailgun, SendGrid, Brevo...).
// Not configured: emails are saved as .eml files in backend/outbox/ to open in Outlook / a browser.

const OUTBOX = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'outbox');
const APP_URL = (process.env.APP_URL || process.env.CLIENT_ORIGIN || 'http://localhost:5173').replace(/\/$/, '');
const FROM = process.env.MAIL_FROM || 'OTICKET <no-reply@oticket.local>';

const smtp = process.env.SMTP_HOST
  ? nodemailer.createTransport({
      host: process.env.SMTP_HOST,
      port: Number(process.env.SMTP_PORT) || 587,
      secure: Number(process.env.SMTP_PORT) === 465,
      auth: process.env.SMTP_USER ? { user: process.env.SMTP_USER, pass: process.env.SMTP_PASS } : undefined,
    })
  : null;
const fileTransport = nodemailer.createTransport({ streamTransport: true, buffer: true, newline: 'windows' });

export const mailMode = smtp ? 'smtp' : 'outbox';

export async function sendMail({ to, subject, html, text }) {
  const msg = { from: FROM, to, subject, html, text };
  if (smtp) return smtp.sendMail(msg);
  const info = await fileTransport.sendMail(msg);
  await fs.mkdir(OUTBOX, { recursive: true });
  const file = path.join(OUTBOX, `${new Date().toISOString().replace(/[:.]/g, '-')}-${String(to).replace(/[^a-z0-9@._-]/gi, '_')}.eml`);
  await fs.writeFile(file, info.message);
  console.log(`[email] Chưa cấu hình SMTP, đã lưu email vào ${file}`);
  return info;
}

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const vnd = (n) => `${new Intl.NumberFormat('vi-VN').format(n)}đ`;
const when = (s) => {
  const d = new Date(String(s).replace(' ', 'T'));
  const p = (n) => String(n).padStart(2, '0');
  return `${p(d.getHours())}:${p(d.getMinutes())}, ${p(d.getDate())}/${p(d.getMonth() + 1)}/${d.getFullYear()}`;
};

// Purchase confirmation email. The QR code is NOT sent by email: it can only be viewed in "My tickets" after entering the PIN,
// so tickets cannot be forwarded / screenshotted from the inbox.
export async function sendTicketEmail(orderId) {
  const [[o]] = await pool.query(
    `SELECT o.order_code, o.kind, o.total_amount, o.holder_name, o.holder_email, u.email AS buyer_email, u.full_name AS buyer_name,
            e.title, e.starts_at, e.doors_open_at, v.name AS venue_name, v.address_line, v.city
     FROM orders o JOIN users u ON u.id = o.user_id JOIN events e ON e.id = o.event_id JOIN venues v ON v.id = e.venue_id
     WHERE o.id = ?`, [orderId]);
  if (!o) return;
  const [items] = await pool.query('SELECT tier_name, zone_name, seat_label, unit_price FROM order_items WHERE order_id = ? ORDER BY id', [orderId]);
  const to = [...new Set([o.buyer_email, o.holder_email].filter(Boolean))].join(', ');
  const rows = items.map((i) => `<tr>
      <td style="padding:8px 10px;border-bottom:1px solid #e5e7eb">${esc(i.tier_name)}</td>
      <td style="padding:8px 10px;border-bottom:1px solid #e5e7eb">${esc(i.zone_name)}</td>
      <td style="padding:8px 10px;border-bottom:1px solid #e5e7eb"><b>${esc(i.seat_label)}</b></td>
      <td style="padding:8px 10px;border-bottom:1px solid #e5e7eb;text-align:right">${vnd(i.unit_price)}</td></tr>`).join('');
  const address = [o.venue_name, o.address_line, o.city].filter(Boolean).map(esc).join(', ');

  const html = `<!doctype html><html lang="vi"><body style="margin:0;background:#f4f4f5;font-family:Arial,Helvetica,sans-serif;color:#18181b">
  <div style="max-width:600px;margin:0 auto;padding:24px">
    <div style="background:#00C853;border-radius:12px 12px 0 0;padding:20px 24px;color:#121212">
      <div style="font-size:26px;font-weight:800;letter-spacing:1px">OTICKET</div>
      <div style="font-size:15px;margin-top:4px">Đặt vé thành công${o.kind === 'resale' ? ' (vé mua lại)' : ''}</div>
    </div>
    <div style="background:#ffffff;border-radius:0 0 12px 12px;padding:24px">
      <p style="margin:0 0 12px">Xin chào <b>${esc(o.buyer_name)}</b>,</p>
      <p style="margin:0 0 16px">Cảm ơn bạn đã mua vé trên OTICKET. Thông tin đơn hàng của bạn:</p>
      <h2 style="margin:0 0 6px;font-size:20px">${esc(o.title)}</h2>
      <p style="margin:0 0 4px;color:#52525b">🕒 ${when(o.starts_at)}${o.doors_open_at ? ` · Mở cửa ${when(o.doors_open_at).slice(0, 5)}` : ''}</p>
      <p style="margin:0 0 16px;color:#52525b">📍 ${address}</p>
      <p style="margin:0 0 8px">Mã đơn: <b>${esc(o.order_code)}</b> · Chủ vé: <b>${esc(o.holder_name)}</b></p>
      <table style="width:100%;border-collapse:collapse;font-size:14px;margin:8px 0 12px">
        <thead><tr style="background:#f4f4f5;text-align:left">
          <th style="padding:8px 10px">Hạng vé</th><th style="padding:8px 10px">Khu</th><th style="padding:8px 10px">Ghế</th><th style="padding:8px 10px;text-align:right">Giá</th>
        </tr></thead>
        <tbody>${rows}</tbody>
        <tfoot><tr><td colspan="3" style="padding:10px;font-weight:700">Tổng tiền</td>
          <td style="padding:10px;text-align:right;font-weight:800;color:#007A33">${vnd(o.total_amount)}</td></tr></tfoot>
      </table>
      <p style="margin:16px 0">Mã QR vào cổng được bảo vệ bằng mã PIN. Hãy mở <b>Vé của tôi</b> và nhập mã PIN để xem vé khi đến sự kiện.</p>
      <p style="margin:0 0 20px"><a href="${APP_URL}/ve-cua-toi" style="display:inline-block;background:#00C853;color:#121212;font-weight:700;text-decoration:none;padding:12px 22px;border-radius:10px">Xem vé của tôi</a></p>
      <p style="margin:0;color:#71717a;font-size:13px">Vé chính chủ: khi vào cổng, ban tổ chức có thể đối chiếu tên chủ vé với CCCD. Không chia sẻ mã QR cho người khác.</p>
    </div>
  </div></body></html>`;
  const text = `OTICKET - Đặt vé thành công\n${o.title}\n${when(o.starts_at)} - ${[o.venue_name, o.address_line, o.city].filter(Boolean).join(', ')}\n`
    + `Mã đơn: ${o.order_code}\n${items.map((i) => `- ${i.tier_name} · ${i.zone_name} · ${i.seat_label}: ${vnd(i.unit_price)}`).join('\n')}\n`
    + `Tổng tiền: ${vnd(o.total_amount)}\nXem vé (cần mã PIN): ${APP_URL}/ve-cua-toi\n`;

  await sendMail({ to, subject: `[OTICKET] Vé của bạn: ${o.title} (${o.order_code})`, html, text });
}

// Sent in the background: an email failure must not break the payment
export function sendTicketEmailLater(orderId) {
  sendTicketEmail(orderId).catch((err) => console.error('[email] Gửi email vé thất bại:', err.message));
}
