// Import a layout file (database/layouts/*.json) into the database: organizer, venue, sections + seats,
// event (with its shows), ticket tiers, artists.
// Run:  cd backend && npm run import-layout -- ../database/layouts/<file name>.json
// Running again with the same file DELETES and recreates that event + venue (only if it has no orders yet).
import fs from 'node:fs';
import path from 'node:path';
import { pool } from '../src/db.js';
import { withTx } from '../src/http.js';
import { fillPolygon, gridSeats, pxToM, stageToMeters } from '../src/layout.js';
import { migrate } from '../src/migrate.js';

const file = process.argv[2];
if (!file) {
  console.error('Cách dùng: npm run import-layout -- ../database/layouts/<tên file>.json');
  process.exit(1);
}
const L = JSON.parse(fs.readFileSync(path.resolve(file), 'utf8'));
const E = L.event;
const j = (v) => (v == null ? null : JSON.stringify(v));

// Seat assignment for seated sections: "pick" (customer chooses, default), "random", "payment_order" (by payment order).
// Set per section ("assignment" in sections) or for the whole event ("seat_assignment" in event).
const ASSIGNMENTS = ['pick', 'random', 'payment_order'];
const assignmentOf = (s) => (s.kind === 'standing' ? 'pick' : s.assignment || E.seat_assignment || 'pick');

function check() {
  const tierNames = new Set(L.tiers.map((t) => t.name));
  const codes = new Set();
  for (const s of L.sections) {
    if (codes.has(s.code)) throw new Error(`Trùng mã khu: ${s.code}`);
    codes.add(s.code);
    if (!tierNames.has(s.tier)) throw new Error(`Khu ${s.code} dùng hạng vé "${s.tier}" nhưng không có trong "tiers"`);
    if (!s.grid && (!Array.isArray(s.polygon) || s.polygon.length < 3)) throw new Error(`Khu ${s.code} cần đa giác ít nhất 3 điểm (hoặc "grid")`);
    const mode = assignmentOf(s);
    if (!ASSIGNMENTS.includes(mode)) throw new Error(`Khu ${s.code}: "assignment" phải là ${ASSIGNMENTS.join(' / ')}`);
  }
  if (!E.shows?.length) throw new Error('Cần ít nhất một suất diễn trong event.shows');
}

// Generate seats for every section (nothing written yet) and print the counts for checking
function buildSections() {
  return L.sections.map((s, i) => {
    // Fixed grid (meters): exact rows / seats per row / numbering direction instead of filling a polygon
    if (s.grid) {
      const { seats, outline } = gridSeats(s.grid, s.kind);
      return { ...s, sort: i + 1, outline, facing: s.facing || [0, -1], seats };
    }
    const outline = s.polygon.map((p) => pxToM(p, L.image));
    const facing = s.facing || [0, -1];
    const seats = fillPolygon(outline, {
      kind: s.kind, facing, seatPitch: s.spacing[0], rowPitch: s.spacing[1], base: s.base ?? 0, rise: s.rise ?? 0,
    });
    if (!seats.length) throw new Error(`Khu ${s.code} không chứa được ghế nào (đa giác quá nhỏ hoặc spacing quá lớn)`);
    return { ...s, sort: i + 1, outline, facing, seats };
  });
}

