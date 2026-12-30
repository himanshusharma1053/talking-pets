// The six picture-sheet pets: Biscuit, Miso, Clover, Dumpling, Rusty and
// Tangelo. Each one is a skinned 3D body shaped from the front/side/back
// outlines of its Gemini sheet, wearing the sheet's own fur as its coat
// picture (tools/pets3d/build.py makes the files in models/<id>/).
//
// models/<id>/pet.json   joints, eye, mouth and surface measurements
//             pet.bin    the body (layout in unpack() below)
//             coat.webp  the fur picture; lid.webp eyelid fur;
//             mouth.webp the open mouth, for pets drawn with one
//
// loadSculpts([id]) downloads a pet; applySculpt(pet, model) dresses the
// joints pet3d.js animates in it. applySculpt returns false when the pet
// has no body or it is not loaded, and dispose() puts the model back
// exactly, so the simple built-in pet is always the way out.

import * as THREE from '../vendor/three.module.js';

export const SCULPT_IDS = Object.freeze(['dog', 'cat', 'bunny', 'panda', 'fox', 'tangelo']);
export const hasSculpt = (id) => SCULPT_IDS.includes(id);

// Every fur layer redraws the whole body, so drawn triangles are
// body x (layers + 1). thin() steps down if the phone struggles.
export const SCULPT_BUDGET = Object.freeze({
  maxSkinTriangles: 22000,
  maxDrawnTriangles: 180000,
  lowFurShells: 3,
  defaultFurShells: 5,
  maxFurShells: 7,
});
const SHELL_STEPS = [5, 3, 1, 0];

export function shellPlan({ cores = null, memory = null, dpr = 1 } = {}) {
  if ((cores !== null && cores <= 4) || (memory !== null && memory <= 2)) return { shells: SCULPT_BUDGET.lowFurShells };
  if (cores !== null && cores >= 8 && dpr >= 1.5) return { shells: SCULPT_BUDGET.maxFurShells };
  return { shells: SCULPT_BUDGET.defaultFurShells };
}
const deviceHints = () => (typeof navigator === 'undefined' ? {} : {
  cores: navigator.hardwareConcurrency ?? null,
  memory: navigator.deviceMemory ?? null,
  dpr: typeof window === 'undefined' ? 1 : window.devicePixelRatio ?? 1,
});

const PROXY = 1; // layer of the hidden simple shapes, kept so taps still land
const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
const clamp01 = (v) => clamp(v, 0, 1);

// What a child can paint, in the order pet.bin numbers it (6 = the nose,
// never painted). Names follow the zone:kind convention of pet3d.js.
export const PAINT_REGIONS = Object.freeze(['head:fur', 'head:dark', 'belly:fur', 'belly:limb', 'feet:limb', 'tail:fur']);

// ----- Loading -----

export function unpack(meta, buffer) {
  const n = meta.verts;
  let at = 0;
  const take = (Type, count) => {
    const view = new Type(buffer, at, count);
    at += count * Type.BYTES_PER_ELEMENT;
    return view;
  };
  const packed = take(Uint16Array, n * 4);
  const uv = take(Uint16Array, n * 2);
  const normal = take(Int8Array, n * 4);
  const joints = take(Uint8Array, n * 4);
  const weights = take(Uint8Array, n * 4);
  const coat = take(Uint8Array, n * 4); // fur length, paint region
  const index = take(Uint16Array, meta.index);
  if (at !== buffer.byteLength) throw new Error(`pet.bin is ${buffer.byteLength} bytes, expected ${at}`);
  const position = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) {
    for (let k = 0; k < 3; k++) position[i * 3 + k] = meta.min[k] + (packed[i * 4 + k] / 65535) * meta.size[k];
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(position, 3));
  geometry.setAttribute('normal', new THREE.BufferAttribute(normal, 4, true));
  geometry.setAttribute('uv', new THREE.BufferAttribute(uv, 2, true));
  geometry.setAttribute('skinIndex', new THREE.BufferAttribute(joints, 4));
  geometry.setAttribute('skinWeight', new THREE.BufferAttribute(weights, 4, true));
  geometry.setAttribute('coat', new THREE.BufferAttribute(coat, 4, false));
  geometry.setIndex(new THREE.BufferAttribute(index, 1));
  return geometry;
}

const cache = new Map(); // id -> { meta, geometry, coat, lid, mouth }
const loading = new Map();
export const sculptLoaded = (id) => cache.has(id);

async function get(url, kind) {
  const response = await fetch(url);
  if (!response.ok) throw new Error(`${url}: ${response.status}`);
  return response[kind]();
}

async function picture(url) {
  const texture = await new THREE.TextureLoader().loadAsync(url);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.flipY = false;
  return texture;
}

export async function loadSculpt(id) {
  if (!hasSculpt(id)) return null;
  if (cache.has(id)) return cache.get(id);
  if (!loading.has(id)) {
    loading.set(id, (async () => {
      const at = (name) => new URL(`../models/${id}/${name}`, import.meta.url).href;
      const [meta, bin, coat, lid] = await Promise.all([
        get(at('pet.json'), 'json'), get(at('pet.bin'), 'arrayBuffer'), picture(at('coat.webp')), picture(at('lid.webp')),
      ]);
      coat.anisotropy = 4;
      const mouth = meta.lo ? await picture(at('mouth.webp')) : null;
      const asset = { meta, geometry: unpack(meta, bin), coat, lid, mouth };
      cache.set(id, asset);
      return asset;
    })().finally(() => loading.delete(id)));
  }
  return loading.get(id);
}

