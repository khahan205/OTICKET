import { tx, tmap } from '../i18n.jsx';
// Ticket rush simulation (front-end only): waiting-room pass and seats "taken" by simulated rival buyers.
// Everything lives in sessionStorage, so a new browser session starts a fresh rush.

const PASS_KEY = (key) => `oticket.rush.pass.${key}`;
const GHOST_KEY = (key) => `oticket.rush.ghosts.${key}`;

export const SELECT_WINDOW = 8 * 60; // seconds a buyer may spend choosing seats after leaving the queue

// Difficulty presets. The real purchase flow uses 'normal'; the practice mode lets the buyer choose.
//  queue: crowd multiplier and duration range (ms); rivals: delay range between rival purchases (ms) while picking
//  cap: share of free seats rivals may take; select / hold: time limits (s); conflict: chance a hold loses a seat
//  to a faster buyer; payFail: chance the first payment attempt is dropped by an overloaded gateway
export const DIFFICULTY = tmap({
  easy: { label: 'Dễ', note: 'Hàng chờ ngắn, ít người tranh ghế', queue: 0.5, dur: [9000, 13000], rivals: [3000, 5000], cap: 0.25, select: 10 * 60, hold: 10 * 60, conflict: 0, payFail: 0 },
  normal: { label: 'Thường', note: 'Giống một đợt mở bán bình thường', queue: 1, dur: [16000, 26000], rivals: [1800, 4400], cap: 0.45, select: 8 * 60, hold: 10 * 60, conflict: 0.12, payFail: 0 },
  hard: { label: 'Khó', note: 'Concert hot: ghế đẹp hết rất nhanh, cổng thanh toán quá tải', queue: 2, dur: [24000, 34000], rivals: [800, 1900], cap: 0.65, select: 5 * 60, hold: 6 * 60, conflict: 0.25, payFail: 0.3 },
  insane: { label: 'Siêu khó', note: 'Như ngày mở bán của siêu sao: vài phút là cháy vé', queue: 4, dur: [32000, 44000], rivals: [350, 900], cap: 0.85, select: 3 * 60, hold: 4 * 60, conflict: 0.4, payFail: 0.5 },
});

function read(k) {
  try { return JSON.parse(sessionStorage.getItem(k)); } catch { return null; }
}
function write(k, v) {
  try { sessionStorage.setItem(k, JSON.stringify(v)); } catch { /* storage full or disabled */ }
}

// Seconds left on the buyer's selection window, or 0 if they have no valid pass.
export function passLeft(key) {
  const p = read(PASS_KEY(key));
  return p?.until ? Math.max(0, Math.round((p.until - Date.now()) / 1000)) : 0;
}
export function grantPass(key, seconds = SELECT_WINDOW) {
  write(PASS_KEY(key), { until: Date.now() + seconds * 1000 });
}
export function dropPass(key) {
  try { sessionStorage.removeItem(PASS_KEY(key)); } catch { /* ignore */ }
}

export function loadGhosts(key) {
  const a = read(GHOST_KEY(key));
  return new Set(Array.isArray(a) ? a : []);
}
export function saveGhosts(key, set) {
  write(GHOST_KEY(key), [...set]);
}

// Queue length scales with venue size: big arenas draw far bigger crowds.
export function queueSize(totalSeats, mult = 1) {
  const base = Math.min(9000 * mult, Math.max(400, totalSeats * (0.9 + Math.random() * 0.8)) * mult);
  return Math.round(base / 10) * 10 + Math.floor(Math.random() * 10);
}

// Apply ghost seats to the zones from the API (status 1 = taken). Only zones that changed get new objects.
export function withGhosts(zones, ghosts) {
  if (!ghosts.size) return zones;
  return zones.map((z) => {
    if (!z.seats.some((s) => ghosts.has(s[0]) && s[4] === 0)) return z;
    return { ...z, seats: z.seats.map((s) => (s[4] === 0 && ghosts.has(s[0]) ? [s[0], s[1], s[2], s[3], 1, s[5]] : s)) };
  });
}

