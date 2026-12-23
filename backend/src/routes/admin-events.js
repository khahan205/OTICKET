import { Router } from 'express';
import { requireAuth, requireRole } from '../auth.js';
import { pool } from '../db.js';
import { HttpError, handle, withTx } from '../http.js';
import { SLUG_RE, slugify, str } from '../validate.js';
import { CATEGORIES } from './lookups.js';

// EVENT MANAGEMENT (admin): create / edit events, shows, ticket tiers, prices, sale times, resale.
// Single-show event: the event itself has seats. Multi-show event: a "parent" event (no seats) + "child" shows.
const router = Router();
router.use(requireAuth, requireRole('admin'));
// Every id in the path must be a positive integer
for (const name of ['id', 'showId', 'tierId', 'sectionId']) {
  router.param(name, (req, res, next, v) => (/^\d{1,10}$/.test(v) ? next() : res.status(404).json({ error: 'Không tìm thấy' })));
}

const STATUSES = ['draft', 'on_sale', 'sold_out', 'ended', 'cancelled'];
const ASSIGNMENTS = ['pick', 'random', 'payment_order'];
const TIER_COLORS = ['#00C853', '#2979FF', '#FFB300', '#E040FB', '#FF5252', '#00BCD4', '#8D6E63', '#7C4DFF'];
const HEX_RE = /^#[0-9a-fA-F]{6}$/;

// '2027-10-18T19:00' (browser input) -> '2027-10-18 19:00:00'
function dt(v, label, required = false) {
  const s = str(v);
  if (!s) {
    if (required) throw new HttpError(400, `Thiếu ${label}`);
    return null;
  }
  const m = s.match(/^(\d{4}-\d{2}-\d{2})[T ](\d{2}:\d{2})(:\d{2})?$/);
  if (!m || Number.isNaN(new Date(`${m[1]}T${m[2]}`).getTime())) throw new HttpError(400, `${label} không hợp lệ`);
  return `${m[1]} ${m[2]}${m[3] || ':00'}`;
}
const int = (v, label, min, max) => {
  const n = Number(v);
  if (!Number.isInteger(n) || n < min || n > max) throw new HttpError(400, `${label} phải là số nguyên từ ${min} đến ${max}`);
  return n;
};
const idOrNull = (v) => (v === '' || v == null ? null : int(v, 'Mã', 1, 2 ** 31));
const dup = (err) => {
  if (err.code === 'ER_DUP_ENTRY') throw new HttpError(409, 'Đường dẫn (slug) hoặc tên đã được dùng, hãy đổi khác');
  throw err;
};

// General info of the event (root event)
function infoInput(b) {
  const title = str(b.title);
  const out = {
    title,
    slug: str(b.slug) || slugify(title),
    category: CATEGORIES.some((c) => c.code === b.category) ? b.category : 'other',
    description: str(b.description) || null,
    poster_url: str(b.poster_url) || null,
    accent_color: HEX_RE.test(str(b.accent_color)) ? str(b.accent_color) : null,
    organizer_id: idOrNull(b.organizer_id),
    is_featured: b.is_featured ? 1 : 0,
    max_tickets_per_order: int(b.max_tickets_per_order ?? 6, 'Số vé tối đa mỗi đơn', 1, 10),
    allow_resale: b.allow_resale ? 1 : 0,
    resale_max_price_pct: int(b.resale_max_price_pct ?? 100, 'Giá bán lại tối đa (%)', 1, 300),
    status: STATUSES.includes(b.status) ? b.status : 'draft',
    artist_ids: Array.isArray(b.artist_ids) ? [...new Set(b.artist_ids.map(Number).filter((n) => Number.isInteger(n) && n > 0))] : [],
  };
  if (title.length < 3 || title.length > 200) throw new HttpError(400, 'Tên sự kiện cần từ 3 đến 200 ký tự');
  if (!SLUG_RE.test(out.slug) || out.slug.length > 190) throw new HttpError(400, 'Slug chỉ gồm chữ thường không dấu, số và dấu gạch ngang');
  return out;
}

