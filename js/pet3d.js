// The 3D pet: builds a plush-toy model for each pet and animates it.

import * as THREE from '../vendor/three.module.js';
import { RoomEnvironment } from '../vendor/RoomEnvironment.js';
import { ACTIONS, CUES, clampUnit, envelope, easeOutBack, easeInOut, hopPose, smoothLevel, blinkAmount, lookTarget, seededUnit, groove, mouthShape } from './actions.js';
import { applySculpt } from './sculpt.js';
import { FOODS, YUCKS, POP, PENALTY, HIDE } from './games.js';

const CLOSED = 0.08; // eye height when shut
const TWO_PI = Math.PI * 2;
const clamp01 = (v) => Math.min(1, Math.max(0, v));
const arc = (p) => (p <= 0 || p >= 1 ? 0 : 4 * p * (1 - p)); // 0 → 1 → 0, for jumps

// How each moving part chases the pose it is asked for: [speed, bounce].
// Speed is how quickly it gets there. Bounce below 1 lets it overshoot a little
// and settle, which is what makes the pet feel soft instead of mechanical.
const FOLLOW = [40, 1]; // keeps up closely with no bounce, for things driven by exact paths
const SPRINGS = {
  headRx: [22, 0.5],
  headRy: [22, 0.5],
  headRz: [22, 0.5],
  armL: [20, 0.5],
  armR: [20, 0.5],
  armLx: [26, 0.6],
  armRx: [26, 0.6],
  squash: [24, 0.35],
  rz: [16, 0.5],
  eyeSize: [24, 0.5],
  cheek: [22, 0.45],
  eyes: [50, 1],
  mouth: [45, 0.85],
  pupilX: [30, 0.8],
  pupilY: [30, 0.8],
  headY: [18, 0.45], // gentle bobbing, trails the body a little
  wag: [8, 1],
  ears: [13, 0.25], // floppy
};
const limit = (value, most) => Math.max(-most, Math.min(most, value));

// Move every spring a step closer to its target. Small sub-steps keep it stable.
function chase(springs, targets, dt) {
  const steps = Math.max(1, Math.ceil(dt / 0.008));
  const h = dt / steps;
  for (const key in targets) {
    const [speed, bounce] = SPRINGS[key] ?? FOLLOW;
    const spring = springs[key];
    for (let i = 0; i < steps; i++) {
      spring.v += (speed * speed * (targets[key] - spring.x) - 2 * bounce * speed * spring.v) * h;
      spring.x += spring.v * h;
    }
  }
}

// Show a prop/sprite at a spot. Module-level so the frame loop allocates
// no closures; pose() reuses one target object the same way.
function showItem(item, x, y, z, scale, opacity = 1) {
  item.visible = true;
  item.position.set(x, y, z);
  item.scale.setScalar(scale);
  if (item.isSprite) item.material.opacity = opacity;
}

// Giggling: eyes squeezed shut, mouth open, whole body shaking with it.
function gigglePose(T, t) {
  T.eyes = CLOSED;
  T.mouth = 0.8;
  T.squash = Math.sin(t * 30) * 0.05;
  T.headRz += Math.sin(t * 15) * 0.05;
  T.cheek = 1.25;
}

// Does this device ask for gentler motion? Safe outside a browser.
export function prefersReducedMotion() {
  return typeof window !== 'undefined' && typeof window.matchMedia === 'function'
    ? window.matchMedia('(prefers-reduced-motion: reduce)').matches
    : false;
}

// The arm angle at which food and drink are held up to the face.
const HOLD_ANGLE = 2.0;
const ACTIONS_MILK_END = ACTIONS.milk.ms / 1000;

// The swing hangs from a point above the top of the screen.
const SWING_TOP = 6.3;
const SWING_LENGTH = 6;

// Where boxing pads appear around the pet: [x, y], all a little in front of it.
const PAD_SLOTS = [[-1.2, 3.6], [1.2, 3.6], [-1.3, 2.4], [1.3, 2.4], [-1.15, 1.1], [1.15, 1.1]];

// How far the camera pulls back for each game (0 = the normal view).
const GAME_ZOOM = { swing: 1, catch: 0.6, pop: 0.35, penalty: 0.55, hide: 0.6, bath: 0.3 };

// Where each part the pet points to in Simon says is: [x, y].
const PART_AT = { head: [0, 3.2], tummy: [0, 1.25], feet: [0, 0.35] };

const EMOJI_FONT = '"Segoe UI Emoji", "Apple Color Emoji", "Noto Color Emoji", sans-serif';

// A flat picture that always faces the camera, drawn from an emoji or a letter.
function textSprite(text, color) {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 128;
  const g = canvas.getContext('2d');
  g.font = color ? '900 100px system-ui, sans-serif' : `96px ${EMOJI_FONT}`;
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  if (color) g.fillStyle = color;
  g.fillText(text, 64, 70);
  const map = new THREE.CanvasTexture(canvas);
  map.colorSpace = THREE.SRGBColorSpace;
  const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map, transparent: true, depthWrite: false, toneMapped: false }));
  sprite.visible = false;
  return sprite;
}

// Procedural fur: thousands of tiny near-white strands on a canvas, used as
// a multiply map + bump map over each pet's own colour. One shared texture
// for every pet/material, so the cost is a single 256px upload. Strands are
// seeded, so the coat looks the same on every load.
let furTexture = null;
function getFurTexture() {
  if (furTexture) return furTexture;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 256;
  const g = canvas.getContext('2d');
  g.fillStyle = '#f4f1ec';
  g.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 5200; i++) {
    const x = seededUnit(7, i, 1) * 256;
    const y = seededUnit(7, i, 2) * 256;
    const len = 5 + seededUnit(7, i, 3) * 9;
    const lean = (seededUnit(7, i, 4) - 0.5) * 3;
    const shade = 205 + Math.floor(seededUnit(7, i, 5) * 50);
    g.strokeStyle = `rgba(${shade},${shade - 4},${shade - 10},${0.16 + seededUnit(7, i, 6) * 0.3})`;
    g.lineWidth = seededUnit(7, i, 7) < 0.12 ? 1.6 : 0.8;
    g.beginPath();
    g.moveTo(x, y);
    g.quadraticCurveTo(x + lean, y + len * 0.55, x + lean * 1.6, y + len);
    g.stroke();
  }
  furTexture = new THREE.CanvasTexture(canvas);
  furTexture.wrapS = furTexture.wrapT = THREE.RepeatWrapping;
  furTexture.repeat.set(3, 3);
  furTexture.anisotropy = 4;
  furTexture.colorSpace = THREE.SRGBColorSpace;
  return furTexture;
}

