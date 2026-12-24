import { tmap } from '../i18n.jsx';
import { useEffect, useRef } from 'react';

// Seasonal overlay drawn on a full-screen canvas that ignores the mouse:
//   spring – falling peach and apricot blossom petals
//   summer – sun glow with slowly turning rays and floating light motes
//   autumn – falling maple leaves
//   winter – falling snow
// Seasons follow the Vietnamese calendar convention: Feb–Apr spring, May–Jul summer, Aug–Oct autumn, Nov–Jan winter.

export const SEASONS = tmap([
  { key: 'spring', label: 'Mùa xuân', icon: 'flower', effect: 'Cánh hoa rơi' },
  { key: 'summer', label: 'Mùa hè', icon: 'sun', effect: 'Nắng chiếu' },
  { key: 'autumn', label: 'Mùa thu', icon: 'leaf', effect: 'Lá phong rơi' },
  { key: 'winter', label: 'Mùa đông', icon: 'snow', effect: 'Tuyết rơi' },
]);

export function seasonOf(date = new Date()) {
  const m = date.getMonth() + 1;
  if (m >= 2 && m <= 4) return 'spring';
  if (m >= 5 && m <= 7) return 'summer';
  if (m >= 8 && m <= 10) return 'autumn';
  return 'winter';
}

const PETAL_COLORS = ['#FFC2D4', '#FFB0C6', '#FFD9E3', '#FFD54F', '#FFE38A'];
const LEAF_COLORS = ['#E4572E', '#F28C28', '#C0392B', '#F4B400', '#B5532A'];
// Maple leaf outline (unit radius), right half; mirrored for the left half
const LEAF_RIGHT = [[0, -1], [0.15, -0.55], [0.45, -0.75], [0.38, -0.35], [0.9, -0.45], [0.7, -0.1], [0.95, 0.1],
  [0.5, 0.25], [0.55, 0.55], [0.15, 0.4], [0.05, 0.72], [0.03, 1.05]];
const LEAF = [...LEAF_RIGHT, ...LEAF_RIGHT.slice(1).reverse().map(([x, y]) => [-x, y])];
const BASE_COUNT = { spring: 36, summer: 28, autumn: 26, winter: 110 };

const rand = (a, b) => a + Math.random() * (b - a);
const pick = (arr) => arr[Math.floor(Math.random() * arr.length)];

function spawn(kind, w, h, anywhere) {
  const p = {
    x: rand(0, w), y: anywhere ? rand(-h * 0.1, h) : rand(-60, -10),
    rot: rand(0, Math.PI * 2), phase: rand(0, Math.PI * 2),
  };
  if (kind === 'spring') Object.assign(p, { size: rand(5, 10), vy: rand(30, 60), vx: rand(10, 35), vr: rand(-1.5, 1.5), color: pick(PETAL_COLORS), alpha: rand(0.7, 0.95) });
  if (kind === 'autumn') Object.assign(p, { size: rand(9, 17), vy: rand(35, 70), vx: rand(-15, 15), vr: rand(-1.2, 1.2), color: pick(LEAF_COLORS), alpha: rand(0.75, 0.95) });
  if (kind === 'winter') {
    const big = Math.random() < 0.12;
    Object.assign(p, { size: big ? rand(5, 8) : rand(1.2, 3.4), big, vy: big ? rand(25, 45) : rand(30, 80), vx: rand(-10, 10), vr: rand(-0.6, 0.6), alpha: rand(0.55, 0.95) });
  }
  if (kind === 'summer') {
    Object.assign(p, { size: rand(1.5, 4.5), vy: rand(-12, -4), vx: rand(-6, 6), vr: 0, alpha: rand(0.25, 0.7) });
    if (!anywhere) p.y = h + 10;
  }
  return p;
}

