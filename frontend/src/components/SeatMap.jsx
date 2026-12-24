import { useMemo } from 'react';
import { formatPrice } from '../format.js';
import {
  boundsOf, centroid, padBounds, stageBounds, stageShapes, toPath, unionBounds, zoneOutline,
} from '../lib/geometry.js';
import { byQuantity } from '../lib/assignment.js';
import { tx } from '../i18n.jsx';

const R = 0.22;               // seat radius (meters)
const GRAY = '#4B4B4B';       // sold-out seat / zone

// Font size and orientation (horizontal/vertical) so the zone name fits inside the zone
function fitLabel(name, poly, maxSize) {
  const b = boundsOf(poly);
  const w = b.maxX - b.minX;
  const h = b.maxY - b.minY;
  const len = Math.max(name.length, 3);
  const horiz = Math.min(h * 0.45, w / (0.6 * len));
  const vert = Math.min(w * 0.45, h / (0.6 * len));
  const vertical = vert > horiz * 1.2;
  const [cx, cy] = centroid(poly);
  return { cx, cy, vertical, size: Math.min(Math.max(vertical ? vert : horiz, 0.4), maxSize) };
}

function Stage({ venue, fontSize }) {
  const { rects, diamonds, features } = useMemo(() => stageShapes(venue), [venue]);
  return (
    <g aria-hidden="true">
      {rects.map((r, i) => (
        <rect key={i} x={r.x} y={r.y} width={r.w} height={r.h} rx={Math.min(0.8, r.w / 4)} fill="#2A2A2A" stroke="#00C853" strokeWidth={fontSize * 0.06} />
      ))}
      {diamonds.map((d, i) => (
        <polygon key={i} points={`${d.x},${d.y - d.r} ${d.x + d.r},${d.y} ${d.x},${d.y + d.r} ${d.x - d.r},${d.y}`}
          fill="#2A2A2A" stroke="#00C853" strokeWidth={fontSize * 0.06} />
      ))}
      <text x={rects[0].x + rects[0].w / 2} y={rects[0].y + rects[0].h / 2} dominantBaseline="central" textAnchor="middle"
        fill="#F5F5F5" fontSize={Math.min(fontSize * 1.4, rects[0].h * 0.4)} fontWeight="700">{tx('SÂN KHẤU')}</text>
      {features.map((f, i) => (
        <g key={i}>
          <rect x={f.x} y={f.y} width={f.w} height={f.h} fill="#1E1E1E" stroke="#9CA3AF" strokeWidth={fontSize * 0.05} strokeDasharray={`${fontSize * 0.2} ${fontSize * 0.15}`} />
          {f.label && (
            <text x={f.x + f.w / 2} y={f.y + f.h / 2} dominantBaseline="central" textAnchor="middle" fill="#D4D4D4"
              fontSize={Math.min(fontSize, f.w / (0.6 * f.label.length))} fontWeight="700">{f.label}</text>
          )}
        </g>
      ))}
    </g>
  );
}