function buildPet(pet) {
  const c = pet.colors;
  // Fur-look plush: strand texture + bump + a sheen rim (MeshPhysicalMaterial
  // sheen is what sells soft toy fur under a key light). Shared materials,
  // so the extra shading cost is per-pixel, not per-mesh setup.
  const furMap = getFurTexture();
  const plush = (color, softness = 0.6) => new THREE.MeshPhysicalMaterial({
    color, map: furMap, bumpMap: furMap, bumpScale: 0.18,
    roughness: 0.82, sheen: softness, sheenRoughness: 0.55,
    sheenColor: new THREE.Color(color).lerp(new THREE.Color('#ffffff'), 0.55),
    envMapIntensity: 0.55,
  });
  const glossy = (color) => new THREE.MeshPhysicalMaterial({
    color, roughness: 0.08, clearcoat: 1, clearcoatRoughness: 0.12, envMapIntensity: 1.1,
  });
  const matte = (color) => new THREE.MeshStandardMaterial({ color, roughness: 0.68, envMapIntensity: 0.5 });
  const flat = (color, opacity = 1) => new THREE.MeshBasicMaterial({ color, transparent: opacity < 1, opacity });
  const M = {
    fur: plush(c.fur),
    dark: plush(c.dark),
    belly: plush(c.belly, 0.85), // tummy fur is the softest
    limb: plush(c.limb),
    inner: plush(c.inner, 0.35),
    nose: glossy(c.nose),
    eye: glossy('#ffffff'),
    iris: glossy(c.iris),
    pupil: glossy('#120c0a'),
    mouth: matte('#5a1a26'),
    tongue: new THREE.MeshPhysicalMaterial({ color: '#ff7d95', roughness: 0.32, clearcoat: 0.7, clearcoatRoughness: 0.3 }),
    mouthInner: new THREE.MeshStandardMaterial({ color: '#7a2436', roughness: 0.55 }),
    pad: new THREE.MeshPhysicalMaterial({ color: pet.id === 'panda' || pet.id === 'penguin' ? '#3a2c2c' : '#ff8fa5', roughness: 0.42, clearcoat: 0.5 }),
    irisLight: glossy(`#${new THREE.Color(c.iris).lerp(new THREE.Color('#ffffff'), 0.45).getHexString()}`),
    line: matte('#3b2b28'),
    white: matte('#ffffff'),
    feet: c.feet ? plush(c.feet) : null,
    red: matte('#e63946'),
    gold: new THREE.MeshStandardMaterial({ color: '#ffc531', roughness: 0.3, metalness: 0.35, emissive: '#6b4a00' }),
  };

  const sphere = new THREE.SphereGeometry(1, 40, 28); // smooth silhouettes; one shared geometry
  const add = (parent, mesh, pos = [0, 0, 0], rot = [0, 0, 0]) => {
    mesh.position.set(...pos);
    mesh.rotation.set(...rot);
    mesh.castShadow = !mesh.material.isMeshBasicMaterial;
    parent.add(mesh);
    return mesh;
  };
  const blob = (parent, material, radius, pos, scale = [1, 1, 1], rot) => {
    const mesh = new THREE.Mesh(sphere, material);
    mesh.scale.set(radius * scale[0], radius * scale[1], radius * scale[2]);
    return add(parent, mesh, pos, rot);
  };
  const cone = (parent, material, radius, height, pos, rot) =>
    add(parent, new THREE.Mesh(new THREE.ConeGeometry(radius, height, 36), material), pos, rot);
  const group = (parent, pos = [0, 0, 0], zone) => {
    const g = new THREE.Group();
    g.position.set(...pos);
    if (zone) g.userData.zone = zone;
    parent.add(g);
    return g;
  };
  const sides = (fn) => [-1, 1].map(fn);

  const root = new THREE.Group();

  // ----- Body -----
  const feet = group(root, [0, 0, 0], 'feet');
  sides((s) => {
    blob(feet, M.feet ?? M.limb, 0.34, [s * 0.42, 0.2, 0.3], [1, 0.6, 1.35]);
    blob(feet, M.feet ?? M.limb, 0.3, [s * 0.42, 0.3, 0.12], [0.92, 0.72, 1.05]); // ankle mound
    for (const toe of [-0.17, 0, 0.17]) {
      blob(feet, M.feet ?? M.limb, 0.115, [s * 0.42 + toe, 0.2, 0.74 - Math.abs(toe) * 0.4], [1, 0.92, 1.05]);
      if (pet.id !== 'penguin' && pet.id !== 'unicorn') {
        blob(feet, M.pad, 0.052, [s * 0.42 + toe, 0.17, 0.85 - Math.abs(toe) * 0.4], [1, 0.95, 0.45]); // toe bean
      }
    }
    if (pet.id !== 'penguin' && pet.id !== 'unicorn') {
      blob(feet, M.pad, 0.13, [s * 0.42, 0.16, 0.75], [1.15, 0.8, 0.4]); // main pad, peeking at the front
    }
  });

  const tail = group(root, [0, 0.75, -0.65], 'tail');
  const tube = (points, radius, material = M.fur) => {
    const curve = new THREE.CatmullRomCurve3(points.map((p) => new THREE.Vector3(...p)));
    add(tail, new THREE.Mesh(new THREE.TubeGeometry(curve, 32, radius, 12), material));
    blob(tail, material, radius, points.at(-1));
  };
  if (pet.id === 'cat') {
    tube([[0, 0, 0], [0.55, 0.05, -0.3], [1.0, 0.5, -0.35], [1.0, 1.1, -0.25], [0.75, 1.45, -0.15]], 0.14);
    for (const [x, y, z] of [[0.98, 0.62, -0.34], [1.0, 0.95, -0.29], [0.88, 1.28, -0.2]]) blob(tail, M.dark, 0.15, [x, y, z], [1, 0.55, 1]); // tail rings
    blob(tail, M.dark, 0.15, [0.75, 1.48, -0.15]); // dark tip
  }
  if (pet.id === 'dog') {
    tube([[0, 0, 0], [0.5, 0.3, -0.25], [0.85, 0.9, -0.2]], 0.13);
    blob(tail, M.belly, 0.15, [0.87, 0.95, -0.2]); // cream tip
  }
  if (pet.id === 'bunny') { blob(tail, M.belly, 0.32, [0.6, 0.05, 0.25]); blob(tail, M.belly, 0.22, [0.72, 0.22, 0.3]); blob(tail, M.belly, 0.18, [0.5, -0.12, 0.38]); } // cotton fluff
  if (pet.id === 'panda') { blob(tail, M.dark, 0.24, [0.64, 0, 0.3]); blob(tail, M.dark, 0.16, [0.74, 0.14, 0.34]); }
  if (pet.id === 'fox') {
    tube([[0, 0, 0], [0.6, 0.1, -0.3], [1.1, 0.6, -0.3], [1.15, 1.2, -0.2]], 0.24);
    blob(tail, M.belly, 0.3, [1.15, 1.34, -0.2], [1, 1.15, 1]); // big white brush tip
    blob(tail, M.belly, 0.2, [1.02, 1.08, -0.24]);
  }
  if (pet.id === 'monkey') {
    tube([[0, 0, 0], [0.6, 0, -0.3], [1.1, 0.4, -0.3], [1.25, 1.0, -0.2], [0.95, 1.4, -0.1], [0.7, 1.15, -0.1]], 0.095);
    blob(tail, M.dark, 0.11, [0.7, 1.15, -0.1]);
  }
  if (pet.id === 'penguin') blob(tail, M.dark, 0.2, [0.5, -0.2, 0.2]);
  if (pet.id === 'unicorn') {
    tube([[0, 0, 0], [0.6, 0.3, -0.3], [1.05, 0.2, -0.2], [1.25, -0.3, -0.1]], 0.17, M.dark);
    blob(tail, plush('#7cc6fe'), 0.19, [1.08, 0.08, -0.22]);
    blob(tail, plush('#ff8ad4'), 0.17, [1.26, -0.34, -0.1]);
  }

  const torso = group(root, [0, 0, 0], 'belly');
  const outline = [[0.02, 0.3], [0.5, 0.33], [0.8, 0.62], [0.88, 1.0], [0.8, 1.45], [0.62, 1.85], [0.45, 2.08], [0.02, 2.2]];
  const profile = new THREE.SplineCurve(outline.map(([r, y]) => new THREE.Vector2(r, y))).getPoints(52);
  for (const point of profile) point.x = Math.max(0.01, point.x);
  add(torso, new THREE.Mesh(new THREE.LatheGeometry(profile, 52), M.fur)).scale.z = 0.92; // narrow shoulders, round tummy
  blob(torso, M.belly, 0.62, [0, 1.02, 0.36], [1.08, 1.2, 0.74]); // tummy patch
  blob(torso, M.belly, 0.44, [0, 1.62, 0.4], [1.05, 0.95, 0.66]); // chest, layered over the tummy
  sides((s) => {
    blob(torso, M.fur, 0.4, [s * 0.62, 0.55, 0.18], [0.78, 1.05, 0.95]); // chunky thighs
    blob(torso, M.fur, 0.3, [s * 0.68, 1.62, 0.02], [0.7, 0.9, 0.8]); // shoulder mounds
  });
  // A soft neck ruff where head meets body (hides the join, reads as fur).
  const ruff = add(torso, new THREE.Mesh(new THREE.TorusGeometry(0.52, 0.2, 18, 40), pet.id === 'fox' || pet.id === 'cat' ? M.belly : M.fur), [0, 2.02, 0.02], [Math.PI / 2, 0, 0]);
  ruff.scale.set(1.05, 0.92, 0.75);
  if (pet.id === 'cat' || pet.id === 'fox') {
    for (const x of [-0.16, 0, 0.16]) cone(torso, M.belly, 0.09, 0.3, [x, 1.86, 0.52], [2.7, 0, x * 1.4]); // chest tuft points
  }
  const gloves = [];
  const [armL, armR] = sides((s) => {
    const pivot = group(torso, [s * 0.74, 1.72, 0.05]);
    const arm = add(pivot, new THREE.Mesh(new THREE.CapsuleGeometry(0.2, 0.52, 10, 24), M.limb), [0, -0.42, 0]);
    if (pet.id === 'penguin') arm.scale.z = 0.45; // flippers
    blob(pivot, M.limb, 0.24, [0, -0.1, 0], [1, 0.9, pet.id === 'penguin' ? 0.55 : 1]); // upper-arm roundness
    blob(pivot, M.limb, 0.23, [0, -0.74, 0], [1, 1.05, pet.id === 'penguin' ? 0.5 : 1]); // paw
    if (pet.id !== 'penguin') {
      blob(pivot, M.pad, 0.11, [0, -0.78, 0.2], [1.1, 0.95, 0.45]); // palm pad
      for (const fx of [-0.11, 0, 0.11]) blob(pivot, M.limb, 0.075, [fx, -0.92, 0.08], [1, 1, 1]); // finger bumps
    }
    gloves.push(blob(pivot, M.red, 0.3, [0, -0.76, 0])); // boxing gloves, hidden until needed
    return pivot;
  });

  // ----- Head -----
  const head = group(root, [0, 2.0, 0], 'head');
  head.scale.setScalar(1.15); // a big head reads as young and friendly
  const ears = []; // the ones loose enough to flop about
  const whiskers = [];
  blob(head, M.fur, 0.95, [0, 0.8, 0], [1.08, 0.95, 0.95]); // skull
  blob(head, M.fur, 0.78, [0, 1.08, -0.08], [1.02, 0.82, 0.9]); // forehead dome
  sides((s) => blob(head, M.fur, 0.42, [s * 0.6, 0.46, 0.34], [0.95, 0.85, 0.85])); // cheek puffs
  blob(head, M.fur, 0.5, [0, 0.18, 0.3], [1.05, 0.7, 0.8]); // jaw/chin mass

  if (pet.id === 'cat') {
    sides((s) => {
      const ear = group(head, [s * 0.5, 1.3, 0]); // pivot at the base, so it can twitch
      ears.push(ear);
      cone(ear, M.fur, 0.34, 0.66, [s * 0.08, 0.28, 0], [0, 0, -s * 0.35]);
      cone(ear, M.inner, 0.2, 0.44, [s * 0.07, 0.25, 0.13], [0, 0, -s * 0.35]);
    });
    for (const x of [-0.2, 0, 0.2]) blob(head, M.dark, 0.05, [x, 1.5 - Math.abs(x) * 0.2, 0.6], [0.9, 3.2, 1], [-0.85, 0, 0]);
    sides((s) => {
      cone(head, M.fur, 0.16, 0.42, [s * 0.98, 0.42, 0.18], [0, 0, -s * 1.9]); // cheek fur points
      blob(head, M.dark, 0.045, [s * 0.78, 0.62, 0.62], [2.6, 0.8, 0.8], [0, s * 0.5, s * 0.25]); // cheek stripes
      blob(head, M.belly, 0.09, [s * 0.52, 1.42, 0.16], [1, 1.3, 0.6]); // ear-base fluff
    });
  }
  if (pet.id === 'dog') {
    sides((s) => {
      const ear = group(head, [s * 0.88, 1.05, 0.05]);
      ear.rotation.z = s * 0.22;
      ears.push(ear);
      blob(ear, M.dark, 0.3, [s * 0.12, -0.33, 0], [0.5, 1.5, 0.9]);
      blob(ear, M.inner, 0.2, [s * 0.1, -0.36, 0.16], [0.42, 1.25, 0.5]); // inner ear
    });
    blob(head, M.dark, 0.48, [0.44, 1.02, 0.68], [1, 1.15, 0.45]); // eye patch, proud of forehead/eyes
    for (const x of [-0.14, 0.02, 0.18]) cone(head, M.dark, 0.09, 0.3, [x, 1.72, 0.12], [0.25, 0, x * 1.2]); // scruffy tuft
  }
  if (pet.id === 'bunny') {
    sides((s) => {
      const ear = group(head, [s * 0.34, 1.45, 0]);
      ear.rotation.z = -s * 0.13;
      ears.push(ear);
      add(ear, new THREE.Mesh(new THREE.CapsuleGeometry(0.2, 0.98, 10, 28), M.fur), [0, 0.62, 0]).scale.z = 0.55;
      add(ear, new THREE.Mesh(new THREE.CapsuleGeometry(0.11, 0.82, 10, 24), M.inner), [0, 0.62, 0.085]).scale.z = 0.4;
      blob(ear, M.belly, 0.12, [0, 0.08, 0.08], [1.1, 0.8, 0.6]); // ear-base fluff
    });
  }
  if (pet.id === 'bunny') {
    sides((s) => blob(head, M.belly, 0.34, [s * 0.58, 0.42, 0.48], [1, 0.85, 0.75])); // white cheeks
    blob(head, M.fur, 0.16, [0, 1.68, 0.18], [1.2, 0.8, 1]); // between-ears tuft
  }
  if (pet.id === 'panda') {
    sides((s) => {
      const ear = group(head, [s * 0.72, 1.42, 0]);
      ears.push(ear);
      blob(ear, M.dark, 0.32, [0, 0.08, 0], [1, 1, 0.6]);
      blob(ear, M.inner, 0.17, [0, 0.08, 0.15], [1, 1, 0.45]);
      blob(head, M.dark, 0.45, [s * 0.43, 0.94, 0.56], [1, 1.22, 0.5], [0, 0, -s * 0.35]);
    });
  }

  if (pet.id === 'fox') {
    sides((s) => {
      const ear = group(head, [s * 0.52, 1.32, 0]);
      ears.push(ear);
      cone(ear, M.fur, 0.36, 0.8, [s * 0.08, 0.3, 0], [0, 0, -s * 0.3]);
      cone(ear, M.dark, 0.2, 0.5, [s * 0.07, 0.3, 0.14], [0, 0, -s * 0.3]);
      blob(head, M.belly, 0.36, [s * 0.5, 0.48, 0.5], [1.15, 0.75, 0.7]); // white cheeks
      cone(head, M.belly, 0.18, 0.5, [s * 0.95, 0.38, 0.2], [0, 0, -s * 2.0]); // cheek fur points
      blob(head, M.belly, 0.09, [s * 0.54, 1.44, 0.16], [1, 1.3, 0.6]);
    });
    cone(head, M.fur, 0.13, 0.34, [0, 1.74, 0.1], [0.2, 0, 0.15]); // head tuft
  }
  if (pet.id === 'monkey') {
    sides((s) => {
      const ear = group(head, [s * 0.95, 0.85, 0]);
      ears.push(ear);
      blob(ear, M.fur, 0.32, [s * 0.07, 0, 0], [1, 1, 0.5]);
      blob(ear, M.inner, 0.2, [s * 0.09, 0, 0.1], [1, 1, 0.4]);
    });
    blob(head, M.belly, 0.66, [0, 0.78, 0.36], [1.08, 0.95, 0.85]); // pale face
    sides((s) => blob(head, M.belly, 0.3, [s * 0.52, 0.5, 0.52], [1, 0.85, 0.7])); // cheek pouches
    blob(head, M.fur, 0.2, [0, 1.64, 0.2], [1, 1.2, 1]); // tuft of hair
    cone(head, M.fur, 0.1, 0.32, [0.08, 1.78, 0.18], [0.15, 0, -0.35]);
  }
  if (pet.id === 'penguin') {
    blob(head, M.belly, 0.6, [0, 0.74, 0.44], [1.1, 0.95, 0.8]); // white face
    sides((s) => blob(head, M.belly, 0.3, [s * 0.5, 0.46, 0.52], [1, 0.85, 0.7]));
    cone(head, M.nose, 0.17, 0.42, [0, 0.62, 1.02], [Math.PI / 2, 0, 0]); // upper beak
    cone(head, matte('#e8890c'), 0.13, 0.3, [0, 0.5, 0.98], [Math.PI / 2 + 0.18, 0, 0]); // lower beak
    for (const x of [-0.16, 0, 0.16]) cone(head, M.fur, 0.08, 0.34, [x, 1.72, 0.05], [-0.25, 0, x * 1.6]); // crest feathers
  }
  if (pet.id === 'unicorn') {
    sides((s) => {
      const ear = group(head, [s * 0.48, 1.38, 0]);
      ears.push(ear);
      cone(ear, M.fur, 0.2, 0.5, [s * 0.07, 0.22, 0], [0, 0, -s * 0.3]);
      cone(ear, M.inner, 0.11, 0.32, [s * 0.06, 0.2, 0.09], [0, 0, -s * 0.3]);
    });
    cone(head, M.gold, 0.13, 0.8, [0, 1.95, 0.3], [0.3, 0, 0]); // horn
    const mane = ['#ff8ad4', '#b28dff', '#7cc6fe', '#ff8ad4', '#b28dff', '#7cc6fe', '#ff8ad4'];
    [[0.22, 1.58, 0.34], [0.05, 1.72, 0.02], [-0.08, 1.56, -0.42], [0.06, 1.24, -0.72], [-0.04, 0.86, -0.88], [0.05, 0.46, -0.9], [0, 1.5, 0.52]].forEach((spot, i) => {
      blob(head, plush(mane[i], 0.8), 0.28, spot, [1, 1.12, 1]); // flowing mane + forelock
    });
    for (let i = 0; i < 3; i++) { // spiral ridges on the horn
      const ridge = add(head, new THREE.Mesh(new THREE.TorusGeometry(0.105 - i * 0.024, 0.02, 10, 28), M.gold),
        [0, 1.82 + i * 0.2, 0.24 + i * 0.06], [Math.PI / 2 + 0.3, 0, 0]);
      ridge.castShadow = false;
    }
  }

  const hasBeak = pet.id === 'penguin';
  const big = { dog: 1.2, fox: 1.08, unicorn: 1.12 }[pet.id] ?? 1; // muzzle size
  let noseMesh = null;
  if (!hasBeak) {
    blob(head, M.belly, 0.37 * big, [0, 0.54, 0.7], [1.28, 0.88, 0.82]); // muzzle
    sides((s) => blob(head, M.belly, 0.2 * big, [s * 0.2 * big, 0.5, 0.78], [1, 0.85, 0.75])); // muzzle lobes
    blob(head, M.belly, 0.24 * big, [0, 0.3, 0.66], [1.1, 0.7, 0.7]); // chin
    noseMesh = blob(head, M.nose, 0.105 * big, [0, 0.7, 0.72 + 0.29 * big], [1.4, 0.92, 0.85]);
    noseMesh.userData.rest = noseMesh.scale.clone();
    blob(head, flat('#ffffff', 0.75), 0.032 * big, [-0.045 * big, 0.745, 0.72 + 0.37 * big], [1.3, 0.7, 0.4]); // nose shine
    if (pet.id === 'dog' || pet.id === 'fox' || pet.id === 'panda') {
      sides((s) => blob(head, M.pupil, 0.028 * big, [s * 0.055 * big, 0.685, 0.72 + 0.375 * big], [1, 0.8, 0.4])); // nostrils
    }
    blob(head, M.line, 0.016, [0, 0.58, 0.72 + 0.3 * big], [0.7, 2.4, 0.5]); // philtrum line
  }
  const cheeks = sides((s) => blob(head, flat('#ff8fa0', 0.34), 0.16, [s * 0.72, 0.5, 0.66], [1, 0.78, 0.32], [0, s * 0.65, 0]));

  if (pet.id === 'cat' || pet.id === 'bunny') {
    const whisker = new THREE.CylinderGeometry(0.007, 0.004, 0.68, 6);
    sides((s) => {
      for (const tilt of [-0.18, 0, 0.18]) {
        const w = add(head, new THREE.Mesh(whisker, flat('#ffffff', 0.85)), [s * 0.74, 0.56 + tilt * 0.5, 0.8], [0, s * 0.35, Math.PI / 2 + s * tilt]);
        w.castShadow = false;
        w.userData.restZ = w.rotation.z;
        w.userData.side = s;
        whiskers.push(w);
      }
    });
  }

  const eyeZ = pet.id === 'monkey' || pet.id === 'penguin' ? 0.84 : 0.74; // sit on top of the face patch
  const pupils = [];
  const eyes = sides((s) => {
    const eye = group(head, [s * 0.4, 0.98, eyeZ]);
    blob(eye, M.eye, 0.29, [0, 0, 0], [1, 1.16, 0.52]); // big glossy eye white
    const pupil = group(eye, [0, 0, 0.1]);
    blob(pupil, M.iris, 0.2, [0, 0, 0], [1, 1.08, 0.42]);
    blob(pupil, M.irisLight, 0.15, [0, -0.07, 0.028], [1, 0.82, 0.4]); // lighter lower iris
    blob(pupil, M.pupil, 0.115, [0, 0.01, 0.045], [1, 1.08, 0.42]);
    blob(pupil, flat('#ffffff'), 0.062, [0.07, 0.09, 0.09]); // key highlight
    blob(pupil, flat('#ffffff', 0.9), 0.03, [-0.06, -0.07, 0.09]); // bounce highlight
    const lid = add(eye, new THREE.Mesh(new THREE.TorusGeometry(0.27, 0.028, 10, 32, Math.PI * 0.95), M.line), [0, 0.03, 0.1], [0, 0, Math.PI * 0.03]);
    lid.castShadow = false; // upper lid line
    for (let i = 0; i < 3; i++) { // lashes sweeping outwards
      const lash = cone(eye, M.line, 0.022, 0.17 - i * 0.025,
        [s * (0.2 + i * 0.055), 0.24 - i * 0.045, 0.1], [0, 0, -s * (0.85 + i * 0.38)]);
      lash.castShadow = false;
    }
    pupils.push(pupil);
    return eye;
  });

  // Eyebrows, except where they would vanish into dark fur.
  if (pet.id !== 'panda' && pet.id !== 'penguin') {
    sides((s) => blob(head, M.dark, 0.045, [s * 0.42, 1.4, 0.63], [3.6, 1, 1], [-0.6, 0, -s * 0.2]));
  }

  const mouthZ = hasBeak ? 0.86 : 0.7 + 0.27 * big;
  const mouth = group(head, [0, 0.4, mouthZ]);
  blob(mouth, M.mouth, 0.16, [0, 0, 0], [1.18, 1.05, 0.52]); // dark cavity
  blob(mouth, M.mouthInner, 0.13, [0, 0.03, 0.03], [1.1, 0.9, 0.45]); // inner mouth shading
  const tongue = blob(mouth, M.tongue, 0.1, [0, -0.055, 0.05], [1.05, 0.62, 0.55]);
  blob(mouth, matte('#e56b82'), 0.012, [0, -0.045, 0.1], [0.6, 2.2, 0.4]); // tongue groove
  const teeth = sides((s) => add(mouth, new THREE.Mesh(new THREE.BoxGeometry(0.07, 0.075, 0.035), M.white), [s * 0.038, 0.085, 0.055]));
  // A closed-mouth smile, swapped for the open mouth when the pet speaks.
  const smile = add(head, new THREE.Mesh(new THREE.TorusGeometry(0.13, 0.02, 10, 32, Math.PI), M.line), [0, 0.47, mouthZ + 0.02], [0, 0, Math.PI]);
  sides((s) => blob(head, M.line, 0.018, [s * 0.135, 0.465, mouthZ + 0.015], [1, 1, 0.5])); // smile dimples
  if (pet.id === 'bunny') add(head, new THREE.Mesh(new THREE.BoxGeometry(0.15, 0.13, 0.04), M.white), [0, 0.5, mouthZ + 0.06]);

  // Pie cream, hidden until a pie lands.
  const cream = group(head, [0, 0.8, 0.8]);
  blob(cream, M.white, 0.5, [0, 0, 0], [1.15, 1, 0.5]);
  blob(cream, M.white, 0.16, [-0.32, -0.45, 0.05]);
  blob(cream, M.white, 0.13, [0.36, -0.4, 0.05]);
  blob(cream, M.white, 0.14, [0.05, 0.42, -0.05]);

  // ----- Dress-up: everything in the wardrobe, hidden until worn -----
  const rod = (parent, material, radius, height, pos, rot) =>
    add(parent, new THREE.Mesh(new THREE.CylinderGeometry(radius, radius, height, 28), material), pos, rot);
  const ring = (parent, material, radius, thickness, pos, rot) =>
    add(parent, new THREE.Mesh(new THREE.TorusGeometry(radius, thickness, 10, 32), material), pos, rot);
  const FLAT = [Math.PI / 2, 0, 0]; // lying down, like a hat brim
  const wardrobe = { head: {}, eyes: {}, neck: {} };
  const gold = M.gold;
  const red = M.red;
  const black = glossy('#16161c');
  const yellow = matte('#ffd23f');

  // Hats sit on the head and move with it.
  const hat = (wardrobe.head.partyhat = group(head, [0.12, 1.58, 0]));
  hat.rotation.z = -0.18;
  cone(hat, matte('#ff4f8b'), 0.4, 0.9, [0, 0.45, 0]);
  blob(hat, yellow, 0.12, [0, 0.93, 0]);
  ring(hat, yellow, 0.39, 0.05, [0, 0.02, 0], FLAT);

  const crown = (wardrobe.head.crown = group(head, [0, 1.6, 0]));
  rod(crown, gold, 0.42, 0.28, [0, 0.14, 0]);
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * TWO_PI;
    cone(crown, gold, 0.1, 0.24, [Math.sin(a) * 0.37, 0.39, Math.cos(a) * 0.37]);
    blob(crown, glossy(i % 2 ? '#e63946' : '#3a86ff'), 0.05, [Math.sin(a) * 0.43, 0.14, Math.cos(a) * 0.43]);
  }

  const tophat = (wardrobe.head.tophat = group(head, [0, 1.62, 0]));
  tophat.rotation.z = -0.1;
  rod(tophat, black, 0.6, 0.06, [0, 0, 0]);
  rod(tophat, black, 0.37, 0.64, [0, 0.33, 0]);
  rod(tophat, red, 0.38, 0.12, [0, 0.1, 0]);

  const cap = (wardrobe.head.cap = group(head, [0, 1.25, 0]));
  const denim = matte('#3a86ff');
  blob(cap, denim, 0.98, [0, 0, 0], [1, 0.55, 1]);
  blob(cap, denim, 0.5, [0, 0.02, 0.9], [1, 0.12, 0.9]); // peak
  blob(cap, M.white, 0.07, [0, 0.55, 0]);

  const wizard = (wardrobe.head.wizard = group(head, [0, 1.58, 0]));
  wizard.rotation.z = 0.12;
  const robe = matte('#6a4bd8');
  rod(wizard, robe, 0.74, 0.06, [0, 0, 0]);
  cone(wizard, robe, 0.5, 1.3, [0, 0.66, 0]);
  blob(wizard, yellow, 0.1, [0, 0.5, 0.36]);
  blob(wizard, yellow, 0.07, [0.2, 0.85, 0.2]);

  const flower = (wardrobe.head.flower = group(head, [0.55, 1.48, 0.38]));
  flower.rotation.x = -0.5;
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * TWO_PI;
    blob(flower, matte('#ff7ac3'), 0.15, [Math.cos(a) * 0.2, Math.sin(a) * 0.2, 0], [1, 1, 0.5]);
  }
  blob(flower, yellow, 0.13, [0, 0, 0.06]);

  // Glasses sit in front of the eyes.
  const shades = (wardrobe.eyes.shades = group(head, [0, 0.98, 0.9]));
  sides((s) => blob(shades, black, 0.32, [s * 0.4, 0, 0], [1, 0.85, 0.3]));
  add(shades, new THREE.Mesh(new THREE.BoxGeometry(0.3, 0.06, 0.05), black), [0, 0.06, 0.03]);

  const round = (wardrobe.eyes.round = group(head, [0, 0.98, 0.95]));
  sides((s) => ring(round, gold, 0.3, 0.035, [s * 0.4, 0, 0]));
  rod(round, gold, 0.025, 0.24, [0, 0.05, 0], [0, 0, Math.PI / 2]);

  const rosy = (wardrobe.eyes.rosy = group(head, [0, 0.98, 0.95]));
  const pinkFrame = glossy('#ff5fa8');
  const pinkLens = new THREE.MeshStandardMaterial({ color: '#ff9fd0', transparent: true, opacity: 0.45, roughness: 0.1 });
  sides((s) => {
    ring(rosy, pinkFrame, 0.31, 0.05, [s * 0.4, 0, 0]);
    blob(rosy, pinkLens, 0.3, [s * 0.4, 0, -0.02], [1, 1, 0.1]).castShadow = false;
  });
  rod(rosy, pinkFrame, 0.035, 0.22, [0, 0.05, 0], [0, 0, Math.PI / 2]);

  // Things worn round the neck stay with the body.
  const bow = (wardrobe.neck.bow = group(root, [0, 1.93, 0.56], 'belly'));
  sides((s) => cone(bow, red, 0.2, 0.36, [s * 0.2, 0, 0], [0, 0, (s * Math.PI) / 2]));
  blob(bow, red, 0.1, [0, 0, 0.02]);

  const scarf = (wardrobe.neck.scarf = group(root, [0, 1.98, 0], 'belly'));
  const wool = matte('#ff5d5d');
  ring(scarf, wool, 0.58, 0.16, [0, 0, 0.05], FLAT);
  blob(scarf, wool, 0.16, [0.36, -0.42, 0.6], [1, 2.6, 0.6], [0, 0, 0.2]);
  blob(scarf, M.white, 0.17, [0.42, -0.78, 0.62], [1, 0.5, 0.6], [0, 0, 0.2]);

  const beads = (wardrobe.neck.beads = group(root, [0, 1.84, 0.08], 'belly'));
  beads.rotation.x = 0.4;
  const beadColors = [glossy('#4dd4c0'), glossy('#ffd93d'), glossy('#ff7ac3')];
  for (let i = 0; i < 16; i++) {
    const a = (i / 16) * TWO_PI;
    blob(beads, beadColors[i % 3], 0.075, [Math.sin(a) * 0.68, 0, Math.cos(a) * 0.68]);
  }

  const cape = (wardrobe.neck.cape = group(root, [0, 0, 0], 'belly'));
  blob(cape, red, 1, [0, 1.12, -0.74], [0.98, 1.15, 0.1]);
  ring(cape, red, 0.56, 0.1, [0, 1.98, 0], FLAT);
  blob(cape, yellow, 0.1, [0, 1.95, 0.6]);

  const medal = (wardrobe.neck.medal = group(root, [0, 0, 0], 'belly'));
  const strap = matte('#3a86ff');
  sides((s) => add(medal, new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.62, 0.04), strap), [s * 0.17, 1.72, 0.66], [0.25, 0, s * 0.52]));
  rod(medal, gold, 0.2, 0.05, [0, 1.42, 0.8], FLAT);
  blob(medal, yellow, 0.09, [0, 1.42, 0.83], [1, 1, 0.3]);

  for (const items of Object.values(wardrobe)) for (const item of Object.values(items)) item.visible = false;

  // ----- What the pet eats and drinks, held in its right paw -----
  // Built upright for the angle the arm is held at while eating.
  const cylinder = (parent, material, radius, height, pos, rot) =>
    add(parent, new THREE.Mesh(new THREE.CylinderGeometry(radius, radius, height, 20), material), pos, rot);
  const meal = group(armR, [0, -1.02, 0.08]);
  meal.rotation.x = HOLD_ANGLE;
  const fish = (color) => {
    const skin = matte(color);
    blob(meal, skin, 0.2, [0.04, 0, 0], [1.5, 0.8, 0.5]);
    cone(meal, skin, 0.15, 0.22, [-0.34, 0, 0], [0, 0, -Math.PI / 2]);
    blob(meal, M.pupil, 0.03, [0.22, 0.04, 0.09]);
    return color;
  };
  const menu = {
    cat: () => fish('#6fb3d9'),
    penguin: () => fish('#ff9e80'),
    dog: () => {
      const white = matte('#fff4dc');
      cylinder(meal, white, 0.055, 0.4, [0, 0, 0], [0, 0, Math.PI / 2]);
      for (const x of [-0.2, 0.2]) for (const y of [-0.06, 0.06]) blob(meal, white, 0.09, [x, y, 0]);
      return '#fff4dc';
    },
    bunny: () => {
      cone(meal, matte('#ff8a1f'), 0.12, 0.46, [0, -0.04, 0], [Math.PI, 0, 0]);
      for (const x of [-0.07, 0, 0.07]) cone(meal, matte('#4caf50'), 0.045, 0.2, [x, 0.28, 0], [0, 0, -x * 4]);
      return '#ff8a1f';
    },
    panda: () => {
      const cane = matte('#7bc043');
      cylinder(meal, cane, 0.07, 0.5, [0, 0, 0]);
      for (const y of [-0.1, 0.1]) add(meal, new THREE.Mesh(new THREE.TorusGeometry(0.072, 0.014, 6, 16), matte('#4f8f1f')), [0, y, 0], [Math.PI / 2, 0, 0]);
      blob(meal, cane, 0.1, [0.14, 0.2, 0], [1.6, 0.3, 0.6], [0, 0, 0.6]);
      return '#7bc043';
    },
    fox: () => {
      const grape = glossy('#7e3ff2');
      [[0, 0.1, 0], [-0.09, 0.08, 0.03], [0.09, 0.08, 0.03], [-0.05, -0.03, 0.05], [0.05, -0.03, 0.05], [0, -0.13, 0.03], [0, 0.02, 0.1]].forEach((spot) => blob(meal, grape, 0.085, spot));
      cylinder(meal, matte('#6b4a2b'), 0.015, 0.12, [0, 0.22, 0]);
      return '#7e3ff2';
    },
    monkey: () => {
      add(meal, new THREE.Mesh(new THREE.TorusGeometry(0.22, 0.07, 10, 20, Math.PI * 0.75), matte('#ffd633')), [0, -0.12, 0], [0, 0, 0.4]);
      return '#ffd633';
    },
    unicorn: () => {
      cylinder(meal, M.white, 0.02, 0.4, [0, -0.16, 0]);
      blob(meal, glossy('#ff5fa8'), 0.2, [0, 0.14, 0], [1, 1, 0.35]);
      add(meal, new THREE.Mesh(new THREE.TorusGeometry(0.1, 0.02, 6, 20), M.white), [0, 0.14, 0.06]);
      return '#ff5fa8';
    },
  };
  const crumbColor = menu[pet.id]();
  const crumbs = Array.from({ length: 6 }, () => blob(root, matte(crumbColor), 0.04, [0, 0, 0]));

  const glass = group(armR, [0, -1.0, 0.08]);
  glass.rotation.x = HOLD_ANGLE;
  glass.scale.setScalar(1.3);
  const tumbler = new THREE.Mesh(
    new THREE.CylinderGeometry(0.17, 0.14, 0.42, 24, 1, true),
    new THREE.MeshStandardMaterial({ color: '#dff3ff', transparent: true, opacity: 0.35, roughness: 0.05, side: THREE.DoubleSide }),
  );
  add(glass, tumbler, [0, 0.05, 0]).castShadow = false;
  const milkShape = new THREE.CylinderGeometry(0.15, 0.13, 0.34, 24);
  milkShape.translate(0, 0.17, 0); // so the milk drains from the top down
  const milk = add(glass, new THREE.Mesh(milkShape, M.white), [0, -0.15, 0]);
  const moustache = blob(head, M.white, 0.13, [0, 0.5, mouthZ + 0.03], [1.6, 0.45, 0.5]);

  // ----- Props -----
  const stars = [0, 1, 2].map(() => textSprite('⭐'));
  root.add(...stars);

  const props = new THREE.Group();
  const ball = new THREE.Mesh(sphere, glossy('#e63946'));
  ball.castShadow = true;
  const P = {
    cloud: textSprite('💨'),
    pie: textSprite('🥧'),
    notes: [textSprite('🎵'), textSprite('🎶')],
    zzz: [0, 1, 2].map(() => textSprite('Z', '#ffffff')),
    stars,
    ball,
  };

  const wood = matte('#b5793f');
  P.swing = group(props, [0, SWING_TOP, 0]);
  const rope = new THREE.CylinderGeometry(0.03, 0.03, SWING_LENGTH);
  sides((s) => add(P.swing, new THREE.Mesh(rope, wood), [s * 0.98, -SWING_LENGTH / 2, 0]));
  add(P.swing, new THREE.Mesh(new THREE.BoxGeometry(2.3, 0.12, 0.85), wood), [0, -SWING_LENGTH, 0]);

  // Boxing pads: round targets facing the player, one per slot.
  const disc = (radius, depth) => new THREE.CylinderGeometry(radius, radius, depth, 36);
  P.pads = PAD_SLOTS.map((_, i) => {
    const pad = group(props, [0, 0, 0], `pad${i}`);
    add(pad, new THREE.Mesh(disc(0.38, 0.12), M.red), [0, 0, 0], [Math.PI / 2, 0, 0]);
    add(pad, new THREE.Mesh(disc(0.25, 0.14), M.white), [0, 0, 0], [Math.PI / 2, 0, 0]);
    add(pad, new THREE.Mesh(disc(0.12, 0.16), M.red), [0, 0, 0], [Math.PI / 2, 0, 0]);
    return pad;
  });
  // The goal for penalties: two posts, a crossbar and a net behind.
  P.goal = group(props, [0, 0, PENALTY.goalZ]);
  for (const x of [-PENALTY.halfWidth, PENALTY.halfWidth]) cylinder(P.goal, M.white, 0.09, PENALTY.height, [x, PENALTY.height / 2, 0]);
  cylinder(P.goal, M.white, 0.09, PENALTY.halfWidth * 2 + 0.18, [0, PENALTY.height, 0], [0, 0, Math.PI / 2]);
  const strands = [];
  for (let x = -PENALTY.halfWidth; x <= PENALTY.halfWidth + 0.01; x += 0.4) strands.push(x, 0, -1, x, PENALTY.height, -1);
  for (let y = 0; y <= PENALTY.height + 0.01; y += 0.4) strands.push(-PENALTY.halfWidth, y, -1, PENALTY.halfWidth, y, -1);
  const net = new THREE.BufferGeometry();
  net.setAttribute('position', new THREE.Float32BufferAttribute(strands, 3));
  P.goal.add(new THREE.LineSegments(net, new THREE.LineBasicMaterial({ color: '#ffffff', transparent: true, opacity: 0.6 })));

  // Three things to hide behind: a crate, a bush and a present.
  P.spots = HIDE.spotX.map((x, i) => group(props, [x, 0, 0], `spot${i}`));
  for (const spot of P.spots) spot.scale.x = 0.75; // slim enough to leave gaps between them
  const [crate, bush, present] = P.spots;
  const box = (parent, material, size, pos) => add(parent, new THREE.Mesh(new THREE.BoxGeometry(...size), material), pos);
  box(crate, wood, [1.8, 2.5, 1], [0, 1.25, 0]);
  for (const y of [0.45, 1.25, 2.05]) box(crate, matte('#8a5a2b'), [1.86, 0.14, 1.06], [0, y, 0]);
  const leaves = [matte('#4caf50'), matte('#3d9142')];
  [[0, 0.95, 0, 1], [-0.5, 1.6, 0.1, 0.78], [0.5, 1.65, 0.1, 0.78], [0, 2.05, 0, 0.72], [-0.6, 0.6, 0.2, 0.6], [0.6, 0.6, 0.2, 0.6]].forEach(([bx, by, bz, size], n) => {
    blob(bush, leaves[n % 2], size, [bx, by, bz]);
  });
  for (const [bx, by] of [[-0.4, 1.9], [0.5, 1.2], [-0.1, 0.9]]) blob(bush, matte('#ff8ad4'), 0.12, [bx, by, 0.85]);
  const ribbon = matte('#ffd23f');
  box(present, matte('#ff7ac3'), [1.8, 2.3, 1], [0, 1.15, 0]);
  box(present, ribbon, [0.32, 2.34, 1.04], [0, 1.15, 0]);
  box(present, ribbon, [1.84, 0.32, 1.04], [0, 1.25, 0]);
  for (const side of [-1, 1]) blob(present, ribbon, 0.28, [side * 0.26, 2.5, 0], [1.2, 0.7, 0.6], [0, 0, side * 0.4]);
  P.puffs = P.spots.map(() => textSprite('💨'));

  // ----- Bath time: mud to wash off, suds, drips, and a tub to sit in -----
  const mud = matte('#7a5230');
  const suds = new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 0.35 });
  const wetness = glossy('#6ec3ff');
  // Where the mud is, on the parts that show above the tub.
  const MUDDY = {
    head: [[-0.5, 1.3, 0.66], [0.55, 0.72, 0.74], [0.15, 1.52, 0.56]],
    belly: [[-0.4, 1.62, 0.5], [0.38, 1.36, 0.7], [0, 1.82, 0.44]],
  };
  const bath = {};
  for (const [zone, parent] of [['head', head], ['belly', torso]]) {
    bath[zone] = { dirt: [], foam: [], drops: [] };
    for (const [x, y, z] of MUDDY[zone]) {
      bath[zone].dirt.push(blob(parent, mud, 0.2, [x, y, z + 0.04], [1, 0.8, 0.4]));
      const cluster = group(parent, [x, y, z + 0.12]);
      blob(cluster, suds, 0.2, [0, 0, 0]);
      blob(cluster, suds, 0.15, [0.18, 0.1, 0]);
      blob(cluster, suds, 0.13, [-0.15, 0.12, 0.02]);
      blob(cluster, suds, 0.12, [0.02, -0.16, 0.03]);
      bath[zone].foam.push(cluster);
      bath[zone].drops.push(blob(parent, wetness, 0.06, [x * 0.8 + 0.1, y - 0.25, z + 0.1], [1, 1.4, 1]));
    }
  }
  const washing = Object.values(bath).flatMap((parts) => [...parts.dirt, ...parts.foam, ...parts.drops]);
  for (const item of washing) item.userData.rest = item.scale.clone();

  P.tub = group(props, [0, 0, 0.25]);
  P.tub.scale.z = 0.62; // an oval, not a barrel
  const enamel = new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 0.25, side: THREE.DoubleSide });
  add(P.tub, new THREE.Mesh(new THREE.CylinderGeometry(2.0, 1.7, 1.35, 40, 1, true), enamel), [0, 0.7, 0]);
  rod(P.tub, enamel, 1.7, 0.06, [0, 0.05, 0]);
  ring(P.tub, enamel, 2.0, 0.11, [0, 1.38, 0], FLAT);
  const bathWater = new THREE.MeshStandardMaterial({ color: '#8fd3ff', transparent: true, opacity: 0.65, roughness: 0.1 });
  add(P.tub, new THREE.Mesh(new THREE.CircleGeometry(1.93, 40), bathWater), [0, 1.18, 0], [-Math.PI / 2, 0, 0]).castShadow = false;
  for (const [x, z] of [[-1.3, 1], [1.3, 1], [-1.3, -1], [1.3, -1]]) blob(P.tub, gold, 0.16, [x, 0.08, z]);
  for (const [x, y, size] of [[-1.5, 1.5, 0.22], [-1.2, 1.62, 0.16], [1.45, 1.52, 0.2], [1.7, 1.42, 0.14]]) blob(P.tub, suds, size, [x, y, 0.9]);
  P.shower = Array.from({ length: 8 }, () => textSprite('💧'));

  P.football = new THREE.Group();
  props.add(P.football);
  blob(P.football, glossy('#ffffff'), 1, [0, 0, 0]);
  for (const [x, y, z] of [[0, 0, 1], [0.9, 0.3, -0.3], [-0.9, 0.3, -0.3], [0, -0.95, -0.3], [0, 0.8, -0.6], [0.5, -0.5, 0.7], [-0.5, -0.5, 0.7]]) {
    blob(P.football, M.pupil, 0.33, [x * 0.82, y * 0.82, z * 0.82]);
  }

  // Pooled heart/star burst particles: created once, reused for every
  // celebration, so bursts cost no allocation while they play.
  P.burst = [];
  for (let i = 0; i < 18; i++) P.burst.push(textSprite(i % 3 === 0 ? '⭐' : i % 3 === 1 ? '❤️' : '✨'));
  P.pow = textSprite('💥');
  P.sparkle = textSprite('✨');
  P.star = textSprite('⭐');
  P.bell = textSprite('🔔');
  P.confetti = [textSprite('🎉'), textSprite('🎊')];

  P.trampoline = group(props);
  add(P.trampoline, new THREE.Mesh(new THREE.CylinderGeometry(1.5, 1.5, 0.1, 40), matte('#3a86ff')), [0, 0.3, 0]).receiveShadow = true;
  add(P.trampoline, new THREE.Mesh(new THREE.TorusGeometry(1.5, 0.1, 10, 40), M.line), [0, 0.3, 0], [Math.PI / 2, 0, 0]);

  // Bubbles for the popping game. Each one is tappable.
  P.soap = new THREE.MeshStandardMaterial({ color: '#bfe9ff', transparent: true, opacity: 0.5, roughness: 0.05 });
  P.goldSoap = new THREE.MeshStandardMaterial({ color: '#ffcf33', transparent: true, opacity: 0.75, roughness: 0.05, emissive: '#7a5200' });
  P.bubbles = Array.from({ length: POP.pool }, (_, i) => {
    const bubble = new THREE.Mesh(sphere, P.soap);
    bubble.userData.zone = `bubble${i}`;
    return bubble;
  });
  P.gloves = gloves;

  // Things that fall in the catching game: one picture per kind, shared by a few sprites.
  P.icons = Object.fromEntries([...FOODS, ...YUCKS].map((icon) => [icon, textSprite(icon).material]));
  P.falling = Array.from({ length: 8 }, () => {
    const sprite = new THREE.Sprite(P.icons[FOODS[0]]);
    sprite.visible = false;
    return sprite;
  });
  P.yuck = textSprite('🤢');

  props.add(...P.puffs, ...P.shower, P.cloud, P.pie, ...P.notes, ...P.zzz, ball, ...P.bubbles, ...P.falling, P.yuck, P.pow, P.sparkle, P.star, P.bell, ...P.confetti, ...P.burst);

  // Split the fur into separately paintable regions (head, ears, tummy, arms…):
  // each part of the body gets its own copy of each colour it uses.
  const kinds = new Map(['fur', 'dark', 'belly', 'limb', 'inner', 'feet'].filter((kind) => M[kind]).map((kind) => [M[kind], kind]));
  const paintable = {};
  for (const part of [feet, tail, torso, head]) {
    part.traverse((mesh) => {
      const kind = kinds.get(mesh.material);
      if (!kind) return;
      const region = `${part.userData.zone}:${kind}`;
      paintable[region] ??= Object.assign(mesh.material.clone(), { userData: { original: `#${mesh.material.color.getHexString()}` } });
      mesh.material = paintable[region];
      mesh.userData.paint = region;
    });
  }

  for (const ear of ears) ear.userData.rest = ear.rotation.z;
  for (const cheek of cheeks) { cheek.userData.rest = cheek.scale.clone(); cheek.userData.restY = cheek.position.y; }

  const model = {
    root, props, head, torso, armL, armR, tail, eyes, pupils, mouth, smile, tongue, teeth, noseMesh, whiskers,
    cream, wardrobe, bath, P, ears, cheeks, paintable, meal, crumbs, glass, milk, moustache,
    bathEntries: Object.entries(bath), // precomputed: no Object.entries per frame
    hideable: [...props.children, ...stars, ...gloves, ...crumbs, ...washing, cream, meal, glass, moustache],
  };
  model.sculpt = applySculpt(pet, model) || null;
  return model;
}

