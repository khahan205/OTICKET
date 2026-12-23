import { Router } from 'express';
import { optionalAuth } from '../auth.js';
import { pool } from '../db.js';
import { plansForEvent, presaleFor } from '../presale.js';
import { CATEGORIES } from './lookups.js';

const router = Router();

const num = (v) => (v !== undefined && v !== '' && Number.isFinite(Number(v)) ? Number(v) : null);
const likeEscape = (s) => s.replace(/[\\%_]/g, (c) => `\\${c}`);
const parseJson = (v) => {
  if (v && typeof v === 'object') return v;
  try { return JSON.parse(v); } catch { return null; }
};

// A show (or single-show event) that is on sale / sold out, whose sale has started, and that has not happened yet
const ACTIVE = (a) => `${a}.status IN ('on_sale','sold_out') AND ${a}.sale_starts_at <= NOW()
  AND (${a}.sale_ends_at IS NULL OR ${a}.sale_ends_at > NOW()) AND ${a}.starts_at > NOW()`;
const HAS_SHOWS = 'EXISTS (SELECT 1 FROM events k WHERE k.parent_id = e.id)';
// Events shown in lists: root events only. A multi-show event is shown while at least one show is on sale.
const LISTED = `e.parent_id IS NULL AND e.status <> 'draft' AND (
  (NOT ${HAS_SHOWS} AND ${ACTIVE('e')})
  OR EXISTS (SELECT 1 FROM events c WHERE c.parent_id = e.id AND ${ACTIVE('c')}))`;
// Upcoming sales: announced but the sale has not opened yet
const UPCOMING = `e.parent_id IS NULL AND e.status = 'on_sale' AND e.sale_starts_at > NOW() AND e.starts_at > NOW()`;

// Columns for event cards. Multi-show events: lowest price and state computed from the shows.
const CARD_COLUMNS = `e.id, e.title, e.slug, e.category, e.starts_at, e.sale_starts_at, e.poster_url, e.accent_color, e.is_featured,
  CASE WHEN ${HAS_SHOWS} THEN
    IF(EXISTS (SELECT 1 FROM events c WHERE c.parent_id = e.id AND c.status = 'on_sale'), 'on_sale', 'sold_out')
  ELSE e.status END AS status,
  COALESCE(e.ends_at, e.starts_at) < NOW() AS ended,
  v.name AS venue_name, v.city AS venue_city,
  (SELECT MIN(t.price) FROM ticket_tiers t JOIN events te ON te.id = t.event_id
    WHERE te.id = e.id OR te.parent_id = e.id) AS min_price,
  (SELECT a.name FROM event_artists ea JOIN artists a ON a.id = ea.artist_id
    WHERE ea.event_id = e.id ORDER BY ea.is_headliner DESC, ea.sort_order LIMIT 1) AS headliner`;
export const FROM = 'FROM events e JOIN venues v ON v.id = e.venue_id';
export { CARD_COLUMNS, LISTED, UPCOMING };
export const card = (r) => ({ ...r, ended: Boolean(r.ended), is_featured: Boolean(r.is_featured) });

// Resale tickets still available for a root event (across all shows)
const RESALE_COUNT = `(SELECT COUNT(*) FROM resale_listings rl JOIN events re ON re.id = rl.event_id
  WHERE COALESCE(re.parent_id, re.id) = e.id AND re.allow_resale = 1 AND re.starts_at > NOW()
    AND (rl.status = 'active' OR (rl.status = 'held' AND rl.held_until < NOW())))`;
// Tickets sold in the last 30 days for a root event (for the "trending" ranking)
const SOLD_30D = `(SELECT COUNT(*) FROM tickets t JOIN events te ON te.id = t.event_id
  WHERE COALESCE(te.parent_id, te.id) = e.id AND t.status <> 'cancelled' AND t.issued_at > NOW() - INTERVAL 30 DAY)`;

