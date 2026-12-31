import * as THREE from 'three';

// Flame jets and fireworks of the scripted concert. Every particle is moved by the graphics card from a few uniforms,
// so the page only decides when a jet fires and when a shell goes up.
const SHELLS = 8;
const RAYS = 90;   // directions of one explosion
const TRAIL = 5;   // dots following each other in one direction
const PUFFS = 70;  // particles of one flame
const RISE = 0.9;  // seconds a rocket climbs
const LIFE = 2.8;  // seconds an explosion lasts

const FLAME_VS = `
  attribute vec4 seed; attribute float jet;
  uniform float uTime, uTall, uPx, uPower[JETS];
  varying float vAge, vPower;
  void main() {
    float power = uPower[int(jet + 0.5)];
    float age = fract(uTime * (1.5 + seed.x * 0.7) + seed.y);
    float wide = (0.03 + age * 0.13) * uTall;
    vec3 p = position;
    p.y += age * uTall * (0.65 + 0.35 * seed.z) * power;
    p.x += ((seed.w - 0.5) * wide + sin(uTime * 9.0 + seed.y * 40.0 + age * 5.0) * 0.03 * uTall * age);
    p.z += (seed.z - 0.5) * wide;
    vec4 mv = modelViewMatrix * vec4(p, 1.0);
    gl_Position = power < 0.02 ? vec4(2.0, 2.0, 2.0, 1.0) : projectionMatrix * mv;
    gl_PointSize = min(uPx * projectionMatrix[1][1] * uTall * (0.07 + 0.17 * sin(3.14 * min(age * 1.15, 1.0))) / max(-mv.z, 0.5), 260.0);
    vAge = age; vPower = power;
  }`;
const FLAME_FS = `
  varying float vAge, vPower;
  void main() {
    float d = length(gl_PointCoord - 0.5) * 2.0;
    float a = smoothstep(1.0, 0.0, d) * (1.0 - vAge) * min(vPower * 1.5, 1.0) * 0.28;
    if (a < 0.01) discard;
    vec3 c = mix(vec3(1.0, 0.62, 0.18), vec3(1.0, 0.27, 0.03), smoothstep(0.0, 0.45, vAge));
    gl_FragColor = vec4(mix(c, vec3(0.75, 0.08, 0.02), smoothstep(0.45, 1.0, vAge)), a);
  }`;

const SHELL_VS = `
  attribute vec4 ray; attribute float shell;
  uniform float uPx, uSize, uAge[SHELLS], uRadius[SHELLS], uFall[SHELLS];
  uniform vec3 uFrom[SHELLS], uAt[SHELLS], uColorA[SHELLS], uColorB[SHELLS];
  varying vec4 vColor;
  void main() {
    int k = int(shell + 0.5);
    float lag = ray.w, age = uAge[k] - lag * 0.32;
    vec3 p; float light, size = uSize;
    if (uAge[k] < 0.0) { // the rocket climbs, its dots form the tail
      float up = clamp(1.0 + (uAge[k] - lag * 0.25) / RISE, 0.0, 1.0);
      p = mix(uFrom[k], uAt[k], 1.0 - (1.0 - up) * (1.0 - up));
      p.x += ray.x * 0.15;
      light = up <= 0.0 ? 0.0 : (1.0 - lag) * 0.12;
      vColor = vec4(1.0, 0.75, 0.4, light);
      size *= 0.7;
    } else {
      age = max(age, 0.0);
      p = uAt[k] + ray.xyz * uRadius[k] * (1.0 - exp(-2.4 * age));
      p.y -= uFall[k] * uRadius[k] * age * age;
      float left = clamp(1.0 - uAge[k] / LIFE, 0.0, 1.0);
      float twinkle = left < 0.45 ? 0.55 + 0.45 * sin(uAge[k] * 38.0 + ray.x * 90.0) : 1.0;
      light = left * (1.0 - lag * 0.8) * twinkle * smoothstep(0.0, 0.18, uAge[k]); // no blinding dot while all rays overlap
      vec3 c = mix(uColorA[k], uColorB[k], smoothstep(0.15, 0.7, uAge[k] / LIFE));
      vColor = vec4(mix(vec3(1.0), c, smoothstep(0.0, 0.25, uAge[k])), light);
      size *= 1.0 - lag * 0.5;
    }
    vec4 mv = modelViewMatrix * vec4(p, 1.0);
    gl_Position = light < 0.01 || uAge[k] > LIFE ? vec4(2.0, 2.0, 2.0, 1.0) : projectionMatrix * mv;
    gl_PointSize = clamp(uPx * projectionMatrix[1][1] * size / max(-mv.z, 0.5), 1.5, 40.0);
  }`;
const SHELL_FS = `
  varying vec4 vColor;
  void main() {
    float d = length(gl_PointCoord - 0.5) * 2.0;
    float a = (smoothstep(1.0, 0.0, d) * 0.6 + smoothstep(0.45, 0.0, d)) * vColor.a;
    if (a < 0.01) discard;
    gl_FragColor = vec4(vColor.rgb, min(a, 1.0));
  }`;