async function removeOld(conn) {
  const slugs = [E.slug, ...E.shows.map((s) => s.slug)];
  const [old] = await conn.query('SELECT id, venue_id FROM events WHERE slug IN (?)', [slugs]);
  if (old.length) {
    const ids = old.map((e) => e.id);
    const [[{ n }]] = await conn.query('SELECT COUNT(*) AS n FROM orders WHERE event_id IN (?)', [ids]);
    if (n > 0) throw new Error(`Sự kiện đã có ${n} đơn hàng, không xóa để nạp lại được. Hãy đổi slug trong file layout.`);
    await conn.query('DELETE FROM events WHERE id IN (?) AND parent_id IS NOT NULL', [ids]);
    await conn.query('DELETE FROM events WHERE id IN (?)', [ids]);
  }
  const [venues] = await conn.query('SELECT id FROM venues WHERE name = ?', [L.venue.name]);
  for (const v of venues) {
    const [[{ n }]] = await conn.query('SELECT COUNT(*) AS n FROM events WHERE venue_id = ?', [v.id]);
    if (n > 0) throw new Error(`Địa điểm "${L.venue.name}" đang được sự kiện khác dùng. Hãy đổi venue.name trong file layout.`);
    await conn.query('DELETE FROM venues WHERE id = ?', [v.id]);
  }
}