// Rejects when a pet cannot be downloaded, so app.js keeps its still
// picture and can try again on the next pick.
export async function loadSculpts(ids = SCULPT_IDS) {
  for (const id of ids) await loadSculpt(id);
}

// ----- Fur -----

function furMaterial(asset, layer, uniforms) {
  const material = new THREE.MeshLambertMaterial({ map: asset.coat });
  material.defines = layer ? { FUR: 1 } : {};
  material.customProgramCacheKey = () => (layer ? 'pet-fur' : 'pet-skin');
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms, { layer: { value: layer } });
    shader.vertexShader = shader.vertexShader.replace('#include <common>', `#include <common>
      attribute vec4 coat;
      uniform float layer;
      uniform float chinOpen;
      uniform vec3 chinAt;
      uniform vec4 paint[7];
      varying vec3 vRoot;
      varying float vLength;
      varying vec4 vPaint;`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>
      vRoot = position;
      vLength = coat.x / 182.0;
      vPaint = paint[int(coat.y + 0.5)];
      vPaint.rgb *= vPaint.a;
      { // the chin follows the mouth down
        vec2 chin = (position.xy - chinAt.xy) / vec2(0.42, 0.24);
        transformed.y -= chinOpen * 0.09 * exp(-dot(chin, chin)) * step(chinAt.z, position.z);
      }
      #ifdef FUR
        vec3 comb = vec3(sign(position.x) * 0.25 * step(2.1, position.y), -1.0, -0.25);
        comb -= objectNormal * dot(comb, objectNormal);
        transformed += (objectNormal * layer + comb * layer * layer * 0.75) * vLength * 0.062;
      #endif`);
    shader.fragmentShader = shader.fragmentShader.replace('#include <common>', `#include <common>
      uniform float layer;
      varying vec3 vRoot;
      varying float vLength;
      varying vec4 vPaint;
      vec3 scatter(vec3 p) {
        p = fract(p * vec3(0.1031, 0.1030, 0.0973));
        p += dot(p, p.yxz + 33.33);
        return fract((p.xxy + p.yxx) * p.zyx);
      }`)
      .replace('#include <map_fragment>', `#include <map_fragment>
      // Paint keeps the light and dark of the fur underneath.
      if (vPaint.a > 0.001) {
        float tone = dot(diffuseColor.rgb, vec3(0.30, 0.59, 0.11));
        vec3 dye = vPaint.rgb / vPaint.a * (0.45 + 0.95 * sqrt(tone));
        diffuseColor.rgb = mix(diffuseColor.rgb, dye, vPaint.a * 0.9);
      }
      #ifdef FUR
        vec3 cell = vRoot * 60.0;
        vec3 random = scatter(floor(cell) + 91.0);
        float strand = length(fract(cell) - 0.5 - (random - 0.5) * 0.5);
        if (vLength < 0.2 || strand > 0.62 * (1.0 - layer / (0.45 + 0.55 * random.x))) discard;
        diffuseColor.rgb *= mix(0.94, 1.07, layer) * (0.95 + 0.1 * random.y);
      #endif`);
  };
  return material;
}

// ----- Face -----

const canvasTexture = (width, height, draw) => {
  if (typeof document === 'undefined') return null; // unit tests
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  draw(canvas.getContext('2d'));
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 4;
  return texture;
};

function irisTexture([rim, mid, glow]) {
  return canvasTexture(256, 256, (g) => {
    const disc = (r, fill) => { g.fillStyle = fill; g.beginPath(); g.arc(128, 128, r, 0, 7); g.fill(); };
    disc(128, '#1d0f06');
    const ring = g.createLinearGradient(0, 10, 0, 246);
    ring.addColorStop(0, rim); ring.addColorStop(0.5, mid); ring.addColorStop(1, glow);
    disc(119, ring);
    for (let i = 0; i < 120; i++) { // fine spokes
      const a = (i / 120) * Math.PI * 2;
      const reach = 104 + ((i * 7) % 13);
      g.strokeStyle = i % 3 ? 'rgba(40,20,4,0.28)' : 'rgba(255,230,160,0.3)';
      g.lineWidth = 1 + ((i * 5) % 3) * 0.6;
      g.beginPath();
      g.moveTo(128 + Math.cos(a) * 84, 128 + Math.sin(a) * 84);
      g.lineTo(128 + Math.cos(a) * reach, 128 + Math.sin(a) * reach);
      g.stroke();
    }
    disc(92, '#160c05'); disc(88, '#050404');
    const shine = g.createRadialGradient(128, 208, 4, 128, 208, 70);
    shine.addColorStop(0, 'rgba(110,130,140,0.35)'); shine.addColorStop(1, 'rgba(110,130,140,0)');
    g.save(); g.beginPath(); g.arc(128, 128, 88, 0, 7); g.clip(); g.fillStyle = shine; g.fillRect(0, 0, 256, 256); g.restore();
  });
}

// How far each eyelid has turned. Closed, both lids meet on one line and
// cover the whole ball; pure and exported so tests can hold it to that.
const LID_MEET = 0.5;
export function lidPose(openness) {
  const open = clamp01((openness - 0.06) / 0.5);
  const t = open * open * (3 - 2 * open);
  return { t, upper: LID_MEET - t * 1.55, lower: LID_MEET + t * 0.55 };
}

