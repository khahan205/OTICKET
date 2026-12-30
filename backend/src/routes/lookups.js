import { Router } from 'express';
import { requireAuth, requireRole } from '../auth.js';
import { pool } from '../db.js';

const router = Router();

// Event categories (must match the category ENUM in the events table)
export const CATEGORIES = [
  { code: 'pop', label: 'Pop' },
  { code: 'rock', label: 'Rock' },
  { code: 'edm', label: 'EDM' },
  { code: 'hiphop', label: 'Hip hop' },
  { code: 'indie', label: 'Indie' },
  { code: 'classical', label: 'Cổ điển' },
  { code: 'jazz', label: 'Jazz' },
  { code: 'festival', label: 'Festival' },
  { code: 'other', label: 'Khác' },
];

router.get('/categories', (_req, res) => res.json(CATEGORIES));

// Site-wide settings chosen by the site admin. season: 'auto' | 'spring' | 'summer' | 'autumn' | 'winter' | 'off'
const SEASON_MODES = ['auto', 'spring', 'summer', 'autumn', 'winter', 'off'];
const DEFAULTS = { season: 'auto' };

router.get('/site-settings', async (_req, res) => {
  const [rows] = await pool.query('SELECT name, value FROM site_settings');
  // Only public settings (internal markers such as "once:..." stay on the server)
  res.json({ ...DEFAULTS, ...Object.fromEntries(rows.filter((r) => r.name in DEFAULTS).map((r) => [r.name, r.value])) });
});

router.put('/site-settings/season', requireAuth, requireRole('admin'), async (req, res) => {
  const mode = req.body?.season;
  if (!SEASON_MODES.includes(mode)) return res.status(400).json({ error: 'Chế độ hiệu ứng không hợp lệ' });
  await pool.query(
    `INSERT INTO site_settings (name, value) VALUES ('season', ?) ON DUPLICATE KEY UPDATE value = VALUES(value)`, [mode]);
  return res.json({ season: mode });
});

export default router;
