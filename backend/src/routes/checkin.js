import { Router } from 'express';
import { requireAuth, requireRole } from '../auth.js';
import { pool } from '../db.js';
import { HttpError, handle } from '../http.js';
import { decryptId } from '../idcrypt.js';
import { maskIdNumber } from '../validate.js';

// GATE CHECK-IN: staff (role 'staff') or admins scan the QR code on a customer's ticket.
// Step 1 /scan: check whether the ticket is valid (nothing is marked). Step 2 /confirm: mark it as checked in.
const router = Router();
router.use(requireAuth, requireRole('staff', 'admin'));

const CODE_RE = /^[0-9a-f]{32}$/;
const cleanCode = (v) => (typeof v === 'string' ? v.trim().toLowerCase() : '');

// GET /api/checkin/events -> shows that can be checked in (from yesterday to 60 days ahead), with checked-in counts
router.get('/events', handle(async (_req, res) => {
  const [rows] = await pool.query(
    `SELECT e.id, e.title, e.starts_at, e.doors_open_at, e.status, v.name AS venue_name, p.title AS parent_title,
            (SELECT COUNT(*) FROM tickets t WHERE t.event_id = e.id AND t.status IN ('valid','used')) AS total,
            (SELECT COUNT(*) FROM tickets t WHERE t.event_id = e.id AND t.status = 'used') AS checked_in
     FROM events e JOIN venues v ON v.id = e.venue_id LEFT JOIN events p ON p.id = e.parent_id
     WHERE e.status IN ('on_sale','sold_out','ended')
       AND NOT EXISTS (SELECT 1 FROM events c WHERE c.parent_id = e.id)
       AND e.starts_at BETWEEN NOW() - INTERVAL 1 DAY AND NOW() + INTERVAL 60 DAY
     ORDER BY e.starts_at`);
  res.json(rows);
}));

async function findTicket(code) {
  const [[t]] = await pool.query(
    `SELECT t.id, t.event_id, t.status, t.checked_in_at, t.holder_name, t.holder_id_number,
            oi.seat_label, oi.zone_name, oi.tier_name, e.title AS event_title, e.starts_at,
            cu.full_name AS checked_in_by_name,
            EXISTS (SELECT 1 FROM resale_listings rl WHERE rl.ticket_id = t.id AND rl.status IN ('active','held')) AS listed
     FROM tickets t JOIN order_items oi ON oi.id = t.order_item_id JOIN events e ON e.id = t.event_id
     LEFT JOIN users cu ON cu.id = t.checked_in_by
     WHERE t.code = ?`, [code]);
  return t;
}

// Verdict for staff: ok | used | wrong_event | resold | cancelled | listed | not_found
function verdictOf(t, eventId) {
  if (!t) return 'not_found';
  if (t.event_id !== eventId) return 'wrong_event';
  if (t.status === 'used') return 'used';
  if (t.status === 'resold') return 'resold';
  if (t.status === 'cancelled') return 'cancelled';
  if (t.listed) return 'listed';
  return 'ok';
}

const ticketOut = (t) => t && {
  id: t.id,
  holder_name: t.holder_name,
  holder_id_masked: maskIdNumber(decryptId(t.holder_id_number)),
  seat_label: t.seat_label, zone_name: t.zone_name, tier_name: t.tier_name,
  event_title: t.event_title, starts_at: t.starts_at,
  checked_in_at: t.checked_in_at, checked_in_by_name: t.checked_in_by_name,
};

function readInput(body) {
  const eventId = Number(body?.event_id);
  const code = cleanCode(body?.code);
  if (!Number.isInteger(eventId) || eventId <= 0) throw new HttpError(400, 'Hãy chọn suất diễn đang soát vé');
  return { eventId, code };
}

// POST /api/checkin/scan  { event_id, code } -> { verdict, ticket }
router.post('/scan', handle(async (req, res) => {
  const { eventId, code } = readInput(req.body);
  if (!CODE_RE.test(code)) return res.json({ verdict: 'not_found', ticket: null });
  const t = await findTicket(code);
  res.json({ verdict: verdictOf(t, eventId), ticket: ticketOut(t) });
}));

// POST /api/checkin/confirm  { event_id, code } -> mark the ticket as checked in (only once)
router.post('/confirm', handle(async (req, res) => {
  const { eventId, code } = readInput(req.body);
  if (!CODE_RE.test(code)) throw new HttpError(404, 'Không tìm thấy vé');
  const [r] = await pool.query(
    `UPDATE tickets t SET t.status = 'used', t.checked_in_at = NOW(), t.checked_in_by = ?
     WHERE t.code = ? AND t.event_id = ? AND t.status = 'valid'
       AND NOT EXISTS (SELECT 1 FROM resale_listings rl WHERE rl.ticket_id = t.id AND rl.status IN ('active','held'))`,
    [req.user.id, code, eventId]);
  const t = await findTicket(code);
  if (r.affectedRows !== 1) {
    // Two staff scanning at the same time, or the ticket just changed state: report the current reason
    return res.status(409).json({ error: 'Vé không vào cổng được', verdict: verdictOf(t, eventId), ticket: ticketOut(t) });
  }
  res.json({ verdict: 'checked_in', ticket: ticketOut(t) });
}));

export default router;
