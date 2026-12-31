import * as THREE from 'three';

// Real audience of the big shows. The seatmap only holds the seats on sale here, so the rest of the crowd is drawn as
// flat sprites, one point each: tens of thousands of them cost less than a few hundred detailed people.
export const CAPACITY = { volcano: 50000, castle: 7000 };
const NEAR = 7; // sprites closer to the camera are hidden: the detailed people stand there

function personSprite() {
  const canvas = typeof document === 'undefined' ? null : document.createElement('canvas');
  const c = canvas?.getContext?.('2d');
  if (!c) return null;
  canvas.width = 64;
  canvas.height = 64;
  c.fillStyle = '#ffd9bd';
  c.beginPath(); c.arc(32, 12, 7, 0, Math.PI * 2); c.fill();
  c.fillStyle = '#ffffff';
  c.beginPath(); c.moveTo(20, 28); c.quadraticCurveTo(21, 20, 32, 20); c.quadraticCurveTo(43, 20, 44, 28); c.lineTo(42, 44); c.lineTo(22, 44); c.closePath(); c.fill();
  c.fillStyle = '#9a9aa6';
  c.fillRect(24, 43, 7, 21); c.fillRect(33, 43, 7, 21);
  const t = new THREE.CanvasTexture(canvas);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

// seats: { x, y, z, kind, zone_code }; inZone(code, x, y): is the spot inside the zone's outline
export function buildCrowdFill({ seats, count, scale, inZone, palette, stickShare, glow, rnd }) {
  const n = Math.max(0, Math.round(count));
  if (!n || !seats.length) return null;
  const pos = new Float32Array(n * 3), colors = new Float32Array(n * 3), tips = [];
  const col = new THREE.Color();
  for (let i = 0; i < n; i += 1) {
    const s = seats[Math.floor(rnd(i * 3 + 1) * seats.length) % seats.length];
    let x = s.x, z = s.y;
    for (let k = 0; k < 4; k += 1) { // a free spot around the seat, inside the same zone
      const nx = s.x + (rnd(i * 5 + k * 17 + 2) - 0.5) * 1.5, nz = s.y + (rnd(i * 7 + k * 23 + 3) - 0.5) * 1.5;
      if (inZone(s.zone_code, nx, nz)) { x = nx; z = nz; break; }
    }
    const tall = s.kind === 'standing' ? 1.75 : 1.3; // seated people show less of themselves
    pos.set([x, s.z + (tall - 0.88) * scale, z], i * 3);
    col.set(palette[Math.floor(rnd(i + 11) * palette.length) % palette.length]).multiplyScalar(0.55 + rnd(i + 29) * 0.4);
    colors.set([col.r, col.g, col.b], i * 3);
    if (rnd(i + 53) < stickShare) tips.push(x + 0.2 * scale, s.z + (tall + 0.3) * scale, z);
  }
  const time = { value: 0 };
  const points = (list, colorList, material, sway) => {
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(list, 3));
    if (colorList) geo.setAttribute('color', new THREE.BufferAttribute(colorList, 3));
    material.onBeforeCompile = (sh) => {
      sh.uniforms.uTime = time;
      sh.vertexShader = `uniform float uTime;\n${sh.vertexShader}`
        .replace('#include <project_vertex>', `${sway}\n#include <project_vertex>`)
        .replace(/\}\s*$/, `gl_PointSize *= projectionMatrix[1][1];\nif (-mvPosition.z < ${NEAR.toFixed(1)}) gl_Position = vec4(2.0, 2.0, 2.0, 1.0);\n}`);
    };
    const pts = new THREE.Points(geo, material);
    pts.frustumCulled = false;
    return pts;
  };
  const map = personSprite();
  const people = points(pos, colors, new THREE.PointsMaterial({ size: 1.8 * scale, map, alphaTest: 0.5, vertexColors: true }),
    `transformed.y += abs(sin(uTime * 2.6 + position.x * 7.0 + position.z * 3.0)) * ${(0.09 * scale).toFixed(3)};`);
  const sticks = points(new Float32Array(tips), null, new THREE.PointsMaterial({
    size: 0.24 * scale, map: glow, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
  }), `transformed.x += sin(uTime * 2.6 + position.x * 0.35) * ${(0.28 * scale).toFixed(3)};`);
  const group = new THREE.Group();
  group.add(people, sticks);
  return {
    group, texture: map,
    // light: brightness of the hall 0..1, stick: color of the lightsticks, boost: their brightness
    update(t, light, stick, boost, sticksOn) {
      time.value = t;
      people.material.color.setScalar(0.1 + 0.32 * light);
      sticks.material.color.copy(stick).multiplyScalar(boost * 0.8);
      sticks.visible = sticksOn;
    },
  };
}