// Work out where every part should be for the current activity, then ease towards it.
function pose(m, v, dt, snap) {
  const { t, time } = v;
  const P = m.P;
  const calm = v.state === 'idle';
  // Reduced motion keeps the pet alive (breathing, blinking) but turns
  // decorative amplitude right down; exact game paths are never scaled.
  const motion = v.reducedMotion ? 0.22 : 1;

  // Mouth and gaze chase their targets with fast attack / slow release,
  // so neither chatters nor lags behind the pointer.
  v.mouthSmooth = smoothLevel(v.mouthSmooth, v.mouth, dt, 32, 11);
  v.lookSmooth.x = smoothLevel(v.lookSmooth.x, v.look.x, dt, 14, 14);
  v.lookSmooth.y = smoothLevel(v.lookSmooth.y, v.look.y, dt, 14, 14);
  const look = v.lookSmooth;

  // Blinks come at uneven intervals, now and then two in a row.
  if (time >= v.blinkAt + 0.16) v.blinkAt = time + (Math.random() < 0.2 ? 0.22 : 2 + Math.random() * 3.5);
  const blink = blinkAmount(time - v.blinkAt);
  // Every so often the eyes dart somewhere else for a moment.
  if (time >= v.glanceUntil) {
    const away = Math.random() < 0.5;
    v.glance.x = away ? (Math.random() * 2 - 1) * 0.045 * motion : 0;
    v.glance.y = away ? (Math.random() * 2 - 1) * 0.02 * motion : 0;
    v.glanceUntil = time + 0.7 + Math.random() * 2.5;
  }
  // Breathing is not a sine wave: a quicker inhale, a slower settle.
  const breath = Math.sin(time * 2.1) + 0.35 * Math.sin(time * 4.2 + 0.7);
  const sleeping = v.state === 'sleeping';
  // An occasional ear twitch, offset per pet so a row of pets never syncs.
  const twitchPhase = (time + v.seed) % 7.3;
  const twitch = calm && twitchPhase < 0.4 ? Math.sin((twitchPhase / 0.4) * Math.PI) * 0.16 * motion : 0;
  v.twitch = twitch; // applied to one ear only, below

  // One reused target object: the frame loop allocates nothing here.
  const T = v.target ?? (v.target = {});
  T.size = 1;
  T.x = calm ? Math.sin(time * 0.45) * 0.035 * motion : 0; // shifting its weight
  T.y = 0;
  T.ry = 0;
  T.rz = calm ? Math.sin(time * 0.7) * 0.02 * motion : 0;
  T.squash = breath * 0.011 * (sleeping ? 1 : 0.4 + 0.6 * motion);
  T.headRx = -look.y * 0.2;
  T.headRy = look.x * 0.42 + (calm ? (Math.sin(time * 0.53) * 0.06 + Math.sin(time * 1.31) * 0.025) * motion : 0);
  T.headRz = calm ? Math.sin(time * 0.41) * 0.035 * motion : 0;
  T.headY = calm ? breath * 0.012 * motion : 0;
  T.z = 0;
  T.rx = 0;
  T.armL = -0.35 + (calm ? Math.sin(time * 1.05) * 0.05 * motion : 0); // arms sway, out of phase
  T.armR = 0.35 + (calm ? Math.sin(time * 1.05 + Math.PI) * 0.05 * motion : 0);
  T.armLx = 0; // arms swinging forwards, for punches
  T.armRx = 0;
  T.eyes = 1 - (1 - CLOSED) * blink;
  T.eyeSize = 1 + breath * 0.008;
  T.cheek = 1;
  T.mouth = 0;
  T.wag = calm ? 0.85 + 0.35 * Math.sin(time * 0.37) : 1; // tail enthusiasm comes and goes
  T.pupilX = look.x * 0.055 + (calm ? v.glance.x : 0);
  T.pupilY = look.y * 0.04 + (calm ? v.glance.y : 0);
  // Loose ears swing the opposite way to whatever the head just did,
  // plus a gentle idle sway and the odd twitch.
  T.ears = (v.cur ? limit(-(v.cur.headRz.v * 0.06 + v.cur.headRy.v * 0.04 + v.cur.x.v * 0.05), 0.5) : 0)
    + (calm ? Math.sin(time * 1.7) * 0.03 * motion : 0);

  for (const item of m.hideable) item.visible = false;
  m.root.visible = true;
  const show = showItem;

  const busy = v.state === 'reacting' || v.state === 'acting';
  switch (v.state === 'playing' ? `${v.detail}-game` : busy ? v.detail : v.state) {
    case 'listening': // paw cupped to its ear, leaning in, ears pricked
      T.headRz = -0.22 + Math.sin(time * 2.4) * 0.02 * motion;
      T.headRy = 0.15;
      T.headRx = -0.06;
      T.armR = 2.5;
      T.armL = -0.55;
      T.z = 0.1;
      T.squash = -0.015; // held breath
      T.ears -= 0.12;
      T.eyeSize = 1.08;
      break;

    case 'talking': {
      const loud = v.mouthSmooth; // already attack/release smoothed
      T.mouth = loud;
      T.headRx += Math.sin(t * 9) * 0.03 + loud * 0.07; // nods into loud syllables
      T.headY = loud * 0.03;
      T.squash -= loud * 0.02; // stretches up as it projects
      T.cheek = 1 + loud * 0.18;
      T.armL = -0.6 + Math.sin(t * 5) * (0.12 + loud * 0.25);
      T.armR = 0.6 + Math.sin(t * 5 + 1) * (0.12 + loud * 0.25);
      break;
    }

    case 'sleeping': {
      T.eyes = CLOSED;
      // Slow, deep breathing; the head nods a little further on each exhale.
      const deep = Math.sin(time * 1.15) + 0.3 * Math.sin(time * 2.3 + 0.7);
      T.headRx = 0.28 + deep * 0.035;
      T.headRy = 0;
      T.headRz = 0.1 + Math.sin(time * 0.5) * 0.02;
      T.headY = deep * -0.015;
      T.armL = -0.14; // arms droop
      T.armR = 0.14;
      T.wag = 0.08;
      T.squash = deep * 0.026;
      T.mouth = 0.1 + Math.max(0, deep) * 0.06; // soft sleepy mouth, never flickers shut
      for (let i = 0; i < P.zzz.length; i++) {
        const p = (time * 0.32 + i / 3) % 1;
        show(P.zzz[i], 1.05 + p * 0.85 + Math.sin(time * 1.4 + i * 2.1) * 0.12 * motion,
          3.65 + p * 1.35, 0.4, (0.28 + p * 0.5) * (0.7 + 0.3 * envelope(p, 0.25, 0.4)),
          Math.sin(p * Math.PI));
      }
      break;
    }

    // ----- Pokes -----
    case 'head': {
      // Anticipation: a quick duck/squash, then a damped head-shake that
      // overshoots smaller each swing, ears trailing behind.
      const duck = t < 0.1 ? Math.sin((t / 0.1) * Math.PI) : 0;
      T.squash = duck * 0.12;
      T.headY = -duck * 0.08;
      T.headRx = duck * 0.18;
      T.headRy = Math.sin(Math.max(0, t - 0.06) * 26) * 0.62 * Math.exp(-Math.max(0, t - 0.06) * 3.2) * (0.35 + 0.65 * motion);
      T.eyeSize = 1 + duck * 0.25;
      T.eyes = t < 0.45 ? CLOSED : 1;
      T.mouth = 0.6;
      T.armL = -1.15; T.armR = 1.15; // paws fly up
      break;
    }

    case 'belly': // tickled: wriggling, arms flapping, hearts (burst in setState)
      gigglePose(T, t);
      T.rz = Math.sin(t * 13) * 0.07 * motion;
      T.x = Math.sin(t * 9) * 0.05 * motion;
      T.armL = -1.1 + Math.sin(t * 18) * 0.3 * motion;
      T.armR = 1.1 + Math.sin(t * 18 + Math.PI) * 0.3 * motion;
      T.wag = 3.5;
      break;

    case 'tail': { // crouch, leap, land with a squash (hopPose)
      const hop = hopPose(t / 0.95, 0.95 * (0.3 + 0.7 * motion));
      T.y = hop.y;
      T.squash = hop.squash;
      T.eyeSize = 1.35;
      T.mouth = 1;
      T.armL = -2.4; T.armR = 2.4;
      T.headRx = -0.18 * envelope(t / 0.95, 0.3, 0.4);
      T.wag = 5;
      break;
    }

    case 'feet': { // two happy hops, squashing each time it lands
      const p = (t % 0.4) / 0.4;
      const hop = hopPose(p, 0.5 * (0.3 + 0.7 * motion));
      T.y = hop.y;
      T.squash = hop.squash;
      T.armL = -1.5 - hop.y * 0.8; T.armR = 1.5 + hop.y * 0.8;
      T.headRz = Math.sin(t * 8) * 0.08 * motion;
      T.mouth = 0.55;
      T.eyes = hop.y > 0.3 ? CLOSED : 1;
      T.wag = 3;
      break;
    }

    case 'dizzy': {
      // Everything spirals, then winds down: pupils, head, body and stars
      // share one decaying spin so it reads as a single woozy moment.
      const spin = (0.3 + 0.7 * motion) * envelope(t / 2.8, 0.12, 0.45);
      const a = t * (3 + 5 * spin);
      T.headRx = Math.sin(a) * 0.24 * spin;
      T.headRz = Math.cos(a) * 0.3 * spin;
      T.headRy = Math.sin(a * 0.5) * 0.25 * spin;
      T.headY = Math.sin(a * 2) * 0.03 * spin;
      T.rz = Math.sin(t * 3.1) * 0.1 * spin;
      T.x = Math.sin(t * 2.2) * 0.09 * spin; // staggering
      T.pupilX = Math.cos(t * 11) * 0.07 * spin;
      T.pupilY = Math.sin(t * 11) * 0.06 * spin;
      T.eyes = 0.45 + 0.55 * Math.abs(Math.sin(t * 2.6)); // heavy lids
      T.eyeSize = 1.12;
      T.mouth = 0.35;
      T.armL = -0.9 + Math.sin(a) * 0.35 * spin; // windmilling for balance
      T.armR = 0.9 + Math.cos(a) * 0.35 * spin;
      T.wag = 0.4;
      for (let i = 0; i < P.stars.length; i++) {
        const sa = t * (2 + 3.5 * spin) + (i * TWO_PI) / 3;
        const radius = 0.85 + 0.3 * Math.sin(t * 2.4 + i * 2.1);
        show(P.stars[i], Math.cos(sa) * radius, 4.45 + Math.sin(t * 5 + i * 2.1) * 0.14,
          Math.sin(sa) * radius, 0.38 + 0.22 * envelope((t * 0.9 + i / 3) % 1, 0.3, 0.4),
          0.35 + 0.65 * spin);
      }
      break;
    }

    // ----- Buttons -----
    case 'feed': {
      const bites = CUES.bites;
      let taken = 0; while (taken < bites.length && t >= bites[taken]) taken++;
      const next = bites[taken]; // undefined once it has all gone
      const sinceBite = taken ? t - bites[taken - 1] : Infinity;

      // The paw brings the food up, and the pet can't take its eyes off it.
      m.meal.visible = taken < bites.length;
      m.meal.scale.setScalar(([1.6, 1.15, 0.7][taken] ?? 0) * Math.min(1, t / 0.25)); // smaller with every bite
      if (t < bites.at(-1) + 0.3) {
        T.armRx = -HOLD_ANGLE;
        T.armR = -0.2;
      }
      T.headRy = 0.3;
      T.headRx = 0.12;
      T.pupilX = 0.04;
      T.pupilY = -0.03;

      if (next !== undefined && next - t < 0.3) {
        // Lean in with the mouth opening wide; it snaps shut on the bite.
        const lunge = 1 - (next - t) / 0.3;
        T.mouth = lunge;
        T.headRx = 0.12 + 0.22 * lunge;
        T.headRy = 0.3 + 0.08 * lunge;
        T.eyeSize = 1.15;
      } else if (sinceBite < 0.55) {
        // Chew: cheeks full, jaw working, eyes shut with pleasure.
        T.cheek = 1.5;
        T.headRx = 0.08 + Math.sin(sinceBite * 22) * 0.05;
        T.squash = Math.sin(sinceBite * 22) * 0.02;
        T.eyes = CLOSED;
      }
      if (taken === bites.length) {
        if (t < CUES.gulp + 0.25) {
          if (t > CUES.gulp - 0.15) T.headRx = -0.22; // gulp
          T.eyes = CLOSED;
        } else {
          // A happy little hop once it has gone down.
          T.eyes = CLOSED;
          T.mouth = 0.5;
          T.headRy = 0;
          const hop = hopPose((t - CUES.gulp - 0.25) / 0.5, 0.32 * (0.3 + 0.7 * motion));
          T.y = hop.y; T.squash = hop.squash;
          T.armL = -1.3;
          T.armR = 1.3;
        }
      }

      // Crumbs fly from each bite.
      m.crumbs.forEach((crumb, i) => {
        const since = sinceBite - (i % 2) * 0.03;
        if (since < 0 || since > 0.5) return;
        const angle = i * 1.1 + taken;
        crumb.visible = true;
        crumb.position.set(0.45 + Math.cos(angle) * since * 1.4, 2.25 + Math.sin(angle) * since * 0.6 + since * 1.5 - since * since * 7, 1.2 + since * 0.5);
      });
      break;
    }

    case 'milk': {
      const drinkEnd = CUES.burp - 0.45;
      if (t < drinkEnd) {
        // Glass up, head back, gulping while the milk goes down.
        const drunk = clamp01((t - 0.35) / (drinkEnd - 0.45));
        m.glass.visible = true;
        m.milk.scale.y = Math.max(0.02, 1 - drunk);
        T.armRx = -HOLD_ANGLE - 0.45 * drunk; // tips further as it empties
        T.armR = -0.3;
        T.headRy = 0.25;
        T.headRx = -0.1 - 0.22 * drunk + Math.sin(t * 14) * 0.03;
        T.squash = Math.sin(t * 14) * 0.015;
        T.eyes = t > 0.4 ? CLOSED : 1;
        T.mouth = 0.2;
      } else {
        const since = t - CUES.burp;
        m.moustache.visible = true;
        m.moustache.scale.x = 0.208 * clamp01((ACTIONS_MILK_END - t) / 0.4); // licked away at the end
        if (since < 0) {
          // Uh oh, something is coming…
          T.squash = -0.06;
          T.eyeSize = 1.25;
          T.headRx = -0.12;
        } else if (since < 0.5) {
          T.mouth = 1;
          T.eyeSize = 1.3;
          T.headRx = 0.2;
          T.squash = 0.1 * Math.exp(-since * 8);
        } else {
          // Embarrassed: paw over the mouth.
          T.eyes = CLOSED;
          T.mouth = 0.5;
          T.armRx = -1.9;
          T.armR = -0.55;
          T.squash = Math.sin(t * 30) * 0.03;
        }
      }
      break;
    }

    case 'ball': {
      const u = t - CUES.ballHit;
      if (u < 0) {
        const p = t / CUES.ballHit;
        show(P.ball, -4.2 + p * 3.5, 4.9 - p * p * 0.8, 0.3, 0.3);
        T.headRy = -0.35;
        T.pupilX = -0.05;
        T.pupilY = 0.04;
      } else {
        show(P.ball, -0.7 + u * 3.2, Math.max(0.3, 4.1 + 3 * u - 7 * u * u), 0.3, 0.3);
        T.headRz = -0.5 * Math.exp(-u * 3) * Math.cos(u * 10);
        T.squash = 0.07 * Math.exp(-u * 5);
        if (u < 0.5) T.eyes = CLOSED;
        if (u < 0.7) T.mouth = 0.5;
      }
      break;
    }

    case 'pie': {
      const u = t - CUES.pieHit;
      if (u < 0) {
        const away = 1 - t / CUES.pieHit;
        show(P.pie, 0, 2.9 + away * 0.6, 1.5 + away * 7, 1.4);
        T.eyeSize = 1.35;
        T.mouth = 0.5;
      } else {
        const melt = clamp01((u - 1.6) / 0.9);
        m.cream.visible = melt < 1;
        m.cream.scale.setScalar(1 - melt * 0.9);
        T.headRx = -0.4 * Math.exp(-u * 3);
        T.eyes = melt < 0.6 ? CLOSED : 1;
        T.mouth = u > 1.2 ? 0.7 : 0.1;
      }
      break;
    }

    case 'dance': {
      // Groove: bounce on the beat, sway side to side, squash as it lands,
      // arms alternating; a final eased spin (skipped for reduced motion).
      const g = groove(t);
      const amp = 0.25 + 0.75 * motion;
      T.y = g.bounce * 0.3 * amp;
      T.x = g.sway * 0.22 * amp;
      T.rz = g.lean * 0.1 * amp;
      T.squash = (1 - g.bounce) * 0.07 * amp - g.bounce * 0.03;
      T.ry = t > 4 ? (v.reducedMotion ? 0 : easeInOut(t - 4) * TWO_PI) : g.sway * 0.55 * amp;
      T.headRz = Math.sin(t * TWO_PI) * 0.2 * amp;
      T.headY = g.bounce * 0.05 * amp;
      T.headRx = -0.08 + g.bounce * 0.1;
      T.armL = -2.2 + Math.sin(t * TWO_PI * 2) * 0.55 * amp;
      T.armR = 2.2 + Math.sin(t * TWO_PI * 2 + Math.PI) * 0.55 * amp;
      T.eyes = g.bounce > 0.85 ? CLOSED : 1; // bliss on the beat
      T.mouth = 0.55;
      T.cheek = 1.2;
      T.wag = 4;
      for (let i = 0; i < P.notes.length; i++) {
        const p = (t * 0.6 + i * 0.5) % 1;
        show(P.notes[i], (i ? 1 : -1) * (1.5 + p * 0.3) + Math.sin(p * 6 + i) * 0.15 * motion,
          2.6 + p * 1.6, 0.5, 0.6, Math.sin(p * Math.PI));
      }
      break;
    }

    case 'cheer': { // repeated crouch-leap-land hops, arms waving overhead
      const hop = hopPose((t % 0.55) / 0.55, 0.42 * (0.3 + 0.7 * motion));
      T.y = hop.y;
      T.squash = hop.squash;
      T.armL = -2.6 + Math.sin(t * 11) * 0.25 * motion;
      T.armR = 2.6 + Math.sin(t * 11 + Math.PI) * 0.25 * motion;
      T.headRz = Math.sin(t * 5.5) * 0.12 * motion;
      T.mouth = 0.9;
      T.eyes = CLOSED;
      T.cheek = 1.3;
      T.wag = 5;
      for (let i = 0; i < P.confetti.length; i++) {
        const p = (t * 0.7 + i * 0.5) % 1;
        show(P.confetti[i], (i ? 1 : -1) * 1.5, 2.2 + p * 2.2, 0.8, 0.9, Math.sin(p * Math.PI));
      }
      break;
    }

    // ----- Games -----
    case 'boxing-game': {
      const g = v.game;
      for (const glove of P.gloves) glove.visible = true;
      // Guard up, bouncing on the spot.
      T.armL = -0.45;
      T.armR = 0.45;
      T.armLx = -1;
      T.armRx = -1;
      T.y = Math.abs(Math.sin(time * 7)) * 0.07;
      if (g?.target) {
        const { slot, age, life } = g.target;
        const [x, y] = PAD_SLOTS[slot];
        const pad = P.pads[slot];
        pad.visible = true;
        pad.position.set(x, y, 1);
        pad.scale.setScalar(Math.min(1, age / 0.12) * (1 - 0.35 * (age / life))); // pops in, then shrinks away
        T.headRy = Math.sign(x) * 0.15;
        T.pupilX = Math.sign(x) * 0.05;
        T.pupilY = (y - 2.6) * 0.03;
      }
      const fx = g?.fx;
      if (fx?.kind === 'hit' && fx.t < 0.3) {
        const [x, y] = PAD_SLOTS[fx.slot];
        const reach = Math.sin((fx.t / 0.3) * Math.PI);
        const lift = -1.5 - (y - 2.4) * 0.55; // higher pads need the arm raised further
        if (x < 0) {
          T.armLx = -1 + (lift + 1) * reach;
          T.armL = -0.45 - 0.35 * reach;
        } else {
          T.armRx = -1 + (lift + 1) * reach;
          T.armR = 0.45 + 0.35 * reach;
        }
        T.ry = Math.sign(x) * 0.45 * reach;
        T.mouth = 0.6;
        show(P.pow, x, y, 1.2, 0.6 + fx.t * 3, 1 - fx.t / 0.3);
      }
      if (fx?.kind === 'miss' && fx.t < 0.4) T.headRx = 0.2;
      break;
    }

    case 'swing-game': {
      const angle = v.game?.angle ?? 0;
      const fx = v.game?.fx;
      P.swing.visible = true;
      P.swing.rotation.x = -angle;
      T.rx = -angle;
      T.z = Math.sin(angle) * SWING_LENGTH;
      T.y = SWING_TOP - Math.cos(angle) * SWING_LENGTH + 0.06;
      T.armL = -2.75;
      T.armR = 2.75;
      T.mouth = 0.25 + Math.min(0.7, Math.abs(angle));
      T.eyeSize = 1 + Math.min(0.3, Math.abs(angle) * 0.3);
      T.headRx = angle * 0.3;
      T.wag = 3;
      show(P.bell, 0, 6.3, 1.6, 0.9);
      P.bell.material.rotation = fx?.kind === 'bell' ? Math.sin(fx.t * 40) * 0.5 * (1 - fx.t / 0.6) : 0;
      if (fx?.kind === 'bell' || fx?.kind === 'star') show(P.star, 1.5, 4.2 + fx.t * 2.5, 2.2, 0.9 + fx.t, 1 - fx.t / 0.6);
      if (fx?.kind === 'perfect') show(P.sparkle, -1.4, 1.6 + fx.t, 1.5, 0.9, 1 - fx.t / 0.6);
      break;
    }

    case 'catch-game': {
      const g = v.game;
      if (!g) break;
      const fx = g.fx;
      T.x = g.petX;
      T.rz = (g.petX - g.targetX) * 0.12; // lean into the run
      T.armL = -2.3;
      T.armR = 2.3;
      T.mouth = 0.7;
      T.headRx = -0.25;
      T.pupilY = 0.05;
      T.wag = 3;
      for (let i = 0; i < Math.min(g.items.length, P.falling.length); i++) {
        P.falling[i].material = P.icons[g.items[i].icon];
        show(P.falling[i], g.items[i].x, g.items[i].y, 0.7, 0.85);
      }
      if (fx?.kind === 'catch' && fx.t < 0.4) {
        T.mouth = Math.abs(Math.sin(fx.t * 25));
        T.eyes = CLOSED;
        show(P.sparkle, g.petX, 4.3 + fx.t, 1.2, 0.8, 1 - fx.t / 0.4);
      }
      if (fx?.kind === 'yuck') {
        T.eyes = CLOSED;
        T.mouth = 0.5;
        T.headRy = Math.sin(fx.t * 30) * 0.4;
        show(P.yuck, g.petX, 4.9, 0.8, 0.9, 1 - fx.t / 0.6);
      }
      break;
    }

    case 'penalty-game': {
      const g = v.game;
      if (!g) break;
      const shot = g.shot;
      P.goal.visible = true;
      T.z = PENALTY.goalZ + 0.9; // the keeper stands just off the line
      T.size = 0.7; // smaller, so there is goal to aim at around it
      T.armL = -1.2;
      T.armR = 1.2;
      if (!shot) {
        // Waiting: on its toes, shuffling from side to side, eyes on the ball.
        show(P.football, 0, 0.34, PENALTY.ballZ, 0.34);
        T.x = Math.sin(time * 2.2) * 0.35;
        T.squash = 0.03 + Math.abs(Math.sin(time * 4.4)) * 0.03;
        T.pupilY = -0.04;
        break;
      }
      const flown = clamp01(shot.t / PENALTY.flight);
      const after = Math.max(0, shot.t - PENALTY.flight);
      const side = Math.sign(g.keeperX);
      const stretch = Math.min(1, Math.abs(g.keeperX) / 1.2); // a short hop or a full-length dive

      // The dive.
      T.x = g.keeperX;
      T.rz = -side * 0.8 * stretch;
      T.y = arc(clamp01(shot.t / (PENALTY.flight * 1.6))) * 0.5 * stretch;
      T.armL = -2.6;
      T.armR = 2.6;
      T.mouth = 0.6;
      T.eyeSize = 1.2;

      // The ball: out from the spot, then into the net, off the keeper, or wide.
      let [x, y, z] = [shot.x * flown, 0.34 + (shot.y - 0.34) * flown + arc(flown) * 0.5, PENALTY.ballZ + (PENALTY.goalZ - PENALTY.ballZ) * flown];
      if (g.result === 'goal') {
        [y, z] = [Math.max(0.34, shot.y - after * after * 7), PENALTY.goalZ - 0.6];
        show(P.star, shot.x, shot.y + 0.6 + after, PENALTY.goalZ + 0.5, 1 + after, 1 - after / PENALTY.recover);
        T.headRx = 0.3; // beaten
        T.eyes = CLOSED;
        T.mouth = 0;
      } else if (g.result === 'save') {
        [x, y, z] = [shot.x + side * after * 1.5, Math.max(0.34, shot.y + after * 2 - after * after * 7), PENALTY.goalZ + 1.2 + after * 3];
        T.mouth = 0.9;
        T.eyes = CLOSED;
      } else if (g.result === 'miss') {
        [x, y, z] = [shot.x * (1 + after), shot.y + after * 2, PENALTY.goalZ - after * 6];
      }
      show(P.football, x, y, z, 0.34);
      P.football.rotation.x = shot.t * 14;
      break;
    }

    case 'hide-game': {
      const g = v.game;
      if (!g) break;
      const x = HIDE.spotX[g.spot];
      P.spots.forEach((spot, i) => {
        spot.visible = true;
        spot.rotation.z = g.wrong?.spot === i ? Math.sin(g.wrong.t * 40) * 0.08 : 0; // "not here" wobble
      });
      if (g.phase === 'found') {
        // Jumps out in front, delighted.
        T.x = x;
        T.z = 1.4;
        T.size = 0.8;
        T.y = arc(g.t / 0.6) * 0.8;
        T.armL = -2.6;
        T.armR = 2.6;
        T.mouth = 0.9;
        if (g.t > 0.3) T.eyes = CLOSED;
        show(P.star, x, 3.6 + g.t, 1.8, 1, 1 - g.t / HIDE.foundTime);
        break;
      }
      // Small enough to fit behind its hiding place.
      T.z = -1.3;
      T.size = 0.45;
      T.x = x;
      if (g.phase === 'hiding') {
        // Nobody sees where it goes: puffs of dust over every hiding place.
        m.root.visible = false;
        P.puffs.forEach((puff, i) => show(puff, HIDE.spotX[i], 2.9, 0.6, 1 + g.t, 1 - g.t / HIDE.hideTime));
      } else {
        // Pops up for a peek over the top.
        T.y = g.peek * 1.5;
        T.eyeSize = 1.15;
        T.mouth = g.peek > 0.5 ? 0.5 : 0;
      }
      break;
    }

    case 'simon-game': {
      const g = v.game;
      if (!g) break;
      const touched = g.fx?.kind === 'touch' && g.fx.t < 0.35 ? g.fx.part : null;
      const part = g.showing ?? touched;
      if (part === 'head') {
        T.armL = -2.9; // paws on its head
        T.armR = 2.9;
      } else if (part === 'tummy') {
        T.armL = 0.25; // paws on its tummy
        T.armR = -0.25;
        T.armLx = -0.7;
        T.armRx = -0.7;
        T.squash = -0.03;
      } else if (part === 'feet') {
        T.headRx = 0.45; // bends down to its toes
        T.squash = 0.12;
        T.armLx = -0.5;
        T.armRx = -0.5;
      }
      if (part) {
        const [x, y] = PART_AT[part];
        show(g.showing ? P.star : P.sparkle, x, y, 1.5, 0.9 * (1 + Math.sin(time * 14) * 0.12));
      }
      if (g.phase === 'copy' && !part) T.headRz = Math.sin(time * 2) * 0.05; // waiting, head tilting
      if (g.phase === 'wrong') {
        T.headRy = Math.sin(g.t * 14) * 0.35; // shakes its head
        T.mouth = 0.2;
      }
      if (g.phase === 'right') {
        T.y = arc(g.t / 0.5) * 0.4;
        T.eyes = CLOSED;
        T.mouth = 0.9;
      }
      break;
    }

    case 'match-game': {
      const fx = v.game?.fx;
      // Watching the cards below.
      T.headRx = 0.18;
      T.pupilY = -0.04;
      if (fx?.kind === 'match') {
        T.y = arc(fx.t / 0.45) * 0.4;
        T.armL = -2.5;
        T.armR = 2.5;
        T.eyes = CLOSED;
        T.mouth = 0.9;
        T.headRx = 0;
      } else if (fx?.kind === 'miss') {
        T.headRy = Math.sin(fx.t * 16) * 0.25; // "hmm, no"
        T.mouth = 0.15;
      }
      break;
    }

    case 'dress-game': {
      const fx = v.game?.fx;
      T.armL = -0.6;
      T.armR = 0.6;
      if (fx?.kind === 'wear') {
        // A little turn to show it off.
        const p = fx.t / 0.6;
        T.ry = Math.sin(p * Math.PI) * 0.8;
        T.y = arc(p) * 0.3;
        T.armL = -1.6;
        T.armR = 1.6;
        T.mouth = 0.7;
      }
      break;
    }

    case 'bath-game': {
      const g = v.game;
      if (!g) break;
      const using = g.rubbing && g.time - g.rubbing.at < 0.15 ? g.rubbing : null;
      P.tub.visible = true;
      T.y = 0.4; // sitting up in the tub
      T.armL = -1.15;
      T.armR = 1.15;
      // Mud shrinks as it is soaped, suds grow, drips hang on until towelled.
      for (const [zone, parts] of m.bathEntries) {
        const state = g.zones[zone];
        parts.dirt.forEach((spot) => {
          spot.visible = state.dirt > 0.05;
          spot.scale.copy(spot.userData.rest).multiplyScalar(0.4 + 0.6 * state.dirt);
        });
        parts.foam.forEach((cluster, i) => {
          cluster.visible = state.foam > 0.05;
          cluster.scale.setScalar(state.foam * (1 + Math.sin(time * 3 + i) * 0.06));
        });
        parts.drops.forEach((drop) => {
          drop.visible = state.wet > 0.05 && state.foam < 0.05;
          drop.scale.copy(drop.userData.rest).multiplyScalar(state.wet);
        });
      }
      if (using?.tool === 'shower') {
        T.eyes = CLOSED;
        T.headRx = 0.15;
        T.squash = Math.sin(time * 18) * 0.02;
        P.shower.forEach((drop, i) => {
          const p = (time * 1.6 + i / P.shower.length) % 1;
          show(drop, (i - 3.5) * 0.42, 6.2 - p * 3.6, 0.9, 0.5, 1 - p * 0.5);
        });
      } else if (using?.tool === 'soap') {
        T.eyes = CLOSED; // it tickles
        T.mouth = 0.6;
        T.squash = Math.sin(time * 30) * 0.03;
        if (using.zone === 'head') T.headRz = Math.sin(time * 10) * 0.08;
      } else if (using?.tool === 'towel') {
        T.eyes = CLOSED;
        T.headRy = Math.sin(time * 14) * 0.2;
      }
      if (g.clean) {
        T.y = 0.4 + Math.abs(Math.sin(g.t * 7)) * 0.25;
        T.armL = -2.6;
        T.armR = 2.6;
        T.mouth = 0.9;
        T.eyes = CLOSED;
        P.stars.forEach((star, i) => {
          const a = g.t * 4 + (i * TWO_PI) / 3;
          show(star, Math.cos(a) * 1.3, 3.2 + Math.sin(g.t * 5 + i) * 0.5, Math.sin(a) * 1.3, 0.5);
        });
      }
      break;
    }

    case 'paint-game': {
      const fx = v.game?.fx;
      // Arms out, so every part is easy to reach.
      T.armL = -0.9;
      T.armR = 0.9;
      if (fx?.kind === 'paint' && fx.t < 0.4) {
        T.squash = Math.sin(fx.t * 30) * 0.04; // it tickles
        T.eyes = CLOSED;
        T.mouth = 0.7;
      }
      break;
    }

    case 'piano-game': {
      const fx = v.game?.fx;
      // Swaying along, arms out like a conductor.
      T.rz = Math.sin(time * 3) * 0.04;
      T.armL = -1.4 + Math.sin(time * 3) * 0.3;
      T.armR = 1.4 + Math.sin(time * 3) * 0.3;
      if (fx?.kind === 'note' && fx.t < 0.45) {
        const ring = 1 - fx.t / 0.45;
        const across = fx.key - 3.5; // low notes to one side, high to the other
        T.mouth = 0.1 + 0.8 * ring;
        T.headRz = -across * 0.05;
        T.headRx = -0.12 * ring;
        T.squash = -0.05 * ring;
        T.eyes = fx.right ? CLOSED : 1;
        show(P.notes[fx.key % 2], across * 0.45, 4.4 + fx.t * 2, 1, 0.7, ring);
      }
      break;
    }

    case 'pop-game': {
      const g = v.game;
      if (!g) break;
      const fx = g.fx;
      T.mouth = 0.25 + 0.25 * Math.sin(time * 6) ** 2; // puffing
      T.headRx = -0.1;
      T.armR = 1.7;
      for (const bubble of g.bubbles) {
        const mesh = P.bubbles[bubble.id % P.bubbles.length];
        mesh.material = bubble.golden ? P.goldSoap : P.soap;
        show(mesh, bubble.x, bubble.y, 1.2, bubble.size * Math.min(1, 0.3 + bubble.age * 2));
      }
      const newest = g.bubbles.at(-1);
      if (newest) {
        T.pupilX = Math.max(-0.06, Math.min(0.06, newest.x * 0.04));
        T.pupilY = 0.04;
      }
      if (fx?.kind === 'pop' && fx.t < 0.3) {
        show(P.pow, fx.x, fx.y, 1.4, 0.5 + fx.t * 2.5, 1 - fx.t / 0.3);
        T.eyes = CLOSED;
        T.mouth = 0.8;
      }
      break;
    }

    case 'trampoline': {
      const count = Math.floor(t / CUES.bounce);
      const p = (t / CUES.bounce) % 1;
      P.trampoline.visible = true;
      T.y = 0.36 + arc(p) * 0.75;
      T.squash = p < 0.12 || p > 0.88 ? 0.12 : -0.04;
      // A full spin on every other bounce (eased, and not for reduced motion).
      T.ry = v.reducedMotion ? 0 : (Math.floor(count / 2) + (count % 2 ? easeInOut(p) : 0)) * TWO_PI;
      T.armL = -2.3;
      T.armR = 2.3;
      T.mouth = 0.7;
      T.eyeSize = 1.1;
      break;
    }

    case 'toot': {
      const u = t - CUES.toot;
      if (u < 0) {
        T.squash = 0.1;
        T.eyes = CLOSED;
        T.headRx = 0.15;
      } else {
        const puff = clamp01(u / 1.2);
        show(P.cloud, 1.0 + puff * 1.2, 0.7 + puff * 0.7, -0.2, 0.6 + puff * 1.2, 1 - puff);
        T.y = arc(u / 0.35) * 0.4;
        if (u < 0.6) {
          T.eyeSize = 1.35;
          T.mouth = 0.5;
        } else gigglePose(T, t);
      }
      break;
    }
  }

  // Pop-in when a pet appears (switching pets rebuilds the view): a small
  // anticipation dip, then an overshoot settle with a happy hop.
  if (v.intro < 1) {
    v.intro = Math.min(1, v.intro + dt / (v.reducedMotion ? 0.3 : 0.6));
    const p = v.intro;
    const scale = v.reducedMotion ? 0.96 + 0.04 * easeInOut(p) : 0.55 + 0.45 * easeOutBack(p, 2.2);
    T.size *= scale;
    T.y += Math.sin(p * Math.PI) * 0.35 * motion;
    T.ry += (1 - easeOutBack(p, 1.2)) * -0.7 * motion;
    T.squash += (p < 0.2 ? Math.sin((p / 0.2) * Math.PI) * 0.1 : 0) * motion;
  }

  // Heart/star burst (pooled sprites, deterministic scatter, no allocation).
  const burstAge = time - v.burstAt;
  if (burstAge >= 0 && burstAge < 1.15) {
    const count = v.reducedMotion ? 7 : P.burst.length;
    for (let i = 0; i < count; i++) {
      const life = 0.75 + seededUnit(v.burstSeed, i, 1) * 0.4;
      const p = burstAge / life;
      if (p >= 1) continue;
      const angle = seededUnit(v.burstSeed, i, 2) * TWO_PI;
      const speed = (0.7 + seededUnit(v.burstSeed, i, 3) * 1.5) * (0.35 + 0.65 * motion);
      const item = P.burst[(i + v.burstKind) % P.burst.length];
      show(item,
        T.x + Math.cos(angle) * speed * burstAge,
        T.y + 2.7 + Math.sin(angle) * speed * 0.55 * burstAge + burstAge * 1.1 - burstAge * burstAge * 1.6,
        1.05,
        (0.34 + seededUnit(v.burstSeed, i, 4) * 0.3) * Math.min(1, p * 5) * (1 - p * 0.35),
        envelope(p, 0.12, 0.45));
      item.material.rotation = (seededUnit(v.burstSeed, i, 5) - 0.5) * burstAge * 5 * motion;
    }
  }

  // Spoken-line / replay lip-sync shows in every pose except sleep and
  // eating/drinking, where the pose mouth wins.
  if (v.state !== 'sleeping' && v.state !== 'feed' && v.state !== 'milk') {
    T.mouth = Math.max(T.mouth, v.mouthSmooth * 0.95);
  }
  const S = v.cur ?? (v.cur = Object.fromEntries(Object.keys(T).map((key) => [key, { x: T[key], v: 0 }])));
  if (snap) for (const key in T) Object.assign(S[key], { x: T[key], v: 0 });
  else chase(S, T, dt);

  // Follow-through: the body stretches when it moves fast and squashes when it
  // lands; the head, arms, ears and tail trail a little behind the body.
  const rise = S.y.v;
  const slide = S.x.v;
  if (v.airborne && S.y.x < 0.03 && rise < -1.5) S.squash.v += Math.min(4, -rise * 0.6);
  v.airborne = S.y.x > 0.05;
  const squash = S.squash.x - Math.min(0.14, Math.abs(rise) * 0.03);
  const armLift = limit(-rise * 0.05, 0.4);

  m.root.position.set(S.x.x, S.y.x, S.z.x);
  m.root.rotation.set(S.rx.x, S.ry.x, S.rz.x);
  m.root.scale.set(1 + squash * 0.5, 1 - squash, 1 + squash * 0.5).multiplyScalar(S.size.x);
  m.head.position.y = 2.0 + S.headY.x;
  m.head.rotation.set(S.headRx.x + limit(rise * 0.03, 0.15), S.headRy.x, S.headRz.x - limit(slide * 0.05, 0.2));
  m.armL.rotation.set(S.armLx.x, 0, S.armL.x - armLift);
  m.armR.rotation.set(S.armRx.x, 0, S.armR.x + armLift);
  v.wagPhase += dt * 6 * S.wag.x;
  m.tail.rotation.set(limit(-rise * 0.06, 0.5), Math.sin(v.wagPhase) * 0.13, Math.cos(v.wagPhase) * 0.15 - limit(slide * 0.06, 0.3)); // elliptical wag
  // Ears flop in two axes, lagging head velocity; one ear twitches alone.
  for (let i = 0; i < m.ears.length; i++) {
    const ear = m.ears[i];
    ear.rotation.z = ear.userData.rest + S.ears.x + (i === 0 ? v.twitch : v.twitch * 0.25);
    ear.rotation.x = limit(S.headRx.v * 0.045 + rise * 0.05, 0.45);
  }
  for (const eye of m.eyes) eye.scale.set(S.eyeSize.x, S.eyes.x * S.eyeSize.x, 1);
  for (const pupil of m.pupils) pupil.position.set(S.pupilX.x, S.pupilY.x, 0.1);
  // Cheeks lag behind vertical motion and lift when the mouth opens wide.
  const cheekLag = limit(-rise * 0.02 - S.headY.v * 0.03, 0.06);
  for (const cheek of m.cheeks) {
    cheek.scale.copy(cheek.userData.rest).multiplyScalar(S.cheek.x);
    cheek.position.y = cheek.userData.restY + cheekLag + Math.max(0, S.mouth.x) * 0.02;
  }
  // Belly jiggle: the torso keeps wobbling a beat after the body settles.
  const jiggle = limit(S.squash.v * 0.012, 0.05);
  m.torso.scale.set(1 + jiggle, 1, 1 + jiggle * 0.8);
  // Whiskers tremble; the nose twitches with the ear (cat/bunny especially).
  for (const w of m.whiskers) w.rotation.z = w.userData.restZ + w.userData.side * (v.twitch * 0.35 + Math.sin(time * 7 + w.userData.restZ * 9) * 0.008);
  if (m.noseMesh) m.noseMesh.scale.copy(m.noseMesh.userData.rest).multiplyScalar(1 + v.twitch * 0.35);
  // Lip-sync shapes, not just scale: quiet = wide smile-open, mid = open,
  // loud = round "O". The jaw drops and the tongue/teeth join in as it opens.
  const open = Math.max(0, S.mouth.x);
  m.mouth.visible = open > 0.08;
  m.smile.visible = !m.mouth.visible;
  const shape = mouthShape(open, v.mouthShape ?? (v.mouthShape = {})); // reused scratch, no per-frame allocation
  m.mouth.scale.set(shape.wide, shape.tall, 1);
  m.mouth.position.y = 0.4 - shape.jaw;
  m.tongue.visible = open > 0.22;
  for (const tooth of m.teeth) tooth.visible = open > 0.3;
  m.sculpt?.update(S);
}

