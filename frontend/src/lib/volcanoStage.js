import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

// Stage set "volcano" (venue.set === 'volcano'): the Anh Trai Vượt Ngàn Chông Gai outdoor stage.
// Measured on the organizer's top view render (about 0.045 m per pixel), same origin as the seatmap:
// x to the right, z away from the stage, z = 0 a few meters behind the front edge of the apron.
//
// Diamond platform with four audience pits, a long catwalk, a small stage among the S-VIP sofas, three big LED
// walls with slanted pylons, six red "mountain" trusses, a lamp gantry with a neon crest, LED towers on both sides.

export const DECK_H = 1.5;
export const BACKSTAGE = 1.3; // screens, trusses and gantry are enlarged by this much around the middle of the deck's back
const mirror = (pts) => pts.map(([x, z]) => [-x, z]).reverse();
// Right half of the deck outline, from the end of the catwalk to the back corner
const DECK_R = [[1.1, 55], [1.1, 33.4], [10.9, 22.2], [11, 12.7], [9.8, 8.5], [17.4, 8.5], [32, 5], [32, -10.6]];
const DECK = [...DECK_R, ...mirror(DECK_R)];
const PIT_FRONT = [[1.7, 8.7], [3.2, 15.6], [8.7, 20.1], [8.7, 12.8], [7.4, 11.1], [5, 10.1], [6.1, 8.7]];
const PIT_TIP = [[1, 19.4], [2.5, 18.3], [7.7, 22], [1, 28]];
const PITS = { HM2: PIT_FRONT, HM1: mirror(PIT_FRONT), BM2: PIT_TIP, BM1: mirror(PIT_TIP) };
// The seatmap artwork squeezes the big standing blocks toward the stage; on site they start behind the moat
const SHIFTED = /^(HT|HLE|CT|KS)\d$/;
const SHIFT = 8.7;

const inside = (poly, x, y) => {
  let hit = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i, i += 1) {
    const [xi, yi] = poly[i], [xj, yj] = poly[j];
    if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) hit = !hit;
  }
  return hit;
};
// At least n evenly spread spots inside a polygon, row by row
function spots(poly, n) {
  const cx = poly.reduce((a, p) => a + p[0], 0) / poly.length, cy = poly.reduce((a, p) => a + p[1], 0) / poly.length;
  const inner = poly.map(([x, y]) => [cx + (x - cx) * 0.92, cy + (y - cy) * 0.92]); // keep people off the walls
  const xs = inner.map((p) => p[0]), ys = inner.map((p) => p[1]);
  for (let step = 1.2; step > 0.15; step *= 0.97) {
    const out = [];
    let row = 0;
    for (let y = Math.min(...ys); y <= Math.max(...ys); y += step * 0.87, row += 1) {
      for (let x = Math.min(...xs) + (row % 2) * step * 0.5; x <= Math.max(...xs); x += step) if (inside(inner, x, y)) out.push([x, y]);
    }
    if (out.length >= n) return out;
  }
  return [];
}

// Real positions of the audience for the 3D view. Tickets and the 2D seatmap keep the organizer's artwork.
export function volcanoPlan({ venue, zones, seats }) {
  const moved = new Map();
  const byZone = new Map();
  for (const s of seats) { if (!byZone.has(s.zone_code)) byZone.set(s.zone_code, []); byZone.get(s.zone_code).push(s); }
  for (const [code, pit] of Object.entries(PITS)) {
    const list = [...(byZone.get(code) || [])].sort((a, b) => a.y - b.y || a.x - b.x);
    const at = spots(pit, list.length);
    if (at.length) list.forEach((s, i) => { const [x, y] = at[Math.floor((i * at.length) / list.length)]; moved.set(s.id, { ...s, x, y }); });
  }
  const outSeats = seats.map((s) => moved.get(s.id) || (SHIFTED.test(s.zone_code) ? { ...s, y: s.y + SHIFT } : s));
  const outZones = zones.map((z) => {
    if (PITS[z.zone_code]) return { ...z, outline: PITS[z.zone_code] };
    if (SHIFTED.test(z.zone_code) && z.outline) return { ...z, outline: z.outline.map(([x, y]) => [x, y + SHIFT]) };
    return z;
  });
  return { venue: { ...venue, stage: { x: 0, width: 64, depth: 9, height: DECK_H } }, zones: outZones, seats: outSeats };
}

