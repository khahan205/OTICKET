// 2D geometry shared by the seatmap and the 3D scene. Coordinates (meters): x to the right, y away from the stage.

// Convex hull of a point set [[x, y], ...] (monotone chain algorithm)
export function convexHull(points) {
  const pts = [...points].sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  if (pts.length < 3) return pts;
  const cross = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
  const lower = [];
  for (const p of pts) {
    while (lower.length >= 2 && cross(lower.at(-2), lower.at(-1), p) <= 0) lower.pop();
    lower.push(p);
  }
  const upper = [];
  for (const p of [...pts].reverse()) {
    while (upper.length >= 2 && cross(upper.at(-2), upper.at(-1), p) <= 0) upper.pop();
    upper.push(p);
  }
  return [...lower.slice(0, -1), ...upper.slice(0, -1)];
}

export function centroid(poly) {
  // Area centroid; for a degenerate polygon use the average of the vertices
  let a = 0, cx = 0, cy = 0;
  for (let i = 0; i < poly.length; i += 1) {
    const [x1, y1] = poly[i];
    const [x2, y2] = poly[(i + 1) % poly.length];
    const f = x1 * y2 - x2 * y1;
    a += f; cx += (x1 + x2) * f; cy += (y1 + y2) * f;
  }
  if (Math.abs(a) < 1e-9) {
    return [poly.reduce((s, p) => s + p[0], 0) / poly.length, poly.reduce((s, p) => s + p[1], 0) / poly.length];
  }
  return [cx / (3 * a), cy / (3 * a)];
}

export function boundsOf(points) {
  let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
  for (const [x, y] of points) {
    if (x < minX) minX = x;
    if (x > maxX) maxX = x;
    if (y < minY) minY = y;
    if (y > maxY) maxY = y;
  }
  return { minX, maxX, minY, maxY };
}

export const padBounds = (b, p) => ({ minX: b.minX - p, maxX: b.maxX + p, minY: b.minY - p, maxY: b.maxY + p });
export const unionBounds = (a, b) => ({
  minX: Math.min(a.minX, b.minX), maxX: Math.max(a.maxX, b.maxX), minY: Math.min(a.minY, b.minY), maxY: Math.max(a.maxY, b.maxY),
});

// Grow the polygon by about pad meters on every side (good enough for convex or nearly convex polygons)
export function inflate(poly, pad) {
  const [cx, cy] = centroid(poly);
  return poly.map(([x, y]) => {
    const d = Math.hypot(x - cx, y - cy) || 1;
    return [x + ((x - cx) / d) * pad, y + ((y - cy) / d) * pad];
  });
}

// Outline of a zone: its real shape (outline) if present, otherwise the convex hull of its seats
export function zoneOutline(zone) {
  if (zone.outline?.length >= 3) return zone.outline;
  return inflate(convexHull(zone.seats.map((s) => [s[2], s[3]])), 0.6);
}

export const toPath = (poly) => `M${poly.map(([x, y]) => `${x} ${y}`).join('L')}Z`;

// Fixed stage shapes (meters) for 2D drawing: main stage, catwalk, secondary stages, technical area (FOH)
export function stageShapes(venue) {
  const s = venue.stage;
  const sx = s.x || 0;
  const rects = [{ kind: 'stage', x: sx - s.width / 2, y: -s.depth, w: s.width, h: s.depth, label: 'SÂN KHẤU' }];
  for (const r of venue.runways || []) rects.push({ kind: 'stage', x: r.x - r.width / 2, y: r.y0, w: r.width, h: r.y1 - r.y0 });
  const diamonds = (venue.platforms || []).map((p) => ({ x: p.x, y: p.y, r: p.size / 2, shape: p.shape }));
  const features = (venue.features || []).map((f) => ({ x: f.x - f.w / 2, y: f.y - f.d / 2, w: f.w, h: f.d, label: f.label }));
  return { rects, diamonds, features };
}

export function stageBounds(venue) {
  const { rects, diamonds, features } = stageShapes(venue);
  const pts = [];
  for (const r of [...rects, ...features]) pts.push([r.x, r.y], [r.x + r.w, r.y + r.h]);
  for (const d of diamonds) pts.push([d.x - d.r, d.y - d.r], [d.x + d.r, d.y + d.r]);
  return boundsOf(pts);
}
