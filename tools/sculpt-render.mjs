// Software-render the sculpt to a PPM for visual QA where Chromium
// cannot start (this VM's Chromium refuses without a WebGL domain
// policy). Mirrors tools/sculpt-preview.html: same fake pet3d-shaped
// model, same camera, lambert + fresnel-sheen approximation of the fur
// shader (skin + outermost shell with strand discard). Not shipped.
//
//   node tools/sculpt-render.mjs [out.ppm] [--shells N] [--cell N]
//     [--pose idle|wave|talk|sleep] [--view front|side|quarter]
//     [--mouth 0..1] [--eyes 0..1] [--width N] [--height N]

import { writeFileSync } from 'node:fs';
import * as THREE from '../vendor/three.module.js';
import { applySculpt } from '../js/sculpt.js';
import { findPet } from '../js/pets.js';

const args = process.argv.slice(2);
const opt = (name, fallback) => {
  const i = args.indexOf(`--${name}`);
  return i >= 0 ? args[i + 1] : fallback;
};
const out = args.find((a) => a.endsWith('.ppm')) ?? 'sculpt.ppm';
const W = Number(opt('width', 800));
const H = Number(opt('height', 1000));
const pose = opt('pose', 'idle');
const view = opt('view', 'front');

// Fake model with the same joint layout pet3d.js buildModel returns.
const group = (parent, pos = [0, 0, 0]) => {
  const g = new THREE.Group();
  g.position.set(...pos);
  parent.add(g);
  return g;
};
const proxy = (parent) => parent.add(new THREE.Mesh(
  new THREE.SphereGeometry(0.5, 12, 8),
  new THREE.MeshStandardMaterial({ color: '#888888' }),
));
const root = new THREE.Group();
const torso = group(root);
proxy(torso);
const head = group(root, [0, 2.0, 0]);
head.scale.setScalar(1.03);
proxy(head);
const armL = group(torso, [-0.74, 1.72, 0.05]);
const armR = group(torso, [0.74, 1.72, 0.05]);
proxy(armL); proxy(armR);
const tail = group(root, [0, 0.75, -0.65]);
proxy(tail);
const ears = [-1, 1].map((s) => {
  const ear = group(head, [s * 0.88, 1.05, 0.05]);
  ear.rotation.z = s * 0.22;
  ear.userData.rest = s * 0.22;
  proxy(ear);
  return ear;
});
const paintable = {};
for (const region of ['head:fur', 'head:dark', 'head:inner', 'head:belly',
  'belly:fur', 'belly:belly', 'belly:limb', 'feet:limb', 'tail:fur', 'tail:belly']) {
  paintable[region] = Object.assign(
    new THREE.MeshStandardMaterial({ color: '#ffffff' }),
    { userData: { original: '#ffffff' } },
  );
}
const model = {
  root, head, torso, armL, armR, tail, ears, paintable,
  wardrobe: { head: {}, eyes: {}, neck: {} },
  hideable: [],
};
const sculpt = applySculpt(findPet(opt('pet', 'dog')), model, {
  shells: Number(opt('shells', 8)),
  cell: Number(opt('cell', 0.08)),
});
if (!sculpt) { console.error('no sculpt (fallback)'); process.exit(1); }
if (pose === 'wave') { armR.rotation.z = 2.4; head.rotation.z = 0.08; }
if (pose === 'sleep') { head.rotation.x = 0.22; ears[0].rotation.z -= 0.3; ears[1].rotation.z += 0.3; }
if (pose === 'talk') head.rotation.y = 0.18;
sculpt.update({
  mouth: { x: Number(opt('mouth', pose === 'talk' ? 0.75 : 0)) },
  eyes: { x: Number(opt('eyes', pose === 'sleep' ? 0.05 : 1)) },
  eyeSize: { x: 1 }, pupilX: { x: 0 }, pupilY: { x: 0 },
});
root.updateMatrixWorld(true);

// Palette in shader order (regions list is fixed in sculpt.js).
const REGIONS = ['head:fur', 'head:dark', 'head:inner', 'head:belly',
  'belly:fur', 'belly:belly', 'belly:limb', 'feet:limb', 'tail:fur', 'tail:belly',
  'mouth', 'tongue', 'lip'];
const FIXED = { mouth: '#7d2233', tongue: '#ff8296', lip: '#7a4a3a' };
const palette = REGIONS.map((name) => {
  const c = paintable[name]?.color ?? new THREE.Color(FIXED[name] ?? '#ffffff');
  return [c.r, c.g, c.b];
});

