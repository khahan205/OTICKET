import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { tx, useLang } from '../i18n.jsx';

// Canvas text ignores font-variation-settings, so the site's dot shape (.font-dot: Handjet with
// round dots) cannot be set on the 2D context. The headline is drawn as an SVG picture instead,
// with the variable Handjet files embedded, and that picture is copied onto the canvas.
const DOT_CSS = 'https://fonts.googleapis.com/css2?family=Handjet:wght,ELGR,ELSH@100..900,1..2,0..16&display=swap';
const DOT_STYLE = 'font-family:Handjet;font-weight:500;font-variation-settings:"ELSH" 8,"ELGR" 1';
let dotFontCss;
const toDataUrl = (url) => fetch(url).then((r) => r.blob()).then((b) => new Promise((ok, fail) => {
  const fr = new FileReader();
  fr.onload = () => ok(fr.result);
  fr.onerror = fail;
  fr.readAsDataURL(b);
}));
// @font-face rules for Latin, Latin Extended and Vietnamese, with the font files inlined
function loadDotFont() {
  dotFontCss ||= fetch(DOT_CSS)
    .then((r) => r.text())
    .then((css) => Promise.all([...css.matchAll(/src:\s*url\(([^)]+)\)[^;]*;\s*unicode-range:\s*([^;]+);/g)]
      .filter(([, , range]) => /U\+0000|U\+1EA0|U\+0100/.test(range))
      .map(([, url, range]) => toDataUrl(url).then((data) =>
        `@font-face{font-family:Handjet;font-weight:100 900;src:url(${data}) format("woff2");unicode-range:${range.trim()}}`))))
    .then((rules) => rules.join(''));
  return dotFontCss;
}
const escapeXml = (t) => t.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);

// About page hero: a big three-line headline behind a glass cube that refracts it with a rainbow fringe.
// Drag to turn the cube (it keeps drifting slowly), arrows turn it a quarter, dots switch the headline.
// Kept light: 6 refraction samples instead of 16, refraction buffers at half size, and it only draws
// while on screen. Without WebGL the headline is shown as plain text.

const SLIDES = [
  { lines: ['Một vé', 'Một đêm', 'Nhớ mãi'], top: 'Cùng xây dựng', mid: 'tương lai của', bold: 'vé concert.' },
  { lines: ['Nhìn trước', 'Rồi mới', 'Chọn ghế'], top: 'Xem sân khấu', mid: 'từ đúng', bold: 'chỗ ngồi.' },
  { lines: ['Luyện tập', 'Trước ngày', 'Săn vé'], top: 'Quen tay', mid: 'trước giờ', bold: 'mở bán.' },
];

