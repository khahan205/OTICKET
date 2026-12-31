// Math for the view from a seat. Independent of three.js so it is easy to test.
// Seat coordinates (API): x to the right, y away from the stage, z height, in meters, origin at the middle of the stage front edge.

export const SEATED_EYE = 1.2;   // eye height above the seat (seated person)
export const STANDING_EYE = 1.65;

// Direction a seat faces [fx, fy] (normalized). Default [0, -1] = straight at the stage.
const unit = (f) => {
  if (!f) return [0, -1];
  const len = Math.hypot(f[0], f[1]) || 1;
  return [f[0] / len, f[1] / len];
};

// Flatten zones into one seat list
export function flattenZones(zones) {
  const out = [];
  for (const z of zones) {
    const facing = unit(z.facing);
    for (const s of z.seats) {
      out.push({
        id: s[0], label: s[1], x: s[2], y: s[3], st: s[4], z: s[5] ?? 0, facing,
        zone_code: z.zone_code, zone_name: z.zone_name, kind: z.kind,
        tier_name: z.tier_name, price: z.price, color: z.color,
      });
    }
  }
  return out;
}

// The grounds of the biggest shows are larger than their seatmap drawings (tens of thousands of people). Rather than
// moving every seat, people are drawn smaller there: everything around them gets that much bigger.
const PERSON_SCALE = { volcano: 0.7, castle: 0.68 };
export const personScale = (venue) => PERSON_SCALE[venue?.set] || 1;

// Eye position in three.js coordinates: X = x, Y = height, Z = API y (away from the stage toward +Z)
export function eyeOf(seat, scale = 1) {
  return { x: seat.x, y: seat.z + (seat.kind === 'standing' ? STANDING_EYE : SEATED_EYE) * scale, z: seat.y };
}

// Rotation (yaw around Y, pitch up/down) to look at the middle of the stage from the eye position
export function baseAngles(eye, stage) {
  const dx = (stage.x || 0) - eye.x;
  const dy = stage.height + 1.8 - eye.y;
  const dz = -stage.depth / 2 - eye.z;
  return { yaw: Math.atan2(-dx, -dz), pitch: Math.atan2(dy, Math.hypot(dx, dz)) };
}

export const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
export const MAX_YAW_OFFSET = (105 * Math.PI) / 180;
export const MIN_PITCH = (-50 * Math.PI) / 180;
export const MAX_PITCH = (60 * Math.PI) / 180;

// "Neighbor" seat in a direction, relative to the zone's facing (works for rotated blocks too):
// front = row ahead, back = row behind, left/right = the seated person's left/right. Only within the same zone.
function dirVector(seat, dir) {
  const [fx, fy] = seat.facing || [0, -1];
  if (dir === 'front') return [fx, fy];
  if (dir === 'back') return [-fx, -fy];
  if (dir === 'right') return [-fy, fx];
  return [fy, -fx];
}
export function neighbor(seats, seat, dir) {
  const [dx, dy] = dirVector(seat, dir);
  let best = null;
  let bestScore = Infinity;
  for (const c of seats) {
    if (c.zone_code !== seat.zone_code || c.id === seat.id) continue;
    const mx = c.x - seat.x;
    const my = c.y - seat.y;
    const along = mx * dx + my * dy;
    if (along < 0.2) continue;
    const across = Math.abs(mx * dy - my * dx);
    const score = along + across * 3;
    if (score < bestScore) { bestScore = score; best = c; }
  }
  return best;
}

// Default seat of a zone: the seat closest to the zone's center
export function centerSeat(seats, zoneCode) {
  const inZone = seats.filter((s) => s.zone_code === zoneCode);
  if (!inZone.length) return null;
  const cx = inZone.reduce((a, s) => a + s.x, 0) / inZone.length;
  const cy = inZone.reduce((a, s) => a + s.y, 0) / inZone.length;
  return inZone.reduce((b, s) => (Math.hypot(s.x - cx, s.y - cy) < Math.hypot(b.x - cx, b.y - cy) ? s : b));
}

// Seat closest to a point (x, y), used when clicking the minimap
export function nearestSeat(seats, x, y, maxDist = 2.5) {
  let best = null;
  let bd = maxDist;
  for (const s of seats) {
    const d = Math.hypot(s.x - x, s.y - y);
    if (d < bd) { bd = d; best = s; }
  }
  return best;
}