// Times of one show
function showInput(b, i = 0) {
  const label = (s) => (i ? `${s} (suất ${i})` : s);
  const out = {
    title: str(b.title) || null,
    starts_at: dt(b.starts_at, label('giờ bắt đầu'), true),
    ends_at: dt(b.ends_at, label('giờ kết thúc')),
    doors_open_at: dt(b.doors_open_at, label('giờ mở cửa')),
    sale_starts_at: dt(b.sale_starts_at, label('giờ mở bán'), true),
    sale_ends_at: dt(b.sale_ends_at, label('giờ đóng bán')),
  };
  if (out.ends_at && out.ends_at <= out.starts_at) throw new HttpError(400, label('Giờ kết thúc phải sau giờ bắt đầu'));
  if (out.sale_starts_at >= out.starts_at) throw new HttpError(400, label('Giờ mở bán phải trước giờ bắt đầu'));
  if (out.sale_ends_at && out.sale_ends_at <= out.sale_starts_at) throw new HttpError(400, label('Giờ đóng bán phải sau giờ mở bán'));
  return out;
}

async function rootOf(conn, id) {
  const [[e]] = await conn.query('SELECT * FROM events WHERE id = ? AND parent_id IS NULL', [id]);
  if (!e) throw new HttpError(404, 'Không tìm thấy sự kiện');
  return e;
}
async function childIds(conn, rootId) {
  const [rows] = await conn.query('SELECT id FROM events WHERE parent_id = ? ORDER BY starts_at, id', [rootId]);
  return rows.map((r) => r.id);
}
// Show = an event with seats: a child of a multi-show event, or the single-show event itself
async function showOf(conn, showId) {
  const [[s]] = await conn.query(
    `SELECT e.* FROM events e WHERE e.id = ? AND NOT EXISTS (SELECT 1 FROM events c WHERE c.parent_id = e.id)`, [showId]);
  if (!s) throw new HttpError(404, 'Không tìm thấy suất diễn');
  return s;
}
// Parent event: time spans from the earliest show to the latest show
async function syncParentTimes(conn, parentId) {
  if (!parentId) return;
  await conn.query(
    `UPDATE events p JOIN (SELECT parent_id, MIN(starts_at) s, MAX(COALESCE(ends_at, starts_at)) e, MIN(sale_starts_at) ss, MIN(doors_open_at) d
                           FROM events WHERE parent_id = ? GROUP BY parent_id) c ON c.parent_id = p.id
     SET p.starts_at = c.s, p.ends_at = c.e, p.sale_starts_at = c.ss, p.doors_open_at = c.d`, [parentId]);
}
async function setArtists(conn, eventId, ids) {
  await conn.query('DELETE FROM event_artists WHERE event_id = ?', [eventId]);
  if (ids.length) {
    await conn.query('INSERT INTO event_artists (event_id, artist_id, is_headliner, sort_order) VALUES ?',
      [ids.map((a, i) => [eventId, a, i === 0 ? 1 : 0, i + 1])]);
  }
}