function drawPetal(ctx, p, t) {
  const s = p.size;
  ctx.scale(Math.cos(t * 2 + p.phase) * 0.6 + 0.4 || 0.05, 1); // fake 3D flip
  ctx.fillStyle = p.color;
  ctx.beginPath();
  ctx.moveTo(0, -s);
  ctx.bezierCurveTo(s * 0.9, -s * 0.6, s * 0.7, s * 0.7, 0, s);
  ctx.bezierCurveTo(-s * 0.7, s * 0.7, -s * 0.9, -s * 0.6, 0, -s);
  ctx.fill();
  ctx.fillStyle = 'rgba(255,255,255,0.45)';
  ctx.beginPath();
  ctx.ellipse(0, -s * 0.2, s * 0.18, s * 0.45, 0, 0, Math.PI * 2);
  ctx.fill();
}

function drawLeaf(ctx, p, t) {
  const s = p.size;
  ctx.scale(Math.cos(t * 1.4 + p.phase) * 0.5 + 0.5 || 0.05, 1);
  ctx.fillStyle = p.color;
  ctx.beginPath();
  LEAF.forEach(([x, y], i) => (i ? ctx.lineTo(x * s, y * s) : ctx.moveTo(x * s, y * s)));
  ctx.closePath();
  ctx.fill();
  ctx.strokeStyle = 'rgba(80,25,10,0.45)';
  ctx.lineWidth = Math.max(0.8, s * 0.06);
  ctx.beginPath();
  ctx.moveTo(0, s * 1.05);
  ctx.lineTo(0, -s * 0.8);
  ctx.moveTo(0, 0.1 * s);
  ctx.lineTo(s * 0.7, -0.3 * s);
  ctx.moveTo(0, 0.1 * s);
  ctx.lineTo(-s * 0.7, -0.3 * s);
  ctx.stroke();
}

function drawFlake(ctx, p) {
  if (!p.big) {
    ctx.fillStyle = '#fff';
    ctx.beginPath();
    ctx.arc(0, 0, p.size, 0, Math.PI * 2);
    ctx.fill();
    return;
  }
  ctx.strokeStyle = '#fff';
  ctx.lineWidth = 1.2;
  ctx.beginPath();
  for (let i = 0; i < 6; i += 1) {
    const a = (i / 6) * Math.PI * 2;
    const cx = Math.cos(a), cy = Math.sin(a);
    ctx.moveTo(0, 0);
    ctx.lineTo(cx * p.size, cy * p.size);
    // small branches
    const bx = cx * p.size * 0.55, by = cy * p.size * 0.55;
    ctx.moveTo(bx, by);
    ctx.lineTo(bx + Math.cos(a + 0.7) * p.size * 0.3, by + Math.sin(a + 0.7) * p.size * 0.3);
    ctx.moveTo(bx, by);
    ctx.lineTo(bx + Math.cos(a - 0.7) * p.size * 0.3, by + Math.sin(a - 0.7) * p.size * 0.3);
  }
  ctx.stroke();
}

// Sun in the top-right corner: soft glow, slowly turning rays, a few lens flares along the diagonal
function drawSun(ctx, w, h, t, dark) {
  const cx = w * 0.9, cy = Math.min(70, h * 0.08);
  const R = Math.max(w, h) * 0.75;
  ctx.save();
  ctx.globalCompositeOperation = dark ? 'lighter' : 'source-over';
  const glow = ctx.createRadialGradient(cx, cy, 0, cx, cy, R * 0.55);
  glow.addColorStop(0, dark ? 'rgba(255,214,102,0.42)' : 'rgba(255,200,60,0.32)');
  glow.addColorStop(0.25, dark ? 'rgba(255,190,70,0.14)' : 'rgba(255,190,70,0.12)');
  glow.addColorStop(1, 'rgba(255,190,70,0)');
  ctx.fillStyle = glow;
  ctx.fillRect(0, 0, w, h);
  const rays = 14;
  ctx.translate(cx, cy);
  ctx.rotate(t * 0.04);
  for (let i = 0; i < rays; i += 1) {
    const a = (i / rays) * Math.PI * 2;
    const len = R * (0.75 + 0.25 * Math.sin(t * 0.6 + i * 1.7));
    const g = ctx.createLinearGradient(0, 0, Math.cos(a) * len, Math.sin(a) * len);
    g.addColorStop(0, 'rgba(255,225,130,0.16)');
    g.addColorStop(1, 'rgba(255,225,130,0)');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.arc(0, 0, len, a - 0.05, a + 0.05);
    ctx.closePath();
    ctx.fill();
  }
  ctx.restore();
  // Lens flares
  ctx.save();
  ctx.globalCompositeOperation = dark ? 'lighter' : 'source-over';
  const pulse = 0.75 + 0.25 * Math.sin(t * 0.8);
  [[0.25, 26, 'rgba(255,236,170,0.10)'], [0.45, 14, 'rgba(180,255,200,0.10)'], [0.62, 40, 'rgba(255,210,120,0.07)'], [0.8, 10, 'rgba(255,255,255,0.12)']]
    .forEach(([k, r, c]) => {
      ctx.fillStyle = c;
      ctx.globalAlpha = pulse;
      ctx.beginPath();
      ctx.arc(cx - (cx - w * 0.35) * k * 1.4, cy + h * 0.55 * k, r, 0, Math.PI * 2);
      ctx.fill();
    });
  ctx.restore();
}

