import { forwardRef, useEffect, useImperativeHandle, useRef, useState } from 'react';
import * as THREE from 'three';
import { buildVenueScene } from '../lib/venueScene.js';
import { MAX_PITCH, MAX_YAW_OFFSET, MIN_PITCH, baseAngles, clamp, eyeOf } from '../lib/viewRig.js';
import { tx } from '../i18n.jsx';

const TWEEN_MS = 700;
const ease = (p) => (p < 0.5 ? 2 * p * p : 1 - ((-2 * p + 2) ** 2) / 2);

// 3D canvas: the camera sits exactly at the seat, the viewer drags / swipes / uses arrow keys to look around.
const Venue3D = forwardRef(function Venue3D({ venue, event, zones, seats, seat, crowd, label, effects, wheelZoom = true }, ref) {
  const mountRef = useRef(null);
  const rig = useRef({ yawOff: 0, pitchOff: 0, goTo: null });
  const sceneRef = useRef(null);
  const seatRef = useRef(seat);
  const crowdRef = useRef(crowd);
  seatRef.current = seat;
  crowdRef.current = crowd;
  const effectsRef = useRef(effects);
  effectsRef.current = effects;
  const [status, setStatus] = useState('loading'); // loading | ready | unsupported

  useImperativeHandle(ref, () => ({
    look(dYaw, dPitch) {
      const r = rig.current;
      r.yawOff = clamp(r.yawOff + dYaw, -MAX_YAW_OFFSET, MAX_YAW_OFFSET);
      r.pitchOff += dPitch;
    },
    reset() { rig.current.yawOff = 0; rig.current.pitchOff = 0; },
  }));

  // Build the scene once per event
  useEffect(() => {
    const mount = mountRef.current;
    let renderer;
    try {
      renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
    } catch {
      setStatus('unsupported');
      return undefined;
    }
    setStatus('ready');
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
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
    if (effectsRef.current) built.setEffects(effectsRef.current);

    const camera = new THREE.PerspectiveCamera(62, 1, 0.1, 400);
    camera.rotation.order = 'YXZ';
    const r = rig.current;
    const cur = { x: 0, y: 0, z: 0, yaw: 0, pitch: 0 };
    let tween = null;

    r.goTo = (s, immediate) => {
      const eye = eyeOf(s);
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
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
    };
    const ro = new ResizeObserver(resize);
    ro.observe(mount);
    resize();

    // Controls: drag / swipe to look around, scroll to zoom, arrow keys
    let drag = null;
    const onDown = (e) => {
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
    const onWheel = (e) => { e.preventDefault(); camera.fov = clamp(camera.fov + e.deltaY * 0.03, 38, 85); camera.updateProjectionMatrix(); };
    const onKey = (e) => {
      const step = 0.08;
      if (e.key === 'ArrowLeft') r.yawOff = clamp(r.yawOff + step, -MAX_YAW_OFFSET, MAX_YAW_OFFSET);
      else if (e.key === 'ArrowRight') r.yawOff = clamp(r.yawOff - step, -MAX_YAW_OFFSET, MAX_YAW_OFFSET);
      else if (e.key === 'ArrowUp') r.pitchOff += step;
      else if (e.key === 'ArrowDown') r.pitchOff -= step;
      else if (e.key === 'Home') { r.yawOff = 0; r.pitchOff = 0; } else return;
      e.preventDefault();
    };
    el.addEventListener('pointerdown', onDown);
    el.addEventListener('pointermove', onMove);
    el.addEventListener('pointerup', onUp);
    el.addEventListener('pointercancel', onUp);
    if (wheelZoom) el.addEventListener('wheel', onWheel, { passive: false });
    el.addEventListener('keydown', onKey);

    const clock = new THREE.Clock();
    let raf = 0;
    const tick = () => {
      raf = requestAnimationFrame(tick);
      if (document.hidden) return;
      built.update(clock.getElapsedTime());
      if (tween) {
        const p = Math.min(1, (performance.now() - tween.start) / TWEEN_MS);
        const k = ease(p);
        for (const key of ['x', 'y', 'z', 'yaw', 'pitch']) cur[key] = tween.from[key] + (tween.to[key] - tween.from[key]) * k;
        if (p >= 1) tween = null;
      }
      camera.position.set(cur.x, cur.y, cur.z);
      camera.rotation.set(clamp(cur.pitch + r.pitchOff, MIN_PITCH, MAX_PITCH), cur.yaw + r.yawOff, 0);
      renderer.render(built.scene, camera);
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
    <div ref={mountRef} className="absolute inset-0 bg-black">
      {status === 'unsupported' && (
        <div role="alert" className="flex h-full items-center justify-center p-8 text-center text-lg text-neutral-300">
          {tx('Thiết bị hoặc trình duyệt này không hỗ trợ WebGL nên chưa xem thử 3D được. Hãy thử trình duyệt khác hoặc bật tăng tốc phần cứng.')}
        </div>
      )}
    </div>
  );
});

export default Venue3D;
