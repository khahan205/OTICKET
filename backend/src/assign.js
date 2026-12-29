import crypto from 'node:crypto';

// SEAT ASSIGNMENT for seated sections where customers do not pick their own seat (event_sections.seat_assignment):
//   random        = drawn at random once payment succeeds
//   payment_order = whoever pays first gets better seats (rows closer to the stage, closer to the middle of the row)
//
// When holding, an order only temporarily holds a few seats at the END of the section ("placeholder" seats) to reserve the quantity.
// When payment succeeds, the order gets real seats chosen from: free seats + that order's own placeholder seats.
// Since placeholders always come from the end of the section, the good front seats stay free for whoever pays first.
// Tickets in the same order are seated together when possible (same row, consecutive seat numbers).

export const PLACEHOLDER_LABEL = 'Xếp ghế khi thanh toán';
// Standing zones have no numbered places: orders and tickets show "<zone> · Vé đứng"
export const STANDING_LABEL = 'Vé đứng';

// Placeholder order: rows farthest from the stage first (row A is closest to the stage; AA comes after Z)
export const PLACEHOLDER_ORDER = 'CHAR_LENGTH(s.row_label) DESC, s.row_label DESC, s.seat_number';

const rowCmp = (a, b) => a.length - b.length || (a < b ? -1 : a > b ? 1 : 0);

// Group seats by row, each row sorted by seat number
function byRow(cands) {
  const rows = new Map();
  for (const c of cands) {
    if (!rows.has(c.row_label)) rows.set(c.row_label, []);
    rows.get(c.row_label).push(c);
  }
  for (const r of rows.values()) r.sort((a, b) => a.seat_number - b.seat_number);
  return [...rows.entries()].sort(([a], [b]) => rowCmp(a, b));
}

// Runs of n consecutive seats in a row
function windows(row, n) {
  const out = [];
  for (let i = 0; i + n <= row.length; i += 1) {
    if (row[i + n - 1].seat_number - row[i].seat_number === n - 1) out.push(row.slice(i, i + n));
  }
  return out;
}

const randInt = (n) => crypto.randomInt(n);

/**
 * Choose n seats for one order.
 * cands: [{ seat_id, row_label, seat_number }] — assignable seats (free + this order's placeholders)
 * mids:  Map(row_label -> middle seat number), computed over ALL seats of the row (not only free ones)
 * Returns the chosen seats, or null if there are not enough.
 */
export function chooseSeats(cands, n, mode, mids, rand = randInt) {
  if (cands.length < n) return null;
  const rows = byRow(cands);
  const off = (c) => Math.abs(c.seat_number - (mids.get(c.row_label) ?? c.seat_number));

  if (mode === 'payment_order') {
    // The row closest to the stage with n adjacent seats; within the row pick the run closest to the middle
    for (const [, row] of rows) {
      const ws = windows(row, n);
      if (ws.length) {
        return ws.reduce((best, w) => (w.reduce((s, c) => s + off(c), 0) < best.reduce((s, c) => s + off(c), 0) ? w : best));
      }
    }
    // No adjacent seats: take the n best seats (by row, then closeness to the middle)
    return [...cands].sort((a, b) => rowCmp(a.row_label, b.row_label) || off(a) - off(b) || a.seat_number - b.seat_number).slice(0, n);
  }

  // random: pick a random run of n adjacent seats; if none, pick n random single seats
  const all = rows.flatMap(([, row]) => windows(row, n));
  if (all.length) return all[rand(all.length)];
  const pool = [...cands];
  for (let i = pool.length - 1; i > 0; i -= 1) { const j = rand(i + 1); [pool[i], pool[j]] = [pool[j], pool[i]]; }
  return pool.slice(0, n);
}

/**
 * Assign real seats to the order's tickets (called inside the transaction, right before marking them sold).
 * Updates event_seats (releases unused placeholders, holds the new seats) and order_items (seat_id, seat_label).
 */
export async function assignSeats(conn, orderId, eventId) {
  const [items] = await conn.query(
    `SELECT oi.id, oi.seat_id, s.section_id, es.seat_assignment AS mode
     FROM order_items oi
     JOIN seats s ON s.id = oi.seat_id
     JOIN venue_sections vs ON vs.id = s.section_id
     JOIN event_sections es ON es.event_id = ? AND es.section_id = s.section_id
     WHERE oi.order_id = ? AND vs.kind = 'seated' AND es.seat_assignment <> 'pick'
     ORDER BY s.section_id, oi.id`, [eventId, orderId]);
  if (!items.length) return;

  const sections = [...new Set(items.map((i) => i.section_id))];
  for (const sectionId of sections) {
    const mine = items.filter((i) => i.section_id === sectionId);
    // Lock this section: two orders paying at the same time in one section are assigned one after another
    await conn.query('SELECT 1 FROM event_sections WHERE event_id = ? AND section_id = ? FOR UPDATE', [eventId, sectionId]);
    const [cands] = await conn.query(
      `SELECT evs.seat_id, evs.seat_label, s.row_label, s.seat_number
       FROM event_seats evs JOIN seats s ON s.id = evs.seat_id
       WHERE evs.event_id = ? AND s.section_id = ?
         AND (evs.status = 'available' OR (evs.status = 'held' AND evs.held_by_order_id = ?))
       FOR UPDATE`, [eventId, sectionId, orderId]);
    const [midRows] = await conn.query(
      'SELECT row_label, (MIN(seat_number) + MAX(seat_number)) / 2 AS mid FROM seats WHERE section_id = ? GROUP BY row_label', [sectionId]);
    const mids = new Map(midRows.map((r) => [r.row_label, Number(r.mid)]));

    const chosen = chooseSeats(cands, mine.length, mine[0].mode, mids);
    if (!chosen) throw new Error('Không đủ ghế để xếp (ghế giữ chỗ của đơn đã mất)');

    // Tickets already holding a chosen seat keep it; the remaining tickets get the remaining chosen seats
    const chosenIds = new Set(chosen.map((c) => c.seat_id));
    const keep = new Set(mine.filter((i) => chosenIds.has(i.seat_id)).map((i) => i.seat_id));
    const fresh = chosen.filter((c) => !keep.has(c.seat_id));
    const moving = mine.filter((i) => !keep.has(i.seat_id));
    const labelOf = new Map(chosen.map((c) => [c.seat_id, c.seat_label]));
    for (const item of mine.filter((i) => keep.has(i.seat_id))) {
      await conn.query('UPDATE order_items SET seat_label = ? WHERE id = ?', [labelOf.get(item.seat_id), item.id]);
    }
    if (!moving.length) continue;

    await conn.query(
      `UPDATE event_seats SET status = 'available', held_by_order_id = NULL, held_until = NULL
       WHERE event_id = ? AND held_by_order_id = ? AND seat_id IN (?)`, [eventId, orderId, moving.map((i) => i.seat_id)]);
    const [claim] = await conn.query(
      `UPDATE event_seats SET status = 'held', held_by_order_id = ?, held_until = DATE_ADD(NOW(), INTERVAL 1 MINUTE)
       WHERE event_id = ? AND seat_id IN (?) AND status = 'available'`, [orderId, eventId, fresh.map((c) => c.seat_id)]);
    if (claim.affectedRows !== fresh.length) throw new Error('Xếp ghế thất bại do tranh chấp, vui lòng thử lại');
    for (const [k, item] of moving.entries()) {
      await conn.query('UPDATE order_items SET seat_id = ?, seat_label = ? WHERE id = ?', [fresh[k].seat_id, fresh[k].seat_label, item.id]);
    }
  }
}