// Collect world-space triangles with per-vertex colour/normal/spot.
const tris = [];
const v = new THREE.Vector3();
const n = new THREE.Vector3();
root.traverse((mesh) => {
  if (!mesh.isMesh || mesh.layers.mask !== 1) return;
  for (let node = mesh; node; node = node.parent) if (!node.visible) return;
  const geometry = mesh.geometry;
  const position = geometry.attributes.position;
  const normal = geometry.attributes.normal;
  const colours = geometry.attributes.colours;
  const hair = geometry.attributes.hair;
  const index = geometry.index;
  const isShell = mesh.isSkinnedMesh && mesh.material.defines?.FUR;
  // One mid-height shell is rasterised (strand discard sells the rest);
  // the outermost shell alone would discard almost everywhere.
  const skins = root.children.filter((c) => c.isSkinnedMesh);
  const shellIndex = skins.indexOf(mesh);
  const visibleShells = skins.map((s, i) => (s.visible && i > 0 ? i : -1)).filter((i) => i > 0);
  const midShell = visibleShells.reduce((best, i) =>
    (Math.abs(i / (skins.length - 1) - 0.6) < Math.abs(best / (skins.length - 1) - 0.6) ? i : best), visibleShells[0] ?? -1);
  if (isShell && shellIndex !== midShell) return;
  const height = isShell ? shellIndex / (skins.length - 1) : 0;
  const normalMatrix = new THREE.Matrix3().getNormalMatrix(mesh.matrixWorld);
  const verts = [];
  for (let i = 0; i < position.count; i++) {
    v.fromBufferAttribute(position, i);
    const spot = [v.x, v.y, v.z];
    if (mesh.isSkinnedMesh) mesh.applyBoneTransform(i, v);
    v.applyMatrix4(mesh.matrixWorld);
    n.fromBufferAttribute(normal, i).applyMatrix3(normalMatrix).normalize();
    let color;
    if (colours) {
      const from = palette[colours.getX(i)];
      const to = palette[colours.getY(i)];
      const mix = colours.getZ(i) / 255;
      const shade = colours.getW(i) / 255;
      color = [0, 1, 2].map((c) => {
        const crease = [0.66, 0.52, 0.46][c] + (1 - [0.66, 0.52, 0.46][c]) * shade;
        return (from[c] + (to[c] - from[c]) * mix) * crease;
      });
      if (isShell) {
        const len = Math.max(0, hair.getW(i));
        v.x += (n.x * height + hair.getX(i) * height * (0.3 + 0.7 * height)) * len * 0.14;
        v.y += (n.y * height + hair.getY(i) * height * (0.3 + 0.7 * height)) * len * 0.14;
        v.z += (n.z * height + hair.getZ(i) * height * (0.3 + 0.7 * height)) * len * 0.14;
        color = color.map((c) => c * 1.1);
      } else {
        const darken = 1 - 0.18 * Math.min(1, Math.max(0, (hair.getW(i) - 0.03) / 0.27));
        color = color.map((c) => c * darken);
      }
    } else {
      const c = mesh.material.color ?? new THREE.Color('#ffffff');
      color = [c.r, c.g, c.b];
    }
    verts.push({ p: [v.x, v.y, v.z], n: [n.x, n.y, n.z], color, spot, shell: isShell, hairLen: hair?.getW(i) ?? 0 });
  }
  const count = index ? index.count : position.count;
  for (let i = 0; i < count; i += 3) {
    const ids = [0, 1, 2].map((k) => (index ? index.getX(i + k) : i + k));
    tris.push(ids.map((id) => verts[id]));
  }
});

// Camera matching the preview harness / pet3d framing.
const aspect = W / H;
const distance = 11.2 * Math.max(1, 0.62 / aspect);
const eye = view === 'side' ? [distance * 0.85, 2.9, distance * 0.45]
  : view === 'quarter' ? [distance * 0.38, 3.2, distance * 0.92]
    : [0, 3.1, distance];
const target = [0, 2.0, 0];
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const norm = (a) => { const l = Math.hypot(...a) || 1; return a.map((c) => c / l); };
const forward = norm(sub(target, eye));
const right = norm(cross(forward, [0, 1, 0]));
const up = cross(right, forward);
const focal = (H / 2) / Math.tan((30 * Math.PI / 180) / 2);
const project = (p) => {
  const d = sub(p, eye);
  const z = d[0] * forward[0] + d[1] * forward[1] + d[2] * forward[2];
  return [
    W / 2 + (d[0] * right[0] + d[1] * right[1] + d[2] * right[2]) * focal / z,
    H / 2 - (d[0] * up[0] + d[1] * up[1] + d[2] * up[2]) * focal / z,
    z,
  ];
};

