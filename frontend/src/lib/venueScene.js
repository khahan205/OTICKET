import { tmap } from '../i18n.jsx';
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { convexHull, inflate } from './geometry.js';
import { BACKSTAGE, buildVolcano } from './volcanoStage.js';
import { buildDoll } from './dollPerformer.js';
import { CAPACITY, buildCrowdFill } from './crowdFill.js';
import { buildPyro } from './pyro.js';
import { personScale } from './viewRig.js';

// Builds the venue's 3D scene from seatmap data. No DOM needed (except canvas drawings: LED screen, glow).
// three.js coordinates: X = API x, Y = height (API z), Z = API y (away from the stage toward +Z).
// The main stage spans Z from -depth to 0. Catwalks, secondary stages, FOH... come from venue.runways / platforms / features.
//
// Each venue type has its own architecture and effects (THEMES):
//   arena   – indoor arena: ceiling truss, LED ribbon around the stands, lasers, cold sparks on stage
//   theater – theater: proscenium arch and velvet curtains, chandelier, warm golden light, no lasers
//   outdoor – outdoor: starry sky, moon, distant city, stage roof arches, speaker towers, fireworks
//   club    – club: low ceiling, DJ booth, disco ball, neon lights, many lasers and haze
// A stage "set" (venue.set) can replace the default stage build, e.g. "castle": a purple-lit castle facade,
// "volcano": the Anh Trai Vượt Ngàn Chông Gai stage (volcanoStage.js).

const BRAND = 0x00c853;
const NEON = 0x39ff7a;
const CYAN = 0x22d3ee;
const GOLD = 0xffc46b;
const WARM = 0xffe2b0;
const PALETTE = [0x2b2b33, 0x3a2a3f, 0x1f2a38, 0x40303a, 0x2e3a2f, 0x4a3b2a, 0x23232b, 0x33333b];
const rnd = (n) => { const x = Math.sin(n * 12.9898) * 43758.5453; return x - Math.floor(x); }; // deterministic random based on id

const THEMES = {
  arena: {
    bg: 0x07050a, fog: 0.013, ambient: [0xb9b9cc, 0.9], wash: [BRAND, NEON], beams: 8, beamColors: [BRAND, 0xffffff, NEON, BRAND],
    lasers: 6, laserColors: [NEON], sparks: true, haze: 1, hazeColor: 0x7aa08c, sticks: 0.75,
  },
  theater: {
    bg: 0x0c0605, fog: 0.012, ambient: [0xffd8b0, 0.8], wash: [GOLD, WARM], beams: 4, beamColors: [WARM, 0xffffff, GOLD, WARM],
    lasers: 0, laserColors: [], sparks: false, haze: 0.45, hazeColor: 0xb08a70, sticks: 0.15,
  },
  outdoor: {
    bg: 0x04060c, fog: 0.007, ambient: [0xa9b8d8, 0.8], wash: [BRAND, NEON], beams: 10, beamColors: [BRAND, 0xffffff, NEON, CYAN],
    lasers: 8, laserColors: [NEON, CYAN], sparks: true, haze: 0.8, hazeColor: 0x7aa08c, sticks: 0.7,
  },
  club: {
    bg: 0x040406, fog: 0.02, ambient: [0x9fb4c8, 0.6], wash: [CYAN, NEON], beams: 6, beamColors: [NEON, CYAN, 0xffffff, BRAND],
    lasers: 10, laserColors: [NEON, CYAN], sparks: false, haze: 1.5, hazeColor: 0x6aa0a0, sticks: 0.35,
  },
};

// Purple palette used with the castle stage set
const CASTLE_THEME = {
  ...THEMES.arena, bg: 0x06040c, ambient: [0xb8a8e0, 0.8], wash: [0x8b5cf6, 0xc084fc],
  beamColors: [0xa78bfa, 0xffffff, 0xc4b5fd, 0x8b5cf6], laserColors: [0xc4b5fd, 0xa78bfa], hazeColor: 0x7c5cbf, sticks: 0.8,
};
const LILAC = 0xc4b5fd;
// Red and white light over a dusk sky, used with the volcano stage set
const VOLCANO_THEME = {
  ...THEMES.outdoor, bg: 0x0d0b1c, fog: 0.0035, ambient: [0xb0a8d0, 0.6], wash: [0xff4a2a, 0xff7a3a],
  beamColors: [0xff3b28, 0xffffff, 0xff7a3a, 0xffffff], laserColors: [0xff3b28, 0xffa060], hazeColor: 0xa04838, sticks: 0.85,
};

export const STICK_COLORS = tmap([
  { name: 'Xanh neon', hex: '#39FF7A' }, { name: 'Trắng', hex: '#FFFFFF' }, { name: 'Xanh dương', hex: '#38BDF8' },
  { name: 'Vàng', hex: '#FACC15' }, { name: 'Đỏ', hex: '#F87171' }, { name: 'Tím', hex: '#A78BFA' },
]);
// Lightstick color picked first: purple for the castle set, neon green elsewhere
export const defaultStickColor = (venue) => (venue?.set === 'castle' ? '#A78BFA' : venue?.set === 'volcano' ? '#FFFFFF' : STICK_COLORS[0].hex);

function box(w, h, d, color, { basic = false, x = 0, y = 0, z = 0 } = {}) {
  const mat = basic ? new THREE.MeshBasicMaterial({ color }) : new THREE.MeshLambertMaterial({ color });
  const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
  m.position.set(x, y, z);
  return m;
}
const glowMat = (color, opacity) => new THREE.MeshBasicMaterial({
  color, transparent: true, opacity, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide,
});

// Yaw around the vertical axis so a seat faces direction [fx, fy] (by default seats face -Z, i.e. the stage)
const yawOf = ([fx, fy]) => Math.atan2(-fx, -fy);

function canvas2d(w, h) {
  const canvas = typeof document !== 'undefined' ? document.createElement('canvas') : null;
  const ctx = canvas?.getContext?.('2d');
  if (!ctx) return null;
  canvas.width = w;
  canvas.height = h;
  return { canvas, ctx };
}

// LED screen: animated image drawn on a canvas (falls back to a flat color without canvas)
function makeLed(title, warm, purple = false, fiery = false) {
  const c = canvas2d(512, 256);
  if (!c) return { texture: null, draw() {} };
  const { canvas, ctx } = c;
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  const [c0, c1, c2] = fiery ? ['#160303', '#d8351c', '#ffb066'] : purple ? ['#0c0620', '#6d3fd1', '#c4b5fd'] : warm ? ['#140904', '#B7791F', '#FFE2B0'] : ['#07120c', '#00C853', '#39FF7A'];
  const draw = (t, show) => {
    if (show) { drawShow(t, show); return; }
    const g = ctx.createLinearGradient(0, 0, 512, 256);
    const k = (Math.sin(t * 0.8) + 1) / 2;
    g.addColorStop(0, c0);
    g.addColorStop(0.35 + k * 0.3, c1);
    g.addColorStop(1, k > 0.5 ? c2 : c0);
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 512, 256);
    ctx.fillStyle = 'rgba(255,255,255,0.28)';
    for (let i = 0; i < 16; i += 1) {
      const h = 30 + (Math.sin(t * 3 + i * 0.9) + 1) * 55;
      ctx.fillRect(14 + i * 31, 256 - h, 20, h);
    }
    ctx.fillStyle = '#fff';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    let size = 54;
    ctx.font = `800 ${size}px Inter, Arial, sans-serif`;
    while (ctx.measureText(title).width > 460 && size > 20) { size -= 2; ctx.font = `800 ${size}px Inter, Arial, sans-serif`; }
    ctx.fillText(title, 256, 112);
    ctx.font = '600 24px Inter, Arial, sans-serif';
    ctx.fillText('LIVE', 256, 168);
    texture.needsUpdate = true;
  };

  // ---- Scripted concert: the screen plays visuals in step with the show ----
  // Song cover from YouTube (loaded with CORS so the canvas can still be used as a texture)
  let cover = null;
  let coverId = null;
  const loadCover = (id) => {
    if (id === coverId) return;
    coverId = id;
    cover = null;
    if (!id) return;
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => { if (coverId === id) cover = img; };
    img.src = `https://i.ytimg.com/vi/${id}/hqdefault.jpg`;
  };
  const tint = new THREE.Color();
  const css = (col, f) => `rgb(${Math.round(Math.min(255, col.r * 255 * f))},${Math.round(Math.min(255, col.g * 255 * f))},${Math.round(Math.min(255, col.b * 255 * f))})`;
  function drawShow(t, show) {
    loadCover(show.video || null);
    const lv = show.level;
    const beat = show.beat;
    if (show.tint) tint.copy(show.tint); else tint.set(c1);
    // Background: the show colour, brighter with the energy, a white kick on every beat
    const g = ctx.createLinearGradient(0, 0, 512, 256);
    g.addColorStop(0, css(tint, 0.08 + lv * 0.25));
    g.addColorStop(0.5 + 0.3 * Math.sin(t * 0.9), css(tint, 0.25 + lv * 0.75));
    g.addColorStop(1, c0);
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 512, 256);
    // Light rays turning behind the picture
    ctx.save();
    ctx.translate(256, 118);
    ctx.rotate(t * 0.25 * (0.4 + show.speed));
    ctx.fillStyle = `rgba(255,255,255,${0.04 + lv * 0.08})`;
    for (let i = 0; i < 12; i += 1) {
      ctx.rotate(Math.PI / 6);
      ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(420, -40); ctx.lineTo(420, 40); ctx.closePath(); ctx.fill();
    }
    ctx.restore();
    // Equalizer jumping with the beat
    ctx.fillStyle = `rgba(255,255,255,${0.18 + lv * 0.25})`;
    for (let i = 0; i < 24; i += 1) {
      const h = (14 + (Math.sin(t * 4 * show.speed + i * 0.7) + 1) * 26) * (0.3 + lv) + beat * 50 * (0.5 + 0.5 * Math.sin(i * 2.3));
      ctx.fillRect(6 + i * 21, 256 - h, 15, h);
    }
    // The song cover (16:9 crop of the 4:3 YouTube image) pulsing on the beat, or the event title
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    if (cover) {
      const k = 1 + beat * 0.05;
      const w = 250 * k;
      const h = 140.6 * k;
      ctx.shadowColor = css(tint, 1);
      ctx.shadowBlur = 20 + beat * 30;
      ctx.drawImage(cover, 0, 45, 480, 270, 256 - w / 2, 92 - h / 2, w, h);
      ctx.shadowBlur = 0;
      ctx.strokeStyle = 'rgba(255,255,255,0.8)';
      ctx.lineWidth = 3;
      ctx.strokeRect(256 - w / 2, 92 - h / 2, w, h);
    } else {
      ctx.fillStyle = '#fff';
      let size = 50;
      ctx.font = `800 ${size}px Inter, Arial, sans-serif`;
      while (ctx.measureText(title).width > 460 && size > 20) { size -= 2; ctx.font = `800 ${size}px Inter, Arial, sans-serif`; }
      ctx.fillText(title, 256, 92);
    }
    if (show.part) {
      ctx.fillStyle = '#fff';
      ctx.font = '800 30px Inter, Arial, sans-serif';
      ctx.fillText(show.part.toUpperCase(), 256, 198);
    }
    // Flash on the beat, strobe in the climax
    const flash = show.strobe ? (Math.floor(t * 14) % 2 ? 0.55 : 0) : beat * 0.28;
    if (flash > 0.01) { ctx.fillStyle = `rgba(255,255,255,${flash})`; ctx.fillRect(0, 0, 512, 256); }
    // Fade to black when the show is dark
    if (lv < 0.5) { ctx.fillStyle = `rgba(0,0,0,${(0.5 - lv) * 1.4})`; ctx.fillRect(0, 0, 512, 256); }
    texture.needsUpdate = true;
  }
  draw(0);
  return { texture, draw };
}