const GLASS_VS = `varying vec3 vNormal;varying vec3 vEye;
void main(){vec4 mv=viewMatrix*modelMatrix*vec4(position,1.);gl_Position=projectionMatrix*mv;vNormal=normalize(normalMatrix*normal);vEye=normalize(mv.xyz);}`;
const GLASS_FS = `uniform sampler2D uTexture;uniform vec2 uResolution;
uniform float uIorR,uIorY,uIorG,uIorC,uIorB,uIorP,uRefractPower,uChromatic,uSaturation,uShininess,uDiffuseness,uFresnelPower,uBackside;
uniform vec3 uLight;varying vec3 vNormal;varying vec3 vEye;
#define LOOP 6
vec3 sat(vec3 c,float a){return mix(vec3(dot(c,vec3(.2125,.7154,.0721))),c,a);}
float specular(vec3 l,float sh,float df,vec3 n,vec3 e){vec3 lv=normalize(-l);vec3 h=normalize(e+lv);return pow(max(dot(n,h),0.),sh)+max(0.,dot(n,lv))*df;}
void main(){
  vec2 uv=gl_FragCoord.xy/uResolution;
  vec3 n=normalize(vNormal);if(uBackside>.5)n=-n;
  vec3 e=normalize(vEye);vec3 col=vec3(0.);
  vec3 rR=refract(e,n,1./uIorR),rY=refract(e,n,1./uIorY),rG=refract(e,n,1./uIorG),rC=refract(e,n,1./uIorC),rB=refract(e,n,1./uIorB),rP=refract(e,n,1./uIorP);
  for(int i=0;i<LOOP;i++){
    float s=float(i)/float(LOOP)*.045;
    float r=texture2D(uTexture,uv+rR.xy*(uRefractPower+s)*uChromatic).x*.5;
    vec3 ty=texture2D(uTexture,uv+rY.xy*(uRefractPower+s)*uChromatic).rgb;float y=(ty.x*2.+ty.y*2.-ty.z)/6.;
    float g=texture2D(uTexture,uv+rG.xy*(uRefractPower+s*2.)*uChromatic).y*.5;
    vec3 tc=texture2D(uTexture,uv+rC.xy*(uRefractPower+s*2.5)*uChromatic).rgb;float c=(tc.y*2.+tc.z*2.-tc.x)/6.;
    float b=texture2D(uTexture,uv+rB.xy*(uRefractPower+s*3.)*uChromatic).z*.5;
    vec3 tp=texture2D(uTexture,uv+rP.xy*(uRefractPower+s)*uChromatic).rgb;float p=(tp.z*2.+tp.x*2.-tp.y)/6.;
    col+=vec3(r+(2.*p+2.*y-c)/3.,g+(2.*y+2.*c-p)/3.,b+(2.*c+2.*p-y)/3.);
  }
  col/=float(LOOP);col=sat(col,uSaturation);
  float sp=specular(uLight,uShininess,uDiffuseness,n,-e)+specular(vec3(1.,1.,-1.),uShininess*.6,uDiffuseness*.5,n,-e)*.6;
  col+=sp*(uBackside>.5?.35:1.);
  float f=pow(1.+dot(e,n),uFresnelPower);
  col=mix(col,vec3(1.),f*(uBackside>.5?.25:.55));
  col+=vec3(.004,.005,.007);
  gl_FragColor=vec4(col,1.);
  #include <colorspace_fragment>
}`;

