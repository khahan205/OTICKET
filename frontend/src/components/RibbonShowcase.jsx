import { useEffect, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { bannerSources, formatShortDate } from '../format.js';
import { tx } from '../i18n.jsx';

// Scroll-driven showcase: event banners sweep through space as one curved ribbon, then land in a grid.
// Two headline lines slide across in opposite directions while it happens. Click a landed card to open the event.
// Falls back to a plain grid when WebGL is missing or the visitor prefers reduced motion.

const clamp = (x, a = 0, b = 1) => Math.min(b, Math.max(a, x));
const mix = (a, b, t) => a + (b - a) * t;
const ease = (t) => t * t * (3 - 2 * t);
const out = (t) => 1 - (1 - t) ** 3;
const span = (p, a, b) => clamp((p - a) / (b - a));

const CARD_W = 2.1;
const CARD_H = 1.32;
const STEP = CARD_W + 0.03;
const NX = 28;
const NY = 3;
const GZ = 8;
const FOV = 35;
const RIB_A = 0.14;
const RIB_B = 0.63;

const VS = 'varying vec2 vUv;void main(){vUv=uv;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}';
// Rounded card with a thin light rim; the image is cropped to cover the card
const FS = `uniform sampler2D map;uniform vec2 cover;uniform float aspect,ready,radius;varying vec2 vUv;
void main(){
  vec2 q=(abs(vUv-.5)-.5)*vec2(aspect,1.)+radius;
  float d=length(max(q,0.))+min(max(q.x,q.y),0.)-radius;
  float px=fwidth(d),a=1.-smoothstep(-px,px,d);
  if(a<.01)discard;
  vec2 uv=vUv;if(!gl_FrontFacing)uv.x=1.-uv.x;
  vec3 c=mix(vec3(.075),texture2D(map,(uv-.5)*cover+.5).rgb,ready);
  float edge=smoothstep(-.012-px,-.012,d);
  gl_FragColor=vec4(mix(c,vec3(1.),edge*.1),a);
}`;

// First image of the list that loads (banner, poster, default picture)
function loadFirst(sources) {
  return new Promise((resolve) => {
    const list = sources.filter(Boolean);
    const next = (i) => {
      if (i >= list.length) { resolve(null); return; }
      const img = new Image();
      img.decoding = 'async';
      img.onload = () => resolve(img);
      img.onerror = () => next(i + 1);
      img.src = list[i];
    };
    next(0);
  });
}

function startScene(THREE, els, items, onOpen) {
  const { track, stage, canvas, l1, l2, cap, intro, rule, tag, outro } = els;
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true });
  renderer.setClearColor(0, 0);
  renderer.outputColorSpace = THREE.LinearSRGBColorSpace; // textures pass through untouched (they are already sRGB)
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(FOV, 1, 0.1, 100);

  // Ribbon path: a shallow arc close to the camera, then long runs far behind it
  const SAMPLES = 1200;
  const pathP = [];
  const pathT = [];
  const PH0 = -1.5;
  const PH1 = Math.PI * 2 + 1.35;
  const pts = [];
  for (let i = 0; i <= 160; i++) {
    const t = i / 160;
    const ph = mix(PH0, PH1, t);
    const cs = Math.cos(ph);
    const u = 2 * t - 1;
    const depth = cs > 0 ? 7.6 + 16.4 * cs ** 0.9 : 7.6 + 2.2 * cs;
    const edge = 0.84 + 0.5 * span(0.14 - t, 0, 0.14) + 0.8 * span(t, 0.84, 1);
    pts.push(new THREE.Vector3(edge * Math.sin(ph) * depth * 0.561, 0.5 * Math.sign(u) * Math.abs(u) ** 1.4 * depth * 0.63, -depth));
  }
  const path = new THREE.CatmullRomCurve3(pts, false, 'centripetal');
  path.arcLengthDivisions = 1500;
  const PATH_L = path.getLength();
  for (let i = 0; i <= SAMPLES; i++) { const u = i / SAMPLES; pathP.push(path.getPointAt(u)); pathT.push(path.getTangentAt(u)); }
  const at = (s, op, ot) => {
    const f = clamp(s / PATH_L) * SAMPLES;
    const i = Math.min(SAMPLES - 1, Math.floor(f));
    const k = f - i;
    op.lerpVectors(pathP[i], pathP[i + 1], k);
    ot.lerpVectors(pathT[i], pathT[i + 1], k).normalize();
  };

  const cards = items.map((ev, i) => {
    const geo = new THREE.PlaneGeometry(1, 1, NX, NY);
    const mat = new THREE.ShaderMaterial({
      vertexShader: VS, fragmentShader: FS, transparent: true, side: THREE.DoubleSide,
      uniforms: { map: { value: null }, cover: { value: new THREE.Vector2(1, 1) }, aspect: { value: CARD_W / CARD_H }, ready: { value: 0 }, radius: { value: 0.018 } },
    });
    const mesh = new THREE.Mesh(geo, mat);
    mesh.frustumCulled = false;
    mesh.visible = false;
    scene.add(mesh);
    const c = { i, ev, geo, mat, mesh, rect: null, tex: null };
    loadFirst(bannerSources(ev)).then((img) => {
      if (!img || c.disposed) return;
      const tex = new THREE.Texture(img);
      tex.colorSpace = THREE.NoColorSpace;
      tex.minFilter = THREE.LinearFilter;
      tex.generateMipmaps = false;
      tex.needsUpdate = true;
      c.tex = tex;
      const ia = img.naturalWidth / img.naturalHeight;
      const ca = CARD_W / CARD_H;
      mat.uniforms.map.value = tex;
      mat.uniforms.cover.value.set(ia > ca ? ca / ia : 1, ia > ca ? 1 : ia / ca);
      mat.uniforms.ready.value = 1;
    });
    return c;
  });

  // Layout
  let W = 1;
  let H = 1;
  let asp = 1;
  let cols = 3;
  let rows = 2;
  let tanH = 0.3153;
  const resize = () => {
    W = stage.clientWidth; H = stage.clientHeight; asp = W / H;
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.5)); // sharp enough, far cheaper on hi-dpi screens
    renderer.setSize(W, H, false);
    camera.aspect = asp;
    camera.fov = asp < 16 / 9 ? (Math.atan(0.561 / asp) * 360) / Math.PI : FOV;
    camera.updateProjectionMatrix();
    tanH = Math.tan((camera.fov * Math.PI) / 360);
    cols = asp < 0.9 ? 2 : 3;
    rows = asp < 0.9 ? 3 : 2;
  };
  let dirty = true;
  resize();
  const ro = new ResizeObserver(() => { resize(); dirty = true; });
  ro.observe(stage);
  const grid = (i) => {
    const vh = 2 * GZ * tanH;
    const vw = vh * asp;
    const gw = vw * (cols === 3 ? 0.74 : 0.88);
    const gap = gw * 0.017;
    const cw = (gw - gap * (cols - 1)) / cols;
    const ch = cw / (CARD_W / CARD_H);
    const gh = ch * rows + gap * 1.6 * (rows - 1);
    const c = i % cols;
    const r = Math.floor(i / cols);
    return { x: -gw / 2 + cw / 2 + c * (cw + gap), y: gh / 2 - ch / 2 - r * (ch + gap * 1.6), w: cw, h: ch, vw, vh, c, r };
  };

  // Poses
  const op = new THREE.Vector3();
  const ot = new THREE.Vector3();
  const up = new THREE.Vector3();
  const Y = new THREE.Vector3(0, 1, 0);
  const vp = new THREE.Vector3();
  const poseRibbon = (c, head) => {
    const pos = c.geo.attributes.position;
    const centre = head - c.i * STEP;
    for (let iy = 0; iy <= NY; iy++) {
      for (let ix = 0; ix <= NX; ix++) {
        const k = iy * (NX + 1) + ix;
        at(centre + (ix / NX - 0.5) * CARD_W, op, ot);
        up.copy(Y).addScaledVector(ot, -Y.dot(ot)).normalize(); // keep the sheet upright along the curve
        vp.copy(op).addScaledVector(up, (0.5 - iy / NY) * CARD_H);
        pos.setXYZ(k, vp.x, vp.y, vp.z);
      }
    }
    pos.needsUpdate = true;
  };
  const poseGrid = (c, q) => {
    const g = grid(c.i);
    const pos = c.geo.attributes.position;
    const dx = (g.c - (cols - 1) / 2) * 1.2;
    const dy = g.r < rows / 2 ? 1 : -1;
    const ox = dx * g.vw * 0.62 * (1 - q);
    const oy = dy * g.vh * (g.c === 1 ? 0.95 : 0.34) * (1 - q);
    const tilt = (1 - q) * 0.22 * (g.c - 1 || 0.5) * dy;
    const cs = Math.cos(tilt);
    const sn = Math.sin(tilt);
    for (let iy = 0; iy <= NY; iy++) {
      for (let ix = 0; ix <= NX; ix++) {
        const k = iy * (NX + 1) + ix;
        const x = (ix / NX - 0.5) * g.w;
        const y = (0.5 - iy / NY) * g.h;
        pos.setXYZ(k, g.x + ox + x * cs - y * sn, g.y + oy + x * sn + y * cs, -GZ - (1 - q) * 0.6 * Math.sin((ix / NX) * Math.PI));
      }
    }
    pos.needsUpdate = true;
    c.rect = q > 0.98 ? g : null;
  };

  let p = 0;
  let target = 0;
  const render = () => {
    const rise = 1 - out(span(p, 0, 0.12));
    const run = mix(-50, 76, span(p, 0, 0.58));
    l1.style.transform = `translate3d(${run}vw,${rise * 34}vh,0)`;
    l2.style.transform = `translate3d(${-run}vw,${rise * 34}vh,0)`;
    cap.style.opacity = String(1 - span(p, 0.52, 0.57));
    cap.style.transform = `translate(-50%,calc(-50% + ${rise * 34}vh))`;
    intro.style.opacity = String(1 - span(p, 0, 0.05));
    rule.style.transform = `scaleX(${ease(span(p, 0.72, 0.86))})`;
    outro.style.opacity = String(span(p, 0.8, 0.9));
    const pr = span(p, RIB_A, RIB_B);
    const head = mix(0, PATH_L + cards.length * STEP, pr);
    const end = PATH_L - CARD_W;
    for (const c of cards) {
      const s = head - c.i * STEP;
      if (s < end) {
        c.mesh.visible = s > CARD_W;
        c.rect = null;
        if (c.mesh.visible) poseRibbon(c, head);
      } else if (c.i < cols * rows) {
        // each card flies to its slot the moment it leaves the ribbon
        const st = mix(RIB_A, RIB_B, (end + c.i * STEP) / (PATH_L + cards.length * STEP));
        const q = out(span(p, st, st + 0.13));
        c.mesh.visible = q > 0.001;
        if (c.mesh.visible) poseGrid(c, q); else c.rect = null;
      } else {
        c.mesh.visible = false;
        c.rect = null;
      }
    }
    renderer.render(scene, camera);
  };

  // Only animate while the section is on screen
  let onScreen = false;
  const io = new IntersectionObserver(([e]) => { onScreen = e.isIntersecting; }, { rootMargin: '200px 0px' });
  io.observe(track);
  let raf = 0;
  const loop = () => {
    raf = requestAnimationFrame(loop);
    if (!onScreen) return;
    const r = track.getBoundingClientRect();
    target = clamp(-r.top / Math.max(1, r.height - window.innerHeight));
    if (p === target && !dirty) return; // settled: nothing to redraw
    dirty = false;
    p += (target - p) * 0.09;
    if (Math.abs(target - p) < 0.00005) p = target;
    render();
  };
  render();
  raf = requestAnimationFrame(loop);

  // Hover a landed card: name tag follows the pointer; click opens the event
  const hitAt = (e) => {
    if (p < 0.86) return null;
    const b = stage.getBoundingClientRect();
    const nx = (e.clientX - b.left) / W - 0.5;
    const ny = 0.5 - (e.clientY - b.top) / H;
    return cards.find((c) => c.rect && Math.abs(nx * c.rect.vw - c.rect.x) < c.rect.w / 2 && Math.abs(ny * c.rect.vh - c.rect.y) < c.rect.h / 2) || null;
  };
  const onMove = (e) => {
    const hit = hitAt(e);
    tag.style.opacity = hit ? '1' : '0';
    stage.style.cursor = hit ? 'pointer' : '';
    if (hit) {
      const b = stage.getBoundingClientRect();
      tag.textContent = hit.ev.title;
      tag.style.transform = `translate(${e.clientX - b.left + 14}px,${e.clientY - b.top + 16}px)`;
    }
  };
  const onClick = (e) => { const hit = hitAt(e); if (hit) onOpen(hit.ev); };
  stage.addEventListener('pointermove', onMove);
  stage.addEventListener('click', onClick);

  return () => {
    cancelAnimationFrame(raf);
    io.disconnect();
    ro.disconnect();
    stage.removeEventListener('pointermove', onMove);
    stage.removeEventListener('click', onClick);
    for (const c of cards) { c.disposed = true; c.geo.dispose(); c.mat.dispose(); c.tex?.dispose(); }
    renderer.dispose();
  };
}

