import { useEffect, useMemo, useState } from 'react';
import { formatPrice } from '../format.js';
import {
  boundsOf, centroid, padBounds, stageBounds, stageShapes, toPath, unionBounds, zoneOutline,
} from '../lib/geometry.js';
import { byQuantity } from '../lib/assignment.js';
import { zoneAreas } from '../lib/mapAreas.js';
import { tx } from '../i18n.jsx';

const R = 0.22;               // seat radius (meters)
const GRAY = '#4B4B4B';       // sold-out seat / zone

// Font size, position and angle so the zone name runs along the zone's long axis and stays inside it
function fitLabel(name, poly, maxSize) {
  const [cx, cy] = centroid(poly);
  // Long axis from the outline's spread (principal axis of its corners)
  let sxx = 0, syy = 0, sxy = 0;
  for (const [x, y] of poly) { sxx += (x - cx) ** 2; syy += (y - cy) ** 2; sxy += (x - cx) * (y - cy); }
  let theta = 0.5 * Math.atan2(2 * sxy, sxx - syy);
  const extent = (t) => {
    const [ux, uy, vx, vy] = [Math.cos(t), Math.sin(t), -Math.sin(t), Math.cos(t)];
    const us = poly.map(([x, y]) => (x - cx) * ux + (y - cy) * uy);
    const vs = poly.map(([x, y]) => (x - cx) * vx + (y - cy) * vy);
    return [Math.max(...us) - Math.min(...us), Math.max(...vs) - Math.min(...vs)];
  };
  let [len, thick] = extent(theta);
  if (len < thick * 1.3) { theta = 0; [len, thick] = extent(0); } // roughly square: keep the text level
  const chars = Math.max(name.length, 3);
  const size = Math.max(0.4, Math.min(thick * 0.42, (len * 0.86) / (0.64 * chars), maxSize));
  // Readable direction: left to right, or bottom to top when the zone is steep
  let deg = (theta * 180) / Math.PI; // (-90, 90]
  if (deg > 75) deg -= 180;
  if (Math.abs(deg) < 10) deg = 0; // nearly level (e.g. trapezoid floors): keep the text straight
  if (Math.abs(deg + 90) < 8) deg = -90;
  return { cx, cy, angle: deg, size };
}