function buildEye(parent, side, asset, iris) {
  const { eye: spec } = asset.meta;
  const R = spec.r;
  const depth = 0.8;
  const eye = new THREE.Group();
  eye.position.set(side * spec.at[0], spec.at[1], spec.at[2] - R * depth * 0.97);
  eye.rotation.y = side * 0.3;
  eye.scale.set(1.04, spec.sy * 1.04, depth);
  parent.add(eye);
  const mesh = (to, geometry, material) => {
    const item = new THREE.Mesh(geometry, material);
    to.add(item);
    return item;
  };
  const ball = new THREE.Group();
  eye.add(ball);
  mesh(ball, new THREE.SphereGeometry(R, 36, 24), new THREE.MeshPhongMaterial({ color: '#fbf6ef', specular: '#444444', shininess: 60 }));
  const reach = Math.asin(clamp(spec.ir / R, 0.2, 0.95)) * 1.04;
  const cap = new THREE.SphereGeometry(R * 1.012, 40, 14, 0, Math.PI * 2, 0, reach);
  cap.rotateX(Math.PI / 2);
  const across = R * 1.012 * Math.sin(reach) * 2;
  for (let i = 0; i < cap.attributes.position.count; i++) {
    cap.attributes.uv.setXY(i, 0.5 + cap.attributes.position.getX(i) / across, 0.5 + cap.attributes.position.getY(i) / across);
  }
  mesh(ball, cap, new THREE.MeshPhongMaterial({ ...(iris ? { map: iris } : { color: spec.colors[1] }), specular: '#333333', shininess: 90 }));
  const glints = new THREE.Group();
  eye.add(glints);
  for (const [x, y, size, opacity] of [[-0.29, 0.4, 0.17, 0.95], [0.32, 0.32, 0.07, 0.6]]) {
    const dot = mesh(glints, new THREE.SphereGeometry(R * size, 14, 10), new THREE.MeshBasicMaterial({ color: '#ffffff', transparent: true, opacity }));
    const px = (x - side * 0.22) * R;
    dot.position.set(px, y * R, Math.sqrt(Math.max(0, R * R * 1.03 - px * px - y * y * R * R)));
    dot.scale.z = 0.25;
    dot.lookAt(eye.localToWorld(new THREE.Vector3()));
  }
  // Eyelids wear the fur that was behind the eye, laid flat in the closed
  // position. Once shut, buildShutEye() covers the socket seamlessly.
  const skin = new THREE.MeshLambertMaterial({ map: asset.lid, color: '#f3f3f3' });
  const lash = new THREE.MeshLambertMaterial({ color: '#4a2a18' });
  const cos = Math.cos(LID_MEET);
  const sin = Math.sin(LID_MEET);
  const lids = [1, -1].map((up) => {
    const lid = new THREE.Group();
    const dome = new THREE.SphereGeometry(R * 1.06, 32, 14, 0, Math.PI * 2, 0, Math.PI / 2);
    if (up < 0) dome.rotateX(Math.PI);
    const { position, uv, normal } = dome.attributes;
    for (let i = 0; i < position.count; i++) {
      // Light the lid like the flat of the face, not like a marble.
      normal.setXYZ(i, normal.getX(i) * 0.3, normal.getY(i) * 0.3 + sin * 0.7, normal.getZ(i) * 0.3 + cos * 0.7);
      uv.setXY(i, 0.5 - (side * position.getX(i)) / (spec.lid * 2),
        0.5 - (position.getY(i) * cos - position.getZ(i) * sin) / (spec.lid * 2));
    }
    mesh(lid, dome, skin);
    const rim = mesh(lid, new THREE.TorusGeometry(R * 1.055, R * (up > 0 ? 0.055 : 0.025), 8, 48), lash);
    rim.rotation.x = Math.PI / 2;
    eye.add(lid);
    return lid;
  });
  return { eye, ball, glints, shut: buildShutEye(parent, side, asset), upper: lids[0], lower: lids[1], side, toe: (spec.ix / R) * 1.0 - 0.18 };
}

