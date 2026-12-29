import { useEffect, useRef, useState } from 'react';
import { parseDT } from '../format.js';
import { tx } from '../i18n.jsx';

// Shared "concert night" UI pieces: tilt cards, equalizer, vinyl loader, split-flap countdown,
// and the poster color picker used to theme event pages.

const reduced = () => typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

// Wrapper that tilts toward the pointer and moves a holographic sheen (styles: .tilt / .holo in index.css)
export function Tilt({ as: Tag = 'div', className = '', children, max = 9, ...rest }) {
  const ref = useRef(null);
  const set = (vars) => { const el = ref.current; if (el) for (const [k, v] of Object.entries(vars)) el.style.setProperty(k, v); };
  const onMove = (e) => {
    if (reduced() || e.pointerType === 'touch') return;
    const r = ref.current.getBoundingClientRect();
    const px = (e.clientX - r.left) / r.width;
    const py = (e.clientY - r.top) / r.height;
    set({
      '--rx': `${(0.5 - py) * max}deg`, '--ry': `${(px - 0.5) * max}deg`,
      '--mx': `${px * 100}%`, '--my': `${py * 100}%`, '--hx': `${px * 100}%`, '--hy': `${py * 100}%`,
    });
  };
  const onLeave = () => set({ '--rx': '0deg', '--ry': '0deg' });
  return (
    <Tag ref={ref} onPointerMove={onMove} onPointerLeave={onLeave} className={`tilt relative ${className}`} {...rest}>
      {children}
      <span className="holo" aria-hidden="true" />
    </Tag>
  );
}

// Bouncing equalizer bars, "live" indicator
export function Equalizer({ className = 'h-3.5', color = 'bg-current' }) {
  return (
    <span className={`inline-flex items-end gap-[2px] ${className}`} aria-hidden="true">
      {[0, 0.25, 0.5, 0.15].map((d, i) => (
        <span key={i} className={`eq-bar block h-full w-[3px] rounded-sm ${color}`} style={{ animationDelay: `${-d}s`, animationDuration: `${0.7 + i * 0.13}s` }} />
      ))}
    </span>
  );
}

// Spinning vinyl record loader
export function VinylLoader({ label = tx('Đang tải…'), className = '' }) {
  return (
    <div role="status" className={`flex items-center gap-3 text-sm text-muted dark:text-muted-night ${className}`}>
      <svg viewBox="0 0 48 48" className="vinyl-spin h-10 w-10 shrink-0" aria-hidden="true">
        <circle cx="24" cy="24" r="23" fill="#111" />
        {[19, 16, 13].map((r) => <circle key={r} cx="24" cy="24" r={r} fill="none" stroke="#2c2c2c" strokeWidth="0.8" />)}
        <path d="M24 3a21 21 0 0 1 17 9" stroke="rgb(255 255 255 / .25)" strokeWidth="2" fill="none" strokeLinecap="round" />
        <circle cx="24" cy="24" r="8" fill="#E20A21" />
        <circle cx="24" cy="24" r="1.8" fill="#111" />
      </svg>
      <span>{label}</span>
    </div>
  );
}

function Flap({ value, label, small }) {
  const digits = String(value).padStart(2, '0').split('');
  return (
    <div className="flex flex-col items-center gap-1.5">
      <div className="flex gap-1">
        {digits.map((d, i) => (
          <span key={`${i}-${d}`} className={`flap flap-anim flex items-center justify-center rounded-md font-display text-white ${
            small ? 'h-11 w-7 text-2xl' : 'h-14 w-10 text-4xl sm:h-16 sm:w-11'}`}>
            {d}
          </span>
        ))}
      </div>
      <span className="text-[0.7rem] font-bold uppercase tracking-[0.2em] text-neutral-400">{label}</span>
    </div>
  );
}

// Split-flap countdown to a MySQL datetime string; calls onDone when it reaches zero
export function FlipCountdown({ to, onDone, className = '', small = false }) {
  const target = parseDT(to).getTime();
  const [left, setLeft] = useState(() => Math.max(0, target - Date.now()));
  useEffect(() => {
    const t = setInterval(() => {
      const l = Math.max(0, target - Date.now());
      setLeft(l);
      if (l === 0) { clearInterval(t); onDone?.(); }
    }, 1000);
    return () => clearInterval(t);
  }, [target, onDone]);
  const s = Math.floor(left / 1000);
  const parts = [
    [Math.floor(s / 86400), tx('Ngày')], [Math.floor(s / 3600) % 24, tx('Giờ')],
    [Math.floor(s / 60) % 60, tx('Phút')], [s % 60, tx('Giây')],
  ];
  return (
    <div className={`flex items-start justify-center ${small ? 'gap-1' : 'gap-2 sm:gap-3'} ${className}`} role="timer"
      aria-label={tx('Còn {d} ngày {h} giờ {m} phút', { d: parts[0][0], h: parts[1][0], m: parts[2][0] })}>
      {parts.map(([v, l], i) => (
        <div key={l} className={`flex items-start ${small ? 'gap-1' : 'gap-2 sm:gap-3'}`}>
          {i > 0 && <span className={`font-display text-neutral-500 ${small ? 'pt-1.5 text-xl' : 'pt-3 text-3xl'}`} aria-hidden="true">:</span>}
          <Flap value={v} label={l} small={small} />
        </div>
      ))}
    </div>
  );
}