// Velvet stage curtain with the show title (castle gate). Pleats shimmer slowly.
function makeCurtain(title) {
  const c = canvas2d(512, 512);
  if (!c) return { texture: null, draw() {} };
  const { canvas, ctx } = c;
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  const draw = (t) => {
    const g = ctx.createLinearGradient(0, 0, 0, 512);
    g.addColorStop(0, '#2a0f5c');
    g.addColorStop(0.65, '#6d3fd1');
    g.addColorStop(1, '#c9a7ff');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 512, 512);
    for (let i = 0; i < 32; i += 1) { // pleats
      const a = 0.1 + 0.08 * Math.sin(i * 1.7 + t * 0.6);
      ctx.fillStyle = `rgba(20, 6, 48, ${a})`;
      ctx.fillRect(i * 16, 0, 7, 512);
      ctx.fillStyle = 'rgba(255, 255, 255, 0.05)';
      ctx.fillRect(i * 16 + 9, 0, 3, 512);
    }
    ctx.fillStyle = 'rgba(245, 238, 255, 0.92)';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.shadowColor = '#e9d5ff';
    ctx.shadowBlur = 18;
    const words = title.split(/\s+[–-]\s+/);
    let y = 200;
    for (const w of words.slice(-2)) {
      let size = 46;
      ctx.font = `800 ${size}px Georgia, serif`;
      while (ctx.measureText(w).width > 440 && size > 18) { size -= 2; ctx.font = `800 ${size}px Georgia, serif`; }
      ctx.fillText(w, 256, y);
      y += size + 18;
    }
    ctx.shadowBlur = 0;
    texture.needsUpdate = true;
  };
  draw(0);
  return { texture, draw };
}

// Stone brick texture for the castle walls
function makeStone() {
  const c = canvas2d(256, 256);
  if (!c) return null;
  const { ctx } = c;
  ctx.fillStyle = '#1c1636';
  ctx.fillRect(0, 0, 256, 256);
  for (let r = 0; r < 8; r += 1) {
    for (let k = -1; k < 5; k += 1) {
      const x = k * 64 + (r % 2 ? 32 : 0);
      const v = 34 + Math.floor(rnd(r * 9 + k + 20) * 30);
      ctx.fillStyle = `rgb(${v} ${v - 6} ${v + 42})`;
      ctx.fillRect(x + 2, r * 32 + 2, 60, 28);
    }
  }
  const tex = new THREE.CanvasTexture(c.canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  return tex;
}

// Soft round glow: used for lightsticks, fireworks, haze
function makeGlow() {
  const c = canvas2d(64, 64);
  if (!c) return null;
  const g = c.ctx.createRadialGradient(32, 32, 0, 32, 32, 32);
  g.addColorStop(0, 'rgba(255,255,255,1)');
  g.addColorStop(0.25, 'rgba(255,255,255,0.75)');
  g.addColorStop(1, 'rgba(255,255,255,0)');
  c.ctx.fillStyle = g;
  c.ctx.fillRect(0, 0, 64, 64);
  return new THREE.CanvasTexture(c.canvas);
}

// Particle cloud (additive: black = invisible). Starts far away so it is hidden.
function particles(n, size, map) {
  const geo = new THREE.BufferGeometry();
  const pos = new Float32Array(n * 3).fill(-1000);
  const colors = new Float32Array(n * 3);
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3).setUsage(THREE.DynamicDrawUsage));
  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3).setUsage(THREE.DynamicDrawUsage));
  const pts = new THREE.Points(geo, new THREE.PointsMaterial({
    size, map, vertexColors: true, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, sizeAttenuation: true,
  }));
  pts.frustumCulled = false;
  const flush = () => { geo.attributes.position.needsUpdate = true; geo.attributes.color.needsUpdate = true; };
  return { pts, pos, colors, geo, flush };
}

// Low-poly person without head and arms (separate instanced meshes: skin-colored head, posable arms):
// tapered torso, rounded shoulders, neck and legs. Origin around the waist.
const SHOULDER_X = 0.22;
const SHOULDER_Y = 0.3;
function personGeometry() {
  const part = (geo, x, y, rz = 0) => { geo.rotateZ(rz); geo.translate(x, y, 0); return geo; };
  const parts = [
    part(new THREE.CylinderGeometry(0.2, 0.15, 0.62, 10), 0, 0.05),
    part(new THREE.SphereGeometry(0.2, 10, 6, 0, Math.PI * 2, 0, Math.PI / 2), 0, 0.33), // rounded shoulders
    part(new THREE.CylinderGeometry(0.05, 0.055, 0.14, 6), 0, 0.44),
    part(new THREE.CapsuleGeometry(0.075, 0.48, 2, 6), -0.085, -0.55),
    part(new THREE.CapsuleGeometry(0.075, 0.48, 2, 6), 0.085, -0.55),
  ].map((g) => (g.index ? g.toNonIndexed() : g));
  const merged = mergeGeometries(parts);
  for (const g of parts) g.dispose();
  return merged;
}

// Same person sitting down: thighs run forward (local -Z, toward the stage) at hip height, shins drop to the floor.
// Origin around the waist; the hips rest SEATED_HIP below it.
const SEATED_HIP = 0.34;
function seatedGeometry() {
  const thigh = (x) => { const g = new THREE.CapsuleGeometry(0.078, 0.34, 2, 6); g.rotateX(Math.PI / 2); g.translate(x, -0.26, -0.2); return g; };
  const shin = (x) => { const g = new THREE.CapsuleGeometry(0.07, 0.34, 2, 6); g.translate(x, -0.5, -0.4); return g; };
  const parts = [
    new THREE.CylinderGeometry(0.2, 0.15, 0.62, 10).translate(0, 0.05, 0),
    new THREE.SphereGeometry(0.2, 10, 6, 0, Math.PI * 2, 0, Math.PI / 2).translate(0, 0.33, 0),
    new THREE.CylinderGeometry(0.05, 0.055, 0.14, 6).translate(0, 0.44, 0),
    thigh(-0.09), thigh(0.09), shin(-0.09), shin(0.09),
  ].map((g) => (g.index ? g.toNonIndexed() : g));
  const merged = mergeGeometries(parts);
  for (const g of parts) g.dispose();
  return merged;
}

// Arm hanging from the shoulder (origin) and a lightstick held in its hand, both pointing down -Y before posing
function armGeometry() {
  const g = new THREE.CapsuleGeometry(0.055, 0.42, 2, 6);
  g.translate(0, -0.28, 0);
  return g;
}
function stickGeometry() {
  const g = new THREE.CylinderGeometry(0.02, 0.017, 0.24, 6);
  g.translate(0, -0.62, 0);
  return g;
}
const STICK_TIP = -0.75;

// Far-away versions of the same shapes: a full hall is thousands of people, most of them a few pixels tall
const FAR_FROM = 14; // meters from the viewer
const mergeParts = (parts) => {
  const merged = mergeGeometries(parts);
  for (const g of parts) g.dispose();
  return merged;
};
const farTorso = () => [
  new THREE.CylinderGeometry(0.2, 0.15, 0.62, 7, 1, true).translate(0, 0.05, 0),
  new THREE.SphereGeometry(0.2, 7, 2, 0, Math.PI * 2, 0, Math.PI / 2).translate(0, 0.33, 0),
];
const farLimb = (r, len) => new THREE.CylinderGeometry(r, r, len, 4, 1, true);
const farPersonGeometry = () => mergeParts([...farTorso(), farLimb(0.075, 0.63).translate(-0.085, -0.55, 0), farLimb(0.075, 0.63).translate(0.085, -0.55, 0)]);
const farSeatedGeometry = () => mergeParts([...farTorso(), ...[-0.09, 0.09].flatMap((x) => [
  farLimb(0.078, 0.48).rotateX(Math.PI / 2).translate(x, -0.26, -0.2), farLimb(0.07, 0.48).translate(x, -0.5, -0.4)])]);

// Instances drawn with a detailed shape for the first `cut` indices and a simple one for the rest
function crowdMesh(near, far, material, capacity) {
  const a = new THREE.InstancedMesh(near, material, Math.max(1, capacity));
  const b = new THREE.InstancedMesh(far, material, Math.max(1, capacity));
  a.frustumCulled = b.frustumCulled = false;
  let cut = 0;
  return {
    meshes: [a, b],
    setCut(n) { cut = n; },
    setCount(n) { a.count = Math.min(n, cut); b.count = Math.max(0, n - cut); },
    setMatrixAt(i, m) { if (i < cut) a.setMatrixAt(i, m); else b.setMatrixAt(i - cut, m); },
    setColorAt(i, c) { if (i < cut) a.setColorAt(i, c); else b.setColorAt(i - cut, c); },
    flushMatrices() { a.instanceMatrix.needsUpdate = b.instanceMatrix.needsUpdate = true; },
    flushColors() { for (const m of [a, b]) if (m.instanceColor) m.instanceColor.needsUpdate = true; },
  };
}

// Flat floor shaped like a polygon (meters) placed at height y
function floorShape(poly, color, y) {
  const shape = new THREE.Shape(poly.map(([x, z]) => new THREE.Vector2(x, -z)));
  const mesh = new THREE.Mesh(new THREE.ShapeGeometry(shape), new THREE.MeshLambertMaterial({ color }));
  mesh.rotation.x = -Math.PI / 2;
  mesh.position.y = y;
  return mesh;
}