// A soft dark patch under the pet, so it looks planted on the floor.
// Two stacked radial gradients: a tight dark core (ambient occlusion where
// feet meet floor) inside a wide soft falloff. Returned as a group whose
// children carry their base opacity in userData for the frame loop.
function contactShadow() {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 256;
  const g = canvas.getContext('2d');
  const fade = g.createRadialGradient(128, 128, 0, 128, 128, 128);
  fade.addColorStop(0, 'rgba(52, 30, 18, 0.85)');
  fade.addColorStop(0.45, 'rgba(52, 30, 18, 0.42)');
  fade.addColorStop(1, 'rgba(52, 30, 18, 0)');
  g.fillStyle = fade;
  g.fillRect(0, 0, 256, 256);
  const map = new THREE.CanvasTexture(canvas);
  const group = new THREE.Group();
  for (const [w, d, opacity, y] of [[4.1, 3.1, 0.5, 0.015], [2.5, 1.9, 0.62, 0.025]]) {
    const patch = new THREE.Mesh(
      new THREE.PlaneGeometry(w, d),
      new THREE.MeshBasicMaterial({ map, transparent: true, depthWrite: false, opacity }),
    );
    patch.rotation.x = -Math.PI / 2;
    patch.position.y = y;
    patch.userData.baseOpacity = opacity;
    group.add(patch);
  }
  group.position.set(0, 0, 0.1);
  return group;
}