// ---------- Poster colors ----------

const cache = new Map();
// Most saturated average color of an image (same-origin), as [r, g, b]; null if it cannot be read
function sampleColor(url) {
  if (cache.has(url)) return cache.get(url);
  const p = new Promise((resolve) => {
    const img = new Image();
    img.onload = () => {
      try {
        const c = document.createElement('canvas');
        c.width = 40; c.height = 40;
        const g = c.getContext('2d', { willReadFrequently: true });
        g.drawImage(img, 0, 0, 40, 40);
        const d = g.getImageData(0, 0, 40, 40).data;
        // Bucket pixels by hue, weight by saturation, pick the strongest bucket
        const buckets = Array.from({ length: 12 }, () => ({ w: 0, r: 0, g: 0, b: 0 }));
        for (let i = 0; i < d.length; i += 4) {
          const r = d[i], gg = d[i + 1], b = d[i + 2];
          const mx = Math.max(r, gg, b), mn = Math.min(r, gg, b);
          const sat = mx ? (mx - mn) / mx : 0;
          const lum = mx / 255;
          if (sat < 0.25 || lum < 0.18) continue;
          let h = 0;
          if (mx === r) h = ((gg - b) / (mx - mn)) % 6; else if (mx === gg) h = (b - r) / (mx - mn) + 2; else h = (r - gg) / (mx - mn) + 4;
          const k = Math.floor((((h * 60) + 360) % 360) / 30);
          const w = sat * sat * lum;
          const bk = buckets[k];
          bk.w += w; bk.r += r * w; bk.g += gg * w; bk.b += b * w;
        }
        const best = buckets.reduce((a, b) => (b.w > a.w ? b : a));
        resolve(best.w > 1 ? [best.r / best.w, best.g / best.w, best.b / best.w].map(Math.round) : null);
      } catch { resolve(null); }
    };
    img.onerror = () => resolve(null);
    img.src = url;
  });
  cache.set(url, p);
  return p;
}

const hex = (rgb) => `#${rgb.map((v) => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, '0')).join('')}`;
const parseHex = (h) => (/^#?[0-9a-f]{6}$/i.test(h || '') ? [0, 2, 4].map((i) => parseInt(h.replace('#', '').slice(i, i + 2), 16)) : null);
const lum = ([r, g, b]) => (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255;

// Theme for an event page from its poster: { color, soft (light enough for text on dark), onColor (button text) }
export function usePosterTheme(sources, fallbackHex) {
  const [rgb, setRgb] = useState(() => parseHex(fallbackHex));
  const key = sources.filter(Boolean).join('|');
  useEffect(() => {
    let alive = true;
    (async () => {
      for (const url of sources.filter(Boolean)) {
        if (url.endsWith('.gif')) continue; // the shared default image is not event specific
        const c = await sampleColor(url); // eslint-disable-line no-await-in-loop
        if (c) { if (alive) setRgb(c); return; }
      }
    })();
    return () => { alive = false; };
  }, [key]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!rgb) return null;
  // Keep the poster's hue but clamp lightness/saturation for each use, so dull or very dark posters still give a lively accent
  const [h, sat, l] = toHsl(rgb);
  const button = fromHsl(h, Math.max(sat, 0.5), Math.min(0.6, Math.max(l, 0.42)));
  const soft = fromHsl(h, Math.max(sat, 0.6), Math.max(l, 0.72)); // text on dark panels
  const deep = fromHsl(h, Math.max(sat, 0.5), Math.min(l, 0.32)); // text on white
  return { color: hex(button), soft: hex(soft), deep: hex(deep), glow: `rgb(${button.map(Math.round).join(' ')} / 0.45)`, onColor: lum(button) > 0.55 ? '#121212' : '#ffffff' };
}

function toHsl([r, g, b]) {
  const [R, G, B] = [r / 255, g / 255, b / 255];
  const mx = Math.max(R, G, B), mn = Math.min(R, G, B), l = (mx + mn) / 2, d = mx - mn;
  if (!d) return [0, 0, l];
  const s = d / (1 - Math.abs(2 * l - 1));
  const h = mx === R ? ((G - B) / d) % 6 : mx === G ? (B - R) / d + 2 : (R - G) / d + 4;
  return [(h * 60 + 360) % 360, Math.min(1, s), l];
}

function fromHsl(h, s, l) {
  const c = (1 - Math.abs(2 * l - 1)) * s, x = c * (1 - Math.abs(((h / 60) % 2) - 1)), m = l - c / 2;
  const [r, g, b] = h < 60 ? [c, x, 0] : h < 120 ? [x, c, 0] : h < 180 ? [0, c, x] : h < 240 ? [0, x, c] : h < 300 ? [x, 0, c] : [c, 0, x];
  return [(r + m) * 255, (g + m) * 255, (b + m) * 255];
}