// Build the seat inventory for a show: copy from a template show, or take every section of the venue (one tier per section)
async function buildLayout(conn, showId, layout) {
  if (layout.mode === 'template') {
    const src = layout.show_id;
    const [tiers] = await conn.query('SELECT * FROM ticket_tiers WHERE event_id = ? ORDER BY sort_order, id', [src]);
    const map = {};
    for (const t of tiers) {
      const [r] = await conn.query('INSERT INTO ticket_tiers (event_id, name, price, color, description, sort_order) VALUES (?, ?, ?, ?, ?, ?)',
        [showId, t.name, t.price, t.color, t.description, t.sort_order]);
      map[t.id] = r.insertId;
    }
    const [secs] = await conn.query('SELECT * FROM event_sections WHERE event_id = ?', [src]);
    for (const s of secs) {
      await conn.query(
        `INSERT INTO event_sections (event_id, section_id, tier_id, zone_code, zone_name, label_pattern, seat_assignment, sort_order)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
        [showId, s.section_id, map[s.tier_id], s.zone_code, s.zone_name, s.label_pattern, s.seat_assignment, s.sort_order]);
    }
    // Seats: same seat label, same tier (mapped to the new tier id), all available
    const cases = Object.entries(map).map(([o, n]) => `WHEN ${Number(o)} THEN ${Number(n)}`).join(' ');
    if (cases) {
      await conn.query(
        `INSERT INTO event_seats (event_id, seat_id, tier_id, seat_label)
         SELECT ?, seat_id, CASE tier_id ${cases} END, seat_label FROM event_seats WHERE event_id = ?`, [showId, src]);
    }
    return;
  }
  const [secs] = await conn.query('SELECT id, code, name, kind, sort_order FROM venue_sections WHERE venue_id = ? ORDER BY sort_order, id', [layout.venue_id]);
  if (!secs.length) throw new HttpError(400, 'Địa điểm này chưa có sơ đồ khu nào. Hãy nhập sơ đồ bằng import-layout trước.');
  for (const [i, s] of secs.entries()) {
    const [t] = await conn.query('INSERT INTO ticket_tiers (event_id, name, price, color, sort_order) VALUES (?, ?, ?, ?, ?)',
      [showId, s.name.slice(0, 80), 500000, TIER_COLORS[i % TIER_COLORS.length], i + 1]);
    const pattern = '{zone}-{row}{seat}';
    await conn.query(
      `INSERT INTO event_sections (event_id, section_id, tier_id, zone_code, zone_name, label_pattern, seat_assignment, sort_order)
       VALUES (?, ?, ?, ?, ?, ?, 'pick', ?)`, [showId, s.id, t.insertId, s.code.slice(0, 20), s.name, pattern, i + 1]);
    await conn.query(
      `INSERT INTO event_seats (event_id, seat_id, tier_id, seat_label)
       SELECT ?, id, ?, CONCAT(?, '-', row_label, seat_number) FROM seats WHERE section_id = ?`, [showId, t.insertId, s.code, s.id]);
  }
}

// ---------- Lists, options ----------

// GET /api/admin/events
router.get('/', handle(async (_req, res) => {
  const [rows] = await pool.query(
    `SELECT e.id, e.title, e.slug, e.status, e.starts_at, e.is_featured, e.allow_resale, v.name AS venue_name, v.city,
            (SELECT COUNT(*) FROM events c WHERE c.parent_id = e.id) AS show_count,
            (SELECT COUNT(*) FROM event_seats s JOIN events x ON x.id = s.event_id WHERE x.id = e.id OR x.parent_id = e.id) AS seats_total,
            (SELECT COUNT(*) FROM event_seats s JOIN events x ON x.id = s.event_id WHERE (x.id = e.id OR x.parent_id = e.id) AND s.status = 'sold') AS seats_sold
     FROM events e JOIN venues v ON v.id = e.venue_id
     WHERE e.parent_id IS NULL ORDER BY e.starts_at DESC`);
  res.json(rows);
}));

// GET /api/admin/events/options -> venues, organizers, artists, shows usable as seatmap templates
router.get('/options', handle(async (_req, res) => {
  const [venues] = await pool.query(
    `SELECT v.id, v.name, v.city, v.venue_type,
            (SELECT COUNT(*) FROM venue_sections s WHERE s.venue_id = v.id) AS sections,
            (SELECT COUNT(*) FROM seats st JOIN venue_sections s ON s.id = st.section_id WHERE s.venue_id = v.id) AS seats
     FROM venues v ORDER BY v.name`);
  const [templates] = await pool.query(
    `SELECT e.id, COALESCE(CONCAT(p.title, ' · ', e.title), e.title) AS title, e.starts_at, e.venue_id, v.name AS venue_name,
            (SELECT COUNT(*) FROM event_seats s WHERE s.event_id = e.id) AS seats
     FROM events e JOIN venues v ON v.id = e.venue_id LEFT JOIN events p ON p.id = e.parent_id
     WHERE EXISTS (SELECT 1 FROM event_seats s WHERE s.event_id = e.id)
     ORDER BY e.starts_at DESC`);
  const [organizers] = await pool.query('SELECT id, name FROM organizers ORDER BY name');
  const [artists] = await pool.query('SELECT id, name FROM artists ORDER BY name');
  res.json({ venues, templates, organizers, artists, categories: CATEGORIES, statuses: STATUSES });
}));

// ---------- Details ----------

async function showDetail(conn, s) {
  const [tiers] = await conn.query(
    `SELECT t.id, t.name, t.price, t.color, t.description, t.sort_order,
            COUNT(evs.seat_id) AS seats, COALESCE(SUM(evs.status = 'sold'), 0) AS sold
     FROM ticket_tiers t LEFT JOIN event_seats evs ON evs.tier_id = t.id AND evs.event_id = t.event_id
     WHERE t.event_id = ? GROUP BY t.id ORDER BY t.sort_order, t.id`, [s.id]);
  const [sections] = await conn.query(
    `SELECT es.section_id, es.zone_code, es.zone_name, es.tier_id, es.seat_assignment, vs.kind,
            (SELECT COUNT(*) FROM event_seats evs JOIN seats st ON st.id = evs.seat_id
             WHERE evs.event_id = es.event_id AND st.section_id = es.section_id) AS seats,
            (SELECT COUNT(*) FROM event_seats evs JOIN seats st ON st.id = evs.seat_id
             WHERE evs.event_id = es.event_id AND st.section_id = es.section_id AND evs.status = 'sold') AS sold
     FROM event_sections es JOIN venue_sections vs ON vs.id = es.section_id
     WHERE es.event_id = ? ORDER BY es.sort_order, es.zone_code`, [s.id]);
  const [[{ orders }]] = await conn.query("SELECT COUNT(*) AS orders FROM orders WHERE event_id = ? AND status = 'paid'", [s.id]);
  return {
    id: s.id, title: s.title, slug: s.slug, status: s.status,
    starts_at: s.starts_at, ends_at: s.ends_at, doors_open_at: s.doors_open_at,
    sale_starts_at: s.sale_starts_at, sale_ends_at: s.sale_ends_at,
    tiers, sections, paid_orders: orders,
  };
}

// GET /api/admin/events/:id
router.get('/:id', handle(async (req, res) => {
  const e = await rootOf(pool, Number(req.params.id));
  const ids = await childIds(pool, e.id);
  const shows = [];
  for (const id of ids.length ? ids : [e.id]) shows.push(await showDetail(pool, id === e.id ? e : await showOf(pool, id)));
  const [artists] = await pool.query('SELECT artist_id FROM event_artists WHERE event_id = ? ORDER BY sort_order', [e.id]);
  const [[venue]] = await pool.query('SELECT id, name, city FROM venues WHERE id = ?', [e.venue_id]);
  res.json({
    id: e.id, title: e.title, slug: e.slug, category: e.category, description: e.description,
    poster_url: e.poster_url, accent_color: e.accent_color, organizer_id: e.organizer_id, venue,
    is_featured: Boolean(e.is_featured), max_tickets_per_order: e.max_tickets_per_order,
    allow_resale: Boolean(e.allow_resale), resale_max_price_pct: e.resale_max_price_pct, status: e.status,
    artist_ids: artists.map((a) => a.artist_id),
    multi_show: ids.length > 0, shows,
  });
}));

// ---------- Create / edit events ----------

// POST /api/admin/events { ...info, layout: {mode:'template', show_id} | {mode:'venue', venue_id}, shows: [...] }
router.post('/', handle(async (req, res) => {
  const b = req.body ?? {};
  const info = infoInput(b);
  const shows = (Array.isArray(b.shows) ? b.shows : []).map((s, i, a) => showInput(s, a.length > 1 ? i + 1 : 0));
  if (!shows.length || shows.length > 20) throw new HttpError(400, 'Cần từ 1 đến 20 suất diễn');

  const id = await withTx(async (conn) => {
    let layout;
    let venueId;
    let stage = null;
    if (b.layout?.mode === 'template') {
      const src = await showOf(conn, int(b.layout.show_id, 'Suất mẫu', 1, 2 ** 31));
      const [[p]] = src.parent_id ? await conn.query('SELECT stage_layout FROM events WHERE id = ?', [src.parent_id]) : [[null]];
      layout = { mode: 'template', show_id: src.id };
      venueId = src.venue_id;
      stage = src.stage_layout ?? p?.stage_layout ?? null;
    } else {
      venueId = int(b.layout?.venue_id, 'Địa điểm', 1, 2 ** 31);
      const [[v]] = await conn.query('SELECT id FROM venues WHERE id = ?', [venueId]);
      if (!v) throw new HttpError(400, 'Không tìm thấy địa điểm');
      layout = { mode: 'venue', venue_id: venueId };
    }
    const stageJson = stage == null ? null : (typeof stage === 'string' ? stage : JSON.stringify(stage));
    const first = shows[0];
    const insert = (parentId, title, slug, s, withStage) => conn.query(
      `INSERT INTO events (parent_id, title, slug, category, description, venue_id, organizer_id, starts_at, ends_at, doors_open_at,
                           sale_starts_at, sale_ends_at, status, poster_url, accent_color, stage_layout, is_featured,
                           max_tickets_per_order, allow_resale, resale_max_price_pct, created_by)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [parentId, title, slug, info.category, parentId ? null : info.description, venueId, info.organizer_id,
        s.starts_at, s.ends_at, s.doors_open_at, s.sale_starts_at, s.sale_ends_at, info.status,
        info.poster_url, info.accent_color, withStage ? stageJson : null, parentId ? 0 : info.is_featured,
        info.max_tickets_per_order, info.allow_resale, info.resale_max_price_pct, req.user.id]);

    let rootId;
    try {
      const [r] = await insert(null, info.title, info.slug, first, true);
      rootId = r.insertId;
      if (shows.length === 1) {
        await buildLayout(conn, rootId, layout);
      } else {
        for (const [i, s] of shows.entries()) {
          const [c] = await insert(rootId, s.title || `${info.title} – Suất ${i + 1}`, `${info.slug}-suat-${i + 1}`, s, true);
          await buildLayout(conn, c.insertId, layout);
        }
        await syncParentTimes(conn, rootId);
      }
    } catch (err) { dup(err); }
    await setArtists(conn, rootId, info.artist_ids);
    return rootId;
  });
  res.status(201).json({ id });
}));