// ---- LED artwork: erupting mountains, painted once, with glowing lava and embers on top ----
function makeLava(withTitle) {
  if (typeof document === 'undefined') return null;
  const W = 640, H = 360;
  const make = () => { const c = document.createElement('canvas'); c.width = W; c.height = H; return c; };
  const still = make(), canvas = make();
  const s = still.getContext('2d'), ctx = canvas.getContext('2d');
  if (!s || !ctx) return null;
  const sky = s.createLinearGradient(0, 0, 0, H * 0.6);
  sky.addColorStop(0, '#2a0503'); sky.addColorStop(0.5, '#a51d0b'); sky.addColorStop(1, '#ff7a1c');
  s.fillStyle = sky; s.fillRect(0, 0, W, H);
  const rand = (n) => { const x = Math.sin(n * 91.7) * 43758.5; return x - Math.floor(x); };
  for (let i = 0; i < 26; i += 1) { // burning clouds
    const x = rand(i) * W, y = rand(i + 40) * H * 0.4, r = 30 + rand(i + 80) * 80;
    const g = s.createRadialGradient(x, y, 0, x, y, r);
    g.addColorStop(0, i % 3 ? 'rgba(40,6,4,0.55)' : 'rgba(255,170,60,0.4)'); g.addColorStop(1, 'rgba(0,0,0,0)');
    s.fillStyle = g; s.fillRect(x - r, y - r, r * 2, r * 2);
  }
  const mountain = (cx, top, half, col, seed) => {
    s.beginPath(); s.moveTo(cx - half, H * 0.72);
    for (let i = 0; i <= 24; i += 1) {
      const k = i / 24, up = 1 - Math.abs(k * 2 - 1);
      s.lineTo(cx - half + k * half * 2, H * 0.72 - (H * 0.72 - top) * up ** 1.15 + (rand(seed + i) - 0.5) * 16);
    }
    s.lineTo(cx + half, H * 0.72); s.closePath(); s.fillStyle = col; s.fill();
    s.strokeStyle = 'rgba(255,110,30,0.55)'; s.lineWidth = 2; // lava veins
    for (let v = 0; v < 6; v += 1) {
      let x = cx + (rand(seed + v + 60) - 0.5) * 16, y = top + 12;
      s.beginPath(); s.moveTo(x, y);
      while (y < H * 0.72) { x += (v - 2.5) * 5 + (rand(seed + v * 9 + y) - 0.5) * 14; y += 14; s.lineTo(x, y); }
      s.stroke();
    }
  };
  mountain(W * 0.5, H * 0.34, 190, '#4a0f08', 3);
  mountain(W * 0.2, H * 0.12, 210, '#260705', 11);
  mountain(W * 0.8, H * 0.2, 200, '#1c0504', 23);
  const land = s.createLinearGradient(0, H * 0.66, 0, H);
  land.addColorStop(0, '#5a1208'); land.addColorStop(1, '#140302');
  s.fillStyle = land; s.fillRect(0, H * 0.68, W, H * 0.32);
  const river = (off) => { // lava river winding toward the viewer, wider and rougher as it gets closer
    const left = [], right = [];
    for (let k = 0; k <= 22; k += 1) {
      const v = k / 22, y = H * (0.6 + 0.4 * v);
      const mid = W * 0.5 + Math.sin(v * 8.5) * (10 + 62 * v), w = 5 + 105 * v ** 1.7;
      left.push([mid - w * (0.75 + rand(k + 500) * 0.5) + off * v, y]);
      right.unshift([mid + w * (0.75 + rand(k + 540) * 0.5) - off * v, y]);
    }
    s.beginPath();
    [...left, ...right].forEach(([x, y], k) => (k ? s.lineTo(x, y) : s.moveTo(x, y)));
    s.closePath();
  };
  s.shadowColor = '#ff5a10'; s.shadowBlur = 30;
  river(0); s.fillStyle = '#ff6a12'; s.fill();
  s.shadowBlur = 0; river(34); s.fillStyle = '#ffc94a'; s.fill();
  s.fillStyle = 'rgba(60,14,6,0.8)';
  for (let k = 0; k < 9; k += 1) { // cooled rocks floating in the lava
    const v = 0.35 + rand(k + 600) * 0.6;
    s.beginPath(); s.ellipse(W * 0.5 + Math.sin(v * 8.5) * (10 + 62 * v) + (rand(k + 620) - 0.5) * 120 * v, H * (0.6 + 0.4 * v), 6 + 14 * v, 2 + 4 * v, 0, 0, Math.PI * 2); s.fill();
  }
  s.strokeStyle = 'rgba(255,120,30,0.7)';
  for (let i = 0; i < 26; i += 1) { // cracks in the ground
    let x = rand(i + 200) * W, y = H * (0.72 + rand(i + 230) * 0.24);
    s.lineWidth = 1 + rand(i) * 2; s.beginPath(); s.moveTo(x, y);
    for (let k = 0; k < 4; k += 1) { x += (rand(i * 5 + k) - 0.5) * 60; y += (rand(i * 7 + k) - 0.4) * 16; s.lineTo(x, y); }
    s.stroke();
  }
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  const draw = (t, show) => {
    ctx.globalCompositeOperation = 'source-over';
    ctx.drawImage(still, 0, 0);
    const beat = show ? show.beat : 0;
    ctx.globalCompositeOperation = 'lighter';
    const pulse = 0.3 + 0.12 * Math.sin(t * 1.7) + beat * 0.4;
    const g = ctx.createRadialGradient(W * 0.5, H * 0.92, 10, W * 0.5, H * 0.92, 260);
    g.addColorStop(0, `rgba(255,140,30,${pulse})`); g.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
    ctx.fillStyle = 'rgba(255,190,80,0.9)';
    for (let i = 0; i < 46; i += 1) { // embers rising
      const up = (rand(i + 300) + t * (0.05 + rand(i + 340) * 0.1)) % 1;
      const size = 1.5 + rand(i + 380) * 3;
      ctx.fillRect(rand(i + 420) * W + Math.sin(t + i) * 12, H * (1 - up), size * 1.8, size);
    }
    ctx.globalCompositeOperation = 'source-over';
    if (withTitle) {
      ctx.fillStyle = '#fff'; ctx.shadowColor = 'rgba(0,0,0,0.85)'; ctx.shadowBlur = 12; ctx.textBaseline = 'middle';
      ctx.textAlign = 'left'; ctx.font = '800 38px Inter, Arial, sans-serif'; ctx.fillText('ANH TRAI', 48, 122);
      ctx.textAlign = 'center'; ctx.font = '900 47px Inter, Arial, sans-serif'; ctx.fillText('VƯỢT NGÀN CHÔNG GAI', W / 2, 176, W - 84);
      ctx.textAlign = 'right'; ctx.font = '800 34px Inter, Arial, sans-serif'; ctx.fillText('2026', W - 48, 226);
      ctx.shadowBlur = 0;
    }
    if (show && show.level < 0.5) { ctx.fillStyle = `rgba(0,0,0,${(0.5 - show.level) * 0.9})`; ctx.fillRect(0, 0, W, H); }
    if (beat > 0.05) { ctx.fillStyle = `rgba(255,220,180,${beat * 0.2})`; ctx.fillRect(0, 0, W, H); }
    texture.needsUpdate = true;
  };
  draw(0);
  return { texture, draw };
}