// Light bouncing in from all around, as in a photo studio. This is what makes
// the eyes glint and the fur look soft rather than flat. It is costly to make,
// so each renderer makes it once and every scene shares it.
function studioLight(renderer) {
  const studio = new RoomEnvironment();
  const pmrem = new THREE.PMREMGenerator(renderer);
  const light = pmrem.fromScene(studio, 0.04).texture;
  pmrem.dispose();
  disposeScene(studio);
  return light;
}

function createScene(pet, light) {
  const scene = new THREE.Scene();
  scene.environment = light;
  scene.environmentIntensity = 0.72;

  // Three-point studio rig: warm key (the only shadow caster), cool rim
  // from behind for a fur edge-light, soft frontal fill, and a hemisphere
  // wash so shadowed fur keeps colour instead of going grey.
  const key = new THREE.DirectionalLight('#fff0da', 2.6);
  key.position.set(3.2, 8.5, 5.5);
  key.castShadow = true;
  key.shadow.mapSize.set(1024, 1024); // startup/low-end perf; contact shadow carries softness
  Object.assign(key.shadow.camera, { left: -6, right: 6, top: 6, bottom: -6, near: 1, far: 30 });
  key.shadow.radius = 7;
  key.shadow.bias = -0.0004;
  key.shadow.normalBias = 0.02;
  scene.add(key);

  const rim = new THREE.DirectionalLight('#bcd9ff', 2.1);
  rim.position.set(-4.5, 5, -5.5);
  scene.add(rim);

  const fill = new THREE.DirectionalLight('#ffe9f2', 0.55);
  fill.position.set(-3.5, 2.5, 6);
  scene.add(fill);

  scene.add(new THREE.HemisphereLight('#fff6e8', '#8a6a52', 0.5));

  const floor = new THREE.Mesh(new THREE.PlaneGeometry(30, 30), new THREE.ShadowMaterial({ opacity: 0.17 }));
  floor.rotation.x = -Math.PI / 2;
  floor.receiveShadow = true;
  const shadow = contactShadow();
  scene.add(floor, shadow);

  const model = buildPet(pet);
  scene.add(model.root, model.props);

  const camera = new THREE.PerspectiveCamera(30, 1, 0.1, 100);
  return { scene, camera, model, shadow };
}