// A patch of face that follows the brow and cheek right across a closed
// eye and fades out into the fur, so sleeping eyes have no rim.
const LID_GRID = 15;
function buildShutEye(parent, side, asset) {
  const { eye: spec } = asset.meta;
  const group = new THREE.Group();
  const size = spec.lid;
  const at = (u, v) => { // u right, v down, both 0..1 on the left eye's picture
    const x = clamp(u, 0, 1) * (LID_GRID - 1); const y = clamp(v, 0, 1) * (LID_GRID - 1);
    const i = Math.min(LID_GRID - 2, Math.floor(x)); const j = Math.min(LID_GRID - 2, Math.floor(y));
    const z = (r, c) => spec.lidZ[r * LID_GRID + c];
    const top = z(j, i) + (z(j, i + 1) - z(j, i)) * (x - i);
    const low = z(j + 1, i) + (z(j + 1, i + 1) - z(j + 1, i)) * (x - i);
    return [-side * (-spec.at[0] + (u * 2 - 1) * size), spec.at[1] + (1 - v * 2) * size, top + (low - top) * (y - j)];
  };
  const patch = new THREE.PlaneGeometry(1, 1, 20, 20);
  const { position, uv } = patch.attributes;
  for (let i = 0; i < position.count; i++) {
    const u = uv.getX(i); const v = 1 - uv.getY(i);
    const [x, y, z] = at(u, v);
    position.setXYZ(i, x, y, z + 0.032);
    uv.setXY(i, u, v);
  }
  if (side > 0) patch.setIndex([...patch.index.array].reverse());
  patch.computeVertexNormals();
  const fur = new THREE.MeshLambertMaterial({ map: asset.lid, transparent: true, depthWrite: false });
  fur.onBeforeCompile = (shader) => {
    shader.fragmentShader = shader.fragmentShader.replace('#include <map_fragment>', `#include <map_fragment>
      diffuseColor.a *= 1.0 - smoothstep(0.76, 0.98, length(vMapUv - 0.5) * 2.0);`);
  };
  const cover = new THREE.Mesh(patch, fur);
  cover.renderOrder = 1;
  const reach = spec.r / size / 2;
  const lashes = new THREE.CatmullRomCurve3(Array.from({ length: 13 }, (_, i) => {
    const k = i / 6 - 1;
    const [x, y, z] = at(0.5 + k * reach * 0.94, 0.5 + reach * spec.sy * (0.62 - 0.34 * k * k));
    return new THREE.Vector3(x, y, z + 0.036);
  }));
  const tube = new THREE.TubeGeometry(lashes, 36, 0.013, 6);
  const ends = tube.attributes.position;
  for (let i = 0; i <= 36; i++) {
    const centre = lashes.getPointAt(i / 36);
    const thick = 0.25 + 0.75 * Math.sin(Math.PI * (i / 36)) ** 0.6;
    for (let j = 0; j <= 6; j++) {
      const k = i * 7 + j;
      ends.setXYZ(k, centre.x + (ends.getX(k) - centre.x) * thick, centre.y + (ends.getY(k) - centre.y) * thick, centre.z + (ends.getZ(k) - centre.z) * thick);
    }
  }
  const line = new THREE.Mesh(tube, new THREE.MeshLambertMaterial({ color: '#4a2a18', transparent: true }));
  line.renderOrder = 2;
  group.add(cover, line);
  parent.add(group);
  return {
    show(amount) { // 0 open .. 1 shut
      group.visible = amount > 0.01;
      fur.opacity = amount;
      line.material.opacity = amount;
    },
  };
}

// The mouth hangs from the muzzle line. Pets whose sheet shows an open
// mouth use that picture; the others get a painted one the same shape.
const COLUMNS = 32;
const ROWS = 8;
function buildMouth(parent, asset) {
  const { up, lo, mouthBox, face, rest, drop } = asset.meta;
  const line = (points) => {
    const curve = new THREE.CatmullRomCurve3(points.map(([x, y]) => new THREE.Vector3(x, y, 0)));
    return curve.getSpacedPoints(COLUMNS);
  };
  const top = line(up);
  const wide = top[COLUMNS].x;
  const drawn = !lo;
  const low = drawn
    ? top.map((p) => ({ x: p.x, y: Math.min(p.y, top[COLUMNS >> 2].y - drop * Math.max(0, 1 - (p.x / wide) ** 2) ** 0.55) }))
    : line(lo);
  const depthAt = (x, y) => { // face surface, from the measured grid
    const u = clamp(((x + face.x) / (2 * face.x)) * 24, 0, 23.99);
    const v = clamp(((face.y0 - y) / (face.y0 - face.y1)) * 24, 0, 23.99);
    const i = Math.floor(u); const j = Math.floor(v); const a = u - i; const b = v - j;
    const z = (r, c) => face.z[r * 25 + c];
    return (z(j, i) * (1 - a) + z(j, i + 1) * a) * (1 - b) + (z(j + 1, i) * (1 - a) + z(j + 1, i + 1) * a) * b;
  };
  const map = lo ? asset.mouth : canvasTexture(128, 128, (g) => {
    const throat = g.createLinearGradient(0, 0, 0, 128);
    throat.addColorStop(0, '#3a0b12'); throat.addColorStop(1, '#7d2230');
    g.fillStyle = throat; g.fillRect(0, 0, 128, 128);
    const tongue = g.createRadialGradient(64, 125, 5, 64, 127, 48);
    tongue.addColorStop(0, '#f58c98'); tongue.addColorStop(0.75, '#e26c7b'); tongue.addColorStop(1, '#c9505f');
    g.fillStyle = tongue; g.beginPath(); g.ellipse(64, 131, 37, 60, 0, 0, 7); g.fill();
  });
  const geometry = new THREE.BufferGeometry();
  const position = new Float32Array((COLUMNS + 1) * (ROWS + 1) * 3);
  const uv = new Float32Array((COLUMNS + 1) * (ROWS + 1) * 2);
  const index = [];
  for (let j = 0; j <= ROWS; j++) {
    for (let i = 0; i <= COLUMNS; i++) {
      const k = j * (COLUMNS + 1) + i;
      const y = top[i].y + (low[i].y - top[i].y) * (j / ROWS);
      const x = top[i].x + (low[i].x - top[i].x) * (j / ROWS);
      uv[k * 2] = drawn ? i / COLUMNS : (x - mouthBox[0]) / (mouthBox[2] - mouthBox[0]);
      uv[k * 2 + 1] = drawn ? 1 - j / ROWS : (mouthBox[1] - y) / (mouthBox[1] - mouthBox[3]);
      if (i < COLUMNS && j < ROWS) index.push(k, k + COLUMNS + 1, k + 1, k + 1, k + COLUMNS + 1, k + COLUMNS + 2);
    }
  }
  geometry.setAttribute('position', new THREE.BufferAttribute(position, 3));
  geometry.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  geometry.setIndex(index);
  const mouth = new THREE.Mesh(geometry, new THREE.MeshBasicMaterial({ ...(map ? { map } : { color: '#6d1a24' }), side: THREE.DoubleSide }));
  mouth.frustumCulled = false;
  parent.add(mouth);
  let lip = null;
  const AROUND = 5;
  if (drawn) {
    const tube = new THREE.BufferGeometry();
    const faces = [];
    for (let i = 0; i < COLUMNS; i++) {
      for (let j = 0; j < AROUND; j++) {
        const a = i * (AROUND + 1) + j;
        faces.push(a, a + AROUND + 1, a + 1, a + 1, a + AROUND + 1, a + AROUND + 2);
      }
    }
    tube.setAttribute('position', new THREE.BufferAttribute(new Float32Array((COLUMNS + 1) * (AROUND + 1) * 3), 3));
    tube.setIndex(faces);
    lip = new THREE.Mesh(tube, new THREE.MeshBasicMaterial({ color: '#9a5548', side: THREE.DoubleSide }));
    lip.frustumCulled = false;
    parent.add(lip);
  }
  let last = -1;
  return {
    top, map: drawn ? map : null,
    set(open) {
      mouth.visible = open > 0.06;
      if (lip) lip.visible = mouth.visible;
      if (!mouth.visible || Math.abs(open - last) < 0.004) return;
      last = open;
      for (let i = 0; i <= COLUMNS; i++) {
        const fall = (low[i].y - top[i].y) * open;
        const shift = (low[i].x - top[i].x) * Math.min(1, open);
        for (let j = 0; j <= ROWS; j++) {
          const f = j / ROWS;
          const k = (j * (COLUMNS + 1) + i) * 3;
          position[k] = top[i].x + shift * f;
          position[k + 1] = top[i].y + fall * f;
          position[k + 2] = depthAt(position[k], position[k + 1] + 0.05 * Math.max(0, open - rest))
            + 0.012 + (drawn ? 0.035 * open : 0.012 + 0.05 * Math.max(0, open - rest)) * Math.sin(Math.PI * Math.min(1, f * 0.9 + 0.1));
          if (drawn) uv[(j * (COLUMNS + 1) + i) * 2 + 1] = f * Math.min(1, 0.35 + open);
        }
        if (lip) {
          const out = lip.geometry.attributes.position;
          for (let j = 0; j <= AROUND; j++) {
            const a = (j / AROUND) * Math.PI * 2;
            const x = top[i].x + shift;
            const y = top[i].y + fall;
            out.setXYZ(i * (AROUND + 1) + j, x, y + Math.cos(a) * 0.012, depthAt(x, y + 0.05 * open) + 0.018 + 0.012 * open + Math.sin(a) * 0.012);
          }
        }
      }
      geometry.attributes.position.needsUpdate = true;
      if (drawn) geometry.attributes.uv.needsUpdate = true;
      if (lip) lip.geometry.attributes.position.needsUpdate = true;
    },
    depthAt,
  };
}