// Builds the set into `scene`. `led` is the shared concert screen (song cover, show parts). Returns { update, textures }.
export function buildVolcano({ scene, glow, led, addScreen }) {
  const H0 = DECK_H;
  const V = (x, y, z) => new THREE.Vector3(x, y, z);
  const solid = new Map(); // color -> geometries, merged at the end to keep draw calls low
  const lit = { white: [], red: [], crest: [] };
  const add = (list, geo) => { list.push(geo); };
  const dark = (color) => { if (!solid.has(color)) solid.set(color, []); return solid.get(color); };
  const block = (w, h, d, x, y, z) => new THREE.BoxGeometry(w, h, d).translate(x, y, z);
  const one = V(1, 1, 1);
  const bar = (a, b, w, h = w) => { // straight bar between two points
    const dir = b.clone().sub(a);
    const m = new THREE.Matrix4().lookAt(b, a, Math.abs(dir.y) > dir.length() * 0.99 ? V(1, 0, 0) : V(0, 1, 0));
    return new THREE.BoxGeometry(w, h, dir.length())
      .applyMatrix4(new THREE.Matrix4().compose(a.clone().add(b).multiplyScalar(0.5), new THREE.Quaternion().setFromRotationMatrix(m), one));
  };
  const bulbs = { white: [], red: [] };
  const lampRow = (kind, a, b, step) => {
    const n = Math.max(1, Math.round(a.distanceTo(b) / step));
    for (let i = 0; i <= n; i += 1) { const p = a.clone().lerp(b, i / n); bulbs[kind].push(p.x, p.y, p.z); }
  };
  const wires = [];
  const walls = []; // LED geometries: center, inner pair, tower pairs
  // Enlarge everything that `build` adds
  const enlarged = (k, build) => {
    const count = new Map([...solid, ...Object.entries(lit)].map(([key, list]) => [key, list.length]));
    const flatFrom = [[bulbs.white, bulbs.white.length], [bulbs.red, bulbs.red.length], [wires, wires.length]];
    const wallFrom = walls.length;
    build();
    const m = new THREE.Matrix4().makeTranslation(0, H0, 0).scale(new THREE.Vector3(k, k, k)).multiply(new THREE.Matrix4().makeTranslation(0, -H0, 0));
    for (const [key, list] of [...solid, ...Object.entries(lit)]) for (const g of list.slice(count.get(key) || 0)) g.applyMatrix4(m);
    for (const g of walls.slice(wallFrom)) g.applyMatrix4(m);
    const p = new THREE.Vector3();
    for (const [list, from] of flatFrom) for (let i = from; i < list.length; i += 3) p.fromArray(list, i).applyMatrix4(m).toArray(list, i);
  };
  const lattice = (x0, x1, y0, y1, z0, z1, cell) => { // scaffolding
    const steps = (a, b) => { const n = Math.max(1, Math.round((b - a) / cell)); return Array.from({ length: n + 1 }, (_, i) => a + ((b - a) * i) / n); };
    const xs = steps(x0, x1), ys = steps(y0, y1), zs = [z0, z1];
    for (const z of zs) { for (const x of xs) wires.push(x, y0, z, x, y1, z); for (const y of ys) wires.push(x0, y, z, x1, y, z); }
    for (const x of xs) for (const y of ys) wires.push(x, y, z0, x, y, z1);
  };

  // ---- Dusk sky, stars, dark ground, water around the platform ----
  const dome = new THREE.SphereGeometry(280, 32, 24);
  const stops = [[-1, 0x07060a], [0, 0x9a4a30], [0.05, 0x8a4a45], [0.16, 0x47386f], [0.38, 0x20236b], [1, 0x0c0e3c]].map(([k, c]) => [k, new THREE.Color(c)]);
  const pos = dome.attributes.position, cols = new Float32Array(pos.count * 3), c = new THREE.Color();
  for (let i = 0; i < pos.count; i += 1) {
    const k = pos.getY(i) / 280;
    let j = 1; while (j < stops.length - 1 && k > stops[j][0]) j += 1;
    c.copy(stops[j - 1][1]).lerp(stops[j][1], Math.min(1, Math.max(0, (k - stops[j - 1][0]) / (stops[j][0] - stops[j - 1][0]))));
    cols.set([c.r, c.g, c.b], i * 3);
  }
  dome.setAttribute('color', new THREE.BufferAttribute(cols, 3));
  const skyMesh = new THREE.Mesh(dome, new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.BackSide, fog: false, depthWrite: false }));
  skyMesh.position.z = 40;
  skyMesh.renderOrder = -2;
  scene.add(skyMesh);
  const rand = (n) => { const x = Math.sin(n * 12.9898) * 43758.5453; return x - Math.floor(x); };
  const stars = [];
  for (let i = 0; i < 260; i += 1) {
    const a = rand(i + 1) * Math.PI * 2, e = 0.18 + rand(i + 400) * 1.2;
    stars.push(Math.cos(a) * Math.cos(e) * 270, Math.sin(e) * 270, Math.sin(a) * Math.cos(e) * 270 + 40);
  }
  const cloud = (list, size, color, map, attenuate = true) => {
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(list, 3));
    const pts = new THREE.Points(geo, new THREE.PointsMaterial({
      size, color, map, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, sizeAttenuation: attenuate, fog: attenuate,
    }));
    scene.add(pts);
    return pts;
  };
  cloud(stars, 1.6, 0xffffff, null, false);
  const ground = new THREE.Mesh(new THREE.PlaneGeometry(560, 560), new THREE.MeshLambertMaterial({ color: 0x0b0a0f }));
  ground.rotation.x = -Math.PI / 2;
  scene.add(ground);
  const water = new THREE.Mesh(new THREE.PlaneGeometry(27, 34), new THREE.MeshStandardMaterial({ color: 0x0c0709, roughness: 0.55, metalness: 0.4 }));
  water.rotation.x = -Math.PI / 2;
  water.position.set(0, 0.01, 21);
  scene.add(water);

  // ---- Deck: one shape with four pits cut out ----
  const flat = (pts) => pts.map(([x, z]) => new THREE.Vector2(x, -z));
  const shape = new THREE.Shape(flat(DECK));
  for (const p of Object.values(PITS)) shape.holes.push(new THREE.Path(flat(p)));
  const deck = new THREE.Mesh(new THREE.ExtrudeGeometry(shape, { depth: H0, bevelEnabled: false }), [
    new THREE.MeshStandardMaterial({ color: 0x4a2426, roughness: 0.75, metalness: 0.1 }), new THREE.MeshLambertMaterial({ color: 0x140b0e })]);
  deck.rotation.x = -Math.PI / 2;
  scene.add(deck);
  // White light strip and lamps on the outer edge, small red fixtures on the side below it
  const edge = (pts, closed, lampStep, red) => {
    for (let i = 0; i < pts.length - (closed ? 0 : 1); i += 1) {
      const [ax, az] = pts[i], [bx, bz] = pts[(i + 1) % pts.length];
      const a = V(ax, H0 + 0.04, az), b = V(bx, H0 + 0.04, bz);
      add(lit.white, bar(a, b, 0.09));
      if (lampStep) lampRow('white', a.clone().setY(H0 + 0.35), b.clone().setY(H0 + 0.35), lampStep);
      if (red) {
        const n = Math.floor(a.distanceTo(b) / 1.5);
        for (let k = 0; k < n; k += 1) {
          const p = a.clone().lerp(b, (k + 0.5) / n), q = p.clone().add(b.clone().sub(a).setLength(0.5));
          add(lit.red, bar(p.setY(H0 - 0.45), q.setY(H0 - 0.45), 0.2, 0.16));
        }
      }
    }
  };
  for (const side of [DECK_R, mirror(DECK_R)]) {
    const catwalk = side === DECK_R ? side.slice(0, 2) : side.slice(-2);
    const rest = side === DECK_R ? side.slice(1, -1) : side.slice(1, -1);
    edge(catwalk, false, 1.4, false);
    edge(rest, false, 2.1, true);
  }
  for (const p of Object.values(PITS)) edge(p, true, 0, false);
  add(lit.white, bar(V(-1.1, H0 + 0.04, 55), V(1.1, H0 + 0.04, 55), 0.09));
  // Raised step in front of the center screen
  add(dark(0x1d1013), block(15, 0.7, 4.5, 0, H0 + 0.35, -4.2));
  add(lit.white, bar(V(-7.5, H0 + 0.72, -1.95), V(7.5, H0 + 0.72, -1.95), 0.08));

  // ---- LED walls: center screen set back, two larger ones with slanted inner edges ----
  const lava = makeLava(false), title = makeLava(true);
  const textures = [lava?.texture, title?.texture].filter(Boolean);
  const wallMat = (map) => new THREE.MeshBasicMaterial(map ? { map, color: new THREE.Color(1.5, 1.5, 1.5), side: THREE.DoubleSide } : { color: 0xb5301a, side: THREE.DoubleSide });
  const sideMat = wallMat(lava?.texture), mainMat = wallMat(title?.texture);
  // Screen whose left / right edges may lean: x at the bottom and at the top
  const wall = (bl, br, tl, tr, y0, y1, z, mat) => {
    const geo = new THREE.PlaneGeometry(1, 1, 14, 8);
    const p = geo.attributes.position;
    for (let i = 0; i < p.count; i += 1) {
      const u = p.getX(i) + 0.5, v = p.getY(i) + 0.5;
      const l = bl + (tl - bl) * v, r = br + (tr - br) * v;
      p.setXYZ(i, l + (r - l) * u, y0 + (y1 - y0) * v, z);
    }
    geo.userData.mat = mat;
    walls.push(geo);
  };
  // Four-cell red lamps
  const fourCell = (x, y, z) => {
    for (const dx of [-0.2, 0.2]) for (const dy of [-0.2, 0.2]) add(lit.red, block(0.32, 0.32, 0.12, x + dx, y + dy, z));
    bulbs.red.push(x, y, z + 0.15);
  };
  const top = H0 + 9.2;
  enlarged(BACKSTAGE, () => {
  wall(-7, 7, -6, 6, H0 + 0.8, H0 + 8.4, -6, mainMat);
  wall(-20.8, -9.6, -20.8, -8.2, H0 + 0.15, top, 0.9, sideMat);
  wall(9.6, 20.8, 8.2, 20.8, H0 + 0.15, top, 0.9, sideMat);
  for (const s of [-1, 1]) {
    add(dark(0x0c080a), block(12.6, 9.4, 0.4, s * 14.9, H0 + 4.6, 0.5));
    add(dark(0x120b0d), bar(V(s * 9.2, H0, 0.9), V(s * 7.7, top + 0.2, 0.9), 1.1, 1.4)); // pylons
    add(dark(0x120b0d), bar(V(s * 7.7, H0, -5.4), V(s * 6.6, H0 + 8.7, -5.4), 1, 1.2));
  }
  add(dark(0x0c080a), block(13, 7.8, 0.3, 0, H0 + 4.5, -6.3));

  // ---- Scaffolding, six red "mountain" trusses leaning back over the screens ----
  lattice(-11, 11, H0 + 8, H0 + 17, -9, -5, 1.5);
  for (const s of [-1, 1]) lattice(Math.min(s * 11, s * 24.5), Math.max(s * 11, s * 24.5), 0, top + 3.4, -5, -2, 1.7);
  for (const s of [-1, 1]) {
    for (const [front, back] of [[21, 14.8], [15.6, 9], [10, 3.4]]) {
      const a = V(s * front, top, 2), b = V(s * back, top - 0.4, -9);
      const apex = V(s * (front * 0.62 + back * 0.38), top + 6, -2.2);
      for (const foot of [a, b]) {
        add(dark(0x1a0c0d), bar(foot, apex, 0.62));
        add(lit.red, bar(foot.clone().add(V(0, 0.2, 0.62)), apex.clone().add(V(0, 0.2, 0.62)), 0.24));
      }
      bulbs.red.push(apex.x, apex.y + 0.3, apex.z + 0.4);
      lampRow('red', a.clone().add(V(0, 0.4, 0.4)), apex.clone().add(V(0, 0.4, 0.4)), 1.6);
    }
  }
  const gy = H0 + 17.4;
  add(dark(0x1b1417), block(22.5, 0.5, 0.6, 0, gy - 0.7, -4.6));
  for (let i = 0; i < 14; i += 1) fourCell(-10.6 + i * (21.2 / 13), gy, -4.3);
  lampRow('white', V(-10.6, gy - 1.1, -4.2), V(10.6, gy - 1.1, -4.2), 0.85);
  for (const s of [-1, 1]) {
    for (let i = 0; i < 4; i += 1) { fourCell(s * (17 + i * 2.2), top + 4, -2); bulbs.white.push(s * (17 + i * 2.2), top + 2.7, -1.8); }
  }
  // Neon crest: two mirrored halves of a shield
  const half = [[0.45, -1.9], [0.45, 1.75], [2.5, 1.35], [2.95, 1.75], [3.45, 1.1], [3, 0.6], [3.35, 0], [2.3, -1.1]];
  for (const s of [-1, 1]) half.forEach(([x, y], i) => {
    const [x2, y2] = half[(i + 1) % half.length], cy = H0 + 13.2;
    add(lit.crest, bar(V(s * x, cy + y, -3.8), V(s * x2, cy + y2, -3.8), 0.16));
  });
  // Line arrays
  for (const x of [-23.6, -10.6, 10.6, 23.6]) {
    for (let k = 0; k < 9; k += 1) add(dark(0x0b0b0e), block(1.1, 0.48, 0.9, x, top + 3 - k * 0.5, 2.6 - k * k * 0.012));
  }

  });

  // ---- LED towers on both sides of the field ----
  for (const s of [-1, 1]) {
    for (const [cx, w, h, y0, z] of [[43.5, 10.4, 9.6, 3.6, 1], [65, 15, 8.6, 5, -1]]) {
      const x = s * cx, out = w / 2 + 1.1;
      wall(x - w / 2, x + w / 2, x - w / 2, x + w / 2, y0, y0 + h, z, sideMat);
      add(dark(0x0c080a), block(w + 0.2, h + 0.2, 0.3, x, y0 + h / 2, z - 0.25));
      lattice(x - out, x + out, 0, y0 + h + 2.6, z - 3.4, z - 0.6, 1.7);
      const y1 = y0 + h + 1.4;
      lampRow('white', V(x - out, 1.6, z), V(x - out, y1, z), 1.4);
      lampRow('white', V(x + out, 1.6, z), V(x + out, y1, z), 1.4);
      lampRow('white', V(x - out, y1, z), V(x + out, y1, z), 1.4);
      lampRow('white', V(x - out, 1.6, z), V(x + out, 1.6, z), 1.4);
      for (let i = 0; i < 7; i += 1) fourCell(x - out + (i * out) / 3, y1 + 1.3, z);
    }
    // Lighting masts between the seating blocks
    for (const [mx, mz] of [[33.3, 55.9], [46, 40]]) {
      add(dark(0x101014), block(0.32, 15, 0.32, s * mx, 7.5, mz));
      for (const y of [10.5, 12.5, 14.5]) {
        add(dark(0x101014), block(7, 0.22, 0.22, s * mx, y, mz));
        for (const dx of [-2.8, -1.4, 1.4, 2.8]) add(dark(0x070709), block(0.4, 0.6, 0.4, s * mx + dx, y - 0.45, mz - 0.1));
      }
      add(dark(0x070709), block(0.9, 2.6, 0.8, s * mx, 8.6, mz - 0.7));
    }
  }

  // Put the screens up, each with its clear window for the concert video
  for (const geo of walls) {
    geo.computeBoundingBox();
    const size = geo.boundingBox.getSize(V(0, 0, 0)), mid = geo.boundingBox.getCenter(V(0, 0, 0));
    geo.translate(-mid.x, -mid.y, -mid.z);
    geo.computeBoundingSphere();
    const mesh = new THREE.Mesh(geo, geo.userData.mat);
    mesh.position.copy(mid);
    scene.add(mesh);
    addScreen(mesh, size.x, size.y, geo.clone());
  }

  // ---- Sound desk and the small stage among the sofas, cable for the flying entrance ----
  add(dark(0x100e14), block(4.2, 2, 12.4, 0, 1, 62.9));
  add(dark(0x3a3440), block(5, 0.3, 3.6, 0, 3.25, 71.7));
  for (const x of [-2, 2]) add(dark(0x101014), block(0.3, 3.1, 2.8, x, 1.55, 71.7));
  add(lit.white, block(5.1, 0.12, 0.12, 0, 3.3, 73.5));
  add(lit.white, block(5.1, 0.12, 0.12, 0, 3.3, 69.9));
  add(dark(0x4a1712), bar(V(0, H0 + 18 * BACKSTAGE, -4 * BACKSTAGE), V(0, 31, 82), 0.12));

  // ---- Merge everything into a handful of meshes ----
  const merge = (list, mat) => {
    if (!list.length) return;
    const geo = mergeGeometries(list);
    for (const g of list) g.dispose();
    scene.add(new THREE.Mesh(geo, mat));
  };
  for (const [color, list] of solid) merge(list, new THREE.MeshLambertMaterial({ color }));
  const whiteMat = new THREE.MeshBasicMaterial({ color: 0xffffff }), redMat = new THREE.MeshBasicMaterial({ color: 0xff3a22 });
  const crestMat = new THREE.MeshBasicMaterial({ color: 0xffffff });
  merge(lit.white, whiteMat); merge(lit.red, redMat); merge(lit.crest, crestMat);
  const wireGeo = new THREE.BufferGeometry();
  wireGeo.setAttribute('position', new THREE.Float32BufferAttribute(wires, 3));
  scene.add(new THREE.LineSegments(wireGeo, new THREE.LineBasicMaterial({ color: 0x2a2530 })));
  const whitePts = cloud(bulbs.white, 1.5, 0xffffff, glow), redPts = cloud(bulbs.red, 3, 0xff3018, glow);
  for (const [x, y, z, col, k] of [[0, 11, 2, 0xff6a3a, 110], [-15, 10, 6, 0xff2a18, 120], [15, 10, 6, 0xff2a18, 120], [0, 12, 21, 0xff3a22, 130]]) {
    const l = new THREE.PointLight(col, k, 45, 1.6);
    l.position.set(x, y, z);
    scene.add(l);
  }

  // Idle: lava on every wall. Concert running: the center wall plays the show screen, the lamps follow the beat.
  let last = -1;
  const white = new THREE.Color(0xffffff), red = new THREE.Color(0xff3a22);
  const update = (t, show) => {
    const live = Boolean(show && !show.idle);
    const k = show ? 0.35 + show.level * 0.65 + show.beat * 0.5 : 1;
    whiteMat.color.copy(white).multiplyScalar(Math.min(0.88, k)); // under the bloom limit: the deck edge would blind the front rows
    redMat.color.copy(red).multiplyScalar(Math.min(1.5, k));
    whitePts.material.opacity = Math.min(1, 0.75 * k);
    redPts.material.opacity = Math.min(1, 0.8 * k);
    const map = live && led.texture ? led.texture : title?.texture;
    if (map && mainMat.map !== map) {
      mainMat.color.setScalar(live ? 1 : 1.5); // the show screen is bright enough on its own
      mainMat.map = map; mainMat.needsUpdate = true; }
    if (t - last < (live ? 0.05 : 0.1)) return;
    last = t;
    lava?.draw(t, show);
    if (!live) title?.draw(t, show);
  };
  return { update, textures };
}