// PUT /api/admin/events/:id -> edit general info. Sale settings are applied to every show.
router.put('/:id', handle(async (req, res) => {
  const info = infoInput(req.body ?? {});
  await withTx(async (conn) => {
    const e = await rootOf(conn, Number(req.params.id));
    try {
      await conn.query(
        `UPDATE events SET title = ?, slug = ?, category = ?, description = ?, poster_url = ?, accent_color = ?, organizer_id = ?,
                is_featured = ?, max_tickets_per_order = ?, allow_resale = ?, resale_max_price_pct = ?, status = ?
         WHERE id = ?`,
        [info.title, info.slug, info.category, info.description, info.poster_url, info.accent_color, info.organizer_id,
          info.is_featured, info.max_tickets_per_order, info.allow_resale, info.resale_max_price_pct, info.status, e.id]);
    } catch (err) { dup(err); }
    await conn.query(
      `UPDATE events SET category = ?, organizer_id = ?, poster_url = ?, accent_color = ?, max_tickets_per_order = ?,
              allow_resale = ?, resale_max_price_pct = ?
       WHERE parent_id = ?`,
      [info.category, info.organizer_id, info.poster_url, info.accent_color, info.max_tickets_per_order,
        info.allow_resale, info.resale_max_price_pct, e.id]);
    // Cancelling / drafting the parent event also applies to its shows
    if (['draft', 'cancelled'].includes(info.status)) {
      await conn.query('UPDATE events SET status = ? WHERE parent_id = ?', [info.status, e.id]);
    }
    await setArtists(conn, e.id, info.artist_ids);
  });
  res.json({ ok: true });
}));