function buildWhiskers(parent, asset, depthAt) {
  const nose = asset.meta.nose[1];
  const material = new THREE.MeshBasicMaterial({ color: '#fffaf2', transparent: true, opacity: 0.8 });
  for (const s of [-1, 1]) {
    for (const [a, b, c] of [
      [[0.25, -0.03], [0.8, 0.03], [1.28, -0.05]],
      [[0.24, -0.08], [0.75, -0.11], [1.2, -0.27]],
      [[0.22, -0.13], [0.6, -0.21], [1.0, -0.43]]]) {
      const z = depthAt(s * a[0], nose + a[1]);
      const curve = new THREE.QuadraticBezierCurve3(
        new THREE.Vector3(s * a[0], nose + a[1], z),
        new THREE.Vector3(s * b[0], nose + b[1], z + 0.12),
        new THREE.Vector3(s * c[0], nose + c[1], z - 0.42));
      const tube = new THREE.TubeGeometry(curve, 18, 0.0055, 4);
      const p = tube.attributes.position;
      for (let i = 0; i <= 18; i++) { // taper to a point
        const centre = curve.getPointAt(i / 18);
        for (let j = 0; j <= 4; j++) {
          const k = i * 5 + j;
          const thin = 1 - 0.85 * (i / 18);
          p.setXYZ(k, centre.x + (p.getX(k) - centre.x) * thin, centre.y + (p.getY(k) - centre.y) * thin, centre.z + (p.getZ(k) - centre.z) * thin);
        }
      }
      parent.add(new THREE.Mesh(tube, material));
    }
  }
}

// ----- Arms -----
// pet3d.js poses arms for short limbs that hang from wide shoulders. The
// sheet pets stand with longer arms held out, so its angle is read as an
// intention and turned into one that clears a round tummy.
// Lifted forward (eating, drinking) the paw is clear of the tummy and may
// come in towards the mouth. `lift` is the arm joint's own x rotation.
export function armAngle(wanted, lift = 0) {
  const a = clamp(wanted, -0.6, 3);
  const beside = a < 0.35 ? 0.62 + (a - 0.35) * 0.28 : 0.62 + (a - 0.35) * 0.92;
  const forward = clamp01((-lift - 0.4) / 1.1);
  return beside + (Math.min(a, beside) - beside) * forward;
}