export default function SeasonalEffect({ season }) {
  const ref = useRef(null);

  useEffect(() => {
    if (!season) return undefined;
    const canvas = ref.current;
    const ctx = canvas.getContext('2d');
    if (!ctx) return undefined;
    let w = 0, h = 0, raf = 0, last = performance.now();
    let parts = [];
    const dark = () => document.documentElement.classList.contains('dark');

    const resize = () => {
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      w = window.innerWidth;
      h = window.innerHeight;
      canvas.width = Math.round(w * dpr);
      canvas.height = Math.round(h * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      const n = Math.round(BASE_COUNT[season] * Math.max(0.45, Math.min(1, w / 1400)));
      while (parts.length < n) parts.push(spawn(season, w, h, true));
      parts.length = n;
    };
    resize();
    window.addEventListener('resize', resize);

    const tick = (now) => {
      raf = requestAnimationFrame(tick);
      if (document.hidden) { last = now; return; }
      const dt = Math.min(0.05, (now - last) / 1000);
      last = now;
      const t = now / 1000;
      ctx.clearRect(0, 0, w, h);
      if (season === 'summer') drawSun(ctx, w, h, t, dark());
      const snowOnLight = season === 'winter' && !dark();
      for (let i = 0; i < parts.length; i += 1) {
        const p = parts[i];
        const sway = Math.sin(t * 1.3 + p.phase) * (season === 'winter' ? 12 : 28);
        p.x += (p.vx + sway * 0.6) * dt;
        p.y += p.vy * dt;
        p.rot += p.vr * dt;
        const out = season === 'summer' ? p.y < -10 : p.y > h + 30;
        if (out || p.x < -60 || p.x > w + 60) { parts[i] = spawn(season, w, h, false); continue; }
        ctx.save();
        ctx.translate(p.x, p.y);
        ctx.rotate(p.rot);
        if (season === 'summer') {
          ctx.globalAlpha = p.alpha * (0.6 + 0.4 * Math.sin(t * 2 + p.phase));
          ctx.fillStyle = '#FFE08A';
          ctx.beginPath();
          ctx.arc(0, 0, p.size, 0, Math.PI * 2);
          ctx.fill();
        } else {
          ctx.globalAlpha = p.alpha;
          // On the light theme, give white snow a soft gray edge so it stays visible
          if (snowOnLight) { ctx.shadowColor = 'rgba(60,80,110,0.55)'; ctx.shadowBlur = 3; }
          if (season === 'spring') drawPetal(ctx, p, t);
          else if (season === 'autumn') drawLeaf(ctx, p, t);
          else drawFlake(ctx, p);
        }
        ctx.restore();
      }
    };
    raf = requestAnimationFrame(tick);
    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener('resize', resize);
      ctx.clearRect(0, 0, canvas.width, canvas.height);
    };
  }, [season]);

  if (!season) return null;
  return <canvas ref={ref} aria-hidden="true" className="pointer-events-none fixed inset-0 z-[15] h-full w-full" />;
}
