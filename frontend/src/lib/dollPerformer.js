import * as THREE from 'three';

// Singer doll for the "castle" stage set: black hair with a side fringe, two braids and star clips, big silver eyes,
// one-shoulder silver top, flared black skirt and a sword. Built in photo proportions (1 unit = 100 px of the
// reference picture), feet at y = 0, facing +z (the audience), then scaled to HEIGHT meters.
const HEIGHT = 3.1; // a bit larger than life, so she reads from the back rows
const UNITS = 5.95; // sole to top of the head
const SKIN = '#f3d3b4', HAIR = '#17141b', SILVER = '#c9c0b6', GOLD = '#c9a55c', SKIRT = '#24222a', STEEL = '#b9bcc4';

// Face, fringe and clips drawn as seen from the front. Coordinates are pixels of the reference picture.
function faceTexture() {
  const canvas = typeof document === 'undefined' ? null : document.createElement('canvas');
  const c = canvas?.getContext?.('2d');
  if (!c) return null;
  canvas.width = 1024;
  canvas.height = 1024;
  c.scale(1024 / 320, 1024 / 290);
  c.translate(-90, 3);
  c.lineCap = 'round';
  c.lineJoin = 'round';
  c.fillStyle = HAIR;
  c.fillRect(80, -10, 340, 310);
  // Skin under the parted fringe
  c.fillStyle = SKIN;
  c.beginPath();
  c.moveTo(196, 52);
  c.quadraticCurveTo(186, 120, 104, 172);
  c.lineTo(80, 178); c.lineTo(80, 300); c.lineTo(420, 300); c.lineTo(420, 172);
  c.lineTo(396, 166);
  c.quadraticCurveTo(330, 84, 206, 52);
  c.closePath();
  c.fill();
  // Loose strand falling from the parting
  c.fillStyle = HAIR;
  c.beginPath();
  c.moveTo(196, 46);
  c.quadraticCurveTo(206, 96, 220, 112);
  c.quadraticCurveTo(224, 146, 210, 176);
  c.quadraticCurveTo(243, 138, 226, 92);
  c.quadraticCurveTo(222, 70, 214, 50);
  c.closePath();
  c.fill();
  // Cheeks
  for (const [x, y] of [[166, 236], [344, 232]]) {
    const g = c.createRadialGradient(x, y, 2, x, y, 32);
    g.addColorStop(0, 'rgba(226,96,104,0.6)');
    g.addColorStop(1, 'rgba(226,96,104,0)');
    c.fillStyle = g;
    c.fillRect(x - 34, y - 34, 68, 68);
  }
  // Eyebrows
  c.strokeStyle = GOLD;
  c.lineWidth = 5;
  for (const [x0, y0, x1, y1] of [[120, 134, 210, 131], [288, 131, 380, 133]]) {
    c.beginPath(); c.moveTo(x0, y0); c.quadraticCurveTo((x0 + x1) / 2, Math.min(y0, y1) - 7, x1, y1); c.stroke();
  }
  // Eyes: s = +1 when the outer corner points right
  for (const [x, y, s] of [[170, 190, -1], [332, 188, 1]]) {
    c.fillStyle = '#fbf6f0';
    c.beginPath(); c.ellipse(x, y + 2, 38, 23, 0, 0, Math.PI * 2); c.fill();
    c.fillStyle = '#16121a';
    c.beginPath(); c.ellipse(x, y, 27, 26, 0, 0, Math.PI * 2); c.fill();
    c.fillStyle = '#8d8791';
    c.beginPath(); c.ellipse(x, y + 3, 18, 16, 0, 0, Math.PI * 2); c.fill();
    c.fillStyle = '#e9e2e0';
    c.beginPath(); c.ellipse(x, y - 4, 14, 8, 0, 0, Math.PI * 2); c.fill();
    c.strokeStyle = '#16121a'; // thick lashes with a flick at the outer corner
    c.lineWidth = 11;
    c.beginPath(); c.moveTo(x - s * 36, y - 2); c.quadraticCurveTo(x - s * 8, y - 40, x + s * 38, y - 10); c.lineTo(x + s * 52, y - 22); c.stroke();
    c.lineWidth = 3;
    c.beginPath(); c.moveTo(x - s * 26, y + 22); c.quadraticCurveTo(x, y + 31, x + s * 34, y + 12); c.stroke();
  }
  // Mouth
  c.strokeStyle = '#c0392f';
  c.lineWidth = 4;
  c.beginPath(); c.moveTo(213, 241); c.quadraticCurveTo(222, 250, 240, 246); c.quadraticCurveTo(250, 242, 260, 246); c.quadraticCurveTo(278, 250, 288, 241); c.stroke();
  // Star clips
  const star = (x, y, r, rot) => {
    c.beginPath();
    for (let i = 0; i < 10; i += 1) {
      const a = rot + (i * Math.PI) / 5, q = i % 2 ? r * 0.48 : r;
      c.lineTo(x + Math.sin(a) * q, y - Math.cos(a) * q);
    }
    c.closePath();
  };
  star(322, 72, 18, -0.2); c.strokeStyle = '#ece6dc'; c.lineWidth = 4; c.stroke();
  star(344, 42, 17, 0.25); c.fillStyle = '#e2cd9a'; c.fill();
  const t = new THREE.CanvasTexture(canvas);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

// Soft plush shading that does not depend on the scene lights: the strong stage lamps nearby would burn her out
function shadeTexture() {
  const canvas = typeof document === 'undefined' ? null : document.createElement('canvas');
  const c = canvas?.getContext?.('2d');
  if (!c) return null;
  canvas.width = 128;
  canvas.height = 128;
  const g = c.createRadialGradient(56, 44, 6, 64, 64, 66);
  g.addColorStop(0, '#ffffff');
  g.addColorStop(0.6, '#ebe5ee');
  g.addColorStop(1, '#9a8cc0'); // purple rim from the stage light
  c.fillStyle = g;
  c.fillRect(0, 0, 128, 128);
  const t = new THREE.CanvasTexture(canvas);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

export function buildDoll() {
  const matcap = shadeTexture();
  const mat = (color, extra = {}) => new THREE.MeshMatcapMaterial({ color, matcap, ...extra });
  const skin = mat(SKIN), hair = mat(HAIR), silver = mat(SILVER), skirtMat = mat(SKIRT, { side: THREE.DoubleSide });
  const steel = mat(STEEL), dark = mat('#3a3a44');
  const mesh = (parent, geo, m, x = 0, y = 0, z = 0) => {
    const o = new THREE.Mesh(geo, m);
    o.position.set(x, y, z);
    parent.add(o);
    return o;
  };
  const pivot = (parent, x, y, z) => { const g = new THREE.Group(); g.position.set(x, y, z); parent.add(g); return g; };

  const group = new THREE.Group();
  group.scale.setScalar(HEIGHT / UNITS);
  const body = pivot(group, 0, 0, 0);

  // Legs and boots
  for (const s of [-1, 1]) {
    mesh(body, new THREE.CylinderGeometry(0.24, 0.24, 0.9, 12), hair, s * 0.36, 0.55, 0);
    mesh(body, new THREE.SphereGeometry(0.33, 14, 10), hair, s * 0.36, 0.2, 0.1).scale.set(0.95, 0.62, 1.3);
  }
  // Skirt, waist and one-shoulder top
  const skirt = pivot(body, 0, 2.25, 0);
  const flare = [[0.74, 0], [0.86, -0.3], [1.08, -0.8], [1.42, -1.5]].map(([r, y]) => new THREE.Vector2(r, y)).reverse();
  mesh(skirt, new THREE.LatheGeometry(flare, 32), skirtMat).scale.z = 0.8;
  mesh(body, new THREE.CylinderGeometry(0.72, 0.76, 0.62, 24), silver, 0, 2.5, 0).scale.z = 0.72;
  mesh(body, new THREE.SphereGeometry(0.73, 24, 12, 0, Math.PI * 2, 0, Math.PI / 2), skin, 0, 2.78, 0).scale.set(1, 0.62, 0.72);
  const strap = mesh(body, new THREE.TorusGeometry(0.66, 0.17, 8, 28, Math.PI), silver, 0.14, 2.72, 0); // over her left shoulder
  strap.scale.set(1, 0.72, 2.6);
  strap.rotation.z = -0.42;
  mesh(body, new THREE.TorusGeometry(0.34, 0.05, 8, 24), silver, 0, 3.14, 0.12).rotation.x = Math.PI / 2 - 0.35;

  // Arms swing from the shoulders; the right one (on the audience's left) holds the sword
  const arm = (s) => {
    const a = pivot(body, s * 0.74, 2.88, 0);
    mesh(a, new THREE.CapsuleGeometry(0.25, 0.85, 6, 14), skin, 0, -0.55, 0);
    return a;
  };
  const swordArm = arm(-1), freeArm = arm(1);
  mesh(freeArm, new THREE.CylinderGeometry(0.275, 0.275, 0.3, 16), silver, 0, -0.42, 0);
  const sword = pivot(swordArm, 0, -1.12, 0.22);
  const blade = new THREE.Shape();
  blade.moveTo(-0.13, 0.25);
  blade.quadraticCurveTo(-0.2, 1.4, -0.42, 2.3);
  blade.lineTo(-0.3, 2.62);
  blade.quadraticCurveTo(0.12, 1.6, 0.15, 0.25);
  blade.closePath();
  mesh(sword, new THREE.ExtrudeGeometry(blade, { depth: 0.07, bevelEnabled: false }), steel, 0, 0, -0.035);
  mesh(sword, new THREE.BoxGeometry(0.72, 0.17, 0.2), steel, 0, 0.2, 0);
  mesh(sword, new THREE.BoxGeometry(0.2, 0.62, 0.16), dark, 0, -0.12, 0);
  mesh(sword, new THREE.BoxGeometry(0.4, 0.16, 0.2), steel, 0, -0.46, 0);

  // Head: face picture projected on the front half, hair on the back half
  const head = pivot(body, 0, 3.08, 0);
  const front = new THREE.SphereGeometry(1, 40, 28, 0, Math.PI);
  const p = front.attributes.position;
  for (let i = 0; i < p.count; i += 1) front.attributes.uv.setXY(i, p.getX(i) / 2 + 0.5, p.getY(i) / 2 + 0.5);
  const texture = faceTexture();
  const faceMat = texture ? mat(0xffffff, { map: texture }) : skin;
  mesh(head, front, faceMat, 0, 1.4, 0).scale.set(1.6, 1.45, 1.25);
  mesh(head, new THREE.SphereGeometry(1, 36, 24, Math.PI - 0.12, Math.PI + 0.24), hair, 0, 1.4, 0).scale.set(1.62, 1.47, 1.3);
  const braids = [-1, 1].map((s) => {
    mesh(head, new THREE.SphereGeometry(0.36, 16, 12), skin, s * 1.55, 0.95, 0.12).scale.z = 0.6; // ear
    const b = pivot(head, s * 1.2, 0.72, -0.25);
    for (let i = 0; i < 6; i += 1) mesh(b, new THREE.SphereGeometry(0.27 - i * 0.014, 12, 10), hair, s * i * 0.045, -i * 0.31, i % 2 ? 0.05 : -0.05).scale.y = 0.8;
    mesh(b, new THREE.TorusGeometry(0.14, 0.06, 6, 12), silver, s * 0.27, -1.76, 0).rotation.x = Math.PI / 2;
    const tail = mesh(b, new THREE.SphereGeometry(0.23, 14, 12), hair, s * 0.38, -2.12, 0);
    tail.scale.y = 1.9;
    tail.rotation.z = s * 0.35;
    return b;
  });

  // t: time of the performance, energy 0..1, beat 0..1, walk: sideways speed (-1..1)
  const pose = (t, energy = 0.5, beat = 0, walk = 0) => {
    const e = 0.35 + 0.65 * energy;
    const swing = Math.sin(t * 3);
    group.rotation.y = walk * 0.28 + Math.sin(t * 0.8) * 0.16;
    body.rotation.z = swing * 0.07 * e;
    head.rotation.z = Math.sin(t * 3 + 0.6) * 0.09 * e;
    head.rotation.x = -0.04 + beat * 0.07;
    skirt.rotation.y = swing * 0.3 * e;
    skirt.rotation.z = -swing * 0.05 * e;
    // The sword rises over the head as the show heats up
    const lift = Math.min(1, Math.max(0, (energy - 0.45) / 0.35));
    swordArm.rotation.z = -(0.5 + lift * 1.75) + Math.sin(t * 1.5) * (0.12 + lift * 0.2);
    sword.rotation.z = 0.86 + lift * 1.15;
    freeArm.rotation.z = 0.42 + e * (0.35 + 0.35 * Math.sin(t * 3 + 1));
    freeArm.rotation.x = -0.35 * e * (1 + Math.sin(t * 1.5)) * 0.5;
    braids.forEach((b, i) => { b.rotation.z = Math.sin(t * 3 - 0.7 + i * 0.2) * 0.14 * e; b.rotation.x = Math.sin(t * 6 - 0.5) * 0.06 * e; });
  };
  pose(0);
  return { group, pose, textures: [texture, matcap].filter(Boolean) };
}
