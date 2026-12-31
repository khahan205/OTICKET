import * as THREE from 'three';

// Scripted 3D concert: the show is cut into parts that stretch to the length of the song,
// and the lights flash on the beat (the page cannot hear the music, so the tempo is set in BPM).
// showAt(seconds, duration, bpm) -> { state for venueScene.setShow, part }

export const DEFAULT_LENGTH = 150; // seconds, when no song is linked
export const DEFAULT_BPM = 120;

const SALVO = 7; // seconds of fireworks that open a part with `salvo`

// [start fraction, name (Vietnamese, translated with tx() when shown), settings]
export const PART_NAMES = ['Mở màn', 'Khởi động', 'Tăng tốc', 'Bùng nổ', 'Lắng đọng', 'Cao trào', 'Kết màn'];
const PARTS = [
  [0, 'Mở màn', { level: 0.08, speed: 0.4, beat: 0 }],
  [0.06, 'Khởi động', { level: 0.45, speed: 0.8, beat: 0.35, salvo: 1.2 }],
  [0.25, 'Tăng tốc', { level: [0.45, 0.85], speed: [0.9, 1.6], beat: 0.6, flames: 'wave', strobeTail: 2 }],
  [0.32, 'Bùng nổ', { level: 1, speed: 1.8, beat: 1, lasers: true, sparks: 'bars', flames: 'mix', salvo: 1.6, tint: true }],
  [0.55, 'Lắng đọng', { level: 0.3, speed: 0.6, beat: 0.2 }],
  [0.68, 'Cao trào', { level: 1, speed: 2, beat: 1, lasers: true, sparks: 'bars', flames: 'mix', salvo: 2, fireworks: 1.1, tint: true, strobe: 'downbeat' }],
  [0.92, 'Kết màn', { level: [1, 0.1], speed: [1.2, 0.4], beat: 0.4, salvo: 2.4, fireworks: 1.6 }],
];

const TINTS = [0xff2d55, 0x22d3ee, 0xa3e635, 0xfacc15, 0xa78bfa].map((c) => new THREE.Color(c));
const lerp = (v, k) => (Array.isArray(v) ? v[0] + (v[1] - v[0]) * k : v);

export function showAt(time, duration, bpm = DEFAULT_BPM) {
  const D = Number.isFinite(duration) && duration > 20 ? duration : DEFAULT_LENGTH;
  const f = Math.min(Math.max(time / D, 0), 1);
  let i = PARTS.length - 1;
  while (i > 0 && f < PARTS[i][0]) i -= 1;
  const [start, name, cfg] = PARTS[i];
  const end = i + 1 < PARTS.length ? PARTS[i + 1][0] : 1;
  const k = (f - start) / Math.max(end - start, 1e-6); // progress inside this part, 0..1
  const left = (end - f) * D; // seconds until the next part

  const beats = (time * bpm) / 60;
  const inBeat = beats % 1;
  const bar = Math.floor(beats / 4);
  const beat = Math.floor(beats % 4);
  const since = (f - start) * D; // seconds since the part began
  const opening = Boolean(cfg.salvo) && since < SALVO;
  // flames: everything on the first beats of a part, then every second bar ("mix": all together and running in turn)
  let flames = null;
  if (opening && since < 1.6) flames = 'all';
  else if (cfg.flames === 'wave' && bar % 2 === 0) flames = 'wave';
  else if (cfg.flames === 'mix' && bar % 4 === 0 && beat < 2) flames = 'all';
  else if (cfg.flames === 'mix' && bar % 4 === 2) flames = 'wave';
  const pulse = Math.exp(-inBeat * 6); // sharp flash right on the beat, fading before the next one

  return {
    part: name,
    index: i,
    state: {
      level: lerp(cfg.level, k),
      speed: lerp(cfg.speed, k),
      beat: pulse * cfg.beat,
      lasers: Boolean(cfg.lasers),
      // cold sparks on the first two beats of every 4th bar
      sparks: cfg.sparks === 'bars' ? bar % 4 === 0 && beats % 4 < 2 : false,
      flames,
      step: Math.floor(beats),
      fireworks: opening ? cfg.salvo : (cfg.fireworks || 0),
      strobe: (cfg.strobeTail && left < cfg.strobeTail) || (cfg.strobe === 'downbeat' && bar % 8 === 7),
      tint: cfg.tint ? TINTS[Math.floor(bar / 2) % TINTS.length] : null,
    },
  };
}

// "https://www.youtube.com/watch?v=ID", "https://youtu.be/ID", ".../shorts/ID", ".../embed/ID" or the bare ID
export function youtubeId(text = '') {
  const t = text.trim();
  if (/^[\w-]{11}$/.test(t)) return t;
  const m = t.match(/(?:youtu\.be\/|[?&]v=|\/shorts\/|\/embed\/|\/live\/)([\w-]{11})/);
  return m ? m[1] : null;
}

export const formatClock = (s) => {
  const v = Math.max(0, Math.floor(s || 0));
  return `${Math.floor(v / 60)}:${String(v % 60).padStart(2, '0')}`;
};