// GET /api/events/home -> all homepage data, grouped by section
router.get('/home', async (_req, res) => {
  const q = async (sql, params = []) => (await pool.query(sql, params))[0].map(card);
  const [hot, upcoming, newest, special, trending, resale] = await Promise.all([
    // Banner: featured events (falls back to upcoming events)
    q(`SELECT ${CARD_COLUMNS} ${FROM} WHERE ${LISTED} ORDER BY e.is_featured DESC, e.starts_at LIMIT 8`),
    // Upcoming sales: announced, sale not open yet
    q(`SELECT ${CARD_COLUMNS} ${FROM} WHERE ${UPCOMING} ORDER BY e.sale_starts_at LIMIT 12`),
    // Just on sale: most recently opened sales
    q(`SELECT ${CARD_COLUMNS} ${FROM} WHERE ${LISTED} ORDER BY e.sale_starts_at DESC LIMIT 12`),
    // Special events: picked by admins (is_featured)
    q(`SELECT ${CARD_COLUMNS} ${FROM} WHERE ${LISTED} AND e.is_featured = 1 ORDER BY e.starts_at LIMIT 12`),
    // Trending: most tickets sold in the last 30 days
    q(`SELECT ${CARD_COLUMNS}, ${SOLD_30D} AS sold_30d ${FROM} WHERE ${LISTED}
       ORDER BY sold_30d DESC, e.is_featured DESC, e.starts_at LIMIT 10`),
    // Resale: events that currently have resale tickets
    q(`SELECT * FROM (SELECT ${CARD_COLUMNS}, ${RESALE_COUNT} AS resale_count ${FROM} WHERE ${LISTED}) x
       WHERE resale_count > 0 ORDER BY resale_count DESC, starts_at LIMIT 12`),
  ]);

  // By category: at most 8 events per category
  const [rows] = await pool.query(
    `SELECT * FROM (SELECT ${CARD_COLUMNS}, ROW_NUMBER() OVER (PARTITION BY e.category ORDER BY e.starts_at) AS rn
     ${FROM} WHERE ${LISTED}) x WHERE rn <= 8 ORDER BY starts_at`);
  const categories = CATEGORIES
    .map((c) => ({ ...c, items: rows.filter((r) => r.category === c.code).map(({ rn, ...r }) => card(r)) }))
    .filter((c) => c.items.length);

  // Featured artists & organizers: those with events on sale
  const [orgs] = await pool.query(
    `SELECT o.slug, o.name, o.logo_url AS image, o.is_verified FROM organizers o
     WHERE EXISTS (SELECT 1 FROM events e WHERE e.organizer_id = o.id AND ${LISTED}) ORDER BY o.is_verified DESC, o.name`);
  const [artists] = await pool.query(
    `SELECT a.slug, a.name, a.image_url AS image, MAX(ea.is_headliner) AS head FROM artists a
     JOIN event_artists ea ON ea.artist_id = a.id JOIN events e ON e.id = ea.event_id
     WHERE ${LISTED} GROUP BY a.id ORDER BY head DESC, a.name LIMIT 20`);
  const stars = [
    ...orgs.map((o) => ({ kind: 'organizer', slug: o.slug, name: o.name, image: o.image, verified: Boolean(o.is_verified) })),
    ...artists.map((a) => ({ kind: 'artist', slug: a.slug, name: a.name, image: a.image, verified: Boolean(a.head) })),
  ];

  const [plans] = await pool.query(
    `SELECT slug, name, owner_name, price, duration_months, presale_hours, cover_url, color FROM membership_plans
     WHERE is_active = 1 ORDER BY sort_order, id LIMIT 8`);
  const [posts] = await pool.query(
    `SELECT slug, title, category, excerpt, cover_url, published_at FROM blog_posts
     WHERE status = 'published' AND published_at <= NOW() ORDER BY published_at DESC LIMIT 12`);

  res.json({ hot, upcoming, newest, special, trending, resale, categories, stars, memberships: plans, blog: posts });
});