// Plain grid used without WebGL / with reduced motion
function StaticGrid({ items }) {
  return (
    <section aria-labelledby="ribbon-title">
      <h2 id="ribbon-title" className="mb-7 font-dot text-5xl md:text-6xl">{tx('Đêm nhạc')} <span className="text-current/55">{tx('Của bạn')}</span></h2>
      <ul className="grid grid-cols-2 gap-3 lg:grid-cols-3">
        {items.slice(0, 6).map((e) => (
          <li key={e.id}>
            <Link to={`/su-kien/${e.slug}`} className="group block overflow-hidden rounded-xl focus-visible:outline-2 focus-visible:outline-white">
              <img src={bannerSources(e)[0]} alt={e.title} loading="lazy" className="aspect-[2.1/1.32] w-full object-cover transition-transform duration-500 group-hover:scale-105"
                onError={(ev) => { const s = bannerSources(e); const i = s.indexOf(ev.currentTarget.getAttribute('src')); if (s[i + 1]) ev.currentTarget.src = s[i + 1]; }} />
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}

export default function RibbonShowcase({ events }) {
  const navigate = useNavigate();
  const refs = {
    track: useRef(null), stage: useRef(null), canvas: useRef(null), l1: useRef(null), l2: useRef(null),
    cap: useRef(null), intro: useRef(null), rule: useRef(null), tag: useRef(null), outro: useRef(null),
  };
  const [plain, setPlain] = useState(() => window.matchMedia('(prefers-reduced-motion: reduce)').matches);
  const items = events.slice(0, 8);
  const sig = items.map((e) => e.slug).join('|');

  useEffect(() => {
    if (plain || items.length < 3) return undefined;
    let stop = () => {};
    let cancelled = false;
    import('three').then((THREE) => {
      if (cancelled) return;
      const els = Object.fromEntries(Object.entries(refs).map(([k, r]) => [k, r.current]));
      if (Object.values(els).some((x) => !x)) return;
      try {
        stop = startScene(THREE, els, items, (ev) => navigate(`/su-kien/${ev.slug}`));
      } catch {
        setPlain(true); // no WebGL
      }
    }).catch(() => setPlain(true));
    return () => { cancelled = true; stop(); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [plain, sig]);

  if (items.length < 3) return null;
  if (plain) return <StaticGrid items={items} />;

  const hl = 'pointer-events-none absolute inset-x-0 whitespace-nowrap text-center font-dot text-[clamp(48px,9vw,170px)] leading-none will-change-transform';
  return (
    <section data-no-rv aria-labelledby="ribbon-title" ref={refs.track} className="full-bleed relative h-[600vh]">
      <div ref={refs.stage} className="sticky top-0 h-[100svh] overflow-hidden bg-black text-white">
        <h2 id="ribbon-title" className="sr-only">{tx('Đêm nhạc của bạn')}</h2>
        <div ref={refs.l1} className={`${hl} top-[calc(50%-1.22em)]`} aria-hidden="true"><span className="mr-[15vw] inline-block">{tx('Đêm nhạc')}</span></div>
        <div ref={refs.l2} className={`${hl} top-[calc(50%+0.24em)] text-white/70`} aria-hidden="true"><span className="ml-[15vw] inline-block">{tx('Của bạn')}</span></div>
        <p ref={refs.cap} className="pointer-events-none absolute left-1/2 top-1/2 w-[15em] -translate-x-1/2 -translate-y-1/2 text-center text-[0.8125rem] font-medium uppercase leading-snug tracking-[0.03em]">
          {tx('Kéo xuống để xem các show đang chờ bạn.')}
        </p>
        <div ref={refs.intro} className="pointer-events-none absolute inset-0" aria-hidden="true">
          <div className="absolute inset-x-0 top-0 h-[42%] bg-linear-to-b from-white/10 to-transparent" />
          <div className="absolute inset-x-8 top-[37.5%] h-px bg-white/15">
            <i className="absolute left-1/2 -top-[0.62em] -ml-[0.3em] bg-black px-[0.3em] font-mono text-[13px] not-italic leading-tight text-[#8d8b86]">+</i>
          </div>
        </div>
        <div ref={refs.rule} className="pointer-events-none absolute inset-x-[3.5vw] top-1/2 h-px origin-left scale-x-0 bg-white/15" aria-hidden="true" />
        <canvas ref={refs.canvas} className="absolute inset-0 block h-full w-full" />
        <p ref={refs.outro} className="pointer-events-none absolute inset-x-0 top-8 text-center font-mono text-[0.75rem] uppercase tracking-[0.08em] opacity-0">
          {tx('Bấm vào một show để xem chi tiết')}
        </p>
        <div ref={refs.tag} className="pointer-events-none absolute left-0 top-0 whitespace-nowrap rounded-full bg-white px-3 py-1.5 text-[0.75rem] font-semibold text-black opacity-0 transition-opacity duration-150" aria-hidden="true" />

        <div className="absolute inset-x-5 bottom-6 grid grid-cols-[1fr_auto] items-end gap-4 text-[0.8125rem] leading-snug md:inset-x-8 md:grid-cols-[1fr_auto_1fr]">
          <p className="max-w-[21em] text-white/85">{tx('Concert, fan meeting và lễ hội âm nhạc, đặt chỗ ngay trên sơ đồ 3D.')}</p>
          <p className="hidden font-mono text-[0.75rem] uppercase tracking-[0.06em] md:block" aria-hidden="true">
            Concert<span className="mx-3 text-[#8d8b86]">/</span>Fan meeting<span className="mx-3 text-[#8d8b86]">/</span>Festival<span className="mx-3 text-[#8d8b86]">/</span>Live
          </p>
          <a href="#all-events" className="flex items-center gap-3 justify-self-end font-mono text-[0.75rem] uppercase tracking-[0.06em] after:h-px after:w-6 after:bg-white after:transition-all hover:after:w-10 focus-visible:outline-2 focus-visible:outline-white">
            {tx('Xem tất cả sự kiện')}
          </a>
        </div>
        {/* Keyboard / screen reader access to the same events */}
        <ul className="sr-only">
          {items.slice(0, 6).map((e) => (
            <li key={e.id}><Link to={`/su-kien/${e.slug}`}>{e.title} · {formatShortDate(e.starts_at)}</Link></li>
          ))}
        </ul>
      </div>
    </section>
  );
}