// ----- Outfits, food and mud -----
// pet3d.js builds these to fit its own simple body. Move them onto this
// one, measuring the real surface. Returns a function that puts them back.
function fitThings(asset, model) {
  const { meta, geometry } = asset;
  const { root, head, armL, armR, wardrobe = {}, bath = {} } = model;
  const saved = [];
  const place = (item, spot, scale, parent = item?.parent) => { // spot in standing space
    if (!item) return;
    saved.push([item, item.position.clone(), item.scale.clone(), item.userData.rest, item.userData.restScale]);
    item.position.copy(parent.worldToLocal(root.localToWorld(new THREE.Vector3(...spot))));
    if (scale) {
      item.scale.set(...scale);
      if (item.userData.restScale) item.userData.restScale = item.scale.clone();
    }
  };
  const p = geometry.attributes.position;
  const coat = geometry.attributes.coat;
  const body = [2, 4];
  // Extent of the surface near a height: front z, back z and half width.
  const slice = (y, regions, x = 0, reach = 0.12) => {
    const out = { front: -9, back: 9, half: 0 };
    for (let i = 0; i < p.count; i++) {
      if (Math.abs(p.getY(i) - y) > 0.09 || !regions.includes(coat.getY(i))) continue;
      out.half = Math.max(out.half, Math.abs(p.getX(i)));
      if (Math.abs(p.getX(i) - x) > reach) continue;
      out.front = Math.max(out.front, p.getZ(i));
      out.back = Math.min(out.back, p.getZ(i));
    }
    return out.front > -9 ? out : { front: 0.5, back: -0.5, half: out.half || 0.6 };
  };

  const crownY = meta.crown;
  const top = slice(crownY - 0.42, [0]);
  const wide = clamp(top.half / 0.86, 0.85, 1.25);
  const middle = (top.front + top.back) / 2;
  const hats = wardrobe.head ?? {};
  // [x, height above the crown, z, size]
  for (const [id, [x, y, z, size]] of Object.entries({
    partyhat: [0.1, -0.1, 0, 1], crown: [0, -0.1, 0, 1.05], tophat: [0, -0.06, 0, 1], wizard: [0, -0.12, 0, 1],
    cap: [0, -0.4, 0, 1], flower: [0.5, -0.2, 0.32, 1.05] })) {
    place(hats[id], [x * wide, crownY + y * wide, middle + z], [size * wide, size * wide, size * wide]);
  }
  const eyeAt = meta.eye.at;
  for (const item of Object.values(wardrobe.eyes ?? {})) {
    const size = eyeAt[0] / 0.4;
    place(item, [0, eyeAt[1], eyeAt[2] + 0.2], [size, Math.max(size, (meta.eye.r * meta.eye.sy) / 0.25), 1]);
  }

  const { bow, scarf, beads, cape, medal } = wardrobe.neck ?? {};
  const neckY = meta.neck[0] - 0.12;
  const neck = slice(neckY, body);
  const neckMiddle = (neck.front + neck.back) / 2;
  const neckHalf = Math.min(neck.half, meta.neck[1] * 1.08);
  const neckDeep = (neck.front - neck.back) / 2;
  place(bow, [0, neckY - 0.06, slice(neckY - 0.06, body).front + 0.07]);
  place(scarf, [0, neckY, neckMiddle], [(neckHalf + 0.06) / 0.58, 1, (neckDeep + 0.06) / 0.58]);
  place(beads, [0, neckY - 0.1, neckMiddle + 0.03], [(neckHalf + 0.1) / 0.68, 1, (neckDeep + 0.14) / 0.68]);
  if (cape) {
    const [drape, collar, clasp] = cape.children;
    let back = 9;
    for (const y of [0.7, 1, 1.3, 1.6]) back = Math.min(back, slice(y, body, 0, 0.5).back);
    const tall = (neckY - 0.25) / 2;
    place(drape, [0, 0.25 + tall, back - 0.05], [0.98, tall, 0.1]);
    place(collar, [0, neckY, neckMiddle], [(neckHalf + 0.05) / 0.56, (neckDeep + 0.05) / 0.56, 1]);
    place(clasp, [0, neckY, neck.front + 0.1]);
  }
  if (medal) {
    const [left, right, ...disc] = medal.children;
    const strap = slice(neckY - 0.25, body).front + 0.05;
    place(left, [-0.17, neckY - 0.25, strap]);
    place(right, [0.17, neckY - 0.25, strap]);
    const chest = slice(neckY - 0.56, body).front + 0.07;
    disc.forEach((item, i) => place(item, [0, neckY - 0.56, chest + i * 0.03]));
  }

  // Paws hold things and wear the gloves.
  const { paw } = meta.joints;
  (model.P?.gloves ?? []).forEach((glove, i) => {
    place(glove, [(i === 0 ? -1 : 1) * paw[0], paw[1], paw[2]], [0.36, 0.41, 0.4], i === 0 ? armL : armR);
  });
  const reach = 0.36;
  const down = new THREE.Vector3(paw[0] - meta.joints.arm[0], paw[1] - meta.joints.arm[1], 0).normalize();
  for (const item of [model.meal, model.glass]) {
    place(item, [paw[0] + down.x * reach, paw[1] + down.y * reach, paw[2] - 0.12], null, armR);
  }

  // The face: pie cream, milk moustache, bath mud and suds.
  const lipY = meta.up[0][1];
  place(model.cream, [0, eyeAt[1] - 0.18, slice(eyeAt[1] - 0.18, [0, 6]).front - 0.04], null, head);
  place(model.moustache, [0, lipY + 0.06, slice(lipY + 0.06, [0]).front + 0.02], null, head);
  for (const [zone, parts] of Object.entries(bath)) {
    const spots = zone === 'head'
      ? [[-0.5, crownY - 0.35], [0.62, lipY + 0.08], [0.14, crownY - 0.2]]
      : [[-0.32, neckY - 0.35], [0.34, neckY - 0.6], [0, neckY - 0.2]];
    spots.forEach(([x, y], i) => {
      const z = slice(y, zone === 'head' ? [0] : body, x).front;
      place(parts.dirt[i], [x, y, z + 0.01]);
      place(parts.foam[i], [x, y, z + 0.08]);
      place(parts.drops[i], [x * 0.8 + 0.1, y - 0.22, z + 0.06]);
    });
  }
  return () => {
    for (const [item, position, scale, rest, restScale] of saved.reverse()) {
      item.position.copy(position);
      item.scale.copy(scale);
      if (rest) item.userData.rest = rest;
      if (restScale) item.userData.restScale = restScale;
    }
  };
}

