// Sculpted pets: one seamless, furry skin from models/*.glb, moved by the same
// joints that pet3d.js animates. A pet without a sculpt keeps its built-in model.
// The models are made by tools/build_biscuit.py.

import * as THREE from '../vendor/three.module.js';

const SCULPTS = { dog: 'models/biscuit.glb' };
const SHELLS = 14; // layers of fur; more is thicker and slower
const PROXY = 1; // drawing layer for the simple shapes, kept only to feel for taps
const EYE = { x: 0.37, y: 0.95, z: 0.6, r: 0.27 };
const FIXED = { mouth: '#7d2233', lip: '#3a2220', nose: '#2b1f20', tongue: '#ff8296' };
const loaded = {};

const ARRAYS = { 5120: Int8Array, 5121: Uint8Array, 5123: Uint16Array, 5125: Uint32Array, 5126: Float32Array };
const SIZES = { SCALAR: 1, VEC3: 3, VEC4: 4, MAT4: 16 };

// Read the one mesh out of a .glb file.
export function readGlb(buffer) {
  const view = new DataView(buffer);
  if (view.getUint32(0, true) !== 0x46546c67) throw new Error('Not a .glb file');
  const textLength = view.getUint32(12, true);
  const doc = JSON.parse(new TextDecoder().decode(new Uint8Array(buffer, 20, textLength)));
  const start = 28 + textLength;
  const read = (id) => {
    const accessor = doc.accessors[id];
    const { byteOffset, byteStride } = doc.bufferViews[accessor.bufferView];
    const Kind = ARRAYS[accessor.componentType];
    const size = SIZES[accessor.type];
    const step = byteStride ? byteStride / Kind.BYTES_PER_ELEMENT : size;
    const from = new Kind(buffer, start + byteOffset, accessor.count * step);
    if (step === size) return { array: from, size, normalized: Boolean(accessor.normalized) };
    const array = new Kind(accessor.count * size);
    for (let i = 0; i < accessor.count; i++) for (let n = 0; n < size; n++) array[i * size + n] = from[i * step + n];
    return { array, size, normalized: Boolean(accessor.normalized) };
  };
  const { attributes, indices } = doc.meshes[0].primitives[0];
  return {
    attributes: Object.fromEntries(Object.entries(attributes).map(([name, id]) => [name, read(id)])),
    index: read(indices).array,
    joints: doc.skins[0].joints.map((id) => ({ name: doc.nodes[id].name, at: doc.nodes[id].translation })),
    ...doc.extras,
  };
}

// Fetch every sculpt. Never throws: a pet whose file is missing keeps its simple model.
export async function loadSculpts() {
  await Promise.all(Object.entries(SCULPTS).map(async ([id, url]) => {
    try {
      const response = await fetch(url);
      if (!response.ok) return;
      const { attributes, index, ...rest } = readGlb(await response.arrayBuffer());
      const geometry = new THREE.BufferGeometry();
      const names = { POSITION: 'position', NORMAL: 'normal', JOINTS_0: 'skinIndex', WEIGHTS_0: 'skinWeight', _COLOURS: 'colours', _HAIR: 'hair' };
      for (const [name, { array, size, normalized }] of Object.entries(attributes)) {
        geometry.setAttribute(names[name], new THREE.BufferAttribute(array, size, normalized));
      }
      geometry.setIndex(new THREE.BufferAttribute(index, 1));
      loaded[id] = { geometry, ...rest };
    } catch {
      // Offline without a saved copy, or a damaged file.
    }
  }));
}

