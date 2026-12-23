// MEMBER PRESALE
// A membership plan belongs to an organizer (organizer_id) or an artist (artist_id) and has presale_hours > 0.
// Holders of a valid card can buy tickets for matching events presale_hours hours before the official sale opens.

// Plans that apply to one show (eventId) — based on the show's organizer and the root event's artists.
const PLAN_MATCH = `p.is_active = 1 AND p.presale_hours > 0 AND (
  p.organizer_id = (SELECT organizer_id FROM events WHERE id = ?)
  OR p.artist_id IN (SELECT ea.artist_id FROM event_artists ea
                     WHERE ea.event_id = (SELECT COALESCE(parent_id, id) FROM events WHERE id = ?)))`;

/**
 * A person's presale access for one show.
 * Returns null if none, or { hours, opens_at, open } (open = presale has started).
 */
export async function presaleFor(conn, userId, eventId) {
  if (!userId) return null;
  const [[r]] = await conn.query(
    `SELECT MAX(p.presale_hours) AS hours FROM memberships m JOIN membership_plans p ON p.id = m.plan_id
     WHERE m.user_id = ? AND m.expires_at > NOW() AND ${PLAN_MATCH}`, [userId, eventId, eventId]);
  if (!r?.hours) return null;
  const [[t]] = await conn.query(
    `SELECT DATE_SUB(sale_starts_at, INTERVAL ? HOUR) AS opens_at,
            DATE_SUB(sale_starts_at, INTERVAL ? HOUR) <= NOW() AS open
     FROM events WHERE id = ?`, [r.hours, r.hours, eventId]);
  return { hours: r.hours, opens_at: t.opens_at, open: Boolean(t.open) };
}

// Plans with presale access for one show (to promote on the event page)
export async function plansForEvent(conn, eventId) {
  const [rows] = await conn.query(
    `SELECT p.slug, p.name, p.owner_name, p.price, p.duration_months, p.presale_hours, p.color
     FROM membership_plans p WHERE ${PLAN_MATCH} ORDER BY p.presale_hours DESC`, [eventId, eventId]);
  return rows;
}