// Pull the camera back far enough to fit the pet, ears and all, at any screen shape.
// `far` (0 to 1) pulls back further still, for games that need more room.
function frame(camera, aspect, far = 0) {
  const distance = 11.2 * Math.max(1, 0.62 / aspect) * (1 + far * 0.7);
  camera.aspect = aspect;
  camera.position.set(0, 3.1 + far, distance);
  camera.lookAt(0, 2.45 + far * 1.3, 0);
  camera.updateProjectionMatrix();
}

function newRenderer() {
  const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap; // PCFSoft removed in this three.js
  renderer.toneMapping = THREE.NeutralToneMapping; // keeps bright colours true instead of washing them out
  renderer.toneMappingExposure = 1.06;
  return renderer;
}

const newViewState = () => ({
  state: 'idle', detail: null, game: null, t: 0, time: 0, mouth: 0, mouthSmooth: 0,
  look: { x: 0, y: 0 }, lookSmooth: { x: 0, y: 0 },
  wagPhase: 0, far: 0, cur: null, target: null, airborne: false,
  blinkAt: 2.5, glance: { x: 0, y: 0 }, glanceUntil: 1.5,
  intro: 1, // 1 = settled; live views start at 0 for the pop-in (thumbnails stay settled)
  seed: 2.3, reducedMotion: false,
  burstAt: -10, burstSeed: 1, burstKind: 0,
});