const pick = (arr) => arr[Math.floor(Math.random() * arr.length)];

// One rival purchase. Rivals favor the zone the buyer is looking at and the seats closest to the stage.
// Returns { ids, zone } or null when nothing is left to take.
export function rivalPurchase(zones, ghosts, { focus, protect, maxPer = 4 }) {
  const candidates = [];
  for (const z of zones) {
    const free = z.seats.filter((s) => s[4] === 0 && !ghosts.has(s[0]) && !protect.has(s[0]));
    if (!free.length) continue;
    // Weight: remaining stock, a bit more for pricier zones, a lot more for the zone in focus
    const w = Math.sqrt(free.length) * (1 + (z.price || 0) / 2_000_000) * (z.zone_code === focus ? 4 : 1);
    candidates.push({ z, free, w });
  }
  if (!candidates.length) return null;
  let r = Math.random() * candidates.reduce((a, c) => a + c.w, 0);
  const c = candidates.find((x) => (r -= x.w) <= 0) || candidates[candidates.length - 1];

  const n = Math.min(c.free.length, 1 + Math.floor(Math.random() ** 1.6 * maxPer));
  // Best seats first: sort by distance to the stage front and take a run of neighbours from the top third
  const sorted = [...c.free].sort((a, b) => Math.hypot(a[2], a[3]) - Math.hypot(b[2], b[3]));
  const top = sorted.slice(0, Math.max(n, Math.ceil(sorted.length / 3)));
  const start = pick(top);
  const ids = [start[0]];
  if (n > 1) {
    const near = c.free
      .filter((s) => s[0] !== start[0])
      .sort((a, b) => Math.hypot(a[2] - start[2], a[3] - start[3]) - Math.hypot(b[2] - start[2], b[3] - start[3]));
    for (const s of near.slice(0, n - 1)) ids.push(s[0]);
  }
  return { ids, zone: c.z };
}

const NAMES = ['Minh', 'Linh', 'Huy', 'Trang', 'Khoa', 'Vy', 'Nam', 'Thảo', 'Duy', 'Ngân', 'Phúc', 'Hân', 'Tú', 'My', 'Bảo', 'Quỳnh'];
export const rivalName = () => `${pick(NAMES)} ***${Math.floor(Math.random() * 900 + 100)}`;

// Practice history (localStorage): the latest runs, newest first
const HISTORY_KEY = 'oticket.practice.history';
export function practiceHistory() {
  try { const a = JSON.parse(localStorage.getItem(HISTORY_KEY)); return Array.isArray(a) ? a : []; } catch { return []; }
}
export function savePractice(run) {
  try { localStorage.setItem(HISTORY_KEY, JSON.stringify([run, ...practiceHistory()].slice(0, 30))); } catch { /* ignore */ }
}

// "1 phút 05 giây" style duration for practice results
export function formatDuration(sec) {
  const s = Math.max(0, Math.round(sec));
  const m = Math.floor(s / 60);
  return m ? tx('{m} phút {v0} giây', { m, v0: String(s % 60).padStart(2, '0') }) : tx('{s} giây', { s });
}

export const GRADE_STYLE = {
  S: 'bg-gradient-to-br from-[#FFD54F] to-[#FF8F00] text-ink',
  A: 'bg-brand text-white',
  B: 'bg-[#29B6F6] text-ink',
  C: 'bg-[#B0BEC5] text-ink',
  D: 'bg-[#8D6E63] text-white',
  F: 'bg-[#E53935] text-white',
};

// Grade a finished run from the active time (seat picking to payment; the queue is pure luck) relative to the
// time the difficulty allows, with small penalties for lost seats and payment retries.
export function gradeRun({ ok, active, lost = 0, retries = 0 }, cfg) {
  if (!ok) return 'F';
  const r = active / (cfg.select + cfg.hold) + lost * 0.03 + retries * 0.02;
  return r < 0.12 ? 'S' : r < 0.22 ? 'A' : r < 0.38 ? 'B' : r < 0.6 ? 'C' : 'D';
}