// GET /api/events?q=&category=&sort=soonest|price_asc|price_desc&page=1
router.get('/', async (req, res) => {
  const q = req.query;
  const where = [LISTED];
  const params = [];

  if (CATEGORIES.some((c) => c.code === q.category)) { where.push('e.category = ?'); params.push(q.category); }

  const text = typeof q.q === 'string' ? q.q.trim() : '';
  if (text) {
    const like = `%${likeEscape(text)}%`;
    where.push(`(e.title LIKE ? OR v.name LIKE ? OR v.city LIKE ? OR EXISTS (
      SELECT 1 FROM event_artists ea JOIN artists a ON a.id = ea.artist_id
      WHERE ea.event_id = e.id AND a.name LIKE ?) OR EXISTS (
      SELECT 1 FROM organizers o WHERE o.id = e.organizer_id AND o.name LIKE ?))`);
    params.push(like, like, like, like, like);
  }

  let orderBy = 'e.starts_at ASC';
  if (q.sort === 'price_asc') orderBy = 'min_price ASC, e.starts_at ASC';
  else if (q.sort === 'price_desc') orderBy = 'min_price DESC, e.starts_at ASC';

  const limit = 24;
  const page = Math.max(1, num(q.page) || 1);
  const [items] = await pool.query(
    `SELECT ${CARD_COLUMNS} ${FROM} WHERE ${where.join(' AND ')} ORDER BY ${orderBy} LIMIT ? OFFSET ?`,
    [...params, limit, (page - 1) * limit]);
  res.json({ page, items: items.map(card) });
});

export function saleState(e, now) {
  if (e.status === 'cancelled') return 'cancelled';
  if (e.starts_at <= now) return 'ended';
  if (e.status === 'sold_out') return 'sold_out';
  if (e.sale_starts_at > now) return 'upcoming';
  if (e.sale_ends_at && e.sale_ends_at <= now) return 'closed';
  return 'on_sale';
}

// Overall state of a multi-show event: the "best" state among its shows
const STATE_RANK = ['on_sale', 'upcoming', 'sold_out', 'closed', 'ended', 'cancelled'];
const bestState = (states) => STATE_RANK.find((s) => states.includes(s)) || 'ended';

// Ticket tiers of a show, with seats left (expired holds count as free) and their zones
async function tiersOf(eventId) {
  const [tiers] = await pool.query(
    `SELECT t.id, t.name, t.price, t.color, t.description, t.sort_order,
            COUNT(evs.seat_id) AS seats_total,
            COALESCE(SUM(evs.status = 'available' OR (evs.status = 'held' AND evs.held_until < NOW())), 0) AS seats_available
     FROM ticket_tiers t
     LEFT JOIN event_seats evs ON evs.tier_id = t.id AND evs.event_id = t.event_id
     WHERE t.event_id = ? GROUP BY t.id ORDER BY t.sort_order`, [eventId]);
  const [zones] = await pool.query(
    `SELECT es.tier_id, es.zone_code, es.zone_name, vs.kind, es.seat_assignment
     FROM event_sections es JOIN venue_sections vs ON vs.id = es.section_id
     WHERE es.event_id = ? ORDER BY es.sort_order`, [eventId]);
  return tiers.map((t) => {
    const tz = zones.filter((z) => z.tier_id === t.id);
    return {
      ...t,
      kind: tz[0]?.kind ?? null,
      // Seat assignment of seated tiers: pick (customer chooses), random, payment_order (by payment order)
      assignment: tz[0]?.kind === 'seated' ? tz[0].seat_assignment : null,
      seats_total: Number(t.seats_total),
      seats_available: Number(t.seats_available),
      zones: tz.map(({ zone_code, zone_name, kind }) => ({ zone_code, zone_name, kind })),
    };
  });
}

const DETAIL_COLUMNS = `e.id, e.parent_id, e.title, e.slug, e.category, e.description, e.intro_images, e.starts_at, e.ends_at,
  e.doors_open_at, e.sale_starts_at, e.sale_ends_at, e.status, e.poster_url, e.accent_color, e.is_featured,
  e.max_tickets_per_order, e.allow_resale, e.resale_max_price_pct, e.organizer_id, NOW() AS server_now,
  v.id AS venue_id, v.name AS venue_name, v.venue_type, v.city AS venue_city,
  v.address_line AS venue_address, v.latitude AS venue_lat, v.longitude AS venue_lng, v.description AS venue_description`;

