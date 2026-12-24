import { tmap } from '../i18n.jsx';
import * as THREE from 'three';
import { convexHull, inflate } from './geometry.js';

// Builds the venue's 3D scene from seatmap data. No DOM needed (except canvas drawings: LED screen, glow).
// three.js coordinates: X = API x, Y = height (API z), Z = API y (away from the stage toward +Z).
// The main stage spans Z from -depth to 0. Catwalks, secondary stages, FOH... come from venue.runways / platforms / features.
//
// Each venue type has its own architecture and effects (THEMES):
//   arena   – indoor arena: ceiling truss, LED ribbon around the stands, lasers, cold sparks on stage
//   theater – theater: proscenium arch and velvet curtains, chandelier, warm golden light, no lasers
//   outdoor – outdoor: starry sky, moon, distant city, stage roof arches, speaker towers, fireworks
//   club    – club: low ceiling, DJ booth, disco ball, neon lights, many lasers and haze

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
    lasers: 6, laserColors: [NEON], sparks: true, fireworks: false, haze: 1, hazeColor: 0x7aa08c, sticks: 0.75,
  },
  theater: {
    bg: 0x0c0605, fog: 0.012, ambient: [0xffd8b0, 0.8], wash: [GOLD, WARM], beams: 4, beamColors: [WARM, 0xffffff, GOLD, WARM],
    lasers: 0, laserColors: [], sparks: false, fireworks: false, haze: 0.45, hazeColor: 0xb08a70, sticks: 0.15,
  },
  outdoor: {
    bg: 0x04060c, fog: 0.007, ambient: [0xa9b8d8, 0.8], wash: [BRAND, NEON], beams: 10, beamColors: [BRAND, 0xffffff, NEON, CYAN],
    lasers: 8, laserColors: [NEON, CYAN], sparks: true, fireworks: true, haze: 0.8, hazeColor: 0x7aa08c, sticks: 0.7,
  },
  club: {
    bg: 0x040406, fog: 0.02, ambient: [0x9fb4c8, 0.6], wash: [CYAN, NEON], beams: 6, beamColors: [NEON, CYAN, 0xffffff, BRAND],
    lasers: 10, laserColors: [NEON, CYAN], sparks: false, fireworks: false, haze: 1.5, hazeColor: 0x6aa0a0, sticks: 0.35,
  },
};