// Top-down seatmap. Overview: zones filled with their real shapes. Click a zone to zoom in, then pick individual seats.
// zones[].seats: [id, seat label, x, y, status, z] (0 free, 1 taken, 2 held by you)
export default function SeatMap({ zones, venue, picked, focus, onFocus, onToggleSeat }) {
  const infos = useMemo(() => zones.map((z) => {
    const outline = zoneOutline(z);
    const free = z.seats.filter((s) => s[4] !== 1).length;
    return { ...z, outline, b: boundsOf(outline), free };
  }), [zones]);

  const allBounds = useMemo(
    () => infos.reduce((acc, z) => unionBounds(acc, z.b), stageBounds(venue)),
    [infos, venue]);

  const f = focus ? infos.find((z) => z.zone_code === focus) : null;
  const view = f ? padBounds(f.b, Math.max(1.4, (f.b.maxX - f.b.minX) * 0.05)) : padBounds(allBounds, 2.5);
  const w = view.maxX - view.minX;
  const h = view.maxY - view.minY;
  const fontSize = Math.max(w, h) / 50; // base font size, scaled to the viewport

  const labels = useMemo(
    () => new Map(infos.map((z) => [z.zone_code, fitLabel(z.zone_name, z.outline, (Math.max(allBounds.maxX - allBounds.minX, 30) / 50) * 1.3)])),
    [infos, allBounds]);

  return (
    <svg viewBox={`${view.minX} ${view.minY} ${w} ${h}`} className="mx-auto block max-h-[72vh] w-full"
      role="group" aria-label={tx('Sơ đồ chỗ ngồi, nhìn từ trên xuống')}>
      <Stage venue={venue} fontSize={fontSize} />

      {!f && infos.map((z) => {
        const l = labels.get(z.zone_code);
        const soldOut = z.free === 0;
        return (
          <g key={z.zone_code}>
            <path d={toPath(z.outline)} fill={soldOut ? GRAY : z.color} fillOpacity={soldOut ? 0.6 : 0.88}
              stroke="#121212" strokeWidth={fontSize * 0.08} strokeLinejoin="round" />
            <text x={l.cx} y={l.cy} dominantBaseline="central" textAnchor="middle" fill="#FFFFFF" fontSize={l.size} fontWeight="700"
              stroke="#121212" strokeWidth={l.size * 0.14} paintOrder="stroke" pointerEvents="none"
              transform={l.vertical ? `rotate(-90 ${l.cx} ${l.cy})` : undefined}>
              {z.zone_name}
            </text>
            <path d={toPath(z.outline)} fill="transparent" className="cursor-pointer outline-none hover:fill-white/15 focus-visible:fill-white/20"
              role="button" tabIndex={0}
              aria-label={tx('Khu {zone}, {tier}, {price}, {stock}. Bấm để chọn', { zone: z.zone_name, tier: z.tier_name, price: formatPrice(z.price), stock: soldOut ? tx('hết chỗ') : tx('còn {n} chỗ', { n: z.free }) })}
              onClick={() => onFocus(z.zone_code)}
              onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onFocus(z.zone_code); } }}>
              <title>{`${z.zone_name} · ${formatPrice(z.price)} · ${soldOut ? tx('Hết chỗ') : tx('còn {n} chỗ', { n: z.free })}`}</title>
            </path>
          </g>
        );
      })}

      {f && (
        <g>
          <path d={toPath(f.outline)} fill={f.color} fillOpacity="0.1" stroke={f.color} strokeWidth={fontSize * 0.08} />
          {f.seats.map((s) => {
            const isPicked = picked.has(s[0]);
            const free = s[4] !== 1;
            if (byQuantity(f)) { // standing zones / zones without specific seats: display only

              return <circle key={s[0]} cx={s[2]} cy={s[3]} r={R} fill={free ? f.color : GRAY} pointerEvents="none" />;
            }
            const label = `${s[1]}, ${f.tier_name}, ${formatPrice(f.price)}${free ? '' : tx(', đã có người')}`;
            if (!free) return <circle key={s[0]} cx={s[2]} cy={s[3]} r={R} fill={GRAY} aria-label={label} role="img" />;
            return (
              <circle key={s[0]} cx={s[2]} cy={s[3]} r={isPicked ? R + 0.05 : R}
                fill={isPicked ? '#FFFFFF' : f.color} stroke={isPicked ? '#00C853' : 'none'} strokeWidth="0.12"
                role="button" tabIndex={0} aria-label={label} aria-pressed={isPicked}
                className="cursor-pointer outline-none focus-visible:stroke-white"
                onClick={() => onToggleSeat(s[0])}
                onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onToggleSeat(s[0]); } }}>
                <title>{label}</title>
              </circle>
            );
          })}
        </g>
      )}
    </svg>
  );
}