function Stage({ venue, fontSize }) {
  const { rects, diamonds, features } = useMemo(() => stageShapes(venue), [venue]);
  return (
    <g aria-hidden="true">
      {rects.map((r, i) => (
        <rect key={i} x={r.x} y={r.y} width={r.w} height={r.h} rx={Math.min(0.8, r.w / 4)} fill="#2A2A2A" stroke="#E20A21" strokeWidth={fontSize * 0.06} />
      ))}
      {diamonds.map((d, i) => (d.shape === 'round'
        ? <circle key={i} cx={d.x} cy={d.y} r={d.r} fill="#2A2A2A" stroke="#E20A21" strokeWidth={fontSize * 0.06} />
        : <polygon key={i} points={`${d.x},${d.y - d.r} ${d.x + d.r},${d.y} ${d.x},${d.y + d.r} ${d.x - d.r},${d.y}`}
          fill="#2A2A2A" stroke="#E20A21" strokeWidth={fontSize * 0.06} />))}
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

// Natural size of an image, null until it has loaded (or if it fails)
function useImageSize(url) {
  const [size, setSize] = useState(null);
  useEffect(() => {
    setSize(null);
    if (!url) return undefined;
    let alive = true;
    const img = new Image();
    img.onload = () => { if (alive) setSize([img.naturalWidth, img.naturalHeight]); };
    img.src = url;
    return () => { alive = false; };
  }, [url]);
  return size;
}

// Organizer's seatmap artwork placed in meter coordinates (pixel -> meter: (px - origin) * scale)
function Artwork({ map, size, opacity = 1 }) {
  const [ox, oy] = map.origin;
  return (
    <image href={map.file} x={-ox * map.scale} y={-oy * map.scale} width={size[0] * map.scale} height={size[1] * map.scale}
      preserveAspectRatio="none" opacity={opacity} aria-hidden="true" />
  );
}

// Top-down seatmap. Overview: zones filled with their real shapes. Click a zone to zoom in, then pick individual seats.
// zones[].seats: [id, seat label, x, y, status, z] (0 free, 1 taken, 2 held by you)
export default function SeatMap({ zones, venue, picked, focus, onFocus, onToggleSeat }) {
  const infos = useMemo(() => zones.map((z) => {
    // On the organizer's artwork use the shape as drawn; zones with pickable seats keep the outline around their seats
    const areas = byQuantity(z) ? zoneAreas(venue.map, z.zone_code) : null;
    const outline = areas ? areas[0] : zoneOutline(z);
    const free = z.seats.filter((s) => s[4] !== 1).length;
    return { ...z, outline, path: (areas || [outline]).map(toPath).join(''), b: boundsOf((areas || [outline]).flat()), free };
  }), [zones, venue.map]);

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

  // With the organizer's artwork, it is the map itself: zones become invisible hit areas that light up on hover
  const artSize = useImageSize(venue.map?.file);
  const art = venue.map && artSize ? venue.map : null;
  const zoneTitle = (z, soldOut) => `${z.zone_name} · ${formatPrice(z.price)} · ${soldOut ? tx('Hết chỗ') : tx('còn {n} chỗ', { n: z.free })}`;
  const zoneAria = (z, soldOut) => tx('Khu {zone}, {tier}, {price}, {stock}. Bấm để chọn', { zone: z.zone_name, tier: z.tier_name, price: formatPrice(z.price), stock: soldOut ? tx('hết chỗ') : tx('còn {n} chỗ', { n: z.free }) });
  const openZone = (code) => (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onFocus(code); } };

  return (
    <svg viewBox={`${view.minX} ${view.minY} ${w} ${h}`} className="mx-auto block max-h-[72vh] w-full rounded-xl"
      role="group" aria-label={tx('Sơ đồ chỗ ngồi, nhìn từ trên xuống')}>
      {art ? <Artwork map={art} size={artSize} opacity={f ? 0.28 : 1} /> : <Stage venue={venue} fontSize={fontSize} />}

      {!f && art && infos.map((z) => {
        const soldOut = z.free === 0;
        return (
          <path key={z.zone_code} d={z.path} fill={soldOut ? 'rgb(0 0 0 / 0.62)' : 'transparent'} stroke="transparent"
            strokeWidth={fontSize * 0.12} strokeLinejoin="round"
            className={`outline-none transition-[fill,stroke] ${soldOut ? 'cursor-not-allowed' : 'cursor-pointer hover:fill-white/25 hover:stroke-white focus-visible:fill-white/30 focus-visible:stroke-white'}`}
            role="button" tabIndex={0} aria-label={zoneAria(z, soldOut)}
            onClick={() => onFocus(z.zone_code)} onKeyDown={openZone(z.zone_code)}>
            <title>{zoneTitle(z, soldOut)}</title>
          </path>
        );
      })}

      {!f && !art && infos.map((z) => {
        const l = labels.get(z.zone_code);
        const soldOut = z.free === 0;
        return (
          <g key={z.zone_code}>
            <path d={z.path} fill={soldOut ? GRAY : z.color} fillOpacity={soldOut ? 0.6 : 0.88}
              stroke="#121212" strokeWidth={fontSize * 0.08} strokeLinejoin="round" />
            <text x={l.cx} y={l.cy} dominantBaseline="central" textAnchor="middle" fill="#FFFFFF" fontSize={l.size} fontWeight="700"
              stroke="#121212" strokeWidth={l.size * 0.14} paintOrder="stroke" pointerEvents="none"
              transform={l.angle ? `rotate(${l.angle.toFixed(1)} ${l.cx} ${l.cy})` : undefined}>
              {z.zone_name}
            </text>
            <path d={z.path} fill="transparent" className="cursor-pointer outline-none hover:fill-white/15 focus-visible:fill-white/20"
              role="button" tabIndex={0} aria-label={zoneAria(z, soldOut)}
              onClick={() => onFocus(z.zone_code)} onKeyDown={openZone(z.zone_code)}>
              <title>{zoneTitle(z, soldOut)}</title>
            </path>
          </g>
        );
      })}

      {f && byQuantity(f) && (() => {
        // Standing zones (and zones without specific seats) are bought by quantity: show the area, not individual spots
        const l = labels.get(f.zone_code);
        const soldOut = f.free === 0;
        const size = fontSize * 2.6;
        return (
          <g pointerEvents="none">
            <path d={f.path} fill={soldOut ? GRAY : f.color} fillOpacity={soldOut ? 0.6 : 0.8}
              stroke={soldOut ? GRAY : f.color} strokeWidth={fontSize * 0.1} strokeLinejoin="round" />
            <text x={l.cx} y={l.cy} textAnchor="middle" fill="#FFFFFF" stroke="#121212" strokeWidth={size * 0.12} paintOrder="stroke" fontWeight="800">
              <tspan x={l.cx} dy={-size * 0.2} fontSize={size}>{f.zone_name}</tspan>
              <tspan x={l.cx} dy={size * 1.1} fontSize={size * 0.6} fontWeight="600">
                {soldOut ? tx('Hết chỗ') : tx('còn {n} chỗ', { n: f.free })}
              </tspan>
            </text>
          </g>
        );
      })()}

      {f && !byQuantity(f) && (
        <g>
          <path d={f.path} fill={f.color} fillOpacity="0.1" stroke={f.color} strokeWidth={fontSize * 0.08} />
          {f.seats.map((s) => {
            const isPicked = picked.has(s[0]);
            const free = s[4] !== 1;
            const label = `${s[1]}, ${f.tier_name}, ${formatPrice(f.price)}${free ? '' : tx(', đã có người')}`;
            if (!free) return <circle key={s[0]} cx={s[2]} cy={s[3]} r={R} fill={GRAY} aria-label={label} role="img" />;
            return (
              <circle key={s[0]} cx={s[2]} cy={s[3]} r={isPicked ? R + 0.05 : R}
                fill={isPicked ? '#FFFFFF' : f.color} stroke={isPicked ? '#E20A21' : 'none'} strokeWidth="0.12"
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
