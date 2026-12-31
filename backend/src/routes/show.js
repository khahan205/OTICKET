import { Router } from 'express';
import { requireAuth, requireRole } from '../auth.js';
import { pool } from '../db.js';
import { HttpError, handle } from '../http.js';

// Live 3D concert: the admin runs the show, every viewer follows the same clock.
// State is kept in site_settings under "show:<event id>" as small JSON:
//   v: YouTube video id or null, bpm, s: idle | playing | paused, p: position (seconds) at time "at" (ms), d: song length
const router = Router();
const keyOf = (id) => `show:${id}`;
const EMPTY = { v: null, bpm: 120, s: 'idle', p: 0, at: 0, d: 0 };

async function eventId(raw) {
  const id = Number(raw);
  if (!Number.isInteger(id) || id <= 0) throw new HttpError(404, 'Không tìm thấy sự kiện');
  const [rows] = await pool.query('SELECT id FROM events WHERE id = ?', [id]);
  if (!rows[0]) throw new HttpError(404, 'Không tìm thấy sự kiện');
  return id;
}

async function load(id) {
  const [rows] = await pool.query('SELECT value FROM site_settings WHERE name = ?', [keyOf(id)]);
  try { return { ...EMPTY, ...JSON.parse(rows[0]?.value || '{}') }; } catch { return { ...EMPTY }; }
}

// Position right now (the show keeps running between requests)
const positionNow = (st, now) => (st.s === 'playing' ? st.p + (now - st.at) / 1000 : st.p);
const reply = (res, st) => res.json({ video: st.v, bpm: st.bpm, status: st.s, position: st.p, at: st.at, duration: st.d, now: Date.now() });

// GET /api/events/:id/show -> current show state (public, polled by viewers)
router.get('/:id/show', handle(async (req, res) => {
  res.set('Cache-Control', 'no-store');
  reply(res, await load(await eventId(req.params.id)));
}));

// PUT /api/events/:id/show { action: play | pause | seek | stop | song | bpm | duration, position?, video?, bpm?, duration? } (admin only)
router.put('/:id/show', requireAuth, requireRole('admin'), handle(async (req, res) => {
  const id = await eventId(req.params.id);
  const st = await load(id);
  const now = Date.now();
  const b = req.body || {};
  const num = (v, lo, hi) => (Number.isFinite(Number(v)) ? Math.min(hi, Math.max(lo, Number(v))) : null);
  const dur = num(b.duration, 0, 4 * 3600);
  if (dur) st.d = Math.round(dur);

  switch (b.action) {
    case 'play': {
      const from = num(b.position, 0, 4 * 3600);
      st.p = from ?? positionNow(st, now);
      st.s = 'playing';
      st.at = now;
      break;
    }
    case 'pause': st.p = positionNow(st, now); st.s = 'paused'; st.at = now; break;
    case 'seek': {
      const to = num(b.position, 0, 4 * 3600);
      if (to == null) throw new HttpError(400, 'Thời điểm tua không hợp lệ');
      st.p = to;
      st.at = now;
      break;
    }
    case 'stop': st.p = 0; st.s = 'idle'; st.at = now; break;
    case 'song': {
      const video = b.video == null || b.video === '' ? null : String(b.video);
      if (video && !/^[\w-]{11}$/.test(video)) throw new HttpError(400, 'Mã video YouTube không hợp lệ');
      const bpm = num(b.bpm, 60, 200);
      if (video !== undefined) { st.v = video; st.d = dur ? Math.round(dur) : 0; }
      if (bpm) st.bpm = Math.round(bpm);
      st.p = 0;
      st.s = 'idle';
      st.at = now;
      break;
    }
    case 'bpm': { const bpm = num(b.bpm, 60, 200); if (!bpm) throw new HttpError(400, 'BPM không hợp lệ'); st.bpm = Math.round(bpm); break; }
    // the admin's player reports the song length once it has loaded
    case 'duration': if (!dur) throw new HttpError(400, 'Độ dài bài hát không hợp lệ'); break;
    default: throw new HttpError(400, 'Thao tác không hợp lệ');
  }
  await pool.query(
    'INSERT INTO site_settings (name, value) VALUES (?, ?) ON DUPLICATE KEY UPDATE value = VALUES(value)',
    [keyOf(id), JSON.stringify(st)]);
  reply(res, st);
}));

export default router;