// GET /api/events/:key  (key = slug or id) -> detail page: info, shows + ticket tiers, artists, organizer, suggestions
// Opening with a show's slug returns the root event's page.
router.get('/:key', optionalAuth, async (req, res) => {
  const key = req.params.key;
  const id = /^\d+$/.test(key) ? Number(key) : -1;

  let [rows] = await pool.query(`SELECT ${DETAIL_COLUMNS} ${FROM} WHERE (e.slug = ? OR e.id = ?) AND e.status <> 'draft'`, [key, id]);
  if (rows[0]?.parent_id) [rows] = await pool.query(`SELECT ${DETAIL_COLUMNS} ${FROM} WHERE e.id = ?`, [rows[0].parent_id]);
  if (rows.length === 0) return res.status(404).json({ error: 'Không tìm thấy sự kiện' });
  const e = rows[0];
  const now = e.server_now;

  const [children] = await pool.query(
    `SELECT id, title, slug, starts_at, ends_at, doors_open_at, sale_starts_at, sale_ends_at, status, allow_resale
     FROM events WHERE parent_id = ? AND status <> 'draft' ORDER BY starts_at`, [e.id]);
  const showRows = children.length ? children : [e];
  const shows = [];
  for (const s of showRows) {
    const state = saleState(s, now);
    // Card members: can buy before the official sale opens
    const presale = state === 'upcoming' ? await presaleFor(pool, req.user?.id, s.id) : null;
    shows.push({
      id: s.id, title: s.title, slug: s.slug, starts_at: s.starts_at, ends_at: s.ends_at, doors_open_at: s.doors_open_at,
      sale_starts_at: s.sale_starts_at, sale_state: state, member_presale: presale, tiers: await tiersOf(s.id),
    });
  }
  // Membership plans with presale for this event (based on the first show)
  const memberPlans = await plansForEvent(pool, showRows[0].id);
  const [fav] = req.user
    ? await pool.query('SELECT 1 FROM favorites WHERE user_id = ? AND event_id = ?', [req.user.id, e.id]) : [[]];

  const [artists] = await pool.query(
    `SELECT a.id, a.name, a.slug, a.genre, a.bio, a.image_url, ea.is_headliner
     FROM event_artists ea JOIN artists a ON a.id = ea.artist_id
     WHERE ea.event_id = ? ORDER BY ea.is_headliner DESC, ea.sort_order`, [e.id]);

  let organizer = null;
  let sameOrganizer = [];
  if (e.organizer_id) {
    const [[o]] = await pool.query('SELECT id, slug, name, logo_url, description, is_verified FROM organizers WHERE id = ?', [e.organizer_id]);
    if (o) organizer = { ...o, is_verified: Boolean(o.is_verified) };
    const [same] = await pool.query(
      `SELECT ${CARD_COLUMNS} ${FROM}
       WHERE e.organizer_id = ? AND e.id <> ? AND e.parent_id IS NULL AND e.status <> 'draft'
       ORDER BY ended, e.starts_at LIMIT 8`, [e.organizer_id, e.id]);
    sameOrganizer = same.map(card);
  }
  // Suggestions: other events on sale, same category first
  const [suggestions] = await pool.query(
    `SELECT ${CARD_COLUMNS} ${FROM} WHERE ${LISTED} AND e.id <> ?
     ORDER BY (e.category = ?) DESC, e.starts_at LIMIT 8`, [e.id, e.category]);

  const prices = shows.flatMap((s) => s.tiers.map((t) => t.price));
  const {
    server_now: _now, venue_id, venue_name, venue_type, venue_city, venue_address, venue_lat, venue_lng, venue_description,
    organizer_id: _org, parent_id: _parent, ...event
  } = e;
  res.json({
    ...event,
    is_featured: Boolean(event.is_featured),
    intro_images: parseJson(event.intro_images) || [],
    allow_resale: children.length ? children.some((c) => c.allow_resale) : Boolean(event.allow_resale),
    sale_state: bestState(shows.map((s) => s.sale_state)),
    min_price: prices.length ? Math.min(...prices) : null,
    venue: {
      id: venue_id, name: venue_name, venue_type, city: venue_city, address_line: venue_address,
      latitude: venue_lat, longitude: venue_lng, description: venue_description,
    },
    artists: artists.map((a) => ({ ...a, is_headliner: Boolean(a.is_headliner) })),
    shows,
    member_plans: memberPlans,
    is_favorite: fav.length > 0,
    organizer,
    same_organizer: sameOrganizer,
    suggestions: suggestions.map(card),
  });
});

export default router;