// DELETE /api/admin/events/:id -> only allowed when there are no orders
router.delete('/:id', handle(async (req, res) => {
  await withTx(async (conn) => {
    const e = await rootOf(conn, Number(req.params.id));
    const [[{ n }]] = await conn.query(
      'SELECT COUNT(*) AS n FROM orders o JOIN events x ON x.id = o.event_id WHERE x.id = ? OR x.parent_id = ?', [e.id, e.id]);
    if (n > 0) throw new HttpError(409, 'Sự kiện đã có đơn hàng nên không xóa được. Hãy đổi trạng thái sang "Đã hủy".');
    await conn.query('DELETE FROM events WHERE parent_id = ?', [e.id]);
    await conn.query('DELETE FROM events WHERE id = ?', [e.id]);
  });
  res.json({ ok: true });
}));

// ---------- Shows ----------

// POST /api/admin/events/:id/shows -> add a show (multi-show events only), copying the seatmap and prices from the first show
router.post('/:id/shows', handle(async (req, res) => {
  const s = showInput(req.body ?? {});
  const id = await withTx(async (conn) => {
    const e = await rootOf(conn, Number(req.params.id));
    const ids = await childIds(conn, e.id);
    if (!ids.length) throw new HttpError(400, 'Sự kiện một suất không thêm suất được. Hãy tạo sự kiện mới có nhiều suất.');
    const src = await showOf(conn, ids[0]);
    const n = ids.length + 1;
    let newId;
    try {
      const [c] = await conn.query(
        `INSERT INTO events (parent_id, title, slug, category, venue_id, organizer_id, starts_at, ends_at, doors_open_at,
                             sale_starts_at, sale_ends_at, status, poster_url, accent_color, stage_layout,
                             max_tickets_per_order, allow_resale, resale_max_price_pct, created_by)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [e.id, s.title || `${e.title} – Suất ${n}`, `${e.slug}-suat-${n}-${Date.now().toString(36)}`, e.category, src.venue_id,
          e.organizer_id, s.starts_at, s.ends_at, s.doors_open_at, s.sale_starts_at, s.sale_ends_at,
          e.status === 'cancelled' ? 'cancelled' : 'draft', e.poster_url, e.accent_color,
          src.stage_layout == null ? null : (typeof src.stage_layout === 'string' ? src.stage_layout : JSON.stringify(src.stage_layout)),
          e.max_tickets_per_order, e.allow_resale, e.resale_max_price_pct, req.user.id]);
      newId = c.insertId;
    } catch (err) { dup(err); }
    await buildLayout(conn, newId, { mode: 'template', show_id: src.id });
    await syncParentTimes(conn, e.id);
    return newId;
  });
  res.status(201).json({ id });
}));

// PUT /api/admin/events/shows/:showId -> show time, sale time and status of one show
router.put('/shows/:showId', handle(async (req, res) => {
  const s = showInput(req.body ?? {});
  const status = STATUSES.includes(req.body?.status) ? req.body.status : null;
  await withTx(async (conn) => {
    const show = await showOf(conn, Number(req.params.showId));
    await conn.query(
      `UPDATE events SET title = COALESCE(?, title), starts_at = ?, ends_at = ?, doors_open_at = ?, sale_starts_at = ?, sale_ends_at = ?,
              status = COALESCE(?, status)
       WHERE id = ?`,
      [show.parent_id ? s.title : null, s.starts_at, s.ends_at, s.doors_open_at, s.sale_starts_at, s.sale_ends_at, status, show.id]);
    await syncParentTimes(conn, show.parent_id);
  });
  res.json({ ok: true });
}));

// DELETE /api/admin/events/shows/:showId -> delete a show (multi-show event, no orders, at least 1 show left)
router.delete('/shows/:showId', handle(async (req, res) => {
  await withTx(async (conn) => {
    const show = await showOf(conn, Number(req.params.showId));
    if (!show.parent_id) throw new HttpError(400, 'Đây là sự kiện một suất. Hãy xóa cả sự kiện.');
    const [[{ n }]] = await conn.query('SELECT COUNT(*) AS n FROM orders WHERE event_id = ?', [show.id]);
    if (n > 0) throw new HttpError(409, 'Suất này đã có đơn hàng nên không xóa được. Hãy đổi trạng thái sang "Đã hủy".');
    const ids = await childIds(conn, show.parent_id);
    if (ids.length <= 1) throw new HttpError(400, 'Sự kiện cần còn ít nhất một suất diễn');
    await conn.query('DELETE FROM events WHERE id = ?', [show.id]);
    await syncParentTimes(conn, show.parent_id);
  });
  res.json({ ok: true });
}));

// ---------- Ticket tiers and zones ----------

function tierInput(b) {
  const name = str(b.name);
  const out = {
    name,
    price: int(b.price, 'Giá vé', 1000, 1_000_000_000),
    color: HEX_RE.test(str(b.color)) ? str(b.color) : '#00C853',
    description: str(b.description) || null,
  };
  if (!name || name.length > 80) throw new HttpError(400, 'Tên hạng vé cần từ 1 đến 80 ký tự');
  if (out.description && out.description.length > 300) throw new HttpError(400, 'Mô tả quyền lợi tối đa 300 ký tự');
  return out;
}

// POST /api/admin/events/shows/:showId/tiers -> add a ticket tier (then assign zones to it)
router.post('/shows/:showId/tiers', handle(async (req, res) => {
  const t = tierInput(req.body ?? {});
  const show = await showOf(pool, Number(req.params.showId));
  try {
    const [r] = await pool.query(
      `INSERT INTO ticket_tiers (event_id, name, price, color, description, sort_order)
       SELECT ?, ?, ?, ?, ?, COALESCE(MAX(sort_order), 0) + 1 FROM ticket_tiers WHERE event_id = ?`,
      [show.id, t.name, t.price, t.color, t.description, show.id]);
    res.status(201).json({ id: r.insertId });
  } catch (err) { dup(err); }
}));

// PUT /api/admin/events/shows/:showId/tiers/:tierId -> change name, price, color. Existing orders keep the price they paid.
router.put('/shows/:showId/tiers/:tierId', handle(async (req, res) => {
  const t = tierInput(req.body ?? {});
  try {
    const [r] = await pool.query('UPDATE ticket_tiers SET name = ?, price = ?, color = ?, description = ? WHERE id = ? AND event_id = ?',
      [t.name, t.price, t.color, t.description, Number(req.params.tierId), Number(req.params.showId)]);
    if (!r.affectedRows) throw new HttpError(404, 'Không tìm thấy hạng vé');
  } catch (err) { if (err instanceof HttpError) throw err; dup(err); }
  res.json({ ok: true });
}));

// DELETE /api/admin/events/shows/:showId/tiers/:tierId -> only when no zone belongs to this tier anymore
router.delete('/shows/:showId/tiers/:tierId', handle(async (req, res) => {
  const showId = Number(req.params.showId);
  const tierId = Number(req.params.tierId);
  const [[{ n }]] = await pool.query('SELECT COUNT(*) AS n FROM event_sections WHERE event_id = ? AND tier_id = ?', [showId, tierId]);
  if (n > 0) throw new HttpError(409, 'Hạng vé còn khu đang dùng. Hãy chuyển các khu sang hạng khác trước.');
  const [[{ m }]] = await pool.query('SELECT COUNT(*) AS m FROM order_items WHERE tier_id = ?', [tierId]);
  if (m > 0) throw new HttpError(409, 'Hạng vé đã có người mua nên không xóa được');
  await pool.query('DELETE FROM ticket_tiers WHERE id = ? AND event_id = ?', [tierId, showId]);
  res.json({ ok: true });
}));

// PUT /api/admin/events/shows/:showId/sections/:sectionId { tier_id, zone_name, seat_assignment } -> assign a zone to a tier
router.put('/shows/:showId/sections/:sectionId', handle(async (req, res) => {
  const showId = Number(req.params.showId);
  const sectionId = Number(req.params.sectionId);
  const b = req.body ?? {};
  const zoneName = str(b.zone_name);
  if (!zoneName || zoneName.length > 100) throw new HttpError(400, 'Tên khu cần từ 1 đến 100 ký tự');
  const tierId = int(b.tier_id, 'Hạng vé', 1, 2 ** 31);
  await withTx(async (conn) => {
    const [[sec]] = await conn.query(
      `SELECT es.seat_assignment, vs.kind FROM event_sections es JOIN venue_sections vs ON vs.id = es.section_id
       WHERE es.event_id = ? AND es.section_id = ? FOR UPDATE`, [showId, sectionId]);
    if (!sec) throw new HttpError(404, 'Không tìm thấy khu');
    const [[tier]] = await conn.query('SELECT id FROM ticket_tiers WHERE id = ? AND event_id = ?', [tierId, showId]);
    if (!tier) throw new HttpError(400, 'Hạng vé không thuộc suất diễn này');
    const assignment = sec.kind === 'seated' && ASSIGNMENTS.includes(b.seat_assignment) ? b.seat_assignment : sec.seat_assignment;
    if (assignment !== sec.seat_assignment) {
      const [[{ held }]] = await conn.query(
        `SELECT COUNT(*) AS held FROM event_seats evs JOIN seats s ON s.id = evs.seat_id
         WHERE evs.event_id = ? AND s.section_id = ? AND evs.status = 'held' AND evs.held_until > NOW()`, [showId, sectionId]);
      if (held) throw new HttpError(409, 'Khu đang có khách giữ chỗ, hãy đổi cách xếp ghế sau ít phút');
    }
    await conn.query('UPDATE event_sections SET tier_id = ?, zone_name = ?, seat_assignment = ? WHERE event_id = ? AND section_id = ?',
      [tierId, zoneName, assignment, showId, sectionId]);
    // The zone's seats move to the new tier (sold tickets keep their purchase price in order_items)
    await conn.query(
      `UPDATE event_seats evs JOIN seats s ON s.id = evs.seat_id SET evs.tier_id = ?
       WHERE evs.event_id = ? AND s.section_id = ?`, [tierId, showId, sectionId]);
  });
  res.json({ ok: true });
}));

export default router;
