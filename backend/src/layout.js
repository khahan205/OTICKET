// GENERATE SEATS FROM A SEATMAP IMAGE
// Each section is described by a polygon (pixel coordinates measured on the organizer's seatmap image).
// These functions convert pixels to meters, then "fill" the polygon with parallel rows of seats, laid out along the facing direction.
//
// Coordinates (meters): origin at the middle of the stage front edge; x to the right (seen from the audience), y away from the stage, z is height.
// On a typical seatmap image the stage is at the top, so the image's y axis (pointing down) matches y here.

const round2 = (n) => Math.round(n * 100) / 100;

// Pixel point -> meters. image = { scale: meters per pixel, origin: [px, py] is the middle of the stage front edge }
export const pxToM = ([px, py], image) => [
  round2((px - image.origin[0]) * image.scale),
  round2((py - image.origin[1]) * image.scale),
];

// Seat rows: A, B, ..., Z, AA, AB... ; standing sections: P01, P02...
export function rowLabel(i, kind) {
  if (kind === 'standing') return `P${String(i + 1).padStart(2, '0')}`;
  let s = '';
  let n = i;
  do { s = String.fromCharCode(65 + (n % 26)) + s; n = Math.floor(n / 26) - 1; } while (n >= 0);
  return s;
}

// Intersections of the horizontal line v = const with the polygon (local coordinates [u, v]), sorted
function crossings(poly, v) {
  const out = [];
  for (let i = 0; i < poly.length; i += 1) {
    const [u1, v1] = poly[i];
    const [u2, v2] = poly[(i + 1) % poly.length];
    if ((v1 <= v && v2 > v) || (v2 <= v && v1 > v)) out.push(u1 + ((v - v1) * (u2 - u1)) / (v2 - v1));
  }
  return out.sort((a, b) => a - b);
}

export function normalize([x, y]) {
  const len = Math.hypot(x, y) || 1;
  return [x / len, y / len];
}

// Fill a polygon (meters) with seats.
// facing: the direction seats face, default [0, -1] = straight at the stage.
// seatPitch: distance between two adjacent seats; rowPitch: distance between two rows; base/rise: height of the first row and height added per row.
// Returns [{ row_label, seat_number, x, y, z }]. Row A is closest to the stage; seat 1 is on the left (seen from the seat).
export function fillPolygon(poly, { kind, facing = [0, -1], seatPitch, rowPitch, base = 0, rise = 0 }) {
  const f = normalize(facing);
  const right = [-f[1], f[0]]; // to the right of the seated person
  const local = poly.map(([x, y]) => [x * right[0] + y * right[1], -(x * f[0] + y * f[1])]); // [u, v], v grows away from the stage
  const vMin = Math.min(...local.map((p) => p[1]));
  const vMax = Math.max(...local.map((p) => p[1]));

  const seats = [];
  let row = 0;
  for (let v = vMin + rowPitch / 2; v <= vMax - rowPitch / 2 + 1e-6; v += rowPitch) {
    const xs = crossings(local, v);
    const us = [];
    for (let i = 0; i + 1 < xs.length; i += 2) {
      const n = Math.floor((xs[i + 1] - xs[i]) / seatPitch + 1e-6);
      const start = (xs[i] + xs[i + 1]) / 2 - ((n - 1) * seatPitch) / 2;
      for (let k = 0; k < n; k += 1) us.push(start + k * seatPitch);
    }
    if (!us.length) continue;
    us.sort((a, b) => a - b);
    const z = kind === 'standing' ? base : base + row * rise;
    us.forEach((u, k) => {
      seats.push({
        row_label: rowLabel(row, kind),
        seat_number: k + 1,
        x: round2(u * right[0] - v * f[0]),
        y: round2(u * right[1] - v * f[1]),
        z: round2(z),
      });
    });
    row += 1;
  }
  return seats;
}

// Fixed seat grid (meters). grid = { rows, cols, x0, dx, y0, dy, base?, rise? }
// Seat c of row r sits at x = x0 + c * dx, y = y0 + r * dy, z = base + r * rise. A negative dx numbers seats right-to-left,
// e.g. starting from a center aisle and counting outward on the left-hand block. Returns the seats and a rectangle outline.
export function gridSeats(grid, kind = 'seated') {
  const { rows, cols, x0, dx, y0, dy, base = 0, rise = 0 } = grid;
  const seats = [];
  for (let r = 0; r < rows; r += 1) {
    for (let c = 0; c < cols; c += 1) {
      seats.push({ row_label: rowLabel(r, kind), seat_number: c + 1, x: round2(x0 + c * dx), y: round2(y0 + r * dy), z: round2(base + r * rise) });
    }
  }
  const xs = seats.map((s) => s.x), ys = seats.map((s) => s.y);
  const pad = Math.abs(dx) / 2 + 0.2, padY = Math.abs(dy) / 2 + 0.2;
  const [minX, maxX, minY, maxY] = [Math.min(...xs) - pad, Math.max(...xs) + pad, Math.min(...ys) - padY, Math.max(...ys) + padY];
  const outline = [[minX, minY], [maxX, minY], [maxX, maxY], [minX, maxY]].map(([x, y]) => [round2(x), round2(y)]);
  return { seats, outline };
}

// Convert the stage part of a layout file (pixels) to meters for events.stage_layout
export function stageToMeters(stage, image) {
  const rect = (r) => {
    const [x0, y0] = pxToM([r[0], r[1]], image);
    const [x1, y1] = pxToM([r[2], r[3]], image);
    return { x: round2((x0 + x1) / 2), y0: Math.min(y0, y1), y1: Math.max(y0, y1), w: round2(Math.abs(x1 - x0)) };
  };
  const main = rect(stage.rect);
  return {
    stage: { x: main.x, width: main.w, depth: round2(main.y1 - main.y0), height: stage.height ?? 1.5 },
    runways: (stage.runways || []).map((r) => {
      const m = rect(r.rect);
      return { x: m.x, y0: m.y0, y1: m.y1, width: m.w };
    }),
    platforms: (stage.platforms || []).map((p) => {
      const [x, y] = pxToM(p.center, image);
      return { x, y, size: round2(p.size * image.scale), shape: p.shape || 'diamond' }; // diamond | square | round
    }),
    features: (stage.features || []).map((ft) => {
      const m = rect(ft.rect);
      return { label: ft.label, x: m.x, y: round2((m.y0 + m.y1) / 2), w: m.w, d: round2(m.y1 - m.y0), h: ft.height ?? 2.5 };
    }),
    screen: stage.screen || null,
    lighting: stage.lighting || 'festival',
    set: stage.set || null, // themed stage build, e.g. "castle"
    // Organizer's seatmap artwork shown under the clickable zones (only when the polygons were measured on it)
    map: image?.backdrop ? { file: image.file, scale: image.scale, origin: image.origin } : null,
  };
}