const pixels = new Float32Array(W * H * 3);
const depth = new Float32Array(W * H).fill(Infinity);
const bg = [0.965, 0.918, 0.839];
for (let i = 0; i < W * H; i++) pixels.set(bg, i * 3);
const keyDir = norm([0.45, 0.75, 0.65]);
const hash3 = (x, y, z) => {
  let h = Math.sin(x * 127.1 + y * 311.7 + z * 74.7) * 43758.5453;
  return h - Math.floor(h);
};

for (const tri of tris) {
  const screen = tri.map((vertex) => project(vertex.p));
  if (screen.some((s) => s[2] <= 0.1)) continue;
  const [a, b, c] = screen;
  const area = (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
  if (Math.abs(area) < 1e-6) continue;
  const minX = Math.max(0, Math.floor(Math.min(a[0], b[0], c[0])));
  const maxX = Math.min(W - 1, Math.ceil(Math.max(a[0], b[0], c[0])));
  const minY = Math.max(0, Math.floor(Math.min(a[1], b[1], c[1])));
  const maxY = Math.min(H - 1, Math.ceil(Math.max(a[1], b[1], c[1])));
  for (let y = minY; y <= maxY; y++) {
    for (let x = minX; x <= maxX; x++) {
      const w0 = ((b[0] - x) * (c[1] - y) - (b[1] - y) * (c[0] - x)) / area;
      const w1 = ((c[0] - x) * (a[1] - y) - (c[1] - y) * (a[0] - x)) / area;
      const w2 = 1 - w0 - w1;
      if (w0 < 0 || w1 < 0 || w2 < 0) continue;
      const z = w0 * a[2] + w1 * b[2] + w2 * c[2];
      const pixel = y * W + x;
      if (z >= depth[pixel]) continue;
      const interp = (get) => w0 * get(tri[0]) + w1 * get(tri[1]) + w2 * get(tri[2]);
      // Fur strand discard, as in the shader (cell hash on bind position).
      if (tri[0].shell) {
        if (interp((vertex) => vertex.hairLen) < 0.03) continue;
        const sx = interp((vertex) => vertex.spot[0]) * 58;
        const sy = interp((vertex) => vertex.spot[1]) * 58;
        const sz = interp((vertex) => vertex.spot[2]) * 58;
        const random = hash3(Math.floor(sx), Math.floor(sy), Math.floor(sz));
        const strand = Math.hypot(
          (sx - Math.floor(sx)) - 0.5 - (random - 0.5) * 0.35,
          (sy - Math.floor(sy)) - 0.5 - (random - 0.5) * 0.35,
          (sz - Math.floor(sz)) - 0.5 - (random - 0.5) * 0.35,
        );
        const height = 0.6;
        if (height > 0.45 + 0.55 * random || strand > 0.74 * (1 - height / (0.45 + 0.55 * random) * 0.8)) continue;
      }
      depth[pixel] = z;
      const nx = interp((vertex) => vertex.n[0]);
      const ny = interp((vertex) => vertex.n[1]);
      const nz = interp((vertex) => vertex.n[2]);
      const nl = Math.hypot(nx, ny, nz) || 1;
      const diffuse = Math.max(0, (nx * keyDir[0] + ny * keyDir[1] + nz * keyDir[2]) / nl);
      const viewDot = Math.abs(nz / nl);
      const sheen = (1 - viewDot) ** 3 * 0.35;
      const light = 0.42 + 0.75 * diffuse + 0.12 * Math.max(0, ny / nl);
      for (let channel = 0; channel < 3; channel++) {
        const base = interp((vertex) => vertex.color[channel]);
        pixels[pixel * 3 + channel] = base * light + sheen * [1, 0.91, 0.77][channel];
      }
    }
  }
}

const bytes = Buffer.alloc(W * H * 3);
for (let i = 0; i < pixels.length; i++) {
  // Gentle filmic-ish curve so creams do not blow out.
  bytes[i] = Math.round(255 * Math.min(1, pixels[i] / (pixels[i] + 0.55) * 1.55));
}
writeFileSync(out, Buffer.concat([Buffer.from(`P6\n${W} ${H}\n255\n`), bytes]));
console.log(`${out}: ${tris.length} tris rasterised, sculpt ${sculpt.stats.triangles} tris, `
  + `${sculpt.stats.vertices} verts, build ${sculpt.stats.buildMs}ms, shells ${sculpt.shells}`);