// ----- Dressing the model -----

// Three's own SkinnedMesh raycast bends every corner of every triangle
// again; bending each vertex once keeps finger painting smooth.
const bent = { points: new Float32Array(0) };
function castAtSkin(ray, geometry, skin) {
  const { position, skinIndex, skinWeight } = geometry.attributes;
  const bones = skin.skeleton.bones.map((bone, i) => (bone.updateWorldMatrix(true, false),
  new THREE.Matrix4().multiplyMatrices(bone.matrixWorld, skin.skeleton.boneInverses[i]).multiply(skin.bindMatrix).elements));
  if (bent.points.length < position.count * 3) bent.points = new Float32Array(position.count * 3);
  const out = bent.points;
  for (let i = 0; i < position.count; i++) {
    const x = position.array[i * 3]; const y = position.array[i * 3 + 1]; const z = position.array[i * 3 + 2];
    let px = 0; let py = 0; let pz = 0;
    for (let k = 0; k < 4; k++) {
      const w = skinWeight.array[i * 4 + k] / 255;
      if (!w) continue;
      const m = bones[skinIndex.array[i * 4 + k]];
      px += w * (m[0] * x + m[4] * y + m[8] * z + m[12]);
      py += w * (m[1] * x + m[5] * y + m[9] * z + m[13]);
      pz += w * (m[2] * x + m[6] * y + m[10] * z + m[14]);
    }
    out[i * 3] = px; out[i * 3 + 1] = py; out[i * 3 + 2] = pz;
  }
  const index = geometry.index.array;
  const [a, b, c, at] = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()];
  let found = null;
  for (let f = 0; f < index.length; f += 3) {
    a.fromArray(out, index[f] * 3); b.fromArray(out, index[f + 1] * 3); c.fromArray(out, index[f + 2] * 3);
    if (!ray.intersectTriangle(a, b, c, true, at)) continue;
    const distance = ray.origin.distanceTo(at);
    if (!found || distance < found.distance) found = { distance, vertex: index[f] };
  }
  return found;
}

const warned = new Set();
function warnOnce(id, error) {
  const key = `${id}:${error?.message ?? error}`;
  if (warned.has(key)) return;
  warned.add(key);
  console.warn(`Talking Pets: the 3D body for ${id} failed, keeping the simple model.`, error);
}