export function buildVenueScene({ venue, event, zones, seats, crowd = 'full', viewerSeatId = null, reducedMotion = false }) {
  const type = THEMES[venue.type] ? venue.type : 'arena';
  const castle = venue.set === 'castle';
  const volcano = venue.set === 'volcano';
  const theme = castle ? CASTLE_THEME : volcano ? VOLCANO_THEME : THEMES[type];
  const outdoor = type === 'outdoor';
  const theater = type === 'theater';
  const club = type === 'club';
  const stage = { x: 0, width: 24, depth: 10, height: 1.5, ...venue.stage };
  const sx = stage.x || 0;
  const ps = personScale(venue); // size of people, chairs and performers
  const scene = new THREE.Scene();
  scene.background = new THREE.Color(theme.bg);
  scene.fog = new THREE.FogExp2(theme.bg, theme.fog);
  const textures = [];
  const glow = makeGlow();
  if (glow) textures.push(glow);

  // ---- Audience area bounds ----
  let minX = sx - stage.width / 2, maxX = sx + stage.width / 2, maxZ = club ? 12 : 20, maxY = 0;
  for (const s of seats) {
    minX = Math.min(minX, s.x); maxX = Math.max(maxX, s.x);
    maxZ = Math.max(maxZ, s.y); maxY = Math.max(maxY, s.z);
  }
  const halfW = Math.max(Math.abs(minX), Math.abs(maxX)) + (club ? 4 : 7);
  const frontZ = -stage.depth - (club ? 3 : 6);
  const backZ = maxZ + (club ? 5 : 8);
  const roofY = Math.max(maxY + (club ? 5.5 : theater ? 12 : 15), castle ? stage.height + 27 : 0);
  const midZ = (frontZ + backZ) / 2;

  // ---- Lighting ----
  const ambient = new THREE.AmbientLight(theme.ambient[0], theme.ambient[1]);
  const hemi = new THREE.HemisphereLight(0xffffff, 0x1b0d1a, 0.5);
  scene.add(ambient, hemi);
  const washL = new THREE.PointLight(theme.wash[0], 260, 60, 1.6);
  washL.position.set(sx - stage.width * 0.3, stage.height + 5, 4);
  const washR = new THREE.PointLight(theme.wash[1], 200, 60, 1.6);
  washR.position.set(sx + stage.width * 0.3, stage.height + 5, 4);
  scene.add(washL, washR);

  // ---- Building shell / sky ----
  const spin = []; // objects that spin every frame: [object, speed]
  if (volcano) {
    // sky and ground come with the set
  } else if (outdoor) {
    const ground = new THREE.Mesh(new THREE.PlaneGeometry(900, 900), new THREE.MeshLambertMaterial({ color: 0x0b1410 }));
    ground.rotation.x = -Math.PI / 2;
    scene.add(ground);
    const pts = new Float32Array(1200);
    for (let i = 0; i < 400; i += 1) {
      const a = rnd(i + 1) * Math.PI * 2, e = 0.15 + rnd(i + 400) * 1.2, r = 320;
      pts[i * 3] = Math.cos(a) * Math.cos(e) * r;
      pts[i * 3 + 1] = Math.sin(e) * r * 0.9 + 20;
      pts[i * 3 + 2] = Math.sin(a) * Math.cos(e) * r - 60;
    }
    const starGeo = new THREE.BufferGeometry();
    starGeo.setAttribute('position', new THREE.BufferAttribute(pts, 3));
    scene.add(new THREE.Points(starGeo, new THREE.PointsMaterial({ color: 0xffffff, size: 1.6, sizeAttenuation: false, fog: false })));
    // Moon
    const moon = new THREE.Mesh(new THREE.SphereGeometry(9, 24, 16), new THREE.MeshBasicMaterial({ color: 0xf4f1e0, fog: false }));
    moon.position.set(sx - 150, 140, -260);
    scene.add(moon);
    if (glow) {
      const halo = new THREE.Sprite(new THREE.SpriteMaterial({ map: glow, color: 0xcfd8ff, transparent: true, opacity: 0.35, depthWrite: false, fog: false }));
      halo.scale.set(70, 70, 1);
      halo.position.copy(moon.position);
      scene.add(halo);
    }
    // Distant city behind the stage: dark buildings, red lights on the roofs
    for (let i = 0; i < 46; i += 1) {
      const w = 8 + rnd(i + 50) * 18, h = 12 + rnd(i + 70) * 55;
      const x = -230 + i * 10 + rnd(i + 90) * 6, z = -stage.depth - 150 - rnd(i + 110) * 60;
      scene.add(box(w, h, 10, 0x0a0d14, { x, y: h / 2, z }));
      if (rnd(i + 130) > 0.55) scene.add(box(0.8, 0.8, 0.8, 0xff4d4d, { basic: true, x, y: h + 0.6, z }));
    }
    // Row of trees around the field
    const treeMat = new THREE.MeshLambertMaterial({ color: 0x07110c });
    for (let i = 0; i < 30; i += 1) {
      const side = i % 2 ? 1 : -1;
      const t = new THREE.Mesh(new THREE.ConeGeometry(2.4 + rnd(i) * 1.5, 7 + rnd(i + 3) * 5, 7), treeMat);
      t.position.set(side * (halfW + 8 + rnd(i + 5) * 10), 4.5, frontZ + (i / 30) * (backZ - frontZ + 20));
      scene.add(t);
    }
  } else {
    const shellColor = theater ? 0x150a08 : club ? 0x060608 : 0x0a070e;
    const shell = new THREE.Mesh(
      new THREE.BoxGeometry(halfW * 2, roofY, backZ - frontZ),
      new THREE.MeshLambertMaterial({ color: shellColor, side: THREE.BackSide }));
    shell.position.set(0, roofY / 2, midZ);
    scene.add(shell);
    // Slightly glossy floor so stage lights leave soft highlights on it
    const floor = new THREE.Mesh(new THREE.PlaneGeometry(halfW * 2, backZ - frontZ),
      new THREE.MeshStandardMaterial({ color: theater ? 0x2b0f10 : club ? 0x0c0c10 : 0x15101a, roughness: 0.38, metalness: 0.35 }));
    floor.rotation.x = -Math.PI / 2;
    floor.position.set(0, 0, midZ);
    scene.add(floor);
  }

  if (type === 'arena') {
    // Light strips and trusses on the ceiling
    for (let i = 0; i < 7; i += 1) {
      scene.add(box(halfW * 1.6, 0.12, 0.2, castle ? (i % 2 ? LILAC : 0x7c3aed) : i % 2 ? NEON : BRAND, { basic: true, y: roofY - 0.6, z: frontZ + 8 + i * ((backZ - frontZ - 14) / 6) }));
    }
    for (const x of [-0.5, 0, 0.5]) scene.add(box(0.5, 0.5, backZ - frontZ - 4, 0x1c1c22, { x: x * halfW, y: roofY - 1.6, z: midZ }));
    // LED ribbon board around the stands
    const ribbonY = Math.max(maxY + 3, 6);
    const ribbon = castle ? 0x3b1f7a : 0x0f6a35;
    for (const side of [-1, 1]) scene.add(box(0.15, 0.9, backZ - frontZ - 10, ribbon, { basic: true, x: side * (halfW - 0.2), y: ribbonY, z: midZ + 3 }));
    scene.add(box(halfW * 2 - 2, 0.9, 0.15, ribbon, { basic: true, y: ribbonY, z: backZ - 0.2 }));
    // Exit signs
    for (const side of [-1, 1]) {
      for (let k = 0; k < 3; k += 1) scene.add(box(0.06, 0.35, 0.9, 0x22c55e, { basic: true, x: side * (halfW - 0.05), y: 3, z: frontZ + 12 + k * ((backZ - frontZ - 16) / 2) }));
    }
  }

  if (theater) {
    // Chandelier in the middle of the hall
    const ch = new THREE.Group();
    ch.position.set(0, roofY - 2.6, frontZ + (backZ - frontZ) * 0.55);
    ch.add(new THREE.Mesh(new THREE.SphereGeometry(0.7, 16, 12), new THREE.MeshBasicMaterial({ color: 0xffe3ad })));
    ch.add(box(0.05, 2.6, 0.05, 0x3a2a1a, { y: 1.3 }));
    for (const [r, y, n] of [[1.7, 0, 14], [1.1, -0.7, 10], [0.6, -1.2, 6]]) {
      for (let i = 0; i < n; i += 1) {
        const a = (i / n) * Math.PI * 2;
        const b = new THREE.Mesh(new THREE.SphereGeometry(0.11, 8, 6), new THREE.MeshBasicMaterial({ color: 0xfff0c8 }));
        b.position.set(Math.cos(a) * r, y, Math.sin(a) * r);
        ch.add(b);
      }
    }
    if (glow) {
      const halo = new THREE.Sprite(new THREE.SpriteMaterial({ map: glow, color: 0xffd59a, transparent: true, opacity: 0.55, depthWrite: false }));
      halo.scale.set(7, 7, 1);
      ch.add(halo);
    }
    const chLight = new THREE.PointLight(0xffd59a, 60, 30, 1.6);
    ch.add(chLight);
    scene.add(ch);
    // Wall sconces
    for (let z = frontZ + 7; z < backZ - 3; z += 7) {
      for (const side of [-1, 1]) scene.add(box(0.1, 0.5, 0.3, 0xffd08a, { basic: true, x: side * (halfW - 0.1), y: 4.5, z }));
    }
  }

  // ---- Main stage ----
  const rim = castle ? LILAC : theater ? GOLD : club ? CYAN : BRAND;
  const stg = new THREE.Group();
  stg.visible = !volcano; // the volcano set has its own deck, catwalk and small stage
  stg.position.x = sx;
  stg.add(box(stage.width, stage.height, stage.depth, theater ? 0x2a1a12 : 0x16121c, { y: stage.height / 2, z: -stage.depth / 2 }));
  stg.add(box(stage.width, 0.14, 0.14, rim, { basic: true, y: stage.height - 0.08, z: 0.04 })); // LED strip along the stage front edge
  const deck = box(stage.width + 0.6, 0.1, stage.depth + 0.6, 0, { y: stage.height + 0.02, z: -stage.depth / 2 });
  deck.material = new THREE.MeshStandardMaterial({ color: theater ? 0x3a2416 : 0x241a2c, roughness: 0.22, metalness: 0.5 }); // glossy stage deck
  stg.add(deck);
  scene.add(stg);

  // ---- Catwalk (runway into the audience) and secondary stages ----
  for (const r of (!volcano && venue.runways) || []) {
    const len = r.y1 - r.y0;
    scene.add(box(r.width, stage.height, len, 0x16121c, { x: r.x, y: stage.height / 2, z: r.y0 + len / 2 }));
    for (const side of [-1, 1]) {
      scene.add(box(0.1, 0.1, len, rim, { basic: true, x: r.x + side * (r.width / 2 + 0.02), y: stage.height - 0.06, z: r.y0 + len / 2 }));
    }
  }
  for (const p of (!volcano && venue.platforms) || []) {
    const side = p.shape === 'diamond' ? p.size / Math.SQRT2 : p.size;
    if (p.shape === 'round') {
      const plat = new THREE.Mesh(new THREE.CylinderGeometry(p.size / 2, p.size / 2, stage.height, 40), new THREE.MeshLambertMaterial({ color: 0x16121c }));
      plat.position.set(p.x, stage.height / 2, p.y);
      const edge = new THREE.Mesh(new THREE.TorusGeometry(p.size / 2 + 0.05, 0.06, 6, 48), new THREE.MeshBasicMaterial({ color: rim }));
      edge.rotation.x = Math.PI / 2;
      edge.position.set(p.x, stage.height - 0.04, p.y);
      scene.add(plat, edge);
      continue;
    }
    const plat = box(side, stage.height, side, 0x16121c, { x: p.x, y: stage.height / 2, z: p.y });
    const edge = box(side + 0.2, 0.1, side + 0.2, rim, { basic: true, x: p.x, y: stage.height - 0.04, z: p.y });
    if (p.shape === 'diamond') { plat.rotation.y = Math.PI / 4; edge.rotation.y = Math.PI / 4; }
    scene.add(plat, edge);
  }
  // Technical area (FOH: sound and lighting desks) in the audience
  for (const f of (!volcano && venue.features) || []) {
    scene.add(box(f.w, f.h, f.d, 0x1c1a22, { x: f.x, y: f.h / 2, z: f.y }));
    scene.add(box(f.w + 0.2, 0.08, f.d + 0.2, 0x3a3a46, { x: f.x, y: f.h + 0.04, z: f.y }));
  }

  // ---- LED screens ----
  const castleAnim = []; // animated textures of the castle set (curtain)
  // Screens that can show the concert video, the main one first. Each has a clear window (see below): whatever lies
  // behind the canvas (a YouTube player) shows through, while the crowd, speakers and beams in front still cover it.
  const screens = [];
  const clear = new THREE.MeshBasicMaterial({ color: 0x000000, opacity: 0, blending: THREE.NoBlending, fog: false, side: THREE.DoubleSide });
  const addScreen = (parent, w, h, geometry = null, z = 0.06) => {
    const hole = new THREE.Mesh(geometry || new THREE.PlaneGeometry(w, h), clear);
    hole.position.z = z;
    hole.visible = false;
    parent.add(hole);
    screens.push({ hole, w, h });
  };
  const led = makeLed(event.title, theater, castle, volcano);
  if (led.texture) textures.push(led.texture);
  const screenCfg = venue.screen;
  const sw = screenCfg?.width ?? stage.width * 0.7;
  const sh = screenCfg?.height ?? (club ? 3.6 : 6);
  const screenY = stage.height + sh / 2 + (club ? 0.6 : 0.9);
  const ledMaterial = (fallback) => new THREE.MeshBasicMaterial(led.texture ? { map: led.texture } : { color: fallback });
  let volcanoSet = null;
  if (volcano) {
    volcanoSet = buildVolcano({ scene, glow, led, addScreen });
    textures.push(...volcanoSet.textures);
  } else if (castle) {
    buildCastle();
  } else if (theater) {
    // Theater: backdrop, gilded proscenium arch, pleated velvet curtains on both sides
    const back = new THREE.Mesh(new THREE.PlaneGeometry(stage.width, 9), new THREE.MeshLambertMaterial({ color: 0x2a0d12 }));
    back.position.set(sx, stage.height + 4.5, -stage.depth + 0.4);
    scene.add(back);
    const archH = stage.height + 10.6;
    for (const side of [-1, 1]) {
      scene.add(box(0.8, archH, 0.9, GOLD, { x: sx + side * (stage.width / 2 + 0.5), y: archH / 2, z: -0.5 }));
      for (let k = 0; k < 6; k += 1) {
        const fold = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.32, 10, 10), new THREE.MeshLambertMaterial({ color: k % 2 ? 0x470812 : 0x6a0d1a }));
        fold.position.set(sx + side * (stage.width / 2 - 0.35 - k * 0.42), stage.height + 5, -0.9);
        scene.add(fold);
      }
    }
    scene.add(box(stage.width + 1.8, 1.6, 0.5, 0x6a0d1a, { x: sx, y: stage.height + 10.1, z: -0.8 })); // top valance
    scene.add(box(stage.width + 2.2, 0.2, 0.6, GOLD, { x: sx, y: stage.height + 9.25, z: -0.75 }));
    scene.add(box(stage.width + 2.6, 0.7, 1, GOLD, { x: sx, y: archH + 0.3, z: -0.5 }));
    scene.add(box(stage.width * 0.5 + 0.4, 3.4, 0.1, GOLD, { basic: true, x: sx, y: stage.height + 4.2, z: -stage.depth + 0.47 }));
    const small = new THREE.Mesh(new THREE.PlaneGeometry(stage.width * 0.5, 3), ledMaterial(GOLD));
    small.position.set(sx, stage.height + 4.2, -stage.depth + 0.55);
    scene.add(small);
  } else {
    scene.add(box(sw + 0.6, sh + 0.6, 0.3, 0x0d0a12, { x: sx, y: screenY, z: -stage.depth + 0.5 }));
    const screen = new THREE.Mesh(new THREE.PlaneGeometry(sw, sh), ledMaterial(BRAND));
    screen.position.set(sx, screenY, -stage.depth + 0.7);
    scene.add(screen);
    if (!club) {
      const sideW = Math.max(2.4, sw * 0.18);
      for (const side of [-1, 1]) { // side LED screens
        const s = new THREE.Mesh(new THREE.PlaneGeometry(sideW, sh * 0.9), ledMaterial(NEON));
        s.position.set(sx + side * (sw / 2 + sideW / 2 + 1.2), screenY - sh * 0.05, -stage.depth + 0.7);
        scene.add(s);
        addScreen(s, sideW, sh * 0.9);
      }
    }
  }

  // ---- Speakers ----
  if (!theater && !castle && !volcano) {
    if (club) {
      for (const side of [-1, 1]) {
        for (let k = 0; k < 2; k += 1) scene.add(box(1.2, 1.1, 1, 0x101014, { x: sx + side * (stage.width / 2 + 1.1), y: 0.55 + k * 1.1, z: -0.8 }));
      }
    } else {
      const top = stage.height + Math.min(sh + 4, 18);
      for (const side of [-1, 1]) { // hanging speakers (line array) tilting down toward the audience
        for (let k = 0; k < 8; k += 1) {
          const sp = box(1.3, 0.45, 0.9, 0x111116, { x: sx + side * (stage.width / 2 + 1.6), y: top - k * 0.47, z: 0.2 });
          sp.rotation.x = -k * 0.035;
          scene.add(sp);
        }
      }
    }
  }

  // ---- Outdoor stage roof arches + delay speaker towers ----
  if (outdoor && !volcano) {
    const r = stage.width / 2 + 2.5;
    const archMat = new THREE.MeshLambertMaterial({ color: 0x24242c });
    for (let k = 0; k < 4; k += 1) {
      const arch = new THREE.Mesh(new THREE.TorusGeometry(r, 0.22, 6, 32, Math.PI), archMat);
      arch.position.set(sx, stage.height, -stage.depth + (k / 3) * (stage.depth - 0.5));
      arch.scale.y = Math.min(1, (sh + 9) / r);
      scene.add(arch);
    }
    for (const side of [-1, 1]) {
      scene.add(box(1.6, 14, 1.6, 0x0d0b12, { x: sx + side * (stage.width / 2 + 6), y: 7, z: -stage.depth * 0.4 }));
      // Delay speaker tower in the middle of the field
      const tz = Math.min(maxZ * 0.55, 60);
      if (tz > 20) {
        scene.add(box(0.5, 9, 0.5, 0x15151a, { x: side * Math.min(halfW * 0.5, 22), y: 4.5, z: tz }));
        scene.add(box(1.4, 2.4, 1, 0x111116, { x: side * Math.min(halfW * 0.5, 22), y: 8.6, z: tz - 0.4 }));
      }
    }
  }

  // ---- Club: DJ booth, neon, bar, disco ball ----
  if (club) {
    const booth = box(3.4, 1.1, 1.2, 0x121216, { x: sx, y: stage.height + 0.55, z: -stage.depth * 0.38 });
    scene.add(booth);
    const face = new THREE.Mesh(new THREE.PlaneGeometry(3.3, 1), ledMaterial(CYAN));
    face.position.set(sx, stage.height + 0.55, -stage.depth * 0.38 + 0.61);
    scene.add(face);
    for (const d of [-0.9, 0.9]) {
      const deck = new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.32, 0.04, 24), new THREE.MeshLambertMaterial({ color: 0x2a2a30 }));
      deck.position.set(sx + d, stage.height + 1.12, -stage.depth * 0.38);
      scene.add(deck);
      spin.push([deck, 3.5]);
    }
    for (const side of [-1, 1]) { // neon strips on the walls
      for (const [y, c] of [[2.4, NEON], [roofY - 0.5, CYAN]]) scene.add(box(0.06, 0.08, backZ - frontZ - 2, c, { basic: true, x: side * (halfW - 0.06), y, z: midZ }));
    }
    scene.add(box(halfW * 2 - 1, 0.08, 0.06, NEON, { basic: true, y: roofY - 0.5, z: backZ - 0.06 }));
    // Bar at the back
    scene.add(box(halfW * 1.1, 1.1, 0.8, 0x18181d, { y: 0.55, z: backZ - 1.4 }));
    scene.add(box(halfW * 1.1, 0.05, 0.85, CYAN, { basic: true, y: 1.12, z: backZ - 1.4 }));
    scene.add(box(halfW * 1.1, 1.6, 0.1, 0x0e3d2a, { basic: true, y: 2.4, z: backZ - 0.1 }));
    // Disco ball and reflected light dots spinning around the room
    const ballPos = new THREE.Vector3(sx, roofY - 1.4, Math.max(4, maxZ * 0.35));
    const ball = new THREE.Mesh(new THREE.IcosahedronGeometry(0.75, 1), new THREE.MeshLambertMaterial({ color: 0xe5e5e5, flatShading: true }));
    ball.position.copy(ballPos);
    scene.add(ball, box(0.04, 1, 0.04, 0x333333, { x: ballPos.x, y: roofY - 0.5, z: ballPos.z }));
    spin.push([ball, 0.6]);
    const dots = particles(320, 0.32, glow);
    const R = Math.max(halfW, 8);
    for (let i = 0; i < 320; i += 1) {
      const a = rnd(i + 3) * Math.PI * 2, e = -0.9 + rnd(i + 7) * 1.1;
      dots.pos[i * 3] = Math.cos(a) * Math.cos(e) * R;
      dots.pos[i * 3 + 1] = Math.sin(e) * R * 0.5;
      dots.pos[i * 3 + 2] = Math.sin(a) * Math.cos(e) * R;
      const w = 0.5 + rnd(i + 11) * 0.5;
      dots.colors.set([w, w, w], i * 3);
    }
    dots.flush();
    const dotGroup = new THREE.Group();
    dotGroup.position.copy(ballPos);
    dotGroup.add(dots.pts);
    scene.add(dotGroup);
    spin.push([dotGroup, 0.6]);
  }

  // ---- Performers: silhouettes on stage (the middle one walks around, the others bounce to the music) ----
  const perfMat = new THREE.MeshBasicMaterial({ color: 0x050308 });
  const performers = (club ? [0] : [-3.2, 0, 3.4]).map((px) => {
    const p = new THREE.Mesh(new THREE.CapsuleGeometry(0.22, 1.1, 3, 8), perfMat);
    const z = volcano ? 3.5 : club ? -stage.depth * 0.55 : -stage.depth * 0.45;
    p.scale.setScalar(ps);
    p.position.set(sx + px, stage.height + 0.95 * ps, z);
    scene.add(p);
    return { mesh: p, x: sx + px };
  });
  const lead = performers[club ? 0 : 1];
  let doll = null;
  if (castle) { // the singer doll takes the place of the lead silhouette
    doll = buildDoll();
    textures.push(...doll.textures);
    scene.remove(lead.mesh);
    lead.mesh.geometry.dispose();
    doll.group.position.set(lead.x, stage.height, lead.mesh.position.z);
    scene.add(doll.group);
    lead.mesh = doll.group;
    lead.ground = 0; // its origin is at the feet, not at the waist
    // the others step aside so they do not hide the singer
    for (const p of performers) if (p !== lead) p.mesh.position.z -= 1.2;
  }

  // ---- Lighting truss and beams ----
  const trussY = volcano ? stage.height + 16.6 * BACKSTAGE : club ? roofY - 0.6 : stage.height + (castle ? 22 : theater ? 11.6 : sh + 3.6);
  const trussW = volcano ? 21 * BACKSTAGE : stage.width + 1;
  if (!volcano) for (const z of [-stage.depth * 0.55, -2.2]) scene.add(box(stage.width + 2, 0.25, 0.25, 0x2a2a33, { x: sx, y: trussY, z }));
  const beams = [];
  const reach = Math.min(Math.max(maxZ * 0.3, club ? 6 : 14), 40); // how far into the audience the beams sweep
  for (let i = 0; i < theme.beams; i += 1) {
    const fx = sx + ((i + 0.5) / theme.beams - 0.5) * trussW;
    const fz = i % 2 ? -2.2 : -stage.depth * 0.55;
    const g = new THREE.Group();
    g.position.set(fx, trussY - 0.2, fz);
    const geo = new THREE.ConeGeometry(club ? 1.2 : 1.9, 40, 24, 1, true);
    geo.translate(0, -20, 0); // cone tip at the fixture, widening downward
    const cone = new THREE.Mesh(geo, glowMat(theme.beamColors[i % theme.beamColors.length], theater ? 0.06 : 0.075));
    g.add(cone);
    g.add(box(0.5, 0.5, 0.5, 0x15151a, { y: 0.1 }));
    scene.add(g);
    beams.push({ g, phase: i * 1.3, fx, mat: cone.material, base: cone.material.opacity, color0: cone.material.color.clone() });
  }

  // ---- Followspots from the back of the hall tracking the lead performer ----
  const spots = [];
  if (!club) {
    const sy = outdoor ? 16 : roofY - 1.5;
    const sz = Math.min(backZ - 4, 70);
    for (const side of [-1, 1]) {
      const geo = new THREE.CylinderGeometry(0.12, 1.1, 1, 20, 1, true);
      geo.translate(0, -0.5, 0);
      const cone = new THREE.Mesh(geo, glowMat(0xfff1d6, theater ? 0.09 : castle ? 0.02 : 0.06));
      cone.position.set(side * Math.min(halfW * 0.45, 25), sy, sz);
      scene.add(cone);
      spots.push(cone);
    }
  }
  const spotDisc = new THREE.Mesh(new THREE.CircleGeometry(1.3, 28), glowMat(0xfff1d6, castle ? 0.16 : 0.28));
  spotDisc.rotation.x = -Math.PI / 2;
  if (spots.length) scene.add(spotDisc);

  // ---- Lasers sweeping from behind the stage ----
  const lasers = new THREE.Group();
  if (volcano) lasers.position.set(sx, stage.height + 10.6, 1.2); // above the LED walls
  else if (castle) lasers.position.set(sx, stage.height + 15.9, -stage.depth + 0.8); // on top of the castle gate
  else lasers.position.set(sx, stage.height + Math.min(sh, 8) + (club ? 0.4 : 1.5), -stage.depth + 1);
  lasers.rotation.order = 'YXZ';
  const laserLen = backZ - frontZ + 30;
  for (let i = 0; i < theme.lasers; i += 1) {
    const geo = new THREE.CylinderGeometry(0.03, 0.03, laserLen, 6, 1, true);
    geo.rotateX(Math.PI / 2);
    geo.translate(0, 0, laserLen / 2);
    const m = new THREE.Mesh(geo, glowMat(theme.laserColors[i % theme.laserColors.length], 0.6));
    m.rotation.order = 'YXZ';
    lasers.add(m);
  }
  scene.add(lasers);

  // ---- Stage haze: soft puffs drifting slowly around the stage and above the audience ----
  const haze = new THREE.Group();
  if (glow) {
    const mat = new THREE.SpriteMaterial({ map: glow, color: theme.hazeColor, transparent: true, opacity: 0.05 * theme.haze, depthWrite: false });
    const n = Math.round(18 + 16 * theme.haze);
    for (let i = 0; i < n; i += 1) {
      const s = new THREE.Sprite(mat);
      const size = (club ? 7 : 11) + rnd(i + 21) * (club ? 8 : 14);
      s.scale.set(size, size * 0.6, 1);
      s.position.set(sx + (rnd(i + 31) - 0.5) * (stage.width + 10), stage.height + 0.8 + rnd(i + 41) * (club ? 3 : 7),
        -stage.depth + rnd(i + 51) * (stage.depth + (club ? 10 : 16)));
      s.userData.x0 = s.position.x;
      haze.add(s);
    }
  }
  scene.add(haze);

  // ---- Cold sparks (fountains spraying up at the stage front edge) ----
  const SPARK_N = theme.sparks ? 280 : 0;
  const sparks = particles(Math.max(1, SPARK_N), 0.2, glow);
  const sv = new Float32Array(SPARK_N * 3);
  const sAge = new Float32Array(SPARK_N);
  const sLife = new Float32Array(SPARK_N);
  const fountains = [-0.42, -0.15, 0.15, 0.42].map((k) => sx + k * (volcano ? 38 : stage.width));
  const sparkZ = volcano ? 7.8 : -0.4;
  if (SPARK_N) scene.add(sparks.pts);

  // ---- Flame jets and fireworks (not for plays) ----
  // Indoors the shells are small and burst under the roof, in front of the set; outdoors they fill the sky behind the stage
  const pyroW = volcano ? 38 : stage.width;
  const room = roofY - stage.height;
  const pyro = theater ? null : buildPyro({
    // the middle stays free so the flames never hide the main screen
    jets: (club ? [-0.46, 0.46] : [-0.46, -0.35, -0.25, 0.25, 0.35, 0.46]).map((k) => ({ x: sx + k * pyroW, y: stage.height + 0.05, z: sparkZ - 0.5 })),
    tall: club ? 2.2 : Math.min(volcano ? 12 : 7, room * 0.5),
    sky: outdoor
      ? { x: sx, y0: 32, y1: 52, z0: -stage.depth - 50, z1: -stage.depth - 28, spread: Math.max(45, stage.width * 0.8), radius: 17, ground: 2 }
      : { x: sx, y0: stage.height + room * 0.6, y1: stage.height + room * 0.78, z0: -1, z1: 2, spread: stage.width * 0.5, radius: Math.min(5, room * 0.2), ground: stage.height },
    colors: castle ? [LILAC, 0xf0abfc, 0xffffff, 0x8b5cf6, 0xffd166] : volcano ? [0xff4a2a, 0xffc46b, 0xffffff, 0xff8a3a, 0xffe08a] : [NEON, 0xffffff, GOLD, CYAN, 0xff5fa2],
  });
  if (pyro) scene.add(pyro.group);

  // ---- Seats + stand risers (one riser per seat as high as the seat, rotated to the zone's facing) ----
  const tmp = new THREE.Object3D();
  const col = new THREE.Color();
  const seated = seats.filter((s) => s.kind === 'seated');
  const n = Math.max(1, seated.length);
  const seatMat = new THREE.MeshLambertMaterial({ color: 0xffffff });
  const cushion = new THREE.InstancedMesh(new THREE.BoxGeometry(0.44, 0.1, 0.42), seatMat, n);
  const backrest = new THREE.InstancedMesh(new THREE.BoxGeometry(0.44, 0.36, 0.06), seatMat, n);
  const risers = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshLambertMaterial({ color: theater ? 0x24100c : 0x17121c }), n);
  let riserCount = 0;
  seated.forEach((s, i) => {
    const yaw = yawOf(s.facing || [0, -1]);
    const back = [Math.sin(yaw), Math.cos(yaw)]; // direction toward the back of the seat (in the X-Z plane)
    tmp.rotation.set(0, yaw, 0);
    tmp.scale.setScalar(ps);
    tmp.position.set(s.x, s.z - 0.05 * ps, s.y);
    tmp.updateMatrix();
    const sofa = volcano && s.zone_code.startsWith('SVIP'); // S-VIP guests sit on white sofas
    if (sofa) { tmp.scale.set(2.1, 2.6, 1.5).multiplyScalar(ps); tmp.updateMatrix(); }
    cushion.setMatrixAt(i, tmp.matrix);
    if (sofa) tmp.scale.set(2.1, 1.3, 2.4).multiplyScalar(ps);
    tmp.position.set(s.x + back[0] * (sofa ? 0.3 : 0.19) * ps, s.z + (sofa ? 0.2 : 0.15) * ps, s.y + back[1] * (sofa ? 0.3 : 0.19) * ps);
    tmp.updateMatrix();
    backrest.setMatrixAt(i, tmp.matrix);
    tmp.scale.set(1, 1, 1);
    col.set(sofa ? 0xb9bccb : s.st === 1 ? 0x2c2c2c : s.color).multiplyScalar(sofa || s.st === 1 ? 1 : 0.6);
    cushion.setColorAt(i, col);
    backrest.setColorAt(i, col);
    if (s.z > 0.12) {
      const h = s.z - 0.1;
      tmp.scale.set(0.62, h, 0.95);
      tmp.position.set(s.x + back[0] * 0.05, h / 2, s.y + back[1] * 0.05);
      tmp.updateMatrix();
      risers.setMatrixAt(riserCount, tmp.matrix);
      riserCount += 1;
    }
  });
  cushion.count = backrest.count = seated.length;
  risers.count = riserCount;
  tmp.scale.set(1, 1, 1);
  tmp.rotation.set(0, 0, 0);
  cushion.instanceMatrix.needsUpdate = backrest.instanceMatrix.needsUpdate = risers.instanceMatrix.needsUpdate = true;
  if (cushion.instanceColor) cushion.instanceColor.needsUpdate = backrest.instanceColor.needsUpdate = true;
  scene.add(cushion, backrest, risers);

  // ---- Standing floors: the zone's real shape (if any), otherwise around the standing spots ----
  for (const z of zones) {
    if (z.kind !== 'standing' || !z.seats.length) continue;
    const poly = z.outline?.length >= 3 ? z.outline : inflate(convexHull(z.seats.map((a) => [a[2], a[3]])), 0.7);
    scene.add(floorShape(poly, club ? 0x121a17 : 0x1d1424, 0.02));
  }

  // ---- Audience (and lightsticks in their hands) ----
  const cloth = () => new THREE.MeshLambertMaterial({ color: 0xffffff });
  const standingCount = seats.filter((s) => s.kind === 'standing').length;
  const bodies = crowdMesh(personGeometry(), farPersonGeometry(), cloth(), standingCount);
  const sitters = crowdMesh(seatedGeometry(), farSeatedGeometry(), cloth(), seats.length - standingCount);
  const heads = crowdMesh(new THREE.SphereGeometry(0.115, 10, 8), new THREE.SphereGeometry(0.115, 6, 4), cloth(), seats.length);
  const arms = crowdMesh(armGeometry(), farLimb(0.055, 0.53).translate(0, -0.28, 0), cloth(), seats.length * 2);
  const stickMat = new THREE.MeshBasicMaterial({ color: 0xffffff });
  const stickMeshes = new THREE.InstancedMesh(stickGeometry(), stickMat, Math.max(1, seats.length));
  const sticks = particles(Math.max(1, seats.length), 0.26 * ps, glow); // glow at the stick tips
  scene.add(...[bodies, sitters, heads, arms].flatMap((m) => m.meshes), stickMeshes, sticks.pts);
  const pose = new THREE.Object3D();
  pose.rotation.order = 'YXZ'; // turn to face the stage last
  const tip = new THREE.Vector3();
  let people = [];
  const skin = [0xe0b79a, 0xc99573, 0xf0cdb4, 0x9a6b4d, 0xd8a98a];

  // Effects toggled from the UI
  const fx = { sticks: true, show: true, auto: false };
  let show = null;   // scripted concert state (see setShow)
  // Automatic colors: the lightsticks and the stage lights move through the palette together, two colors apart
  const AUTO_COLORS = [0x39ff7a, 0x38bdf8, 0xa78bfa, 0xff4fa3, 0xf87171, 0xfacc15].map((c) => new THREE.Color(c));
  const lightColor = new THREE.Color(AUTO_COLORS[2]);
  const washColors = [washL.color.clone(), washR.color.clone()];
  let stickBoost = 1; // lightstick brightness from the scripted concert
  const stickColor = new THREE.Color(STICK_COLORS[0].hex);

  // Tens of thousands more people as light sprites
  const capacity = CAPACITY[venue.set] || 0;
  const outlines = new Map(zones.map((z) => [z.zone_code, z.outline]));
  const inZone = (code, x, y) => {
    const poly = outlines.get(code);
    if (!poly) return false;
    let hit = false;
    for (let i = 0, j = poly.length - 1; i < poly.length; j = i, i += 1) {
      const [xi, yi] = poly[i], [xj, yj] = poly[j];
      if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) hit = !hit;
    }
    return hit;
  };
  const fill = capacity ? buildCrowdFill({
    seats, count: capacity - seats.length * 0.35, scale: ps, inZone, palette: PALETTE, stickShare: theme.sticks * (volcano ? 0.4 : 0.6), glow, rnd,
  }) : null;
  if (fill) { scene.add(fill.group); if (fill.texture) textures.push(fill.texture); }

  function layoutPeople(mode, viewerId) {
    if (fill) fill.group.visible = mode === 'full';
    people = [];
    const viewer = seats.find((a) => a.id === viewerId);
    for (const s of seats) {
      if (s.id === viewerId) continue;
      // Do not place people right in front of the viewer (a head just ahead would block most of the view)
      if (viewer && Math.hypot(s.x - viewer.x, s.y - viewer.y) < 1.5) continue;
      const standing = s.kind === 'standing';
      const near = viewer ? Math.hypot(s.x - viewer.x, s.y - viewer.y) < FAR_FROM : false;
      // At the big shows the crowd is packed around the viewer and sprites fill the distance (crowdFill.js)
      const share = capacity ? (near ? 0.95 : 0.3) : standing ? 0.42 : 0.6;
      const filled = s.st === 1 || (mode === 'full' && rnd(s.id) < share);
      if (!filled) continue;
      const [fx0, fy0] = s.facing || [0, -1];
      // Seated people sit a little forward of the cushion center so the back clears the backrest
      const ahead = standing ? 0 : 0.03;
      const jitter = standing ? 0.08 : 0.03;
      people.push({
        x: s.x + fx0 * ahead + (rnd(s.id + 9) - 0.5) * jitter, z: s.y + fy0 * ahead + (rnd(s.id + 5) - 0.5) * jitter,
        base: s.z + (standing ? 0.9 : SEATED_HIP) * ps, headUp: (standing ? 0.72 : 0.66) * ps, standing, yaw: yawOf([fx0, fy0]),
        near,
        stick: rnd(s.id + 13) < theme.sticks, side: rnd(s.id + 17) < 0.5 ? -1 : 1,
        phase: rnd(s.id + 1) * 6.28, color: PALETTE[Math.floor(rnd(s.id + 3) * PALETTE.length)], skin: skin[Math.floor(rnd(s.id + 7) * skin.length)],
      });
    }
    // Nearby people first: they get the detailed shapes
    people.sort((a, b) => b.near - a.near);
    const near = people.filter((p) => p.near);
    const nearStanding = near.filter((p) => p.standing).length;
    bodies.setCut(nearStanding);
    sitters.setCut(near.length - nearStanding);
    heads.setCut(near.length);
    arms.setCut(near.length * 2);
    let nStand = 0;
    let nSit = 0;
    people.forEach((p, i) => {
      // Standing and seated people use different body meshes; bi is the index within that mesh
      p.bi = p.standing ? nStand++ : nSit++;
      (p.standing ? bodies : sitters).setColorAt(p.bi, col.set(p.color));
      heads.setColorAt(i, col.set(p.skin));
      arms.setColorAt(i * 2, col.set(p.color)); // sleeves
      arms.setColorAt(i * 2 + 1, col);
    });
    bodies.setCount(nStand);
    sitters.setCount(nSit);
    heads.setCount(people.length);
    arms.setCount(people.length * 2);
    for (const m of [bodies, sitters, heads, arms]) m.flushColors();
    placePeople(0);
  }
  // Arm on side s (-1 left, 1 right) of person p: raised = waving a lightstick over the head,
  // else hanging down (standing) or resting forward on the lap (seated)
  function setArm(p, s, y, raised, wave) {
    const lx = s * SHOULDER_X * ps;
    pose.scale.setScalar(ps);
    pose.position.set(p.x + lx * Math.cos(p.yaw), y + SHOULDER_Y * ps, p.z - lx * Math.sin(p.yaw));
    if (raised) pose.rotation.set(-0.25, p.yaw, Math.PI - s * (0.28 + 0.32 * wave));
    else if (p.standing) pose.rotation.set(0.05, p.yaw, s * (0.12 + 0.04 * wave));
    else pose.rotation.set(0.75, p.yaw, s * 0.1);
    pose.updateMatrix();
  }
  function placePeople(t) {
    const showSticks = fx.sticks;
    stickMat.color.copy(stickColor);
    let k = 0;
    tmp.scale.setScalar(ps);
    people.forEach((p, i) => {
      // Standing fans bounce; seated fans just sway in their seats
      const bob = reducedMotion ? 0 : Math.sin(t * (p.standing ? 4 : 2.2) + p.phase) * (p.standing ? 0.07 : 0.012) * ps;
      tmp.rotation.set(0, p.yaw, 0);
      tmp.position.set(p.x, p.base + bob, p.z);
      tmp.updateMatrix();
      (p.standing ? bodies : sitters).setMatrixAt(p.bi, tmp.matrix);
      tmp.rotation.set(0, 0, 0);
      tmp.position.set(p.x, p.base + p.headUp + bob, p.z);
      tmp.updateMatrix();
      heads.setMatrixAt(i, tmp.matrix);
      // Cheering: the crowd waves roughly on the beat (shared tempo, small personal offset)
      const wave = reducedMotion ? 0 : Math.sin(t * 2.6 + p.phase * 0.35);
      const cheer = showSticks && p.stick;
      const y = p.base + bob;
      setArm(p, p.side, y, cheer, wave);
      arms.setMatrixAt(i * 2, pose.matrix);
      if (cheer) {
        stickMeshes.setMatrixAt(k, pose.matrix); // the stick shares the raised arm's pose
        tip.set(0, STICK_TIP, 0).applyMatrix4(pose.matrix);
      }
      setArm(p, -p.side, y, false, wave);
      arms.setMatrixAt(i * 2 + 1, pose.matrix);
      if (cheer) {
        // Brightness travels as a wave from the front to the back of the hall
        sticks.pos[k * 3] = tip.x;
        sticks.pos[k * 3 + 1] = tip.y;
        sticks.pos[k * 3 + 2] = tip.z;
        const b = Math.min(1.6, (reducedMotion ? 1 : 0.5 + 0.5 * Math.max(0, Math.sin(t * 2.2 - p.z * 0.16))) * stickBoost);
        sticks.colors[k * 3] = stickColor.r * b;
        sticks.colors[k * 3 + 1] = stickColor.g * b;
        sticks.colors[k * 3 + 2] = stickColor.b * b;
        k += 1;
      }
    });
    tmp.scale.set(1, 1, 1);
    for (const m of [bodies, sitters, heads, arms]) m.flushMatrices();
    stickMeshes.count = k;
    stickMeshes.instanceMatrix.needsUpdate = true;
    sticks.geo.setDrawRange(0, k);
    sticks.flush();
  }
  layoutPeople(crowd, viewerSeatId);

  // ---- Scripted concert (concertShow.js): null = the normal looping show ----
  // { level 0..1 (overall energy), beat 0..1 (flash on the beat), speed (movement), tint (THREE.Color or null),
  //   lasers, sparks, strobe (booleans), flames (null | 'all' | 'wave'), step (beat number), fireworks (shells per second) }
  let moveT = 0; // movement clock; runs faster when the show speeds up
  const base = { ambient: ambient.intensity, hemi: hemi.intensity };
  function setShow(next) {
    const had = show;
    show = next;
    if (!show && had) { // back to the normal show: restore the lights
      for (const b of beams) { b.mat.opacity = b.base; b.mat.color.copy(b.color0); b.g.visible = true; }
      ambient.intensity = base.ambient;
      hemi.intensity = base.hemi;
      stickBoost = 1;
    }
  }

  function setEffects(next) {
    Object.assign(fx, next);
    if (next.stickColor && !fx.auto) stickColor.set(next.stickColor);
    if (!fx.auto) { // back to the colors of the venue
      for (const b of beams) b.mat.color.copy(b.color0);
      washL.color.copy(washColors[0]);
      washR.color.copy(washColors[1]);
    }
    sticks.pts.visible = fx.sticks;
    haze.visible = fx.show;
    if (!fx.show) lasers.visible = false;
    placePeople(lastT);
  }

  // ---- Per-frame animation ----
  let frame = 0;
  let lastLed = -1;
  let lastT = 0;
  const down = new THREE.Vector3(0, -1, 0);
  const dir = new THREE.Vector3();
  const target = new THREE.Vector3();
  const gold = new THREE.Color(0xffc46b);

  function updateSparks(dt, t) {
    const active = fx.show && !reducedMotion && (show ? show.sparks : t % 11 < 2.6);
    for (let i = 0; i < SPARK_N; i += 1) {
      const j = i * 3;
      if (sAge[i] >= sLife[i]) {
        if (!active || Math.random() > 0.3) { sparks.pos[j + 1] = -1000; continue; }
        sparks.pos[j] = fountains[i % fountains.length] + (Math.random() - 0.5) * 0.2;
        sparks.pos[j + 1] = stage.height + 0.1;
        sparks.pos[j + 2] = sparkZ;
        sv[j] = (Math.random() - 0.5) * 1.2;
        sv[j + 1] = 5 + Math.random() * 3.5;
        sv[j + 2] = (Math.random() - 0.5) * 1.2 + 0.3;
        sAge[i] = 0;
        sLife[i] = 0.6 + Math.random() * 0.7;
      }
      sAge[i] += dt;
      sv[j + 1] -= 9.8 * dt;
      sparks.pos[j] += sv[j] * dt;
      sparks.pos[j + 1] += sv[j + 1] * dt;
      sparks.pos[j + 2] += sv[j + 2] * dt;
      const f = Math.max(0, 1 - sAge[i] / sLife[i]);
      sparks.colors[j] = gold.r * f; sparks.colors[j + 1] = gold.g * f; sparks.colors[j + 2] = gold.b * f;
    }
    sparks.flush();
  }

  function update(t) {
    frame += 1;
    const dt = Math.min(0.05, Math.max(0, t - lastT));
    lastT = t;
    const sway = reducedMotion ? 0 : 1;
    moveT += dt * (show ? show.speed : 1);
    const mt = show ? moveT : t;
    if (fx.auto) { // a new pair of colors every 8 beats (4 seconds without a show)
      const n = Math.floor(show && !show.idle ? show.step / 8 : t / 4) % AUTO_COLORS.length;
      const k = 1 - Math.exp(-dt * 3);
      stickColor.lerp(AUTO_COLORS[n], k);
      lightColor.lerp(AUTO_COLORS[(n + 2) % AUTO_COLORS.length], k);
      washL.color.copy(lightColor);
      washR.color.copy(stickColor);
      if (show) show = { ...show, tint: lightColor };
      if (reducedMotion && frame % 15 === 0) placePeople(t);
    }
    const level = show ? show.level : 1;
    const flash = show && !reducedMotion ? show.beat : 0;
    for (const [i, b] of beams.entries()) {
      const tx = b.fx * 0.5 + Math.sin(mt * 0.7 + b.phase) * (club ? 5 : 9) * sway;
      const tz = reach + Math.cos(mt * 0.5 + b.phase * 1.7) * (club ? 4 : 9) * sway;
      dir.set(tx - b.g.position.x, -b.g.position.y, tz - b.g.position.z).normalize();
      b.g.quaternion.setFromUnitVectors(down, dir);
      if (show) {
        b.g.visible = level > 0.04;
        b.mat.opacity = b.base * Math.min(theater ? 0.9 : 1.6, level * 1.15 * (1 + flash * 0.5));
        if (show.tint && i % 2 === 0) b.mat.color.copy(show.tint); else b.mat.color.copy(b.color0);
      }
      if (fx.auto) b.mat.color.copy(i % 2 ? stickColor : lightColor);
    }
    // the seat preview keeps a few quiet fireworks over open-air stages
    const heat = pyro && !reducedMotion ? pyro.update(t, dt, !fx.show ? {} : show
      ? { flames: show.flames, step: show.step, rate: show.fireworks } : { rate: outdoor ? 0.7 : 0 }) : 0;
    const pulse = reducedMotion ? 1 : 0.85 + Math.sin(t * 5) * 0.15;
    const strobe = show?.strobe && !reducedMotion ? (Math.floor(t * 14) % 2 ? 1.25 : 0.35) : 1;
    // a theater is small and warm: keep its peaks gentler so the room does not wash out
    const gain = show ? Math.min(theater ? 0.8 : 2, (0.15 + level * 0.85) * (1 + flash * 0.35) * strobe) + heat * 0.15 : 1;
    washL.intensity = 260 * pulse * gain;
    washR.intensity = 200 * (2 - pulse) * gain;
    if (show) {
      ambient.intensity = base.ambient * (0.18 + 0.82 * level);
      hemi.intensity = base.hemi * (0.18 + 0.82 * level);
      stickBoost = (0.55 + 0.45 * level) * (1 + flash * 0.3);
    }
    // during the scripted concert the screens refresh faster so they can flash on the beat
    const ledHidden = screens.every((s) => s.hole.visible); // the video covers every screen
    if (!reducedMotion && led.texture && !ledHidden && t - lastLed > (show ? 0.05 : 0.1)) { led.draw(t, show); for (const c of castleAnim) c.draw(t); lastLed = t; }
    if (!reducedMotion && frame % 2 === 0) placePeople(t);
    if (!reducedMotion) for (const [o, speed] of spin) o.rotation.y = t * speed;

    fill?.update(reducedMotion ? 0 : t, show ? level : 0.8, stickColor, stickBoost, fx.sticks);
    if (volcanoSet && (!reducedMotion || frame === 1)) volcanoSet.update(t, show);

    // Performers
    if (!reducedMotion) {
      performers.forEach((p, i) => {
        if (p === lead && !club) p.mesh.position.x = sx + Math.sin(mt * 0.22) * stage.width * (doll ? 0.13 : 0.22);
        else p.mesh.position.x = p.x + Math.sin(mt * 1.5 + i) * 0.15;
        // jumps get bigger with the energy of the show
        p.mesh.position.y = stage.height + (p.ground ?? 0.95 * ps) + Math.abs(Math.sin(mt * 3 + i)) * (show ? 0.06 + level * 0.22 : 0.06);
      });
    }
    if (doll && !reducedMotion) doll.pose(mt, show ? level : 0.7, flash, Math.cos(mt * 0.22));
    // Followspots track the lead performer
    target.set(lead.mesh.position.x, stage.height + 0.1, lead.mesh.position.z);
    for (const s of spots) {
      dir.subVectors(target, s.position);
      s.scale.set(1, dir.length(), 1);
      s.quaternion.setFromUnitVectors(down, dir.normalize());
    }
    spotDisc.position.set(target.x, stage.height + 0.04, target.z);

    // Lasers: fan out and in, switching on and off with the music
    if (theme.lasers) {
      lasers.visible = fx.show && (show ? show.lasers : reducedMotion || Math.sin(t * 0.45) > -0.35);
      if (lasers.visible) {
        const open = reducedMotion ? 0.7 : 0.55 + 0.45 * Math.sin(mt * 0.7);
        lasers.children.forEach((m, i) => {
          const k = theme.lasers > 1 ? i / (theme.lasers - 1) - 0.5 : 0;
          m.rotation.y = k * 1.3 * open + (reducedMotion ? 0 : Math.sin(mt * 0.35) * 0.3);
          m.rotation.x = (club ? 0.08 : 0.05) + (reducedMotion ? 0 : Math.sin(mt * 0.9 + i * 0.6) * 0.05);
        });
      }
    }
    // Drifting haze
    if (!reducedMotion && haze.visible) haze.children.forEach((s, i) => { s.position.x = s.userData.x0 + Math.sin(t * 0.06 + i) * 2.5; });
    if (SPARK_N) updateSparks(dt, t);
  }

  function dispose() {
    scene.traverse((o) => {
      o.geometry?.dispose?.();
      const m = o.material;
      if (Array.isArray(m)) m.forEach((x) => x.dispose?.()); else m?.dispose?.();
    });
    for (const t of textures) t.dispose();
  }

  // ---- Castle stage set (venue.set === 'castle') ----
  // Front to back: velvet curtain in an arched gate, two octagonal towers with gothic windows, lower side walls
  // with glowing fog in their openings, slim corner turrets with pointed roofs, LIVE LED screens outside the castle.
  function buildCastle() {
    const W = stage.width;
    const H0 = stage.height;
    const front = -stage.depth + 1.6; // front face of the gate wall
    const stoneTex = makeStone();
    const stone = (rx, ry) => {
      if (!stoneTex) return new THREE.MeshLambertMaterial({ color: 0x4b3b80 });
      const map = stoneTex.clone();
      map.repeat.set(rx, ry);
      map.needsUpdate = true;
      textures.push(map);
      return new THREE.MeshLambertMaterial({ map, color: 0xffffff });
    };
    if (stoneTex) textures.push(stoneTex);
    const windowMat = new THREE.MeshBasicMaterial({ color: 0xb79cff, transparent: true, opacity: 0.85, side: THREE.DoubleSide });
    const lampMat = new THREE.MeshBasicMaterial({ color: 0xffdca8 });
    const roofMat = new THREE.MeshLambertMaterial({ color: 0x2c2f86 });
    const merlons = (x0, x1, y, z, d, step = 1.5) => {
      for (let x = x0 + step / 4; x <= x1 - step / 4 + 1e-6; x += step) scene.add(box(step / 2, 0.9, d, 0x40336e, { x, y: y + 0.45, z }));
    };
    // Pointed (gothic) arch outline: width w, straight side height h, total height top
    const gothic = (w, h, top) => {
      const s = new THREE.Shape();
      s.moveTo(-w / 2, 0);
      s.lineTo(-w / 2, h);
      s.quadraticCurveTo(-w / 2, top - (top - h) * 0.25, 0, top);
      s.quadraticCurveTo(w / 2, top - (top - h) * 0.25, w / 2, h);
      s.lineTo(w / 2, 0);
      s.closePath();
      return s;
    };

    // Gate wall with an arched opening (one U-shaped outline, extruded)
    const gw = Math.min(17, W * 0.44) / 2, gh = 15, ow = gw - 1.3, oh = 8.6, otop = 12;
    const gate = new THREE.Shape();
    gate.moveTo(-gw, 0); gate.lineTo(-gw, gh); gate.lineTo(gw, gh); gate.lineTo(gw, 0); gate.lineTo(ow, 0); gate.lineTo(ow, oh);
    gate.bezierCurveTo(ow, otop - 0.6, ow * 0.4, otop, 0, otop);
    gate.bezierCurveTo(-ow * 0.4, otop, -ow, otop - 0.6, -ow, oh);
    gate.lineTo(-ow, 0); gate.closePath();
    const gateGeo = new THREE.ExtrudeGeometry(gate, { depth: 1.4, bevelEnabled: false });
    const gateMesh = new THREE.Mesh(gateGeo, stone(0.32, 0.32));
    gateMesh.position.set(sx, H0, front - 1.4);
    scene.add(gateMesh);
    // Gilded trim following the arch
    const trim = new THREE.Mesh(new THREE.TorusGeometry(ow * 0.98, 0.12, 6, 40, Math.PI), new THREE.MeshBasicMaterial({ color: 0xe9d5ff }));
    trim.scale.y = (otop - oh) / ow;
    trim.position.set(sx, H0 + oh, front + 0.05);
    scene.add(trim);
    for (const side of [-1, 1]) scene.add(box(0.24, oh, 0.2, 0xe9d5ff, { basic: true, x: sx + side * ow * 0.98, y: H0 + oh / 2, z: front + 0.05 }));
    // Curtain behind the opening
    const curtain = makeCurtain(event.title);
    if (curtain.texture) textures.push(curtain.texture);
    castleAnim.push(curtain);
    const cur = new THREE.Mesh(new THREE.PlaneGeometry(ow * 2, otop),
      new THREE.MeshBasicMaterial(curtain.texture ? { map: curtain.texture } : { color: 0x6d3fd1 }));
    cur.position.set(sx, H0 + otop / 2, front - 1.1);
    scene.add(cur);
    // Crest above the arch
    const crest = new THREE.Mesh(new THREE.CircleGeometry(0.95, 24), new THREE.MeshBasicMaterial({ color: 0xe9d5ff }));
    crest.position.set(sx, H0 + 13.4, front + 0.06);
    scene.add(crest);
    if (glow) {
      const halo = new THREE.Sprite(new THREE.SpriteMaterial({ map: glow, color: 0xc4b5fd, transparent: true, opacity: 0.7, depthWrite: false }));
      halo.scale.set(5, 5, 1);
      halo.position.copy(crest.position);
      scene.add(halo);
    }
    merlons(sx - gw, sx + gw, H0 + gh, front - 0.7, 1.4);
    for (let x = -gw + 1.2; x < gw - 1; x += 2.4) scene.add(box(0.22, 0.3, 0.1, 0xffdca8, { basic: true, x: sx + x, y: H0 + gh - 0.9, z: front + 0.06 }));

    // Towers, side walls, corner turrets on both sides
    const tr = Math.min(3, W * 0.09), th = 19;
    const apo = tr * Math.cos(Math.PI / 8);
    for (const side of [-1, 1]) {
      const tx = sx + side * (gw + tr * 0.85);
      const tz = front - 1.2;
      const tower = new THREE.Mesh(new THREE.CylinderGeometry(tr, tr * 1.04, th, 8), stone(3, 4));
      tower.rotation.y = Math.PI / 8; // flat face toward the audience
      tower.position.set(tx, H0 + th / 2, tz);
      scene.add(tower);
      // Battlement ring on top
      for (let k = 0; k < 8; k += 1) {
        const a = (k / 8) * Math.PI * 2 + Math.PI / 8;
        const m = box(1.1, 1, 0.5, 0x40336e, { x: tx + Math.sin(a) * apo, y: H0 + th + 0.5, z: tz + Math.cos(a) * apo });
        m.rotation.y = a;
        scene.add(m);
      }
      // Gothic windows on the three faces looking at the audience, lamps beside them
      for (const a of [-Math.PI / 4, 0, Math.PI / 4]) {
        for (const [y, w, h, top] of [[3, 1.5, 3, 4.3], [10, 1.2, 2.6, 3.6], [15, 0.8, 1.2, 1.9]]) {
          const win = new THREE.Mesh(new THREE.ShapeGeometry(gothic(w, h, top)), windowMat);
          win.position.set(tx + Math.sin(a) * (apo + 0.03), H0 + y, tz + Math.cos(a) * (apo + 0.03));
          win.rotation.y = a;
          scene.add(win);
        }
        const lamp = box(0.18, 0.28, 0.1, 0xffdca8, { basic: true, x: tx + Math.sin(a) * (apo + 0.06), y: H0 + 8.4, z: tz + Math.cos(a) * (apo + 0.06) });
        lamp.material = lampMat;
        lamp.rotation.y = a;
        scene.add(lamp);
      }
      // Small turret with a pointed roof rising behind the tower
      const kx = tx + side * tr * 0.35, kz = tz - tr * 0.55;
      const turret = new THREE.Mesh(new THREE.CylinderGeometry(1, 1, 5, 12), stone(1.5, 2));
      turret.position.set(kx, H0 + th + 2.5, kz);
      const cone = new THREE.Mesh(new THREE.ConeGeometry(1.35, 4.2, 12), roofMat);
      cone.position.set(kx, H0 + th + 7.1, kz);
      scene.add(turret, cone);

      // Lower side wall with a fog-filled opening, then a slim corner turret
      const w0 = gw + tr * 1.7, w1 = W / 2 - 0.6;
      if (w1 - w0 > 1) {
        const ww = w1 - w0, wx = sx + side * (w0 + ww / 2), wz = front - 1;
        scene.add(box(ww, 3, 1.2, 0x3a2e66, { x: wx, y: H0 + 1.5, z: wz }));
        const upper = new THREE.Mesh(new THREE.BoxGeometry(ww, 2.6, 1.2), stone(ww / 3, 1));
        upper.position.set(wx, H0 + 7.7, wz);
        scene.add(upper);
        const fogPlane = new THREE.Mesh(new THREE.PlaneGeometry(ww, 3.4), glowMat(0x9b6bff, 0.55));
        fogPlane.position.set(wx, H0 + 4.7, wz - 0.3);
        scene.add(fogPlane);
        merlons(wx - ww / 2, wx + ww / 2, H0 + 9, wz, 1.2, 1.2);
        for (let x = -ww / 2 + 0.6; x < ww / 2; x += 1.2) scene.add(box(0.16, 0.22, 0.08, 0xffdca8, { basic: true, x: wx + x, y: H0 + 6.2, z: wz + 0.62 }));
        const cx = sx + side * (W / 2 - 0.2);
        const post = new THREE.Mesh(new THREE.CylinderGeometry(1.05, 1.15, 15, 12), stone(1.5, 5));
        post.position.set(cx, H0 + 7.5, wz);
        const cap = new THREE.Mesh(new THREE.ConeGeometry(1.45, 5, 12), roofMat);
        cap.position.set(cx, H0 + 17.5, wz);
        scene.add(post, cap);
        for (const y of [5, 10]) {
          const win = new THREE.Mesh(new THREE.ShapeGeometry(gothic(0.6, 1.2, 1.7)), windowMat);
          win.position.set(cx, H0 + y, wz + 1.12);
          scene.add(win);
        }
      }

      // LIVE LED screen outside the castle, angled toward the middle of the hall
      const scr = new THREE.Group();
      scr.position.set(sx + side * (W / 2 + 5.3), 7.4, -2.4);
      scr.rotation.y = -side * 0.32;
      scr.add(box(10.8, 7.4, 0.3, 0x0d0a12, { z: -0.2 }));
      const face = new THREE.Mesh(new THREE.PlaneGeometry(10.4, 7), ledMaterial(0x7c3aed));
      scr.add(face);
      addScreen(face, 10.4, 7);
      scr.add(box(0.3, 4, 0.3, 0x15151a, { y: -5.6 }));
      scene.add(scr);
    }

    // Dashed LED lights along the stage front and floor
    for (let x = -W / 2 + 1; x < W / 2; x += 1.6) {
      scene.add(box(0.9, 0.06, 0.12, 0xe9d5ff, { basic: true, x: sx + x, y: H0 + 0.04, z: -0.25 }));
    }
    // Purple uplights on the facade
    for (const [x, c, k] of [[-0.3, 0x8b5cf6, 200], [0, 0xc4b5fd, 140], [0.3, 0x8b5cf6, 200]]) {
      const l = new THREE.PointLight(c, k, 45, 1.5);
      l.position.set(sx + x * W, H0 + 7, 4);
      scene.add(l);
    }
  }

  // Where the stage is and how big the hall is, for the cinematic camera of the concert mode
  // Main screen: 16:9, as large as the screen allows (the volcano set registers its own walls)
  const wide = (w, h) => (w / h > 16 / 9 ? { w: h * (16 / 9), h } : { w, h: w * (9 / 16) });
  if (!volcano) {
    const front = -stage.depth;
    const main = castle ? { x: sx, y: stage.height + 4.8, z: front + 0.56, ...wide(Math.min(17, stage.width * 0.44) - 3, 8) }
      : theater ? { x: sx, y: stage.height + 4.2, z: front + 0.54, ...wide(stage.width * 0.5, 3) }
        : { x: sx, y: screenY, z: front + 0.69, ...wide(sw, sh) };
    const holder = new THREE.Group();
    holder.position.set(main.x, main.y, main.z);
    scene.add(holder);
    addScreen(holder, main.w, main.h);
    screens.unshift(screens.pop());
  }
  const setVideo = (i, on) => { screens[i].hole.visible = on; };

  const stageInfo = { x: sx, y: stage.height, z: -stage.depth / 2, width: stage.width, depth: stage.depth, backZ, halfW, roofY, outdoor, club, lift: volcano ? 17 : 7 };
  return { scene, update, dispose, setCrowd: layoutPeople, setEffects, setShow, setVideo, screens, stageInfo };
}