async function main() {
  check();
  await migrate(); // old database: add any missing columns/tables first
  const sections = buildSections();
  const stage = stageToMeters(L.stage, L.image);

  const summary = await withTx(async (conn) => {
    await removeOld(conn);

    // Organizer (reused if the slug already exists)
    const o = L.organizer;
    await conn.query(
      `INSERT INTO organizers (slug, name, logo_url, description, is_verified) VALUES (?, ?, ?, ?, ?)
       ON DUPLICATE KEY UPDATE name = VALUES(name), logo_url = VALUES(logo_url), description = VALUES(description), is_verified = VALUES(is_verified)`,
      [o.slug, o.name, o.logo_url ?? null, o.description ?? null, o.verified ? 1 : 0]);
    const [[{ id: organizerId }]] = await conn.query('SELECT id FROM organizers WHERE slug = ?', [o.slug]);

    // Venue + sections + seats
    const v = L.venue;
    const [vr] = await conn.query(
      `INSERT INTO venues (name, venue_type, city, address_line, latitude, longitude, description, stage_config)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      [v.name, v.venue_type, v.city, v.address_line ?? null, v.latitude ?? null, v.longitude ?? null, v.description ?? null, j(stage)]);
    const venueId = vr.insertId;
    for (const s of sections) {
      const [sr] = await conn.query(
        'INSERT INTO venue_sections (venue_id, code, name, kind, layout, sort_order) VALUES (?, ?, ?, ?, ?, ?)',
        [venueId, s.code, s.name, s.kind, j({ outline: s.outline, facing: s.facing }), s.sort]);
      s.id = sr.insertId;
      await conn.query('INSERT INTO seats (section_id, row_label, seat_number, x, y, z) VALUES ?',
        [s.seats.map((t) => [s.id, t.row_label, t.seat_number, t.x, t.y, t.z])]);
      const [rows] = await conn.query('SELECT id, row_label, seat_number FROM seats WHERE section_id = ?', [s.id]);
      s.seatIds = rows;
    }

    // Artists (reused if the slug already exists)
    const artistIds = [];
    for (const a of E.artists || []) {
      await conn.query(
        `INSERT INTO artists (name, slug, genre, bio, image_url) VALUES (?, ?, ?, ?, ?)
         ON DUPLICATE KEY UPDATE name = VALUES(name)`, [a.name, a.slug, a.genre ?? null, a.bio ?? null, a.image_url ?? null]);
      const [[{ id }]] = await conn.query('SELECT id FROM artists WHERE slug = ?', [a.slug]);
      artistIds.push([id, a.headliner === false ? 0 : 1]);
    }

    const shows = [...E.shows].sort((a, b) => a.starts_at.localeCompare(b.starts_at));
    const common = [E.category, venueId, organizerId, E.sale_starts_at, E.status || 'on_sale', E.poster_url ?? null,
      E.accent_color ?? null, E.max_tickets_per_order ?? 6, E.allow_resale ? 1 : 0, E.resale_max_price_pct ?? 100];
    const insertEvent = (parentId, ev, extra) => conn.query(
      `INSERT INTO events (parent_id, title, slug, description, intro_images, starts_at, ends_at, doors_open_at, stage_layout, is_featured,
                           category, venue_id, organizer_id, sale_starts_at, status, poster_url, accent_color,
                           max_tickets_per_order, allow_resale, resale_max_price_pct)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [parentId, ev.title, ev.slug, extra.description, extra.intro, ev.starts_at, ev.ends_at ?? null, ev.doors_open_at ?? null,
        extra.stage, extra.featured, ...common]);

    // Root event (the page shown). With a single show, the root event is that show.
    const single = shows.length === 1;
    const [pr] = await insertEvent(null, single ? { ...shows[0], title: E.title, slug: E.slug } : {
      title: E.title, slug: E.slug, starts_at: shows[0].starts_at, ends_at: shows.at(-1).ends_at ?? shows.at(-1).starts_at,
    }, { description: E.description ?? null, intro: j(E.intro_images), stage: single ? j(stage) : null, featured: E.is_featured ? 1 : 0 });
    const parentId = pr.insertId;
    for (const [i, [aid, head]] of artistIds.entries()) {
      await conn.query('INSERT INTO event_artists (event_id, artist_id, is_headliner, sort_order) VALUES (?, ?, ?, ?)', [parentId, aid, head, i + 1]);
    }

    // Each show: ticket tiers, sections on sale, status of every seat
    const showIds = [];
    for (const show of shows) {
      let eventId = parentId;
      if (!single) {
        const [cr] = await insertEvent(parentId, show, { description: null, intro: null, stage: j(stage), featured: 0 });
        eventId = cr.insertId;
      }
      showIds.push(eventId);
      const tierId = {};
      for (const [i, t] of L.tiers.entries()) {
        const [tr] = await conn.query(
          'INSERT INTO ticket_tiers (event_id, name, price, color, description, sort_order) VALUES (?, ?, ?, ?, ?, ?)',
          [eventId, t.name, t.price, t.color, t.description ?? null, i + 1]);
        tierId[t.name] = tr.insertId;
      }
      for (const s of sections) {
        const pattern = s.label || (s.kind === 'standing' ? `${s.name} · {row}-{seat}` : `${s.name} · Hàng {row} · Ghế {seat}`);
        await conn.query(
          `INSERT INTO event_sections (event_id, section_id, tier_id, zone_code, zone_name, label_pattern, seat_assignment, sort_order)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?)`, [eventId, s.id, tierId[s.tier], s.code, s.name, pattern, assignmentOf(s), s.sort]);
        // seat_pad: zero-pad seat numbers in labels (2 -> "A01")
        const seatNo = (n) => String(n).padStart(s.seat_pad || 0, '0');
        const label = (r) => pattern.replaceAll('{zone}', s.code).replaceAll('{row}', r.row_label).replaceAll('{seat}', seatNo(r.seat_number));
        await conn.query('INSERT INTO event_seats (event_id, seat_id, tier_id, seat_label) VALUES ?',
          [s.seatIds.map((r) => [eventId, r.id, tierId[s.tier], label(r)])]);
      }
    }
    return { parentId, showIds, venueId };
  });

  console.log(`Đã nạp "${E.title}" (id ${summary.parentId}), suất diễn: ${summary.showIds.join(', ')}, địa điểm id ${summary.venueId}`);
  let total = 0;
  for (const s of sections) {
    total += s.seats.length;
    const mode = s.kind === 'seated' && assignmentOf(s) !== 'pick' ? `  (xếp ghế: ${assignmentOf(s)})` : '';
    console.log(`  ${s.code.padEnd(6)} ${s.name.padEnd(24)} ${s.kind.padEnd(9)} ${String(s.seats.length).padStart(5)} chỗ${mode}`);
  }
  console.log(`  Tổng: ${total} chỗ mỗi suất diễn`);
}

try {
  await main();
} catch (err) {
  console.error(`\nLỗi: ${err.message}`);
  process.exitCode = 1;
} finally {
  await pool.end();
}
