import { Router } from 'express';
import { requireAuth } from '../auth.js';
import { pool } from '../db.js';
import { HttpError, handle } from '../http.js';
import { CARD_COLUMNS, FROM, card } from './events.js';

// FAVORITE EVENTS (favorites table). Always stored by root event (a multi-show event is saved once).
const router = Router();

// GET /api/favorites -> favorited events (most recently saved first)
router.get('/', requireAuth, handle(async (req, res) => {
  const [rows] = await pool.query(
    `SELECT ${CARD_COLUMNS} ${FROM} JOIN favorites f ON f.event_id = e.id AND f.user_id = ?
     WHERE e.status <> 'draft' ORDER BY f.created_at DESC`, [req.user.id]);
  res.json(rows.map(card));
}));

// POST /api/favorites/:eventId -> toggle favorite. Returns { favorite: true|false }
router.post('/:eventId', requireAuth, handle(async (req, res) => {
  const id = Number(req.params.eventId);
  const [[e]] = await pool.query(
    "SELECT COALESCE(parent_id, id) AS root FROM events WHERE id = ? AND status <> 'draft'", [Number.isInteger(id) ? id : -1]);
  if (!e) throw new HttpError(404, 'Không tìm thấy sự kiện');
  const [del] = await pool.query('DELETE FROM favorites WHERE user_id = ? AND event_id = ?', [req.user.id, e.root]);
  if (del.affectedRows) return res.json({ favorite: false });
  await pool.query('INSERT INTO favorites (user_id, event_id) VALUES (?, ?)', [req.user.id, e.root]);
  res.json({ favorite: true });
}));

export default router;