function disposeScene(scene) {
  scene.traverse((item) => {
    item.geometry?.dispose();
    item.material?.map?.dispose();
    item.material?.dispose();
  });
}

// Still pictures of each pet for the picker, as { id: dataURL }.
export function renderThumbnails(pets, width = 240, height = 300) {
  const renderer = newRenderer();
  renderer.setSize(width, height, false);
  const images = {};
  const light = studioLight(renderer);
  for (const pet of pets) {
    const { scene, camera, model } = createScene(pet, light);
    frame(camera, width / height);
    pose(model, newViewState(), 0, true);
    renderer.render(scene, camera);
    images[pet.id] = renderer.domElement.toDataURL('image/png');
    disposeScene(scene);
  }
  light.dispose();
  renderer.dispose();
  renderer.forceContextLoss();
  return images;
}

// Put a live, animated pet inside `container`. Throws if 3D is unavailable.
export function createPetView(container, pet) {
  const renderer = newRenderer();
  let sharpness = Math.min(window.devicePixelRatio, 2);
  renderer.setPixelRatio(sharpness);
  const light = studioLight(renderer);
  const { scene, camera, model, shadow } = createScene(pet, light);
  const canvas = renderer.domElement;
  container.replaceChildren(canvas);

  const v = newViewState();
  v.intro = 0; // pop in with a hop when this pet appears
  v.seed = Math.random() * 10;
  v.reducedMotion = prefersReducedMotion();
  const motionQuery = typeof window !== 'undefined' && window.matchMedia
    ? window.matchMedia('(prefers-reduced-motion: reduce)') : null;
  const onMotionChange = (event) => { v.reducedMotion = event.matches; };
  motionQuery?.addEventListener?.('change', onMotionChange);
  const raycaster = new THREE.Raycaster();
  model.sculpt?.feel(raycaster);

  // kind: 0 = mixed stars/hearts/sparkles, 1 = hearts first, 2 = sparkles first.
  function startBurst(kind = 0, delay = 0) {
    v.burstKind = kind;
    v.burstSeed = (v.burstSeed * 31 + 17) % 100000;
    v.burstAt = v.time + delay;
  }
  const painted = {};

  let ticker = null;

  function step(dt, snap = false) {
    dt = Math.max(0, dt);
    if (dt > 0) ticker?.(dt);
    v.t += dt;
    v.time += dt;
    pose(model, v, dt, snap);
    // The shadow stays under the pet, shrinking and fading the higher it is.
    const body = model.root;
    const height = clamp01(body.position.y / 2.5);
    shadow.position.set(body.position.x, 0, body.position.z + 0.1);
    shadow.scale.setScalar(body.scale.x * (1 - height * 0.45));
    for (const patch of shadow.children) {
      patch.material.opacity = body.visible ? patch.userData.baseOpacity * (1 - height * 0.65) : 0;
    }

    const far = v.state === 'playing' ? (GAME_ZOOM[v.detail] ?? 0) : 0;
    if (far !== v.far) {
      const next = v.far + (far - v.far) * (1 - Math.exp(-dt * 4));
      v.far = Math.abs(far - next) < 0.002 ? far : next;
      frame(camera, camera.aspect, v.far);
    }
    renderer.render(scene, camera);
  }

  function resize() {
    const { clientWidth: width, clientHeight: height } = container;
    if (!width || !height) return;
    renderer.setSize(width, height, false);
    frame(camera, width / height, v.far);
    step(0);
  }
  const observer = new ResizeObserver(resize);
  observer.observe(container);
  resize();
  step(0, true);

  // Smooth motion matters more than sharp edges: if frames are taking too long,
  // draw at a lower resolution. Checked once a second; it never goes back up.
  let last = performance.now();
  let frames = 0;
  let since = last;
  renderer.setAnimationLoop((now) => {
    // The first frame's clock can read earlier than the moment the view was
    // made. Time must never run backwards: the springs would fly apart.
    step(Math.max(0, Math.min(0.05, (now - last) / 1000)));
    last = now;
    if (++frames === 60) {
      const average = (now - since) / frames;
      if (average > 22 && model.sculpt?.thin()) {
        // A thinner coat first: it is hardly noticed, and frees the most time.
      } else if (average > 22 && sharpness > 1) {
        sharpness = Math.max(1, sharpness - 0.25);
        renderer.setPixelRatio(sharpness);
        resize();
      }
      frames = 0;
      since = now;
    }
  });

  return {
    // `detail` is the part poked (reacting) or the button pressed (acting).
    setState(state, detail = null) {
      const waking = v.state === 'sleeping' && state === 'idle';
      Object.assign(v, { state, detail, t: 0 });
      // Celebrations that go with the moment (pooled, reduced-motion aware).
      if (waking) startBurst(2);
      else if (state === 'reacting' && detail === 'belly') startBurst(1);
      else if (state === 'reacting' && detail === 'cheer') startBurst(0);
      else if (state === 'reacting' && detail === 'feet') startBurst(0);
      else if (state === 'acting' && detail === 'dance') startBurst(0, 0.15);
      else if (state === 'acting' && detail === 'feed') startBurst(1, CUES.gulp + 0.3);
      else if (state === 'acting' && detail === 'pie') startBurst(1, CUES.pieHit + 1.3);
      // Forget whole turns left over from a spin, so the pet doesn't unwind them.
      v.cur.ry.x = ((((v.cur.ry.x + Math.PI) % TWO_PI) + TWO_PI) % TWO_PI) - Math.PI;
      step(0);
    },
    // Loudness 0..1; smoothed (fast attack, slow release) in the frame loop.
    // Safe to pass unbound, as the voice player does.
    setMouth(level) {
      v.mouth = clampUnit(level);
    },
    // A burst of hearts/stars around the pet. kind: 'hearts' (heart-led) | 'stars'/'mixed'.
    burst(kind = 'mixed') {
      startBurst(kind === 'hearts' ? 1 : kind === 'stars' ? 0 : 0);
      step(0);
    },
    // Replay the pop-in (e.g. if a caller ever reuses one view per pet).
    popIn() {
      v.intro = 0;
      step(0);
    },
    // Override the device preference; pass null to follow the device again.
    setReducedMotion(reduced) {
      v.reducedMotion = reduced === null ? prefersReducedMotion() : Boolean(reduced);
      step(0);
    },
    // The current mini-game's state, for the pet to act out.
    setGame(game) {
      v.game = game;
    },
    // Call `fn(dt)` before every frame is drawn.
    setTicker(fn) {
      ticker = fn;
    },
    // Paint whatever part of the pet is under this screen point. Returns the
    // name of the region painted, or null if nothing paintable is there.
    paint(clientX, clientY, color) {
      const rect = canvas.getBoundingClientRect();
      const point = new THREE.Vector2(((clientX - rect.left) / rect.width) * 2 - 1, -((clientY - rect.top) / rect.height) * 2 + 1);
      raycaster.setFromCamera(point, camera);
      if (model.sculpt) {
        const region = model.sculpt.regionAt(raycaster);
        if (!region) return null;
        model.paintable[region].color.set(color);
        painted[region] = color;
        return region;
      }
      for (const hit of raycaster.intersectObject(model.root, true)) {
        const region = hit.object.userData.paint; // eyes, nose and the like have none: look behind them
        let shown = Boolean(region);
        for (let item = hit.object; item && shown; item = item.parent) shown = item.visible;
        if (!shown) continue;
        model.paintable[region].color.set(color);
        painted[region] = color;
        return region;
      }
      return null;
    },
    // The colours the pet has been painted, as { region: colour }.
    getPaint() {
      return { ...painted };
    },
    setPaint(colors) {
      for (const [region, color] of Object.entries(colors)) {
        if (!model.paintable[region]) continue;
        model.paintable[region].color.set(color);
        painted[region] = color;
      }
      step(0);
    },
    // Back to the colours it was born with.
    clearPaint() {
      for (const region of Object.keys(painted)) {
        model.paintable[region].color.set(model.paintable[region].userData.original);
        delete painted[region];
      }
      step(0);
    },
    // Where a line from this screen point meets an upright wall `z` units from
    // the pet's home spot: { x, y } in the pet's own units.
    aim(clientX, clientY, z) {
      const rect = canvas.getBoundingClientRect();
      const point = new THREE.Vector2(((clientX - rect.left) / rect.width) * 2 - 1, -((clientY - rect.top) / rect.height) * 2 + 1);
      raycaster.setFromCamera(point, camera);
      const hit = raycaster.ray.intersectPlane(new THREE.Plane(new THREE.Vector3(0, 0, 1), -z), new THREE.Vector3());
      return hit ? { x: hit.x, y: hit.y } : { x: 0, y: 0 };
    },
    // How far left or right of the pet's home spot this screen point is, in the pet's own units.
    worldX(clientX) {
      const rect = canvas.getBoundingClientRect();
      const across = ((clientX - rect.left) / rect.width) * 2 - 1;
      return across * Math.tan(THREE.MathUtils.degToRad(camera.fov / 2)) * camera.position.z * camera.aspect;
    },
    // Where the pet should look: x and y from -1 to 1, y up.
    setLook(x, y) {
      const target = lookTarget(x, y); // unit circle + dead zone; smoothed in pose()
      v.look.x = target.x;
      v.look.y = target.y;
    },
    // What the pet is wearing: { head, eyes, neck }, each an item's id or null.
    setOutfit(outfit) {
      for (const [slot, items] of Object.entries(model.wardrobe)) {
        for (const [id, item] of Object.entries(items)) item.visible = outfit[slot] === id;
      }
      step(0);
    },
    // What is under this screen point: 'head', 'belly', 'tail', 'feet', a boxing pad ('pad0'…),
    // a bubble ('bubble0'…), a hiding place ('spot0'…) or null.
    pick(clientX, clientY) {
      const rect = canvas.getBoundingClientRect();
      const point = new THREE.Vector2(((clientX - rect.left) / rect.width) * 2 - 1, -((clientY - rect.top) / rect.height) * 2 + 1);
      raycaster.setFromCamera(point, camera);
      for (const hit of raycaster.intersectObjects([model.root, model.props], true)) {
        let zone = null;
        let shown = true;
        for (let item = hit.object; item; item = item.parent) {
          zone ??= item.userData.zone;
          shown &&= item.visible;
        }
        if (zone && shown) return zone;
      }
      // The sculpted skin reaches a little past the simple shapes.
      return model.sculpt?.regionAt(raycaster)?.split(':')[0] ?? null;
    },
    step,
    dispose() {
      motionQuery?.removeEventListener?.('change', onMotionChange);
      renderer.setAnimationLoop(null);
      observer.disconnect();
      disposeScene(scene);
      light.dispose();
      renderer.dispose();
      renderer.forceContextLoss();
      canvas.remove();
    },
  };
}