// One material for the skin, and one for each layer of fur above it.
function furMaterial(palette, layer) {
  const height = { value: layer };
  const material = new THREE.MeshPhysicalMaterial({
    roughness: 0.85, envMapIntensity: 0.6,
    sheen: layer ? 0 : 0.35, sheenRoughness: 0.6, sheenColor: new THREE.Color('#ffe9d0'),
  });
  material.customProgramCacheKey = () => (layer ? 'fur' : 'skin');
  material.defines = { ...material.defines, REGIONS: palette.length };
  if (layer) material.defines.FUR = 1;
  material.onBeforeCompile = (shader) => {
    shader.uniforms.palette = { value: palette };
    shader.uniforms.height = height;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>
        attribute vec4 colours;
        attribute vec4 hair;
        uniform vec3 palette[REGIONS];
        uniform float height;
        varying vec3 vTint;
        varying vec3 vSpot;
        varying vec2 vCoat; // hair length, wetness`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        vSpot = position;
        vCoat = vec2(max(0.0, hair.w), step(10.5, colours.x + (colours.y - colours.x) * step(127.5, colours.z)));
        vTint = mix(palette[int(colours.x + 0.5)], palette[int(colours.y + 0.5)], colours.z / 255.0);
        float shade = colours.w / 255.0;
        vTint *= mix(vec3(0.62, 0.46, 0.42), vec3(1.0), shade); // creases go warm, not grey
        #ifdef FUR
          transformed += (normalize(objectNormal) * height + hair.xyz * height * (0.35 + 0.75 * height)) * max(0.0, hair.w) * 0.2;
        #endif`);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>
        uniform float height;
        varying vec3 vTint;
        varying vec3 vSpot;
        varying vec2 vCoat;
        vec3 scatter(vec3 p) {
          p = fract(p * vec3(0.1031, 0.1030, 0.0973));
          p += dot(p, p.yxz + 33.33);
          return fract((p.xxy + p.yxx) * p.zyx);
        }`)
      .replace('#include <color_fragment>', `#include <color_fragment>
        diffuseColor.rgb *= vTint;
        // Broad, soft variation so no patch of coat is one flat colour.
        diffuseColor.rgb *= 0.97 + 0.05 * sin(vSpot.x * 7.0 + sin(vSpot.y * 9.0)) * sin(vSpot.y * 6.0 + vSpot.z * 8.0);
        #ifdef FUR
          if (vCoat.x < 0.03) discard;
          vec3 cell = vSpot * 44.0;
          vec3 id = floor(cell);
          vec3 random = scatter(id + 71.0);
          float strand = length(fract(cell) - 0.5 - (random - 0.5) * 0.35);
          float tip = 0.45 + 0.55 * random.z;
          if (height > tip || strand > 0.72 * (1.0 - height / tip * 0.8)) discard;
          diffuseColor.rgb *= mix(0.8, 1.12, height) * (0.93 + 0.14 * random.x);
        #else
          diffuseColor.rgb *= mix(1.0, 0.8, smoothstep(0.03, 0.3, vCoat.x));
        #endif`)
      .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
        roughnessFactor = mix(roughnessFactor, 0.22, vCoat.y);`);
  };
  return material;
}

// The coloured part of an eye, drawn flat and laid over the front of the ball.
function irisTexture(color) {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  const g = canvas.getContext('2d');
  const iris = new THREE.Color(color);
  const css = (tint, amount) => `#${iris.clone().lerp(new THREE.Color(tint), amount).getHexString()}`;
  const disc = (x, y, radius, fill) => {
    g.fillStyle = fill;
    g.beginPath();
    g.arc(x, y, radius, 0, Math.PI * 2);
    g.fill();
  };
  disc(128, 128, 128, css('#000000', 0.72));
  const glow = g.createRadialGradient(128, 176, 8, 128, 128, 118);
  glow.addColorStop(0, css('#ffb765', 0.62));
  glow.addColorStop(0.6, css('#c9803d', 0.3));
  glow.addColorStop(1, css('#000000', 0.45));
  disc(128, 128, 116, glow);
  disc(128, 124, 74, '#120a08');
  const map = new THREE.CanvasTexture(canvas);
  map.colorSpace = THREE.SRGBColorSpace;
  return map;
}

function buildEye(head, side, iris, lidColor) {
  const { r } = EYE;
  const eye = new THREE.Group();
  eye.position.set(side * EYE.x, EYE.y, EYE.z);
  const part = (parent, geometry, material) => {
    const mesh = new THREE.Mesh(geometry, material);
    parent.add(mesh);
    return mesh;
  };
  const ball = new THREE.Group();
  part(ball, new THREE.SphereGeometry(r, 32, 24), new THREE.MeshPhysicalMaterial({ color: '#fffaf4', roughness: 0.12, clearcoat: 1, clearcoatRoughness: 0.05 }));
  const cap = new THREE.SphereGeometry(r * 1.012, 40, 14, 0, Math.PI * 2, 0, 0.88);
  cap.rotateX(Math.PI / 2); // faces forwards
  const { position, uv } = cap.attributes;
  const reach = r * 1.012 * Math.sin(0.88) * 2;
  for (let i = 0; i < position.count; i++) uv.setXY(i, 0.5 + position.getX(i) / reach, 0.5 + position.getY(i) / reach);
  part(ball, cap, new THREE.MeshPhysicalMaterial({ map: irisTexture(iris), roughness: 0.08, clearcoat: 1, clearcoatRoughness: 0.04 }));
  // Glints stay put while the eye moves, as real reflections do.
  const glint = new THREE.MeshBasicMaterial({ color: '#ffffff' });
  const glints = new THREE.Group();
  eye.add(glints);
  for (const [x, y, size] of [[-0.085, 0.105, 0.052], [0.075, -0.07, 0.024]]) {
    const dot = part(glints, new THREE.SphereGeometry(size, 16, 12), glint);
    dot.position.set(x, y, Math.sqrt(r * r - x * x - y * y) + 0.002);
    dot.lookAt(new THREE.Vector3(x, y, 9));
    dot.scale.z = 0.25;
  }
  // Lids: half-shells that turn over the ball, with a dark lash line on the rim.
  const skin = new THREE.MeshStandardMaterial({ roughness: 1, envMapIntensity: 0.45 });
  skin.color = lidColor; // shared, so paint reaches the lids too
  const line = new THREE.MeshStandardMaterial({ color: '#33201b', roughness: 0.5 });
  const lids = [1, -1].map((up) => {
    const lid = new THREE.Group();
    const shell = new THREE.SphereGeometry(r * 1.07, 32, 12, 0, Math.PI * 2, 0, Math.PI / 2);
    if (up < 0) shell.rotateX(Math.PI);
    part(lid, shell, skin);
    const rim = part(lid, new THREE.TorusGeometry(r * 1.07, up > 0 ? 0.02 : 0.011, 8, 40), line);
    rim.rotation.x = Math.PI / 2;
    lid.rotation.z = -side * 0.12; // outer corners a touch lower: a puppy's look
    eye.add(lid);
    return lid;
  });
  eye.add(ball);
  eye.rotation.y = side * 0.12;
  head.add(eye);
  return { eye, ball, glints, upper: lids[0], lower: lids[1] };
}

// Dress a pet3d model in its sculpt. Returns false if this pet has none.
export function applySculpt(pet, model) {
  const sculpt = loaded[pet.id];
  if (!sculpt) return false;
  const { root, head, torso, armL, armR, tail, ears, paintable } = model;

  // The simple shapes stay, unseen, so taps land on the same places as before.
  const keep = new Set([...model.hideable, ...Object.values(model.wardrobe).flatMap((items) => Object.values(items))]);
  const hide = (item) => {
    if (keep.has(item)) return;
    if (item.isMesh) item.layers.set(PROXY);
    item.children.forEach(hide);
  };
  root.children.forEach(hide);

  // Pose the joints the way the skin was sculpted, and tie it to them.
  const jaw = new THREE.Group();
  head.add(jaw);
  const joints = { root, torso, head, jaw, armL, armR, tail, earL: ears[0], earR: ears[1] };
  const place = Object.fromEntries(sculpt.joints.map(({ name, at }) => [name, at]));
  for (const arm of ['armL', 'armR']) joints[arm].position.fromArray(place[arm]);
  for (const name of ['jaw', 'earL', 'earR']) {
    joints[name].position.fromArray(place[name]).sub(head.position).divideScalar(head.scale.x);
  }
  for (const ear of ears) { ear.rotation.set(0, 0, 0); ear.userData.rest = 0; }
  armL.rotation.set(0, 0, -sculpt.armOut);
  armR.rotation.set(0, 0, sculpt.armOut);
  jaw.rotation.x = sculpt.jawOpen;
  root.updateMatrixWorld(true);
  const skeleton = new THREE.Skeleton(sculpt.joints.map(({ name }) => joints[name]));

  // Paint works on the same named regions as the simple model.
  if (paintable['feet:limb']) {
    paintable['feet:limb'].color.set(pet.colors.belly);
    paintable['feet:limb'].userData.original = pet.colors.belly;
  }
  const palette = sculpt.regions.map((name) => paintable[name]?.color ?? new THREE.Color(FIXED[name] ?? pet.colors.fur));

  const skins = [];
  for (let i = 0; i <= SHELLS; i++) {
    const mesh = new THREE.SkinnedMesh(sculpt.geometry, furMaterial(palette, i / SHELLS));
    mesh.frustumCulled = false;
    mesh.castShadow = i === 0;
    mesh.receiveShadow = true;
    mesh.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 2, 0), 6);
    mesh.raycast = () => {};
    root.add(mesh);
    mesh.updateMatrixWorld(true);
    mesh.bind(skeleton);
    skins.push(mesh);
  }

  const eyes = [-1, 1].map((side) => buildEye(head, side, pet.colors.iris, paintable[side > 0 ? 'head:dark' : 'head:fur'].color));

  return {
    // Called at the end of every pose, with the springs' current values.
    update(S) {
      const open = Math.min(1, Math.max(0, S.mouth.x));
      jaw.rotation.x = open * sculpt.jawOpen * 1.05;
      const lift = Math.min(1.15, Math.max(0, S.eyes.x));
      const wide = S.eyeSize.x - 1;
      for (const { eye, ball, glints, upper, lower } of eyes) {
        eye.scale.setScalar(1 + wide * 0.35);
        ball.rotation.set(-S.pupilY.x * 5, S.pupilX.x * 6, 0);
        upper.rotation.x = 0.35 - lift * 1.32 - wide * 0.5;
        glints.visible = lift > 0.45;
        lower.rotation.x = 0.35 + lift * 0.45;
      }
    },
    // Which paintable region a ray lands on.
    regionAt(raycaster) {
      const hits = [];
      THREE.SkinnedMesh.prototype.raycast.call(skins[0], raycaster, hits);
      hits.sort((a, b) => a.distance - b.distance);
      if (!hits.length) return null;
      const { colours } = sculpt.geometry.attributes;
      const i = hits[0].face.a;
      const region = sculpt.regions[colours.getZ(i) > 127 ? colours.getY(i) : colours.getX(i)];
      return paintable[region] ? region : null;
    },
    // Thin the coat on a device that is struggling. Returns false when it can go no thinner.
    thin() {
      const shown = skins.filter((skin) => skin.visible);
      if (shown.length <= SHELLS / 2) return false;
      skins.forEach((skin, i) => { skin.visible = i % 2 === 0; });
      return true;
    },
    feel(raycaster) { raycaster.layers.enable(PROXY); },
  };
}