export function applySculpt(pet, model, options = {}) {
  const asset = cache.get(pet?.id);
  if (!asset || !model?.root) return false;
  const { meta } = asset;
  const { root, head, torso, armL, armR, tail, ears, paintable } = model;
  const jointList = [torso, head, armL, armR, tail, ears[0], ears[1]];
  const before = jointList.map((joint) => ({ joint, position: joint.position.clone(), rotation: joint.rotation.clone() }));
  const paints = Object.entries(paintable).map(([region, entry]) => [region, entry, entry.color?.getHexString(), entry.userData?.original]);
  const masks = [];
  const skins = [];
  const face = new THREE.Group();
  const owned = []; // canvas textures made for this view
  let disposed = false;
  let unfit = null;

  const restore = () => {
    if (disposed) return;
    disposed = true;
    for (const skin of skins) { root.remove(skin); skin.material.dispose(); }
    head.remove(face);
    face.traverse((item) => { item.geometry?.dispose(); item.material?.dispose(); });
    for (const texture of owned) texture?.dispose();
    unfit?.();
    for (const [mesh, mask] of masks) mesh.layers.mask = mask;
    for (const region of Object.keys(paintable)) delete paintable[region];
    for (const [region, entry, colour, original] of paints) {
      paintable[region] = entry;
      if (colour) entry.color.set(`#${colour}`);
      if (entry.userData) entry.userData.original = original;
    }
    for (const { joint, position, rotation } of before) { joint.position.copy(position); joint.rotation.copy(rotation); }
  };

  const uniforms = {
    chinOpen: { value: 0 },
    chinAt: { value: new THREE.Vector3(0, meta.up[0][1] - 0.1, 0.2) },
    paint: { value: Array.from({ length: 7 }, () => new THREE.Vector4()) },
  };
  let shells;
  let eyes;
  let mouth;
  const armRest = Math.atan2(meta.joints.paw[0] - meta.joints.arm[0], meta.joints.arm[1] - meta.joints.paw[1]);
  try {
    // Hide the simple shapes but keep them to feel for taps.
    const keep = new Set([...(model.hideable ?? []), ...Object.values(model.wardrobe ?? {}).flatMap((items) => Object.values(items))]);
    const hide = (item) => {
      if (keep.has(item)) return;
      if (item.isMesh) { masks.push([item, item.layers.mask]); item.layers.set(PROXY); }
      item.children.forEach(hide);
    };
    root.children.forEach(hide);

    // The coat is a picture, so an unpainted region has no colour to
    // show: `original` marks it, and only a different colour tints it.
    for (const region of Object.keys(paintable)) delete paintable[region];
    for (const region of PAINT_REGIONS) {
      const own = region === 'head:dark' ? pet.colors.dark : region.endsWith('limb') ? pet.colors.limb : pet.colors.fur;
      const colour = own ?? pet.colors.fur;
      paintable[region] = Object.assign(new THREE.MeshStandardMaterial({ color: colour }), { userData: { original: colour, unpainted: new THREE.Color(colour) } });
    }

    // Stand the joints where the sheet body bends, then bind.
    const { arm, tail: tailAt, ear } = meta.joints;
    armL.position.set(-arm[0], arm[1], arm[2]);
    armR.position.set(arm[0], arm[1], arm[2]);
    armL.rotation.set(0, 0, -armRest);
    armR.rotation.set(0, 0, armRest);
    tail.position.set(...tailAt);
    tail.rotation.set(0, 0, 0);
    root.updateMatrixWorld(true);
    ears.forEach((joint, i) => {
      const side = i === 0 ? -1 : 1;
      joint.position.copy(joint.parent.worldToLocal(root.localToWorld(new THREE.Vector3(side * ear[0], ear[1], ear[2]))));
    });
    root.updateMatrixWorld(true);
    const skeleton = new THREE.Skeleton(jointList);
    for (let i = 0; i <= SCULPT_BUDGET.maxFurShells; i++) {
      const skin = new THREE.SkinnedMesh(asset.geometry, furMaterial(asset, i / SCULPT_BUDGET.maxFurShells, uniforms));
      skins.push(skin);
      skin.frustumCulled = false;
      skin.castShadow = i === 0;
      skin.receiveShadow = false; // shadows under fur layers show as speckle
      skin.raycast = () => {}; // taps go through feel(), paint through regionAt()
      root.add(skin);
      skin.updateMatrixWorld(true);
      skin.bind(skeleton);
    }
    shells = clamp(options.shells ?? shellPlan({ ...deviceHints(), ...options }).shells, 0, SCULPT_BUDGET.maxFurShells);
    showShells();

    // The face is measured in standing space; undo the head joint's own.
    face.matrixAutoUpdate = false;
    face.matrix.copy(head.matrixWorld).invert().multiply(root.matrixWorld);
    head.add(face);
    const iris = irisTexture(meta.eye.colors);
    owned.push(iris);
    eyes = [-1, 1].map((side) => buildEye(face, side, asset, iris));
    mouth = buildMouth(face, asset);
    owned.push(mouth.map);
    if (meta.whiskers) buildWhiskers(face, asset, mouth.depthAt);
    face.traverse((item) => { item.castShadow = false; if (item.isMesh) item.raycast = () => {}; });
    mouth.set(meta.rest);
    unfit = fitThings(asset, model);
  } catch (error) {
    restore();
    warnOnce(pet.id, error);
    return false;
  }

  function showShells() {
    const shown = new Set([0]);
    for (let i = 1; i <= shells; i++) shown.add(Math.round((i * SCULPT_BUDGET.maxFurShells) / shells));
    skins.forEach((skin, i) => { skin.visible = shown.has(i); });
  }
  let smile = 1; // 1 awake with the sheet's happy mouth, 0 asleep and shut

  return {
    stats: { triangles: meta.index / 3, vertices: meta.verts },
    get shells() { return shells; },
    // Called at the end of every pose with the springs' current values.
    update(S) {
      armL.rotation.z = -armAngle(-armL.rotation.z, armL.rotation.x);
      armR.rotation.z = armAngle(armR.rotation.z, armR.rotation.x);
      const lift = clamp(S.eyes.x, 0, 1.15);
      const lids = lidPose(lift);
      smile += ((lift > 0.12 ? 1 : 0) - smile) * 0.08;
      const rest = meta.rest * smile;
      const open = rest + clamp01(S.mouth.x) * (1.12 - rest);
      mouth.set(open);
      uniforms.chinOpen.value = Math.max(0, open - meta.rest);
      const wide = 1 + (S.eyeSize.x - 1) * 0.3;
      for (const { eye, ball, glints, shut, upper, lower, side, toe } of eyes) {
        eye.scale.set(1.04 * wide, meta.eye.sy * 1.04 * wide, 0.5 + 0.3 * lids.t);
        const closed = 1 - clamp01(lids.t / 0.12);
        shut.show(closed);
        eye.visible = closed < 1;
        ball.visible = lids.t > 0.01;
        glints.visible = lids.t > 0.75;
        ball.rotation.set(-S.pupilY.x * 4, side * (toe - 0.3 * 0.5) + S.pupilX.x * 5, 0);
        upper.rotation.x = lids.upper;
        lower.rotation.x = lids.lower;
      }
      PAINT_REGIONS.forEach((region, i) => {
        const entry = paintable[region];
        const painted = !entry.color.equals(entry.userData.unpainted);
        uniforms.paint.value[i].set(entry.color.r, entry.color.g, entry.color.b, painted ? 1 : 0);
      });
    },
    // What a ray touches on the body as it stands now: { region, distance }
    // or null. The nose answers with region null.
    touch(raycaster) {
      const found = castAtSkin(raycaster.ray, asset.geometry, skins[0]);
      return found && { region: PAINT_REGIONS[asset.geometry.attributes.coat.getY(found.vertex)] ?? null, distance: found.distance };
    },
    regionAt(raycaster) { return this.touch(raycaster)?.region ?? null; },
    thin() {
      const next = SHELL_STEPS.find((step) => step < shells);
      if (next === undefined) return false;
      shells = next;
      showShells();
      return true;
    },
    setShells(count) {
      shells = clamp(Math.round(count), 0, SCULPT_BUDGET.maxFurShells);
      showShells();
    },
    feel(raycaster) { raycaster.layers.enable(PROXY); },
    dispose: restore,
  };
}
