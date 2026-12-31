import { forwardRef, useEffect, useImperativeHandle, useMemo, useRef, useState } from 'react';
import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { buildVenueScene } from '../lib/venueScene.js';
import { volcanoPlan } from '../lib/volcanoStage.js';
import { MAX_PITCH, MAX_YAW_OFFSET, MIN_PITCH, baseAngles, clamp, eyeOf, personScale } from '../lib/viewRig.js';
import { tx } from '../i18n.jsx';

const TWEEN_MS = 700;
const FOV = 62;
const RESET_MS = 500;
const ease = (p) => (p < 0.5 ? 2 * p * p : 1 - ((-2 * p + 2) ** 2) / 2);

// 3D canvas: the camera sits exactly at the seat, the viewer drags / swipes / uses arrow keys to look around.
// Concert mode: `show` is a ref whose .current() returns the scripted light state each frame (or null),
// `videoRef.current` lists elements lying under the canvas, one per stage screen (main screen first). Those with
// data-on="1" are fitted to their screen. `onScreens(sizes)` reports the screens of the stage: [{ w, h }] in meters.
// `camera="orbit"` flies the camera slowly around the front of the stage instead of sitting at the seat.
const Venue3D = forwardRef(function Venue3D({
  venue: venueIn, event, zones: zonesIn, seats: seatsIn, seat: seatIn, crowd, label, effects, wheelZoom = true, show, camera: camMode = 'seat',
  videoRef, onScreens,
}, ref) {
  // Some stage sets place the audience more precisely than the 2D seatmap artwork
  const { venue, zones, seats } = useMemo(() => {
    const plain = { venue: venueIn, zones: zonesIn, seats: seatsIn };
    if (venueIn.set === 'volcano') return volcanoPlan(plain);
    if (venueIn.set === 'castle') return { ...plain, venue: { ...venueIn, stage: { ...venueIn.stage, width: Math.max(38, venueIn.stage.width) } } }; // room for the larger screens
    return plain;
  }, [venueIn, zonesIn, seatsIn]);
  const seat = useMemo(() => (seats === seatsIn ? seatIn : seats.find((s) => s.id === seatIn.id) || seatIn), [seats, seatsIn, seatIn]);
  const mountRef = useRef(null);
  const rig = useRef({ yawOff: 0, pitchOff: 0, goTo: null, resetAt: 0 });
  const sceneRef = useRef(null);
  const seatRef = useRef(seat);
  const crowdRef = useRef(crowd);
  seatRef.current = seat;
  crowdRef.current = crowd;
  const effectsRef = useRef(effects);
  effectsRef.current = effects;
  const modeRef = useRef(camMode);
  modeRef.current = camMode;
  const [status, setStatus] = useState('loading'); // loading | ready | unsupported

  useImperativeHandle(ref, () => ({
    look(dYaw, dPitch) {
      const r = rig.current;
      r.resetAt = 0;
      r.yawOff = clamp(r.yawOff + dYaw, -MAX_YAW_OFFSET, MAX_YAW_OFFSET);
      r.pitchOff += dPitch;
    },
    // Glide back to looking at the stage, zoom included
    reset() { rig.current.resetAt = performance.now(); rig.current.resetFrom = null; },
  }));

  // Build the scene once per event
  useEffect(() => {
    const mount = mountRef.current;
    let renderer;
    try {
      renderer = new THREE.WebGLRenderer({ antialias: false, alpha: Boolean(videoRef), powerPreference: 'high-performance' });
    } catch {
      setStatus('unsupported');
      return undefined;
    }
    setStatus('ready');
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    renderer.setPixelRatio(dpr);
    // Filmic tone mapping (applied by the output pass) keeps bright lights from clipping to flat white
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1;
    const el = renderer.domElement;
    el.className = 'block h-full w-full touch-none outline-none focus-visible:ring-4 focus-visible:ring-brand';
    el.tabIndex = 0;
    el.setAttribute('role', 'img');
    el.setAttribute('aria-label', label);
    mount.appendChild(el);

    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const built = buildVenueScene({
      venue, event, zones, seats, crowd: crowdRef.current, viewerSeatId: seatRef.current.id, reducedMotion: reduced,
    });
    sceneRef.current = built;
    onScreens?.(built.screens.map(({ w, h }) => ({ w, h })));
    if (effectsRef.current) built.setEffects(effectsRef.current);

    const camera = new THREE.PerspectiveCamera(FOV, 1, 0.1, 400);
    camera.rotation.order = 'YXZ';

    // Post-processing: bloom makes LEDs, lasers, lamps and lightsticks glow like a real show.
    // Multisampled HDR target so edges stay smooth (the canvas itself needs no antialiasing).
    const target = new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, samples: show ? 2 : 4 });
    const composer = new EffectComposer(renderer, target);
    composer.setPixelRatio(Math.min(dpr, 1.5));
    composer.addPass(new RenderPass(built.scene, camera));
    const bloom = new UnrealBloomPass(new THREE.Vector2(1, 1), 0.7, 0.5, 0.9);
    if (videoRef) { // the glow adds light but must not fill the clear window of the stage screen
      const m = bloom.blendMaterial;
      Object.assign(m, {
        blending: THREE.CustomBlending, blendEquation: THREE.AddEquation,
        blendSrc: m.premultipliedAlpha ? THREE.OneFactor : THREE.SrcAlphaFactor, blendDst: THREE.OneFactor,
        blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.OneFactor,
      });
    }
    if (show) { // the glow is blurry anyway: compute it at half size during the concert
      const setBloomSize = bloom.setSize.bind(bloom);
      bloom.setSize = (w, h) => setBloomSize(Math.ceil(w / 2), Math.ceil(h / 2));
    }
    composer.addPass(bloom);
    const output = new OutputPass();
    if (videoRef) { // beams and haze over the clear window are see-through (low alpha): soften them so they do not wash out the video
      const m = output.material;
      m.fragmentShader = m.fragmentShader.replace(/\}\s*$/, 'float a = clamp( gl_FragColor.a, 0.0, 1.0 ); gl_FragColor = vec4( gl_FragColor.rgb * a, a * a ); }');
    }
    composer.addPass(output);
    const r = rig.current;
    const cur = { x: 0, y: 0, z: 0, yaw: 0, pitch: 0 };
    let tween = null;

    r.goTo = (s, immediate) => {
      const eye = eyeOf(s, personScale(venue));
      const a = baseAngles(eye, venue.stage);
      const to = { x: eye.x, y: eye.y, z: eye.z, yaw: a.yaw, pitch: a.pitch };
      if (immediate) { Object.assign(cur, to); tween = null; } else tween = { from: { ...cur }, to, start: performance.now() };
      r.yawOff = 0;
      r.pitchOff = 0;
    };
    r.goTo(seatRef.current, true);

    const resize = () => {
      const w = mount.clientWidth || 1;
      const h = mount.clientHeight || 1;
      renderer.setSize(w, h, false);
      composer.setSize(w, h);
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
    };
    const ro = new ResizeObserver(resize);
    ro.observe(mount);
    resize();

    // Controls: drag / swipe to look around, scroll to zoom, arrow keys
    let drag = null;
    const onDown = (e) => {
      r.resetAt = 0; // the viewer takes over: stop gliding back
      drag = { x: e.clientX, y: e.clientY };
      try { el.setPointerCapture(e.pointerId); } catch { /* some browsers cannot capture the pointer, that is fine */ }
    };
    const onMove = (e) => {
      if (!drag) return;
      r.yawOff = clamp(r.yawOff + (e.clientX - drag.x) * 0.0045, -MAX_YAW_OFFSET, MAX_YAW_OFFSET);
      r.pitchOff += (e.clientY - drag.y) * 0.0045;
      drag = { x: e.clientX, y: e.clientY };
    };
    const onUp = () => { drag = null; };
    const onWheel = (e) => { e.preventDefault(); r.resetAt = 0; camera.fov = clamp(camera.fov + e.deltaY * 0.03, 38, 85); camera.updateProjectionMatrix(); };
    const onKey = (e) => {
      const step = 0.08;
      if (e.key === 'ArrowLeft') r.yawOff = clamp(r.yawOff + step, -MAX_YAW_OFFSET, MAX_YAW_OFFSET);
      else if (e.key === 'ArrowRight') r.yawOff = clamp(r.yawOff - step, -MAX_YAW_OFFSET, MAX_YAW_OFFSET);
      else if (e.key === 'ArrowUp') r.pitchOff += step;
      else if (e.key === 'ArrowDown') r.pitchOff -= step;
      else if (e.key === 'Home') { r.resetAt = performance.now(); r.resetFrom = null; } else return;
      e.preventDefault();
    };
    el.addEventListener('pointerdown', onDown);
    el.addEventListener('pointermove', onMove);
    el.addEventListener('pointerup', onUp);
    el.addEventListener('pointercancel', onUp);
    if (wheelZoom) el.addEventListener('wheel', onWheel, { passive: false });
    el.addEventListener('keydown', onKey);

    // Fit every video element to its stage screen with the same perspective as the 3D camera
    const view = new THREE.Matrix4(), toCss = new THREE.Matrix4(), step = new THREE.Matrix4(), middle = new THREE.Vector3();
    const placeVideo = () => {
      if (!videoRef) return;
      const w = mount.clientWidth, h = mount.clientHeight;
      camera.updateMatrixWorld();
      view.set(w / 2, 0, 0, w / 2, 0, -h / 2, 0, h / 2, 0, 0, 0, 0, 0, 0, 0, 1) // screen pixels, flat
        .multiply(camera.projectionMatrix).multiply(camera.matrixWorldInverse);
      const placed = [];
      built.screens.forEach((s, i) => {
        const v = videoRef.current?.[i];
        const on = v?.dataset.on === '1';
        built.setVideo(i, on);
        if (!on) return;
        const vw = v.offsetWidth, vh = v.offsetHeight;
        s.hole.updateWorldMatrix(true, false);
        toCss.copy(view).multiply(s.hole.matrixWorld)
          .multiply(step.set(s.w / vw, 0, 0, -s.w / 2, 0, -s.h / vh, 0, s.h / 2, 0, 0, 1, 0, 0, 0, 0, 1));
        const e = toCss.elements;
        const depth = [[0, 0], [vw, 0], [0, vh], [vw, vh]].map(([x, y]) => e[3] * x + e[7] * y + e[15]);
        v.style.visibility = Math.min(...depth) > 0.1 ? 'visible' : 'hidden'; // behind the viewer
        // no depth in CSS: keep only the 2D part of the projection
        v.style.transform = `matrix3d(${[e[0], e[1], 0, e[3], e[4], e[5], 0, e[7], 0, 0, 1, 0, e[12], e[13], 0, e[15]].map((n) => n.toFixed(8)).join(',')})`;
        placed.push([middle.setFromMatrixPosition(s.hole.matrixWorld).distanceTo(camera.position), v]);
      });
      // nearer screens lie above farther ones, all of them below the canvas
      placed.sort((a, b) => b[0] - a[0]).forEach(([, v], i) => { const z = String(i - 20); if (v.style.zIndex !== z) v.style.zIndex = z; });
    };

    // Concert only: keep it smooth on weak graphics cards. While frames are slow, draw fewer pixels (never below 55%).
    let quality = 1;
    let lastFrame = 0;
    let settleUntil = performance.now() + 1500; // ignore the loading hiccups
    let frames = [];
    let fastRuns = 0;
    let retries = 2; // a short slowdown must not leave the picture soft for good
    const setQuality = (q) => {
      quality = q;
      renderer.setPixelRatio(Math.min(dpr, 1.5) * q);
      composer.setPixelRatio(Math.min(dpr, 1.5) * q);
    };
    const watchSpeed = () => {
      const now = performance.now();
      const ms = now - lastFrame;
      lastFrame = now;
      if (now < settleUntil || ms > 500) return;
      frames.push(ms);
      if (frames.length < 24) return;
      const avg = frames.sort((a, b) => a - b).slice(2, -2).reduce((a, b) => a + b, 0) / (frames.length - 4);
      frames = [];
      if (avg > 24 && quality > 0.55) {
        setQuality(Math.max(0.55, quality * (avg > 40 ? 0.7 : 0.85)));
        settleUntil = now + 400;
        fastRuns = 0;
      } else if (avg < 17.5 && quality < 1 && retries > 0) {
        fastRuns += 1;
        if (fastRuns >= 12) { setQuality(Math.min(1, quality / 0.85)); retries -= 1; fastRuns = 0; settleUntil = now + 400; }
      } else fastRuns = 0;
    };
    if (show) setQuality(1);

    const clock = new THREE.Clock();
    const info = built.stageInfo;
    const focus = new THREE.Vector3(info.x, info.y + 2.5, info.z);
    // far enough to see the whole stage, never past the back of the hall
    const orbitR = clamp(Math.max(info.width * 1.1, (info.backZ - focus.z) * 0.5), 14, Math.max(14, info.backZ - focus.z - 2));
    let wasOrbit = false;
    let raf = 0;
    const tick = () => {
      raf = requestAnimationFrame(tick);
      if (document.hidden) return;
      if (show) watchSpeed();
      const t = clock.getElapsedTime();
      const state = show?.current?.() || null;
      built.setShow(state);
      built.update(t);
      // Bloom swells with the energy of the show and kicks on the beat
      bloom.strength = state ? 0.45 + state.level * 0.25 + state.beat * 0.12 : 0.7;
      if (modeRef.current === 'orbit') {
        // Slow cinematic sweep in front of the stage; dragging shifts the angle
        if (!wasOrbit) { r.yawOff = 0; r.pitchOff = 0; wasOrbit = true; }
        const a = Math.sin(t * 0.07) * 0.95 - r.yawOff * 0.8;
        // portrait phones see less width, so step back a little
        const rad = Math.min(orbitR * (camera.aspect < 1 ? 1.3 : 1), info.backZ - focus.z - 2) * (0.85 + 0.15 * Math.sin(t * 0.05));
        const x = clamp(focus.x + Math.sin(a) * rad, -info.halfW + 1.5, info.halfW - 1.5);
        const z = Math.min(focus.z + Math.cos(a) * rad, info.backZ - 1);
        r.pitchOff = clamp(r.pitchOff, -0.6, 3);
        const y = clamp(info.y + info.lift + 3 * Math.sin(t * 0.11) + r.pitchOff * 6, info.y + 3, info.outdoor ? 40 : info.roofY - 1.5);
        camera.position.set(x, y, z);
        camera.lookAt(focus);
        placeVideo();
        composer.render();
        return;
      }
      if (wasOrbit) { wasOrbit = false; r.yawOff = 0; r.pitchOff = 0; }
      if (tween) {
        const p = Math.min(1, (performance.now() - tween.start) / TWEEN_MS);
        const k = ease(p);
        for (const key of ['x', 'y', 'z', 'yaw', 'pitch']) cur[key] = tween.from[key] + (tween.to[key] - tween.from[key]) * k;
        if (p >= 1) tween = null;
      }
      if (r.resetAt) { // time based, so it takes the same time on slow devices
        r.resetFrom ||= { yaw: r.yawOff, pitch: r.pitchOff, fov: camera.fov };
        const p = Math.min(1, (performance.now() - r.resetAt) / RESET_MS);
        const k = 1 - ease(p);
        r.yawOff = r.resetFrom.yaw * k;
        r.pitchOff = r.resetFrom.pitch * k;
        camera.fov = FOV + (r.resetFrom.fov - FOV) * k;
        camera.updateProjectionMatrix();
        if (p >= 1) r.resetAt = 0;
      }
      // Keep the offset inside the pitch limits so dragging back responds right away
      r.pitchOff = clamp(cur.pitch + r.pitchOff, MIN_PITCH, MAX_PITCH) - cur.pitch;
      camera.position.set(cur.x, cur.y, cur.z);
      camera.rotation.set(cur.pitch + r.pitchOff, cur.yaw + r.yawOff, 0);
      placeVideo();
      composer.render();
    };
    tick();

    return () => {
      cancelAnimationFrame(raf);
      ro.disconnect();
      el.removeEventListener('pointerdown', onDown);
      el.removeEventListener('pointermove', onMove);
      el.removeEventListener('pointerup', onUp);
      el.removeEventListener('pointercancel', onUp);
      el.removeEventListener('wheel', onWheel);
      el.removeEventListener('keydown', onKey);
      built.dispose();
      composer.dispose();
      target.dispose();
      renderer.dispose();
      renderer.forceContextLoss?.();
      el.remove();
      sceneRef.current = null;
      r.goTo = null;
    };
  }, [venue, event, zones, seats]); // eslint-disable-line react-hooks/exhaustive-deps

  // Update the screen reader description when the seat changes (the canvas is created only once)
  useEffect(() => { mountRef.current?.querySelector('canvas')?.setAttribute('aria-label', label); }, [label]);
  // Seat changed: the camera glides to the new position
  useEffect(() => { rig.current.goTo?.(seat, false); }, [seat]);
  // Crowd mode or seat changed: rebuild the crowd (excluding the viewer's spot)
  useEffect(() => { sceneRef.current?.setCrowd(crowd, seat.id); }, [crowd, seat]);
  // Toggle lightsticks and stage effects
  useEffect(() => { if (effects) sceneRef.current?.setEffects(effects); }, [effects]);

  return (
    <div ref={mountRef} className={`absolute inset-0 ${videoRef ? '' : 'bg-black'}`}>
      {status === 'unsupported' && (
        <div role="alert" className="flex h-full items-center justify-center p-8 text-center text-lg text-neutral-300">
          {tx('Thiết bị hoặc trình duyệt này không hỗ trợ WebGL nên chưa xem thử 3D được. Hãy thử trình duyệt khác hoặc bật tăng tốc phần cứng.')}
        </div>
      )}
    </div>
  );
});

export default Venue3D;