// jets: [{ x, y, z }] left to right; tall: height of a flame
// sky: { x, y0, y1, z0, z1, spread, radius, ground } where shells explode; colors: explosion colors
export function buildPyro({ jets, tall, sky, colors }) {
  const group = new THREE.Group();
  const buffer = new THREE.Vector2();
  const make = (vertexShader, fragmentShader, uniforms, position, extra) => {
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(position), 3));
    for (const [name, list, size] of extra) geo.setAttribute(name, new THREE.BufferAttribute(new Float32Array(list), size));
    const mat = new THREE.ShaderMaterial({
      vertexShader, fragmentShader, uniforms, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
      defines: { JETS: Math.max(1, jets.length), SHELLS, RISE: RISE.toFixed(2), LIFE: LIFE.toFixed(2) },
    });
    const pts = new THREE.Points(geo, mat);
    pts.frustumCulled = false;
    pts.visible = false;
    pts.onBeforeRender = (renderer) => { // sizes are in meters: half the height of the picture being drawn
      uniforms.uPx.value = (renderer.getRenderTarget()?.height ?? renderer.getDrawingBufferSize(buffer).y) / 2;
      mat.uniformsNeedUpdate = true;
    };
    group.add(pts);
    return pts;
  };

  // ---- Flames ----
  const power = jets.map(() => 0);
  const flameU = { uTime: { value: 0 }, uTall: { value: tall }, uPx: { value: 400 }, uPower: { value: power } };
  const base = [], seeds = [], owner = [];
  jets.forEach((j, i) => {
    for (let k = 0; k < PUFFS; k += 1) {
      base.push(j.x, j.y, j.z);
      seeds.push(Math.random(), Math.random(), Math.random(), Math.random());
      owner.push(i);
    }
  });
  const flames = make(FLAME_VS, FLAME_FS, flameU, base, [['seed', seeds, 4], ['jet', owner, 1]]);
  const pairs = Math.max(1, Math.ceil(jets.length / 2)); // "wave" runs from the outer pair to the inner one

  // ---- Fireworks ----
  const list = (f) => Array.from({ length: SHELLS }, f);
  const shellU = {
    uPx: { value: 400 }, uSize: { value: Math.max(0.16, sky.radius * 0.08) },
    uAge: { value: list(() => LIFE + 1) }, uRadius: { value: list(() => 1) }, uFall: { value: list(() => 0.05) },
    uFrom: { value: list(() => new THREE.Vector3()) }, uAt: { value: list(() => new THREE.Vector3()) },
    uColorA: { value: list(() => new THREE.Color()) }, uColorB: { value: list(() => new THREE.Color()) },
  };
  const zero = [], rays = [], shellOf = [];
  for (let s = 0; s < SHELLS; s += 1) {
    const ring = s % 4 === 3; // every fourth shell opens as a tilted ring
    for (let r = 0; r < RAYS; r += 1) {
      const a = ring ? (r / RAYS) * Math.PI * 2 : r * 2.39996; // golden angle: an even ball
      const u = 1 - (2 * (r + 0.5)) / RAYS, w = Math.sqrt(1 - u * u), len = ring ? 1 : 0.82 + Math.random() * 0.25;
      const d = ring ? [Math.cos(a), Math.sin(a) * 0.45, Math.sin(a) * 0.9] : [Math.cos(a) * w, u, Math.sin(a) * w];
      for (let k = 0; k < TRAIL; k += 1) {
        zero.push(0, 0, 0);
        rays.push(d[0] * len, d[1] * len, d[2] * len, k / TRAIL);
        shellOf.push(s);
      }
    }
  }
  const shells = make(SHELL_VS, SHELL_FS, shellU, zero, [['ray', rays, 4], ['shell', shellOf, 1]]);
  const palette = colors.map((c) => new THREE.Color(c));
  const pick = () => palette[Math.floor(Math.random() * palette.length)];
  const between = (a, b) => a + Math.random() * (b - a);
  let wait = 0;
  let side = 1;

  return {
    // flames: null | 'all' | 'wave', step: beat number, rate: fireworks per second (0 = none).
    // Returns how strongly the flames light the stage, 0..1
    update(t, dt, { flames: mode = null, step = 0, rate = 0 }) {
      let sum = 0;
      for (let i = 0; i < power.length; i += 1) {
        const pair = Math.min(i, jets.length - 1 - i);
        const on = mode === 'all' || (mode === 'wave' && pair === step % pairs);
        power[i] += ((on ? 1 : 0) - power[i]) * Math.min(1, dt * (on ? 14 : 6));
        sum += power[i];
      }
      const heat = jets.length ? sum / jets.length : 0;
      flames.visible = heat > 0.01;
      flameU.uTime.value = t % 1000;

      wait -= dt;
      const age = shellU.uAge.value;
      let busy = false;
      for (let s = 0; s < SHELLS; s += 1) {
        if (age[s] <= LIFE) { age[s] += dt; busy = true; } else if (rate > 0 && wait <= 0) {
          wait = between(0.6, 1.4) / rate;
          side = -side; // left and right in turn
          const at = shellU.uAt.value[s].set(sky.x + side * between(0.12, 1) * sky.spread, between(sky.y0, sky.y1), between(sky.z0, sky.z1));
          shellU.uFrom.value[s].set(at.x + between(-0.1, 0.1) * sky.radius, sky.ground, at.z);
          const willow = Math.random() < 0.25;
          shellU.uRadius.value[s] = sky.radius * between(0.75, 1.15);
          shellU.uFall.value[s] = willow ? 0.11 : 0.04;
          shellU.uColorA.value[s].copy(pick());
          shellU.uColorB.value[s].copy(willow ? shellU.uColorA.value[s].set(0xffc46b) : pick());
          age[s] = -RISE;
          busy = true;
        }
      }
      shells.visible = busy;
      return heat;
    },
    group,
  };
}