export const STICK_COLORS = tmap([
  { name: 'Xanh neon', hex: '#39FF7A' }, { name: 'Trắng', hex: '#FFFFFF' }, { name: 'Xanh dương', hex: '#38BDF8' },
  { name: 'Vàng', hex: '#FACC15' }, { name: 'Đỏ', hex: '#F87171' },
]);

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
function makeLed(title, warm) {
  const c = canvas2d(512, 256);
  if (!c) return { texture: null, draw() {} };
  const { canvas, ctx } = c;
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  const [c0, c1, c2] = warm ? ['#140904', '#B7791F', '#FFE2B0'] : ['#07120c', '#00C853', '#39FF7A'];
  const draw = (t) => {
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
  draw(0);
  return { texture, draw };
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
  const theme = THEMES[type];
  const outdoor = type === 'outdoor';
  const theater = type === 'theater';
  const club = type === 'club';
  const stage = { x: 0, width: 24, depth: 10, height: 1.5, ...venue.stage };
  const sx = stage.x || 0;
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
  const roofY = maxY + (club ? 5.5 : theater ? 12 : 15);
  const midZ = (frontZ + backZ) / 2;

  // ---- Lighting ----
  scene.add(new THREE.AmbientLight(theme.ambient[0], theme.ambient[1]));
  scene.add(new THREE.HemisphereLight(0xffffff, 0x1b0d1a, 0.5));
  const washL = new THREE.PointLight(theme.wash[0], 260, 60, 1.6);
  washL.position.set(sx - stage.width * 0.3, stage.height + 5, 4);
  const washR = new THREE.PointLight(theme.wash[1], 200, 60, 1.6);
  washR.position.set(sx + stage.width * 0.3, stage.height + 5, 4);
  scene.add(washL, washR);

  // ---- Building shell / sky ----
  const spin = []; // objects that spin every frame: [object, speed]
  if (outdoor) {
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
    const floor = new THREE.Mesh(new THREE.PlaneGeometry(halfW * 2, backZ - frontZ),
      new THREE.MeshLambertMaterial({ color: theater ? 0x2b0f10 : club ? 0x0c0c10 : 0x15101a }));
    floor.rotation.x = -Math.PI / 2;
    floor.position.set(0, 0, midZ);
    scene.add(floor);
  }

  if (type === 'arena') {
    // Light strips and trusses on the ceiling
    for (let i = 0; i < 7; i += 1) {
      scene.add(box(halfW * 1.6, 0.12, 0.2, i % 2 ? NEON : BRAND, { basic: true, y: roofY - 0.6, z: frontZ + 8 + i * ((backZ - frontZ - 14) / 6) }));
    }
    for (const x of [-0.5, 0, 0.5]) scene.add(box(0.5, 0.5, backZ - frontZ - 4, 0x1c1c22, { x: x * halfW, y: roofY - 1.6, z: midZ }));
    // LED ribbon board around the stands
    const ribbonY = Math.max(maxY + 3, 6);
    for (const side of [-1, 1]) scene.add(box(0.15, 0.9, backZ - frontZ - 10, 0x0f6a35, { basic: true, x: side * (halfW - 0.2), y: ribbonY, z: midZ + 3 }));
    scene.add(box(halfW * 2 - 2, 0.9, 0.15, 0x0f6a35, { basic: true, y: ribbonY, z: backZ - 0.2 }));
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
  const rim = theater ? GOLD : club ? CYAN : BRAND;
  const stg = new THREE.Group();
  stg.position.x = sx;
  stg.add(box(stage.width, stage.height, stage.depth, theater ? 0x2a1a12 : 0x16121c, { y: stage.height / 2, z: -stage.depth / 2 }));
  stg.add(box(stage.width, 0.14, 0.14, rim, { basic: true, y: stage.height - 0.08, z: 0.04 })); // LED strip along the stage front edge
  stg.add(box(stage.width + 0.6, 0.1, stage.depth + 0.6, theater ? 0x3a2416 : 0x241a2c, { y: stage.height + 0.02, z: -stage.depth / 2 }));
  scene.add(stg);

  // ---- Catwalk (runway into the audience) and secondary stages ----
  for (const r of venue.runways || []) {
    const len = r.y1 - r.y0;
    scene.add(box(r.width, stage.height, len, 0x16121c, { x: r.x, y: stage.height / 2, z: r.y0 + len / 2 }));
    for (const side of [-1, 1]) {
      scene.add(box(0.1, 0.1, len, rim, { basic: true, x: r.x + side * (r.width / 2 + 0.02), y: stage.height - 0.06, z: r.y0 + len / 2 }));
    }
  }
  for (const p of venue.platforms || []) {
    const side = p.shape === 'diamond' ? p.size / Math.SQRT2 : p.size;
    const plat = box(side, stage.height, side, 0x16121c, { x: p.x, y: stage.height / 2, z: p.y });
    const edge = box(side + 0.2, 0.1, side + 0.2, rim, { basic: true, x: p.x, y: stage.height - 0.04, z: p.y });
    if (p.shape === 'diamond') { plat.rotation.y = Math.PI / 4; edge.rotation.y = Math.PI / 4; }
    scene.add(plat, edge);
  }
  // Technical area (FOH: sound and lighting desks) in the audience
  for (const f of venue.features || []) {
    scene.add(box(f.w, f.h, f.d, 0x1c1a22, { x: f.x, y: f.h / 2, z: f.y }));
    scene.add(box(f.w + 0.2, 0.08, f.d + 0.2, 0x3a3a46, { x: f.x, y: f.h + 0.04, z: f.y }));
  }

  // ---- LED screens ----
  const led = makeLed(event.title, theater);
  if (led.texture) textures.push(led.texture);
  const screenCfg = venue.screen;
  const sw = screenCfg?.width ?? stage.width * 0.7;
  const sh = screenCfg?.height ?? (club ? 3.6 : 6);
  const screenY = stage.height + sh / 2 + (club ? 0.6 : 0.9);
  const ledMaterial = (fallback) => new THREE.MeshBasicMaterial(led.texture ? { map: led.texture } : { color: fallback });
  if (theater) {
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
      }
    }
  }

  // ---- Loa ----
  if (!theater) {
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
  if (outdoor) {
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
    const z = club ? -stage.depth * 0.55 : -stage.depth * 0.45;
    p.position.set(sx + px, stage.height + 0.95, z);
    scene.add(p);
    return { mesh: p, x: sx + px };
  });
  const lead = performers[club ? 0 : 1];

  // ---- Lighting truss and beams ----
  const trussY = club ? roofY - 0.6 : stage.height + (theater ? 11.6 : sh + 3.6);
  scene.add(box(stage.width + 2, 0.25, 0.25, 0x2a2a33, { x: sx, y: trussY, z: -stage.depth * 0.55 }));
  scene.add(box(stage.width + 2, 0.25, 0.25, 0x2a2a33, { x: sx, y: trussY, z: -2.2 }));
  const beams = [];
  const reach = Math.min(Math.max(maxZ * 0.3, club ? 6 : 14), 40); // how far into the audience the beams sweep
  for (let i = 0; i < theme.beams; i += 1) {
    const fx = sx + ((i + 0.5) / theme.beams - 0.5) * (stage.width + 1);
    const fz = i % 2 ? -2.2 : -stage.depth * 0.55;
    const g = new THREE.Group();
    g.position.set(fx, trussY - 0.2, fz);
    const geo = new THREE.ConeGeometry(club ? 1.2 : 1.9, 40, 24, 1, true);
    geo.translate(0, -20, 0); // cone tip at the fixture, widening downward
    g.add(new THREE.Mesh(geo, glowMat(theme.beamColors[i % theme.beamColors.length], theater ? 0.09 : 0.13)));
    g.add(box(0.5, 0.5, 0.5, 0x15151a, { y: 0.1 }));
    scene.add(g);
    beams.push({ g, phase: i * 1.3, fx });
  }

  // ---- Followspots from the back of the hall tracking the lead performer ----
  const spots = [];
  if (!club) {
    const sy = outdoor ? 16 : roofY - 1.5;
    const sz = Math.min(backZ - 4, 70);
    for (const side of [-1, 1]) {
      const geo = new THREE.CylinderGeometry(0.12, 1.1, 1, 20, 1, true);
      geo.translate(0, -0.5, 0);
      const cone = new THREE.Mesh(geo, glowMat(0xfff1d6, theater ? 0.09 : 0.06));
      cone.position.set(side * Math.min(halfW * 0.45, 25), sy, sz);
      scene.add(cone);
      spots.push(cone);
    }
  }
  const spotDisc = new THREE.Mesh(new THREE.CircleGeometry(1.3, 28), glowMat(0xfff1d6, 0.28));
  spotDisc.rotation.x = -Math.PI / 2;
  if (spots.length) scene.add(spotDisc);

  // ---- Lasers sweeping from behind the stage ----
  const lasers = new THREE.Group();
  lasers.position.set(sx, stage.height + Math.min(sh, 8) + (club ? 0.4 : 1.5), -stage.depth + 1);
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
  const fountains = [-0.42, -0.15, 0.15, 0.42].map((k) => sx + k * stage.width);
  if (SPARK_N) scene.add(sparks.pts);

  // ---- Fireworks (outdoor) ----
  const FB = theme.fireworks ? 6 : 0;
  const FP = 80;
  const fw = particles(Math.max(1, FB * FP), 1.5, glow);
  const fv = new Float32Array(FB * FP * 3);
  const fwColors = [NEON, 0xffffff, GOLD, CYAN, 0xffd166, BRAND].map((c) => new THREE.Color(c));
  const bursts = Array.from({ length: FB }, (_, i) => ({ state: 'wait', timer: 0.5 + i * 0.9, x: 0, y: 0, z: 0, top: 0, color: fwColors[0] }));
  if (FB) scene.add(fw.pts);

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
    tmp.scale.set(1, 1, 1);
    tmp.position.set(s.x, s.z - 0.05, s.y);
    tmp.updateMatrix();
    cushion.setMatrixAt(i, tmp.matrix);
    tmp.position.set(s.x + back[0] * 0.19, s.z + 0.15, s.y + back[1] * 0.19);
    tmp.updateMatrix();
    backrest.setMatrixAt(i, tmp.matrix);
    col.set(s.st === 1 ? 0x2c2c2c : s.color).multiplyScalar(s.st === 1 ? 1 : 0.6);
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
  const bodyGeo = new THREE.CapsuleGeometry(0.19, 0.42, 3, 8);
  const headGeo = new THREE.SphereGeometry(0.115, 10, 8);
  const bodies = new THREE.InstancedMesh(bodyGeo, new THREE.MeshLambertMaterial({ color: 0xffffff }), Math.max(1, seats.length));
  const heads = new THREE.InstancedMesh(headGeo, new THREE.MeshLambertMaterial({ color: 0xffffff }), Math.max(1, seats.length));
  const sticks = particles(Math.max(1, seats.length), 0.34, glow);
  scene.add(bodies, heads, sticks.pts);
  let people = [];
  const skin = [0xe0b79a, 0xc99573, 0xf0cdb4, 0x9a6b4d, 0xd8a98a];

  // Effects toggled from the UI
  const fx = { sticks: true, show: true };
  const stickColor = new THREE.Color(STICK_COLORS[0].hex);

  function layoutPeople(mode, viewerId) {
    people = [];
    const viewer = seats.find((a) => a.id === viewerId);
    for (const s of seats) {
      if (s.id === viewerId) continue;
      // Do not place people right in front of the viewer (a head just ahead would block most of the view)
      if (viewer && Math.hypot(s.x - viewer.x, s.y - viewer.y) < 1.5) continue;
      const standing = s.kind === 'standing';
      const filled = s.st === 1 || (mode === 'full' && rnd(s.id) < (standing ? 0.42 : 0.6));
      if (!filled) continue;
      const [fx0, fy0] = s.facing || [0, -1];
      const lean = standing ? 0 : 0.05; // seated people lean back toward the backrest
      people.push({
        x: s.x - fx0 * lean + (rnd(s.id + 9) - 0.5) * 0.08, z: s.y - fy0 * lean + (rnd(s.id + 5) - 0.5) * 0.08,
        base: s.z + (standing ? 0.9 : 0.5), headUp: standing ? 0.72 : 0.55, standing,
        stick: rnd(s.id + 13) < theme.sticks, side: rnd(s.id + 17) < 0.5 ? -1 : 1,
        phase: rnd(s.id + 1) * 6.28, color: PALETTE[Math.floor(rnd(s.id + 3) * PALETTE.length)], skin: skin[Math.floor(rnd(s.id + 7) * skin.length)],
      });
    }
    people.forEach((p, i) => {
      bodies.setColorAt(i, col.set(p.color));
      heads.setColorAt(i, col.set(p.skin));
    });
    bodies.count = heads.count = people.length;
    if (bodies.instanceColor) bodies.instanceColor.needsUpdate = heads.instanceColor.needsUpdate = true;
    placePeople(0);
  }
  function placePeople(t) {
    const showSticks = fx.sticks;
    let k = 0;
    people.forEach((p, i) => {
      const bob = reducedMotion ? 0 : Math.sin(t * (p.standing ? 4 : 2.2) + p.phase) * (p.standing ? 0.07 : 0.025);
      tmp.position.set(p.x, p.base + bob, p.z);
      tmp.updateMatrix();
      bodies.setMatrixAt(i, tmp.matrix);
      tmp.position.set(p.x, p.base + p.headUp + bob, p.z);
      tmp.updateMatrix();
      heads.setMatrixAt(i, tmp.matrix);
      if (showSticks && p.stick) {
        // Raised hands wave the lightsticks; brightness travels as a wave from the front to the back of the hall
        const sw = reducedMotion ? 0 : Math.sin(t * 2.4 + p.phase);
        sticks.pos[k * 3] = p.x + p.side * 0.12 + sw * 0.16;
        sticks.pos[k * 3 + 1] = p.base + p.headUp + 0.42 + bob + Math.abs(sw) * 0.05;
        sticks.pos[k * 3 + 2] = p.z;
        const b = reducedMotion ? 1 : 0.5 + 0.5 * Math.max(0, Math.sin(t * 2.2 - p.z * 0.16));
        sticks.colors[k * 3] = stickColor.r * b;
        sticks.colors[k * 3 + 1] = stickColor.g * b;
        sticks.colors[k * 3 + 2] = stickColor.b * b;
        k += 1;
      }
    });
    bodies.instanceMatrix.needsUpdate = heads.instanceMatrix.needsUpdate = true;
    sticks.geo.setDrawRange(0, k);
    sticks.flush();
  }
  layoutPeople(crowd, viewerSeatId);

  function setEffects(next) {
    Object.assign(fx, next);
    if (next.stickColor) stickColor.set(next.stickColor);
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
    const active = fx.show && !reducedMotion && t % 11 < 2.6;
    for (let i = 0; i < SPARK_N; i += 1) {
      const j = i * 3;
      if (sAge[i] >= sLife[i]) {
        if (!active || Math.random() > 0.3) { sparks.pos[j + 1] = -1000; continue; }
        sparks.pos[j] = fountains[i % fountains.length] + (Math.random() - 0.5) * 0.2;
        sparks.pos[j + 1] = stage.height + 0.1;
        sparks.pos[j + 2] = -0.4;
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

  function updateFireworks(dt) {
    const active = fx.show && !reducedMotion;
    bursts.forEach((b, bi) => {
      const o = bi * FP;
      b.timer -= dt;
      if (b.state === 'wait') {
        if (b.timer > 0 || !active) return;
        b.state = 'rise';
        b.timer = 1.1;
        b.x = sx + (Math.random() - 0.5) * Math.max(120, stage.width * 3);
        b.z = -stage.depth - 25 - Math.random() * 50;
        b.top = 40 + Math.random() * 30;
        b.color = fwColors[Math.floor(Math.random() * fwColors.length)];
      }
      if (b.state === 'rise') {
        const p = Math.min(1, 1 - b.timer / 1.1);
        fw.pos.set([b.x, b.top * Math.sqrt(p), b.z], o * 3);
        fw.colors.set([0.7, 0.6, 0.4], o * 3);
        if (b.timer <= 0) {
          b.state = 'burst';
          b.timer = 2.6;
          for (let i = 0; i < FP; i += 1) {
            const j = (o + i) * 3;
            const u = Math.random() * 2 - 1, a = Math.random() * Math.PI * 2, r = Math.sqrt(1 - u * u), sp = 10 + Math.random() * 5;
            fv[j] = r * Math.cos(a) * sp; fv[j + 1] = u * sp; fv[j + 2] = r * Math.sin(a) * sp;
            fw.pos.set([b.x, b.top, b.z], j);
          }
        }
        return;
      }
      // Exploding: particles fly out, fall slowly and fade
      const fade = Math.max(0, b.timer / 2.6) ** 1.5;
      for (let i = 0; i < FP; i += 1) {
        const j = (o + i) * 3;
        fv[j + 1] -= 3.5 * dt;
        const drag = 1 - 0.9 * dt;
        fv[j] *= drag; fv[j + 1] *= drag; fv[j + 2] *= drag;
        fw.pos[j] += fv[j] * dt; fw.pos[j + 1] += fv[j + 1] * dt; fw.pos[j + 2] += fv[j + 2] * dt;
        fw.colors[j] = b.color.r * fade; fw.colors[j + 1] = b.color.g * fade; fw.colors[j + 2] = b.color.b * fade;
      }
      if (b.timer <= 0) {
        b.state = 'wait';
        b.timer = 0.3 + Math.random() * 2.5;
        for (let i = 0; i < FP; i += 1) fw.pos[(o + i) * 3 + 1] = -1000;
      }
    });
    fw.flush();
  }

  function update(t) {
    frame += 1;
    const dt = Math.min(0.05, Math.max(0, t - lastT));
    lastT = t;
    const sway = reducedMotion ? 0 : 1;
    for (const b of beams) {
      const tx = b.fx * 0.5 + Math.sin(t * 0.7 + b.phase) * (club ? 5 : 9) * sway;
      const tz = reach + Math.cos(t * 0.5 + b.phase * 1.7) * (club ? 4 : 9) * sway;
      dir.set(tx - b.g.position.x, -b.g.position.y, tz - b.g.position.z).normalize();
      b.g.quaternion.setFromUnitVectors(down, dir);
    }
    const pulse = reducedMotion ? 1 : 0.85 + Math.sin(t * 5) * 0.15;
    washL.intensity = 260 * pulse;
    washR.intensity = 200 * (2 - pulse);
    if (!reducedMotion && led.texture && t - lastLed > 0.1) { led.draw(t); lastLed = t; }
    if (!reducedMotion && frame % 2 === 0) placePeople(t);
    if (!reducedMotion) for (const [o, speed] of spin) o.rotation.y = t * speed;

    // Performers
    if (!reducedMotion) {
      performers.forEach((p, i) => {
        if (p === lead && !club) p.mesh.position.x = sx + Math.sin(t * 0.22) * stage.width * 0.22;
        else p.mesh.position.x = p.x + Math.sin(t * 1.5 + i) * 0.15;
        p.mesh.position.y = stage.height + 0.95 + Math.abs(Math.sin(t * 3 + i)) * 0.06;
      });
    }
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
      lasers.visible = fx.show && (reducedMotion || Math.sin(t * 0.45) > -0.35);
      if (lasers.visible) {
        const open = reducedMotion ? 0.7 : 0.55 + 0.45 * Math.sin(t * 0.7);
        lasers.children.forEach((m, i) => {
          const k = theme.lasers > 1 ? i / (theme.lasers - 1) - 0.5 : 0;
          m.rotation.y = k * 1.3 * open + (reducedMotion ? 0 : Math.sin(t * 0.35) * 0.3);
          m.rotation.x = (club ? 0.08 : 0.05) + (reducedMotion ? 0 : Math.sin(t * 0.9 + i * 0.6) * 0.05);
        });
      }
    }
    // Drifting haze
    if (!reducedMotion && haze.visible) haze.children.forEach((s, i) => { s.position.x = s.userData.x0 + Math.sin(t * 0.06 + i) * 2.5; });
    if (SPARK_N) updateSparks(dt, t);
    if (FB) updateFireworks(dt);
  }

  function dispose() {
    scene.traverse((o) => {
      o.geometry?.dispose?.();
      const m = o.material;
      if (Array.isArray(m)) m.forEach((x) => x.dispose?.()); else m?.dispose?.();
    });
    for (const t of textures) t.dispose();
  }

  return { scene, update, dispose, setCrowd: layoutPeople, setEffects };
}