function startGlass(THREE, RoundedBoxGeometry, hero, canvas, getSlide) {
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: false, powerPreference: 'high-performance' });
  renderer.setClearColor(0x000000, 1);
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  const camera = new THREE.PerspectiveCamera(30, 1, 0.1, 100);
  camera.position.set(0, 0, 10);

  // Headline drawn on a 2D canvas and shown on a fullscreen quad
  const textCanvas = document.createElement('canvas');
  const tctx = textCanvas.getContext('2d');
  const textTexture = new THREE.CanvasTexture(textCanvas);
  textTexture.colorSpace = THREE.SRGBColorSpace;
  textTexture.minFilter = THREE.LinearFilter;
  textTexture.generateMipmaps = false;
  let W = 1;
  let H = 1;
  let DPR = 1;
  let fontCss = '';
  let headlineJob = 0;
  let disposed = false;
  const drawHeadline = () => {
    const lines = getSlide().lines.map((l) => tx(l));
    textCanvas.width = Math.round(W * DPR);
    textCanvas.height = Math.round(H * DPR);
    tctx.setTransform(DPR, 0, 0, DPR, 0, 0);
    tctx.fillStyle = '#000';
    tctx.fillRect(0, 0, W, H);
    const mobile = W < 768 || W / H < 1;
    // the dot shape does not change the glyph widths, so plain Handjet is fine for measuring
    const FONT = (size) => `500 ${size}px Handjet, "Arial Black", Arial, sans-serif`;
    // Free band for the three lines: below the menu bar, above the tagline / call to action
    const top = mobile ? 96 : 118;
    const bottom = H - (mobile ? 230 : 170);
    // the block is about 3.2 font sizes tall (accents above the first line, descenders under the last)
    let fs = Math.min(H * 0.24, W * (mobile ? 0.24 : 0.13), Math.max(40, (bottom - top) / 3.2));
    tctx.font = FONT(fs);
    const widest = Math.max(...lines.map((t) => tctx.measureText(t).width));
    const maxW = W * (mobile ? 0.9 : 0.56);
    if (widest > maxW) { fs *= maxW / widest; tctx.font = FONT(fs); }
    const gap = fs * 1.02;
    const cx = W * (mobile ? 0.5 : 0.505);
    tctx.fillStyle = '#e9e9e9';
    tctx.textAlign = 'center';
    tctx.textBaseline = 'alphabetic';
    // Centre the block in the free band: first baseline so that (accent top + last descender) / 2 = band middle
    const first = (top + bottom) / 2 - ((lines.length - 1) * gap) / 2 + fs * 0.35;
    const ys = lines.map((_, i) => first + i * gap);
    if (!fontCss) {
      lines.forEach((line, i) => tctx.fillText(line, cx, ys[i]));
      textTexture.needsUpdate = true;
      return;
    }
    const job = ++headlineJob;
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${textCanvas.width}" height="${textCanvas.height}" viewBox="0 0 ${W} ${H}">`
      + `<style>${fontCss}text{${DOT_STYLE};font-size:${fs}px;fill:#e9e9e9;text-anchor:middle}</style>`
      + `<rect width="100%" height="100%" fill="#000"/>`
      + lines.map((line, i) => `<text x="${cx}" y="${ys[i]}">${escapeXml(line)}</text>`).join('')
      + '</svg>';
    const img = new Image();
    img.onload = () => {
      if (job !== headlineJob || disposed) return;
      tctx.setTransform(1, 0, 0, 1, 0, 0);
      tctx.drawImage(img, 0, 0, textCanvas.width, textCanvas.height);
      textTexture.needsUpdate = true;
      draw();
    };
    img.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
  };
  const bgScene = new THREE.Scene();
  const bgMat = new THREE.ShaderMaterial({
    uniforms: { uTex: { value: textTexture } },
    vertexShader: 'varying vec2 vUv;void main(){vUv=uv;gl_Position=vec4(position.xy,0.,1.);}',
    fragmentShader: 'uniform sampler2D uTex;varying vec2 vUv;void main(){gl_FragColor=texture2D(uTex,vUv);\n#include <colorspace_fragment>\n}',
    depthTest: false, depthWrite: false,
  });
  const bgQuad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), bgMat);
  bgQuad.frustumCulled = false;
  bgScene.add(bgQuad);

  // Glass: back faces are refracted first, then the front faces refract headline + back faces
  const uniforms = () => ({
    uTexture: { value: null }, uResolution: { value: new THREE.Vector2() },
    uIorR: { value: 1.15 }, uIorY: { value: 1.16 }, uIorG: { value: 1.18 }, uIorC: { value: 1.22 }, uIorB: { value: 1.22 }, uIorP: { value: 1.22 },
    uRefractPower: { value: 0.3 }, uChromatic: { value: 0.5 }, uSaturation: { value: 1.08 }, uShininess: { value: 90 },
    uDiffuseness: { value: 0.02 }, uFresnelPower: { value: 5 }, uBackside: { value: 0 }, uLight: { value: new THREE.Vector3(-1, 1, 1) },
  });
  const frontMat = new THREE.ShaderMaterial({ vertexShader: GLASS_VS, fragmentShader: GLASS_FS, uniforms: uniforms(), side: THREE.FrontSide });
  const backMat = new THREE.ShaderMaterial({ vertexShader: GLASS_VS, fragmentShader: GLASS_FS, uniforms: uniforms(), side: THREE.BackSide });
  backMat.uniforms.uBackside.value = 1;
  backMat.uniforms.uRefractPower.value = 0.22;
  const rtOpts = { type: THREE.HalfFloatType };
  const rtBack = new THREE.WebGLRenderTarget(1, 1, rtOpts);
  const rtFront = new THREE.WebGLRenderTarget(1, 1, rtOpts);
  backMat.uniforms.uTexture.value = rtBack.texture;
  frontMat.uniforms.uTexture.value = rtFront.texture;

  const scene = new THREE.Scene();
  const pivot = new THREE.Group();
  const spinner = new THREE.Group();
  pivot.add(spinner);
  scene.add(pivot);
  const cubeGeo = new RoundedBoxGeometry(1, 1, 1, 8, 0.12);
  const cube = new THREE.Mesh(cubeGeo, frontMat);
  spinner.add(cube);

  const layout = () => {
    W = Math.max(1, hero.clientWidth);
    H = Math.max(1, hero.clientHeight);
    DPR = Math.min(window.devicePixelRatio || 1, 1.5);
    renderer.setPixelRatio(DPR);
    renderer.setSize(W, H, false);
    camera.aspect = W / H;
    camera.updateProjectionMatrix();
    const bw = Math.round(W * DPR);
    const bh = Math.round(H * DPR);
    rtBack.setSize(Math.round(bw / 2), Math.round(bh / 2)); // refraction is blurry anyway: half size is plenty
    rtFront.setSize(Math.round(bw / 2), Math.round(bh / 2));
    frontMat.uniforms.uResolution.value.set(bw, bh); // front faces draw on screen
    backMat.uniforms.uResolution.value.set(Math.round(bw / 2), Math.round(bh / 2)); // back faces draw into the half-size buffer
    drawHeadline();
    const visH = 2 * Math.tan(THREE.MathUtils.degToRad(camera.fov / 2)) * camera.position.z;
    const visW = visH * camera.aspect;
    const mobile = W < 768 || W / H < 1;
    // Centred on the headline block (same free band as drawHeadline), a little smaller than the text
    const band = ((mobile ? 96 : 118) + H - (mobile ? 230 : 170)) / 2 / H;
    pivot.position.set(((mobile ? 0.5 : 0.517) - 0.5) * visW, (0.5 - band) * visH, 0);
    const px = Math.min(H * 0.36, W * (mobile ? 0.37 : 0.235));
    pivot.scale.setScalar((px / H) * visH);
  };

  // Drag to rotate with inertia, slow drift when idle, quarter turns from the arrows
  spinner.quaternion.setFromEuler(new THREE.Euler(-0.42, 0.62, 0.18));
  const vel = { x: 0, y: 0 };
  let dragging = false;
  let last = { x: 0, y: 0, t: 0 };
  let idle = 0;
  let spinLeft = 0;
  const axisX = new THREE.Vector3(1, 0, 0);
  const axisY = new THREE.Vector3(0, 1, 0);
  const q = new THREE.Quaternion();
  const turn = (dx, dy) => {
    q.setFromAxisAngle(axisY, dx); spinner.quaternion.premultiply(q);
    q.setFromAxisAngle(axisX, dy); spinner.quaternion.premultiply(q);
  };
  const onDown = (e) => {
    dragging = true; spinLeft = 0;
    canvas.setPointerCapture(e.pointerId);
    canvas.style.cursor = 'grabbing';
    last = { x: e.clientX, y: e.clientY, t: performance.now() };
    vel.x = 0; vel.y = 0;
  };
  const onMove = (e) => {
    if (!dragging) return;
    const now = performance.now();
    const dx = (e.clientX - last.x) * 0.008;
    const dy = (e.clientY - last.y) * 0.008;
    turn(dx, dy);
    const dt = Math.max(now - last.t, 1) / 16.67;
    vel.x = dx / dt; vel.y = dy / dt;
    last = { x: e.clientX, y: e.clientY, t: now };
  };
  const onUp = () => { if (!dragging) return; dragging = false; idle = 0; canvas.style.cursor = ''; };
  canvas.addEventListener('pointerdown', onDown);
  canvas.addEventListener('pointermove', onMove);
  canvas.addEventListener('pointerup', onUp);
  canvas.addEventListener('pointercancel', onUp);

  const still = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  let onScreen = true;
  const io = new IntersectionObserver(([e]) => { onScreen = e.isIntersecting; }, { threshold: 0 });
  io.observe(hero);
  const ro = new ResizeObserver(layout);
  ro.observe(hero);

  const clock = new THREE.Clock();
  let raf = 0;
  const draw = () => {
    renderer.setRenderTarget(rtBack);
    renderer.render(bgScene, camera);
    renderer.setRenderTarget(rtFront);
    renderer.render(bgScene, camera);
    cube.material = backMat;
    renderer.autoClear = false;
    renderer.render(scene, camera);
    renderer.autoClear = true;
    renderer.setRenderTarget(null);
    renderer.render(bgScene, camera);
    cube.material = frontMat;
    renderer.autoClear = false;
    renderer.clearDepth();
    renderer.render(scene, camera);
    renderer.autoClear = true;
  };
  const tick = () => {
    raf = requestAnimationFrame(tick);
    const dt = Math.min(clock.getDelta(), 0.05);
    if (!onScreen) return;
    const f = dt * 60;
    const busy = dragging || spinLeft || Math.abs(vel.x) + Math.abs(vel.y) > 1e-4;
    if (still && !busy) return;
    if (!dragging) {
      if (spinLeft) {
        const step = spinLeft * Math.min(1, 0.09 * f);
        turn(step, 0);
        spinLeft -= step;
        if (Math.abs(spinLeft) < 0.0005) spinLeft = 0;
      } else {
        turn(vel.x * f, vel.y * f);
        const damp = 0.94 ** f;
        vel.x *= damp; vel.y *= damp;
        idle += dt;
        const blend = Math.min(1, Math.max(0, idle - 0.6));
        if (!still) turn(0.0035 * f * blend, 0.0012 * f * blend);
      }
    }
    draw();
  };
  layout();
  draw();
  raf = requestAnimationFrame(tick);
  const redraw = () => { drawHeadline(); draw(); };
  Promise.all([loadDotFont(), document.fonts?.load('500 100px Handjet')])
    .then(([css]) => { if (disposed) return; fontCss = css; redraw(); })
    .catch(() => {});

  return {
    spin: (dir) => { spinLeft = (Math.PI / 2) * dir; vel.x = 0; vel.y = 0; },
    redraw,
    stop: () => {
      disposed = true;
      cancelAnimationFrame(raf);
      io.disconnect(); ro.disconnect();
      canvas.removeEventListener('pointerdown', onDown);
      canvas.removeEventListener('pointermove', onMove);
      canvas.removeEventListener('pointerup', onUp);
      canvas.removeEventListener('pointercancel', onUp);
      cubeGeo.dispose(); frontMat.dispose(); backMat.dispose(); bgMat.dispose(); textTexture.dispose();
      rtBack.dispose(); rtFront.dispose(); renderer.dispose();
    },
  };
}

const arrowBtn = 'grid h-10 w-10 place-items-center rounded-full border-[2.5px] border-white text-white transition hover:bg-white hover:text-black focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white';

export default function GlassHero({ count, embedded = false }) {
  const hero = useRef(null);
  const canvas = useRef(null);
  const api = useRef(null);
  const slideRef = useRef(0);
  const [slide, setSlide] = useState(0);
  const [plain, setPlain] = useState(false);
  const { lang } = useLang();
  slideRef.current = slide;

  useEffect(() => {
    let cancelled = false;
    Promise.all([import('three'), import('three/examples/jsm/geometries/RoundedBoxGeometry.js')])
      .then(([THREE, { RoundedBoxGeometry }]) => {
        if (cancelled || !hero.current || !canvas.current) return;
        try {
          api.current = startGlass(THREE, RoundedBoxGeometry, hero.current, canvas.current, () => SLIDES[slideRef.current]);
        } catch {
          setPlain(true);
        }
      })
      .catch(() => setPlain(true));
    return () => { cancelled = true; api.current?.stop(); api.current = null; };
  }, []);
  useEffect(() => { api.current?.redraw(); }, [slide, lang]);

  const go = (d) => {
    setSlide((s) => (s + d + SLIDES.length) % SLIDES.length);
    api.current?.spin(d);
  };
  const s = SLIDES[slide];
  return (
    <section ref={hero} data-no-rv aria-labelledby="about-title"
      className={`full-bleed relative h-[100svh] min-h-[520px] overflow-hidden bg-black text-white ${embedded ? '' : '-mt-28'}`}>
      <h2 id="about-title" className="sr-only">{tx('Giới thiệu OTICKET')}: {s.lines.map((l) => tx(l)).join(' ')}</h2>
      {plain ? (
        <p className="absolute inset-0 flex flex-col items-center justify-center text-center font-dot text-[clamp(3.5rem,13vw,11rem)] leading-[1.02] text-[#e9e9e9]" aria-hidden="true">
          {s.lines.map((l) => <span key={l}>{tx(l)}</span>)}
        </p>
      ) : (
        <canvas ref={canvas} className="absolute inset-0 block h-full w-full cursor-grab touch-pan-y" aria-label={tx('Khối kính, kéo để xoay')} />
      )}

      <div className="pointer-events-none absolute inset-0 font-[Poppins]">
        <div className="pointer-events-auto absolute right-[clamp(20px,6.95vw,120px)] top-[19%] flex -translate-y-1/2 gap-4 md:gap-8">
          <button type="button" className={arrowBtn} onClick={() => go(-1)} aria-label={tx('Trước')}>
            <svg viewBox="0 0 24 24" className="h-[18px] w-[18px]" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round"><path d="M19 12H5M11 6l-6 6 6 6" /></svg>
          </button>
          <button type="button" className={arrowBtn} onClick={() => go(1)} aria-label={tx('Sau')}>
            <svg viewBox="0 0 24 24" className="h-[18px] w-[18px]" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round"><path d="M5 12h14M13 6l6 6-6 6" /></svg>
          </button>
        </div>

        <nav aria-label={tx('Chọn khẩu hiệu')} className="pointer-events-auto absolute right-[calc(clamp(20px,6.95vw,120px)-7px)] top-1/2 flex -translate-y-1/2 flex-col gap-5 md:gap-8">
          {SLIDES.map((x, i) => (
            <button key={x.bold} type="button" onClick={() => { if (i !== slide) go(i > slide ? 1 : -1); setSlide(i); }}
              aria-label={tx('Khẩu hiệu {v0}', { v0: i + 1 })} aria-current={i === slide}
              className={`h-3.5 w-3.5 rounded-full border-2 border-white transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white ${i === slide ? 'bg-transparent' : 'bg-white'}`} />
          ))}
        </nav>

        <p key={slide} className="fade-in absolute bottom-[clamp(150px,20vh,220px)] left-[clamp(20px,6.95vw,120px)] text-[clamp(24px,2.65vw,44px)] font-light leading-[1.2] tracking-[-0.01em] md:bottom-[clamp(40px,7.5vh,70px)]">
          {tx(s.top)}<br />{tx(s.mid)} <strong className="block font-bold">{tx(s.bold)}</strong>
        </p>

        <div className="absolute bottom-6 left-[clamp(20px,6.95vw,120px)] right-[-3vw] flex items-center md:bottom-auto md:left-[45.6%] md:right-[-1vw] md:top-[88.7%] md:-translate-y-1/2">
          <Link to="/#all-events" className="pointer-events-auto inline-flex h-12 flex-none items-center rounded-md border-[1.5px] border-white/85 bg-black/15 px-4 text-sm transition hover:bg-white hover:text-black focus-visible:outline-2 focus-visible:outline-white">
            {tx('Khám phá ngay')}
          </Link>
          <span className="h-[1.5px] min-w-10 flex-1 bg-white/80" aria-hidden="true" />
          <span className="outline-num on-dark flex-none translate-y-[6%] text-[clamp(120px,19.8vw,360px)] font-normal leading-none tracking-[-0.02em]" aria-hidden="true">
            {String(count ?? slide + 1).padStart(2, '0')}
          </span>
        </div>
      </div>
    </section>
  );
}
