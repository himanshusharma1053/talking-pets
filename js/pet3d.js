// The 3D pet: builds a plush-toy model for each pet and animates it.

import * as THREE from '../vendor/three.module.js';
import { RoomEnvironment } from '../vendor/RoomEnvironment.js';
import { ACTIONS, CUES, SCENES, clampUnit, envelope, easeOutBack, easeInOut, hopPose, smoothLevel, blinkAmount, blinkInterval, lookTarget, seededUnit, mouthShape, MOOD_KEYS, moodPose, SURPRISES, surprisePose, idlePose, lagPose, pokePose, dancePose, trampolinePose, talkPose, particlePose, burstPose, createTalkEnvelope, talkEnvelope, visemePose, morphPose, squashScales, createSecondaryState, stepSecondary, roomScene, sceneLighting, adaptiveDpr, initialQuality } from './actions.js';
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
  headRx: [20, 0.72],
  headRy: [20, 0.72],
  headRz: [20, 0.72],
  armL: [18, 0.7],
  armR: [18, 0.7],
  armLx: [24, 0.75],
  armRx: [24, 0.75],
  squash: [22, 0.58],
  rz: [15, 0.7],
  eyeSize: [22, 0.7],
  cheek: [20, 0.62],
  eyes: [50, 1],
  mouth: [42, 0.9],
  pupilX: [30, 0.85],
  pupilY: [30, 0.85],
  headY: [17, 0.62], // gentle bobbing, trails the body a little
  wag: [8, 1],
  ears: [12, 0.48], // floppy, but settles like real ears
  brow: [18, 0.7],
  browTilt: [18, 0.7],
  lid: [30, 0.9],
  earDroop: [10, 0.65],
  smile: [16, 0.65], // expression morphs: soft overshoot, never snap
  jaw: [38, 0.85], // jaw tracks syllables closely, slight settle
  wideW: [20, 0.8],
  roundW: [20, 0.8],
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

// Copy a pure pokePose (actions.js) onto the pose targets. Ears/brow/lid
// layer over the defaults already in T; everything else replaces them.
function applyPokePose(T, zone, t, reducedMotion, scratch) {
  const p = pokePose(zone, t, { reducedMotion }, scratch);
  T.y = p.y; T.x = p.x; T.rz = p.rz; T.squash = p.squash;
  T.headRx = p.headRx; T.headRy = p.headRy; T.headRz = p.headRz; T.headY = p.headY;
  T.armL = p.armL; T.armR = p.armR;
  T.mouth = p.mouth; T.eyeSize = p.eyeSize; T.eyes = p.eyes; T.wag = p.wag;
  T.ears += p.ears; T.brow += p.brow; T.lid = Math.max(T.lid, p.lid);
  T.smile = Math.max(T.smile, p.smile ?? 0); T.jaw = Math.max(T.jaw, p.jaw ?? 0);
  if (p.cheek) T.cheek = Math.max(T.cheek, p.cheek);
  return p;
}

// Giggling: eyes squeezed shut, mouth open, whole body shaking with it.
function gigglePose(T, t) {
  T.eyes = CLOSED;
  T.mouth = 0.8;
  T.squash = Math.sin(t * 30) * 0.05;
  T.headRz += Math.sin(t * 15) * 0.05;
  T.cheek = 1.25;
  T.smile = 0.9; T.jaw = 0.65;
}

// Adaptive-quality sampling (pure, so tests can drive it): feed each
// animation frame's timestamp, get back an average frame time (ms) once
// a ~1s window completes, or null while still sampling. A single long
// gap (>250ms) is a hidden tab / long stall returning, not a frame-rate
// sample, so it restarts the window. But REPEATED long gaps are a slow
// device rendering below ~4fps: the old loop reset the window on every
// such gap, so thin()/DPR step-down could never trigger on exactly the
// devices that need it most. Two long gaps in a row therefore complete
// a window with that gap as the average, and the caller steps quality
// down (and again on the next pair, until playable or floored).
export function qualityWindowAverage(state, now) {
  if (!Number.isFinite(now)) return null;
  if (state.last == null) {
    state.last = now;
    state.since ??= now;
    return null;
  }
  const gap = now - state.last;
  state.last = now;
  if (gap <= 0) return null; // clock never runs backwards into a sample
  if (gap > 250) {
    state.frames = 0;
    state.since = now;
    state.longGaps = (state.longGaps ?? 0) + 1;
    if (state.longGaps >= 2) {
      state.longGaps = 0;
      return gap;
    }
    return null;
  }
  state.longGaps = 0;
  state.frames = (state.frames ?? 0) + 1;
  const elapsed = now - (state.since ?? now);
  if (elapsed < 1000 || state.frames < 3) return null;
  const average = elapsed / state.frames;
  state.frames = 0;
  state.since = now;
  return average;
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

// Where each part the pet points to in Copy me is: [x, y].
const PART_AT = { head: [0, 3.2], tummy: [0, 1.25], feet: [0, 0.35] };

// Hat seating overrides per pet (head-local pos/scale), applied in
// buildPet over the shared defaults. Dumpling (panda) only for now —
// see the seating note where this is applied.
export const HAT_SEATS = {
  panda: {
    partyhat: { pos: [0.16, 1.7, 0], scale: [1.15, 1.15, 1.15] },
    crown: { pos: [0, 1.72, 0], scale: [1.25, 1.25, 1.25] },
    tophat: { pos: [0, 1.74, 0], scale: [1.2, 1.2, 1.2] },
    cap: { pos: [0, 1.5, 0], scale: [1.12, 1.02, 1.12] },
    wizard: { pos: [0, 1.7, 0], scale: [1.15, 1.15, 1.15] },
    flower: { pos: [0.66, 1.6, 0.48], scale: [1.3, 1.3, 1.3] },
  },
};

// Cap peak (brim) geometry, cap-group local. PO blocker: the old peak
// (centre z 0.9, z-radius 0.45, flat) reached z=1.35 at eye height and
// read as a blue band over the eyes, worst on Dumpling. The peak is now
// shorter (front z≈1.08), narrower, lifted and tilted up at the front,
// so its underside stays well above the eye line (head-local y≈0.98)
// at both the default seat and Dumpling's raised seat.
export const CAP_PEAK = { pos: [0, 0.1, 0.8], radius: 0.5, scale: [0.88, 0.12, 0.56], tilt: -0.22 };
export const CAP_SEAT_Y = 1.34; // default cap group height, head-local

// Sculpted paw centres (root space, +x side) and the arm bind each
// sculpt was skinned in: `bind` is the spec's face.armBind and `out`
// the per-arm outward delta sculpt.js applySculpt subtracts from it
// ([left, right]), so the bind rotation of an arm pivot is
// side * (bind - out[side < 0 ? 0 : 1]). Mirrored from the prim specs
// (js/sculpt.js, js/sculpt-prims-a.js, js/sculpt-prims-b.js) — pet3d
// must not import the lazy sculpt chain just to seat the gloves, so
// keep this table in step if a paw prim or armBind moves.
export const SCULPT_PAWS = {
  // Biscuit is quadruped: the "paw" is a front paw on the floor and
  // the arm pivot is his front-leg shoulder (see buildPet), so the
  // glove rides the front paw and punches lift the whole front leg.
  dog: { paw: [0.52, 0.24, 0.55], bind: 0.35, out: [0, 0], pivot: [0.54, 1.6, 0.36] },
  cat: { paw: [0.48, 1.06, 0.64], bind: 0.18, out: [-0.1, -0.1] },
  tangelo: { paw: [0.72, 0.88, 0.42], bind: 0.32, out: [0.02, -0.16] },
  bunny: { paw: [0.3, 1.0, 0.6], bind: 0.3, out: [-0.07, -0.07] },
  panda: { paw: [0.57, 0.94, 0.58], bind: 0.35, out: [0.17, 0.17] },
  fox: { paw: [0.29, 1.02, 0.58], bind: 0.14, out: [-0.03, 0.07] },
};
// Shoulder pivots in buildPet (torso space = root space).
const ARM_PIVOT = [0.74, 1.72, 0.05];

// Where a boxing glove must sit in arm-pivot space to ride ON the
// sculpted paw. The skin moves a paw vertex by
// R(current) · R(bind)⁻¹ about the pivot; a glove child of the pivot
// moves by R(current) about it, so glove-local =
// R(bind)⁻¹ · (paw − pivot) tracks the paw at every pose angle
// (guard, punch, bounce). The old shared local (0, −0.76, 0) is the
// built-in model's paw: on a sculpt it floated outboard and behind
// the real paw (z 0.05 vs the paw's 0.42–0.68), visibly detached.
// Returns null for a pet with no sculpt paw on record.
export function gloveLocalPosition(petId, side) {
  const spec = SCULPT_PAWS[petId];
  if (!spec || (side !== -1 && side !== 1)) return null;
  const bindRot = side * (spec.bind - spec.out[side < 0 ? 0 : 1]);
  const pivot = spec.pivot ?? ARM_PIVOT; // Biscuit's front-leg shoulder differs
  const rel = [side * spec.paw[0] - side * pivot[0], spec.paw[1] - pivot[1], spec.paw[2] - pivot[2]];
  const cos = Math.cos(-bindRot);
  const sin = Math.sin(-bindRot);
  return [cos * rel[0] - sin * rel[1], sin * rel[0] + cos * rel[1], rel[2]];
}

// Seat both gloves on the sculpted paws (gloves[0] is the left arm's,
// as pushed in buildPet). Slightly elongated along the arm so the
// glove swallows the paw instead of perching on its end.
function seatGlovesOnSculptPaws(model, petId) {
  const gloves = model?.P?.gloves ?? [];
  [-1, 1].forEach((side, i) => {
    const local = gloveLocalPosition(petId, side);
    if (!local || !gloves[i]) return;
    gloves[i].position.set(...local);
    // blob() bakes the 0.3 radius into scale over a unit sphere, so
    // the elongation multiplies that radius — setting scale to ~1
    // would inflate the glove to a 2-unit ball.
    gloves[i].scale.set(0.3 * 1.05, 0.3 * 1.15, 0.3 * 1.05);
  });
}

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
  canvas.width = canvas.height = 512;
  const g = canvas.getContext('2d');
  g.fillStyle = '#efe9e0';
  g.fillRect(0, 0, 512, 512);
  for (let i = 0; i < 15000; i++) {
    const clump = Math.floor(i / 26); // strands grow in clumps, leaning together
    const x = (seededUnit(11, clump, 1) * 0.92 + seededUnit(7, i, 1) * 0.08) * 512;
    const y = (seededUnit(11, clump, 2) * 0.92 + seededUnit(7, i, 2) * 0.08) * 512;
    const len = 9 + seededUnit(7, i, 3) * 17;
    const lean = (seededUnit(11, clump, 3) - 0.5) * 7 + (seededUnit(7, i, 4) - 0.5) * 2.5;
    const shade = 178 + Math.floor(seededUnit(7, i, 5) * 74); // darker roots…
    g.strokeStyle = `rgba(${shade},${shade - 6},${shade - 16},${0.14 + seededUnit(7, i, 6) * 0.3})`;
    g.lineWidth = seededUnit(7, i, 7) < 0.1 ? 2 : 1;
    g.beginPath();
    g.moveTo(x, y);
    g.quadraticCurveTo(x + lean, y + len * 0.55, x + lean * 1.6, y + len);
    g.stroke();
  }
  furTexture = new THREE.CanvasTexture(canvas);
  furTexture.wrapS = furTexture.wrapT = THREE.RepeatWrapping;
  furTexture.repeat.set(2.4, 2.4);
  furTexture.anisotropy = 8;
  furTexture.colorSpace = THREE.SRGBColorSpace;
  return furTexture;
}

// Procedural iris: radial fibres, a dark limbal ring and a darker collar
// around the pupil. One small canvas per pet colour.
function irisTexture(color) {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 128;
  const g = canvas.getContext('2d');
  const base = new THREE.Color(color);
  const dark = `#${base.clone().multiplyScalar(0.42).getHexString()}`;
  const light = `#${base.clone().lerp(new THREE.Color('#ffffff'), 0.5).getHexString()}`;
  const grad = g.createRadialGradient(64, 64, 8, 64, 64, 64);
  grad.addColorStop(0, dark);
  grad.addColorStop(0.45, `#${base.getHexString()}`);
  grad.addColorStop(0.85, light);
  grad.addColorStop(1, dark); // limbal ring
  g.fillStyle = grad;
  g.fillRect(0, 0, 128, 128);
  for (let i = 0; i < 260; i++) {
    const a = seededUnit(23, i, 1) * Math.PI * 2;
    const r0 = 14 + seededUnit(23, i, 2) * 18;
    const r1 = 48 + seededUnit(23, i, 3) * 14;
    g.strokeStyle = i % 3 ? 'rgba(255,255,255,0.20)' : 'rgba(0,0,0,0.26)';
    g.lineWidth = 1;
    g.beginPath();
    g.moveTo(64 + Math.cos(a) * r0, 64 + Math.sin(a) * r0);
    g.lineTo(64 + Math.cos(a + (seededUnit(23, i, 4) - 0.5) * 0.14) * r1, 64 + Math.sin(a) * r1);
    g.stroke();
  }
  const map = new THREE.CanvasTexture(canvas);
  map.colorSpace = THREE.SRGBColorSpace;
  return map;
}

function buildPet(pet) {
  const c = pet.colors;
  // Fur-look plush: strand texture + bump + a sheen rim (MeshPhysicalMaterial
  // sheen is what sells soft toy fur under a key light). Shared materials,
  // so the extra shading cost is per-pixel, not per-mesh setup.
  const furMap = getFurTexture();
  const plush = (color, softness = 0.6) => new THREE.MeshPhysicalMaterial({
    // Low bump + low env: the strand map should read as soft pile, not
    // speckle, and the white studio env must not flatten the key light.
    color, map: furMap, bumpMap: furMap, bumpScale: 0.032,
    roughness: 0.94, sheen: softness * 0.85, sheenRoughness: 0.68,
    // Warm sheen toward cream fakes light scattering through guard hairs;
    // kept well short of white so pale coats keep their own colour.
    sheenColor: new THREE.Color(color).lerp(new THREE.Color('#ffe9c9'), 0.42),
    specularIntensity: 0.2, envMapIntensity: 0.24,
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
    iris: new THREE.MeshPhysicalMaterial({ map: irisTexture(c.iris), roughness: 0.22, clearcoat: 0.8, clearcoatRoughness: 0.18, envMapIntensity: 0.9 }),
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
  // Biscuit (quadruped): this group is his HIND paws, wider than and
  // behind the front paws (which ride the arm pivots below), matching
  // the sculpt prims so poke/paint proxies land on the visible paws.
  const footX = pet.id === 'dog' ? 0.68 : 0.42;
  const footZ = pet.id === 'dog' ? -1.65 : 0; // added to every foot z below
  sides((s) => {
    blob(feet, M.feet ?? M.limb, 0.34, [s * footX, 0.2, 0.3 + footZ], [1, 0.6, 1.35]);
    blob(feet, M.feet ?? M.limb, 0.3, [s * footX, 0.3, 0.12 + footZ], [0.92, 0.72, 1.05]); // ankle mound
    for (const toe of [-0.17, 0, 0.17]) {
      blob(feet, M.feet ?? M.limb, 0.115, [s * footX + toe, 0.2, 0.74 - Math.abs(toe) * 0.4 + footZ], [1, 0.92, 1.05]);
      if (pet.id !== 'penguin' && pet.id !== 'unicorn') {
        blob(feet, M.pad, 0.052, [s * footX + toe, 0.17, 0.85 - Math.abs(toe) * 0.4 + footZ], [1, 0.95, 0.45]); // toe bean
      }
    }
    if (pet.id !== 'penguin' && pet.id !== 'unicorn') {
      blob(feet, M.pad, 0.13, [s * footX, 0.16, 0.75 + footZ], [1.15, 0.8, 0.4]); // main pad, peeking at the front
    }
  });

  const tail = group(root, pet.id === 'dog' ? [0.18, 1.95, -2.1] : [0, 0.75, -0.65], 'tail'); // Biscuit: pivot on the rump
  const tube = (points, radius, material = M.fur) => {
    const curve = new THREE.CatmullRomCurve3(points.map((p) => new THREE.Vector3(...p)));
    add(tail, new THREE.Mesh(new THREE.TubeGeometry(curve, 32, radius, 12), material));
    blob(tail, material, radius, points.at(-1));
  };
  if (pet.id === 'cat' || pet.id === 'tangelo') {
    tube([[0, 0, 0], [0.55, 0.05, -0.3], [1.0, 0.5, -0.35], [1.0, 1.1, -0.25], [0.75, 1.45, -0.15]], 0.14);
    for (const [x, y, z] of [[0.98, 0.62, -0.34], [1.0, 0.95, -0.29], [0.88, 1.28, -0.2]]) blob(tail, M.dark, 0.15, [x, y, z], [1, 0.55, 1]); // tail rings
    blob(tail, pet.id === 'cat' ? M.dark : M.fur, 0.15, [0.75, 1.48, -0.15]); // Miso dark tip, Tangelo orange
  }
  if (pet.id === 'dog') {
    // Quadruped tail curving up behind the hindquarters, out to the
    // pet's left so the tip peeks past the ear from the front.
    tube([[0, 0, 0], [0.44, 0.67, -0.32], [0.9, 1.13, -0.28]], 0.17);
    blob(tail, M.belly, 0.18, [0.96, 1.23, -0.24]); // pale tip
  }
  // Bunny/panda puffs peek out at the pet-left (+x) hip, mirroring the
  // sculpt prims: centred behind the body the tail zone was occluded
  // by the torso/hip proxies and no front tap could ever reach it.
  // These blobs are the pick() proxy once the sculpt hides them, so
  // they sit on the visible crescent, a touch larger for small fingers.
  if (pet.id === 'bunny') { blob(tail, M.belly, 0.34, [0.96, 0.07, 0.09]); blob(tail, M.belly, 0.22, [1.06, 0.24, 0.14]); blob(tail, M.belly, 0.18, [0.84, -0.12, 0.2]); } // cotton fluff
  if (pet.id === 'panda') { blob(tail, M.belly, 0.28, [0.92, 0.05, 0.05]); blob(tail, M.belly, 0.18, [1.0, 0.2, 0.1]); } // white puff, as sculpted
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
  let bellyPatch;
  let chestPatch;
  if (pet.id === 'dog') {
    // Quadruped barrel: chest under the head, body running back to
    // the hips, hind legs planted under the thighs. This is both the
    // primitive fallback body and the sculpt's tap/paint proxy, so it
    // mirrors the sculpt prims in js/sculpt.js.
    blob(torso, M.fur, 0.72, [0, 1.8, 0.02], [1, 0.92, 0.95]); // chest
    blob(torso, M.fur, 0.72, [0, 1.64, -0.75], [1.02, 0.98, 1.65]); // barrel
    blob(torso, M.fur, 0.74, [0, 1.7, -1.7], [1.05, 0.98, 0.9]); // hips/rump
    bellyPatch = blob(torso, M.belly, 0.55, [0, 1.3, 0.32], [0.85, 1.05, 0.8]); // pale chest/belly
    chestPatch = blob(torso, M.belly, 0.45, [0, 1.72, 0.42], [0.9, 1, 0.7]); // chest bib
    sides((s) => {
      blob(torso, M.fur, 0.4, [s * 0.55, 1.62, 0.14], [0.85, 1.1, 1]); // shoulder mounds
      blob(torso, M.fur, 0.42, [s * 0.64, 1.32, -1.66], [0.85, 1.25, 1.1]); // thighs
      blob(torso, M.limb, 0.27, [s * 0.68, 0.68, -1.6], [0.95, 2.1, 0.95]); // hind legs
    });
    // Throat ruff where the head meets the chest.
    const ruff = add(torso, new THREE.Mesh(new THREE.TorusGeometry(0.52, 0.2, 18, 40), M.fur), [0, 2.05, 0.1], [Math.PI / 2 - 0.35, 0, 0]);
    ruff.scale.set(1.05, 0.92, 0.75);
  } else {
    const outline = [[0.02, 0.3], [0.5, 0.33], [0.8, 0.62], [0.88, 1.0], [0.8, 1.45], [0.62, 1.85], [0.45, 2.08], [0.02, 2.2]];
    const profile = new THREE.SplineCurve(outline.map(([r, y]) => new THREE.Vector2(r, y))).getPoints(52);
    for (const point of profile) point.x = Math.max(0.01, point.x);
    add(torso, new THREE.Mesh(new THREE.LatheGeometry(profile, 52), M.fur)).scale.z = 0.92; // narrow shoulders, round tummy
    bellyPatch = blob(torso, M.belly, 0.62, [0, 1.02, 0.36], [1.08, 1.2, 0.74]); // tummy patch
    chestPatch = blob(torso, M.belly, 0.44, [0, 1.62, 0.4], [1.05, 0.95, 0.66]); // chest, layered over the tummy
    sides((s) => {
      blob(torso, M.fur, 0.4, [s * 0.62, 0.55, 0.18], [0.78, 1.05, 0.95]); // chunky thighs
      blob(torso, M.fur, 0.3, [s * 0.68, 1.62, 0.02], [0.7, 0.9, 0.8]); // shoulder mounds
    });
    // A soft neck ruff where head meets body (hides the join, reads as fur).
    const ruff = add(torso, new THREE.Mesh(new THREE.TorusGeometry(0.52, 0.2, 18, 40), pet.id === 'fox' || pet.id === 'cat' || pet.id === 'tangelo' ? M.belly : M.fur), [0, 2.02, 0.02], [Math.PI / 2, 0, 0]);
    ruff.scale.set(1.05, 0.92, 0.75);
  }
  if (pet.id === 'cat' || pet.id === 'tangelo' || pet.id === 'fox') {
    for (const x of [-0.16, 0, 0.16]) cone(torso, M.belly, 0.09, 0.3, [x, 1.86, 0.52], [2.7, 0, x * 1.4]); // chest tuft points
  }
  const gloves = [];
  const [armL, armR] = sides((s) => {
    if (pet.id === 'dog') {
      // Front leg on the arm joint: shoulder pivot under the chest,
      // leg built slanted in pivot space so the idle arm angle
      // (±0.35 rad, the sculpt bind) stands it vertical with the paw
      // planted at (±0.52, 0.24, 0.55). Dance/boxing/feed rotate the
      // same joint, rearing the puppy up on his hind legs.
      const pivot = group(torso, [s * 0.54, 1.6, 0.36], 'feet');
      const leg = add(pivot, new THREE.Mesh(new THREE.CapsuleGeometry(0.26, 0.92, 10, 24), M.limb),
        [-s * 0.24, -0.66, 0.04], [0, 0, -s * 0.35]);
      leg.scale.z = 0.95;
      blob(pivot, M.limb, 0.3, [-s * 0.06, -0.14, 0.02], [1, 1.05, 1]); // shoulder/upper leg
      blob(pivot, M.belly, 0.29, [-s * 0.49, -1.28, 0.19], [1.05, 0.72, 1.45]); // front paw
      for (const fx of [-0.16, 0, 0.16]) blob(pivot, M.limb, 0.11, [-s * 0.49 + fx, -1.38, 0.52], [1, 0.9, 1.1]); // toes
      gloves.push(blob(pivot, M.red, 0.3, [-s * 0.49, -1.28, 0.19])); // boxing glove on the front paw
      return pivot;
    }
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
  head.scale.setScalar(1.03); // young, but nearer natural proportions than chibi
  const ears = []; // the ones loose enough to flop about
  const whiskers = [];
  blob(head, M.fur, 0.95, [0, 0.8, 0], [1.08, 0.95, 0.95]); // skull
  blob(head, M.fur, 0.78, [0, 1.08, -0.08], [1.02, 0.82, 0.9]); // forehead dome
  sides((s) => blob(head, M.fur, 0.42, [s * 0.6, 0.46, 0.34], [0.95, 0.85, 0.85])); // cheek puffs
  blob(head, M.fur, 0.5, [0, 0.18, 0.3], [1.05, 0.7, 0.8]); // jaw/chin mass

  if (pet.id === 'cat' || pet.id === 'tangelo') {
    sides((s) => {
      const ear = group(head, [s * 0.56, 1.38, 0]); // pivot at the sculpt ear base, so it can twitch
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
    // No eye patch: the turnaround puppy is plain cream with gold ears.
    for (const x of [-0.14, 0.02, 0.18]) cone(head, M.fur, 0.08, 0.26, [x, 1.7, 0.1], [0.25, 0, x * 1.2]); // little head sprout
  }
  if (pet.id === 'bunny') {
    sides((s) => {
      const ear = group(head, [s * 0.39, 1.44, 0]); // under Clover's tall ear bases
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
      const ear = group(head, [s * 0.76, 1.44, 0]); // under Dumpling's round ears
      ears.push(ear);
      blob(ear, M.dark, 0.32, [0, 0.08, 0], [1, 1, 0.6]);
      blob(ear, M.inner, 0.17, [0, 0.08, 0.15], [1, 1, 0.45]);
      blob(head, M.dark, 0.45, [s * 0.43, 0.94, 0.56], [1, 1.22, 0.5], [0, 0, -s * 0.35]);
    });
  }

  if (pet.id === 'fox') {
    sides((s) => {
      const ear = group(head, [s * 0.54, 1.38, 0]); // under Rusty's triangle ears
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
  const cheeks = sides((s) => blob(head, flat('#e88a94', 0.2), 0.145, [s * 0.72, 0.5, 0.66], [1, 0.78, 0.32], [0, s * 0.65, 0]));

  if (pet.id === 'cat' || pet.id === 'tangelo' || pet.id === 'fox' || pet.id === 'bunny') {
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
  const lids = []; // upper eyelid shells, driven by blink + mood in pose()
  const corneaMat = new THREE.MeshPhysicalMaterial({
    color: '#ffffff', transparent: true, opacity: 0.13, roughness: 0.03,
    clearcoat: 1, clearcoatRoughness: 0.04, envMapIntensity: 1.6, depthWrite: false,
  });
  const eyes = sides((s) => {
    const eye = group(head, [s * 0.4, 0.98, eyeZ]);
    blob(eye, M.eye, 0.255, [0, 0, 0], [1, 1.08, 0.5]); // eye white, nearer natural size
    const pupil = group(eye, [0, 0, 0.09]);
    blob(pupil, M.iris, 0.175, [0, 0, 0], [1, 1.05, 0.4]);
    blob(pupil, M.pupil, 0.098, [0, 0.008, 0.04], [1, 1.05, 0.4]);
    blob(pupil, flat('#ffffff'), 0.045, [0.055, 0.075, 0.082]); // key highlight
    blob(pupil, flat('#ffffff', 0.85), 0.022, [-0.05, -0.06, 0.082]); // bounce highlight
    // Cornea dome over the iris: one glossy bulge the key light can catch.
    const cornea = blob(eye, corneaMat, 0.19, [0, 0.01, 0.07], [1, 1.05, 0.55]);
    cornea.castShadow = false;
    // Upper eyelid: a fur shell that slides down over the eye. Resting it
    // covers just the top sliver, like a real lid; pose() lowers it.
    const lidShell = blob(eye, M.fur, 0.27, [0, 0.26, 0.045], [1.02, 0.62, 0.52]);
    lidShell.castShadow = false;
    lidShell.userData.restY = 0.26;
    lids.push(lidShell);
    const lidLine = add(eye, new THREE.Mesh(new THREE.TorusGeometry(0.24, 0.02, 10, 32, Math.PI * 0.95), M.line), [0, 0.02, 0.1], [0, 0, Math.PI * 0.03]);
    lidLine.castShadow = false; // upper lid line
    for (let i = 0; i < 3; i++) { // lashes sweeping outwards
      const lash = cone(eye, M.line, 0.018, 0.13 - i * 0.02,
        [s * (0.18 + i * 0.045), 0.21 - i * 0.04, 0.1], [0, 0, -s * (0.85 + i * 0.38)]);
      lash.castShadow = false;
    }
    pupils.push(pupil);
    return eye;
  });

  // Eyebrows (refs exposed for mood/expression). Where dark brows would
  // vanish into dark fur, a fur-toned ridge still reads by shadow/motion.
  const brows = sides((s) => {
    const brow = blob(head, pet.id === 'panda' || pet.id === 'penguin' ? M.fur : M.dark,
      0.042, [s * 0.42, 1.36, 0.64], [3.4, 0.95, 0.95], [-0.55, 0, -s * 0.16]);
    brow.castShadow = false;
    brow.userData.rest = brow.position.clone();
    brow.userData.restRz = brow.rotation.z;
    brow.userData.side = s;
    return brow;
  });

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

  const cap = (wardrobe.head.cap = group(head, [0, CAP_SEAT_Y, 0]));
  const denim = matte('#3a86ff');
  blob(cap, denim, 0.94, [0, 0, 0], [1, 0.58, 1]);
  blob(cap, denim, CAP_PEAK.radius, CAP_PEAK.pos, CAP_PEAK.scale, [CAP_PEAK.tilt, 0, 0]); // peak, clear of the eyes
  blob(cap, M.white, 0.07, [0, 0.5, 0]);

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

  // Per-pet hat seating. The defaults above fit the built-in head
  // (crown ≈1.72 head-local, half-width ≈1.03). Dumpling's sculpt head
  // is wider and taller (skull r 1.14, forehead top ≈1.77 head-local,
  // round ears at x ±0.94 root), so every hat sank into her crown:
  // the cap was a blue band across her forehead, the crown only its
  // tips between her ears, the flower half-buried. Raise each hat to
  // sit ON that crown (a small sink remains so it reads as worn, not
  // hovering) and scale it up to her head width. Other pets keep the
  // defaults until a screenshot says otherwise.
  const seat = HAT_SEATS[pet.id];
  if (seat) {
    for (const [id, { pos, scale }] of Object.entries(seat)) {
      const item = wardrobe.head[id];
      if (!item) continue;
      if (pos) item.position.set(...pos);
      if (scale) item.scale.set(...scale);
    }
  }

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

  if (pet.id === 'dog') {
    // Quadruped neck: bow/scarf/beads sit at the throat under the
    // head, the cape drapes along the back, the medal hangs on the
    // chest between the front legs. (Hats/shades ride the head joint,
    // which did not move, so they need no reseating.)
    bow.position.set(0, 2.02, 0.66);
    scarf.position.set(0, 2.1, 0.16);
    scarf.rotation.x = 0.45;
    beads.position.set(0, 2.02, 0.24);
    beads.rotation.x = 0.75;
    cape.children[0].position.set(0, 2.02, -1.0); // drape along the back
    cape.children[0].scale.set(0.85, 0.42, 1.5);
    cape.children[1].position.set(0, 2.12, 0.14); // neck ring
    cape.children[1].rotation.x = Math.PI / 2 - 0.45;
    cape.children[2].position.set(0, 2.02, 0.72); // clasp at the throat
    medal.children[0].position.set(-0.17, 1.88, 0.62);
    medal.children[1].position.set(0.17, 1.88, 0.62);
    medal.children[2].position.set(0, 1.52, 0.8);
    medal.children[3].position.set(0, 1.52, 0.83);
  }

  for (const items of Object.values(wardrobe)) for (const item of Object.values(items)) item.visible = false;

  // ----- What the pet eats and drinks, held in its right paw -----
  // Built upright for the angle the arm is held at while eating.
  const cylinder = (parent, material, radius, height, pos, rot) =>
    add(parent, new THREE.Mesh(new THREE.CylinderGeometry(radius, radius, height, 20), material), pos, rot);
  const meal = group(armR, pet.id === 'dog' ? [-0.07, -0.86, 0.39] : [0, -1.02, 0.08]); // dog: front paw lifts it to the mouth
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
    tangelo: () => { // a little milk carton
      cylinder(meal, M.white, 0.16, 0.42, [0, 0, 0]);
      cylinder(meal, matte('#3a86ff'), 0.165, 0.14, [0, -0.05, 0]);
      cone(meal, M.white, 0.16, 0.16, [0, 0.29, 0]);
      return '#ffffff';
    },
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

  const glass = group(armR, pet.id === 'dog' ? [0.04, -0.95, 0.26] : [0, -1.0, 0.08]);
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
    // Biscuit's belly spots sit on the chest between the front legs.
    belly: pet.id === 'dog'
      ? [[-0.4, 1.88, 0.52], [0.38, 1.56, 0.66], [0, 2.04, 0.46]]
      : [[-0.4, 1.62, 0.5], [0.38, 1.36, 0.7], [0, 1.82, 0.44]],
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

  // 3D confetti: one InstancedMesh, preallocated, fluttered analytically in
  // pose() (particlePose) — zero allocation per burst or frame.
  P.confettiCount = 72;
  P.confettiMesh = new THREE.InstancedMesh(
    new THREE.PlaneGeometry(1, 0.62),
    new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 0.55, side: THREE.DoubleSide }),
    P.confettiCount,
  );
  P.confettiMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  P.confettiMesh.frustumCulled = false;
  P.confettiMesh.castShadow = false;
  {
    const palette = ['#ff5d7a', '#ffb84d', '#ffd93d', '#6bcb77', '#4d96ff', '#b28dff', '#ff8ad4'];
    const tint = new THREE.Color();
    for (let i = 0; i < P.confettiCount; i++) P.confettiMesh.setColorAt(i, tint.set(palette[i % palette.length]));
    if (P.confettiMesh.instanceColor) P.confettiMesh.instanceColor.needsUpdate = true;
  }
  P.confettiMesh.visible = false;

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

  props.add(...P.puffs, ...P.shower, P.cloud, P.pie, ...P.notes, ...P.zzz, ball, ...P.bubbles, ...P.falling, P.yuck, P.pow, P.sparkle, P.star, P.bell, ...P.confetti, ...P.burst, P.confettiMesh);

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

  ears.forEach((ear, i) => {
    ear.userData.rest = ear.rotation.z;
    ear.userData.side = i === 0 ? -1 : 1;
    // Hanging ears (dog) droop further outward; upright ears fold outward.
    ear.userData.droopSign = pet.id === 'dog' ? ear.userData.side : -ear.userData.side;
  });
  bellyPatch.userData.rest = bellyPatch.scale.clone();
  chestPatch.userData.rest = chestPatch.scale.clone();
  for (const cheek of cheeks) { cheek.userData.rest = cheek.scale.clone(); cheek.userData.restY = cheek.position.y; }

  return {
    root, props, head, torso, armL, armR, tail, eyes, pupils, lids, brows, bellyPatch, chestPatch, mouth, smile, tongue, teeth, noseMesh, whiskers,
    cream, wardrobe, bath, P, ears, cheeks, paintable, meal, crumbs, glass, milk, moustache,
    bathEntries: Object.entries(bath), // precomputed: no Object.entries per frame
    hideable: [...props.children, ...stars, ...gloves, ...crumbs, ...washing, cream, meal, glass, moustache],
  };
}

// ----- Sculpted pets (the PR4-style 3D sculpts, js/sculpt.js) -----
// Interface: sculpt.js exports loadSculpts(ids) to pre-generate, and
// applySculpt(pet, model) which dresses the built-in model in the sculpt
// skin over the same joints and returns a handle { update(S), regionAt,
// feel, thin, dispose } (or false when the pet has no sculpt). That is
// the primary route; a { petId: sculpt } map / builder / parts object
// (below) is also accepted — see resolveSculpt.
// A sculpt is a builder `(pet, THREE) => parts` (synchronous; any async
// loading belongs in loadSculpts) or the parts object itself:
//   required joints: root, head, torso, armL, armR, tail
//     root is the wrapper pose() moves; head is a pivot at about y=2.0 in
//     root space; armL/armR are shoulder pivots with the arm hanging -y;
//     torso and tail are pivots as in buildPet. Rest transforms are
//     captured (captureRests), so a sculpt's own rest pose is preserved
//     and pose() only adds its motion on top.
//   optional joints: ears[], eyes[], pupils[], lids[], brows[], cheeks[],
//     whiskers[], teeth[], noseMesh, mouth, smile, tongue, bellyPatch,
//     chestPatch, feet, wardrobe, bath, paintable.
// Anything optional the sculpt does not supply — wardrobe, bath dirt,
// meal/glass, pie cream, boxing gloves, game props, paint regions — is
// borrowed from the built-in model and reparented onto the sculpt
// joints, so talk/poke/dance/feed/sleep/games/outfits all keep working
// through the one pose() below. A sculpt missing a required joint
// throws: app.js then falls back to the neutral placeholder instead
// of silently showing the old plush model the sculpt replaces.
export const SCULPT_REQUIRED_JOINTS = ['root', 'head', 'torso', 'armL', 'armR', 'tail'];

// Report a recoverable sculpt/WebGL failure once per distinct signature:
// fallbacks must be visible (no silent catches) without flooding the
// console on every pick or frame.
const warnedOnce = new Set();
function warnOnce(key, message, error) {
  if (warnedOnce.has(key)) return;
  if (warnedOnce.size >= 50) warnedOnce.clear();
  warnedOnce.add(key);
  console.warn(message, error);
}
const isObject3D = (o) => Boolean(o && o.position && o.rotation && o.scale
  && typeof o.add === 'function' && typeof o.traverse === 'function');
const asJointArray = (v) => (v == null ? [] : Array.isArray(v) ? v.filter(isObject3D) : isObject3D(v) ? [v] : []);

// Pull one pet's sculpt out of whatever loadSculpts()/the module handed
// us. Returns a builder function or a parts object, or null when this
// pet has no sculpt (yet) — the caller decides if that is fatal.
export function resolveSculpt(source, petId, depth = 0) {
  if (!source || depth > 6) return null;
  if (typeof source === 'function') return source; // a builder for this pet
  if (source instanceof Map) return resolveSculpt(source.get(petId), petId, depth + 1);
  if (Array.isArray(source)) {
    const entry = source.find((e) => e && (e.id === petId || e.petId === petId));
    return entry ? resolveSculpt(entry.sculpt ?? entry.build ?? entry.builder ?? entry, petId, depth + 1) : null;
  }
  if (typeof source !== 'object') return null;
  if (typeof source.applySculpt === 'function') return source; // sculpt.js module
  if (isObject3D(source.root) || typeof source.build === 'function' || typeof source.builder === 'function') return source;
  if (petId && source[petId]) return resolveSculpt(source[petId], petId, depth + 1);
  for (const key of ['sculpts', 'SCULPTS', 'pets', 'byId']) {
    if (source[key]) {
      const found = resolveSculpt(source[key], petId, depth + 1);
      if (found) return found;
    }
  }
  for (const key of ['getSculpt', 'sculptFor', 'forPet']) {
    if (typeof source[key] !== 'function') continue;
    try {
      const found = resolveSculpt(source[key](petId), petId, depth + 1);
      if (found) return found;
    } catch (error) {
      // A getter that throws for unknown pets must not mask a builder
      // export — but it is reported once, not silently swallowed.
      warnOnce(`sculpt-getter:${key}:${error?.message ?? error}`,
        `Talking Pets: sculpt getter ${key} failed; trying other sculpt shapes.`, error);
    }
  }
  for (const key of ['buildSculpt', 'createSculpt', 'build']) {
    if (typeof source[key] === 'function') return source[key];
  }
  if (source.sculpt) return resolveSculpt(source.sculpt, petId, depth + 1);
  if (source.default) return resolveSculpt(source.default, petId, depth + 1);
  return null;
}

function sculptParts(sculpt, pet) {
  let build = null;
  if (typeof sculpt === 'function') build = sculpt;
  else if (sculpt && typeof sculpt.build === 'function') build = sculpt.build.bind(sculpt);
  else if (sculpt && typeof sculpt.builder === 'function') build = sculpt.builder.bind(sculpt);
  else return sculpt;
  // Invoke the builder exactly once, with the documented (pet, THREE)
  // order. Retrying with swapped arguments would run builder side
  // effects twice and could half-build a second model over the first;
  // a builder that throws or returns no root fails to the placeholder.
  const parts = build(pet, THREE);
  if (!parts || !isObject3D(parts.root)) {
    throw new Error('sculpt builder did not return joints with a root (builders must be synchronous)');
  }
  return parts;
}

// Capture every rest transform pose() adds motion on top of. The built-in
// model rests at identity/known spots; a sculpt may not, and pose() must
// never flatten it back to the plush proportions.
function captureRests(m) {
  if (m.restsCaptured) return m;
  m.restsCaptured = true;
  const rot = (o) => ({ x: o.rotation.x, y: o.rotation.y, z: o.rotation.z });
  m.rootRest = { pos: m.root.position.clone(), rot: rot(m.root), scale: m.root.scale.clone() };
  m.headRestY = m.head.position.y;
  m.headRestPos = m.head.position.clone();
  m.headRestScale = m.head.scale.clone();
  m.headRestRot = rot(m.head);
  m.armLRestRot = rot(m.armL);
  m.armRRestRot = rot(m.armR);
  m.tailRest = { x: m.tail.position.x, rot: rot(m.tail) };
  m.torsoRestScale = m.torso.scale.clone();
  m.mouthRestY = m.mouth.position.y;
  m.mouthRestScale = m.mouth.scale.clone();
  for (const key of ['meal', 'cream', 'moustache', 'milk']) {
    if (isObject3D(m[key])) m[key].userData.restScale ??= m[key].scale.clone();
  }
  m.ears.forEach((ear, i) => {
    ear.userData.rest ??= ear.rotation.z;
    ear.userData.restX ??= ear.rotation.x;
    ear.userData.side ??= i === 0 ? -1 : 1;
    ear.userData.droopSign ??= -ear.userData.side;
    ear.userData.restScale ??= ear.scale.clone();
  });
  m.brows.forEach((brow, i) => {
    brow.userData.rest ??= brow.position.clone();
    brow.userData.restRz ??= brow.rotation.z;
    brow.userData.side ??= i === 0 ? -1 : 1;
  });
  for (const eye of m.eyes) eye.userData.restScale ??= eye.scale.clone();
  for (const lid of m.lids) lid.userData.restY ??= lid.position.y;
  for (const pupil of m.pupils) pupil.userData.restPos ??= pupil.position.clone();
  m.cheeks.forEach((cheek, i) => {
    cheek.userData.rest ??= cheek.scale.clone();
    cheek.userData.restY ??= cheek.position.y;
    cheek.userData.restX ??= cheek.position.x;
    cheek.userData.side ??= i === 0 ? -1 : 1;
  });
  if (m.smile) {
    m.smile.userData.restScale ??= m.smile.scale.clone();
    m.smile.userData.restY ??= m.smile.position.y;
  }
  if (m.tongue) m.tongue.userData.restScale ??= m.tongue.scale.clone();
  m.whiskers.forEach((w, i) => {
    w.userData.restZ ??= w.rotation.z;
    w.userData.side ??= i % 2 === 0 ? -1 : 1;
  });
  if (m.noseMesh) m.noseMesh.userData.rest ??= m.noseMesh.scale.clone();
  if (m.bellyPatch) m.bellyPatch.userData.rest ??= m.bellyPatch.scale.clone();
  if (m.chestPatch) m.chestPatch.userData.rest ??= m.chestPatch.scale.clone();
  for (const [, parts] of m.bathEntries ?? []) {
    for (const item of [...(parts.dirt ?? []), ...(parts.foam ?? []), ...(parts.drops ?? [])]) {
      item.userData.rest ??= item.scale.clone();
      item.userData.restScale ??= item.scale.clone();
    }
  }
  return m;
}

// Paint regions for a sculpt that did not declare its own: every opaque
// body mesh, grouped by the poke zone it hangs under. Painting tints a
// per-mesh clone of the original material (maps/bump kept, neighbours in
// other colours untouched); restore() puts the exact originals back, so
// clearPaint can never flatten a two-tone sculpt to one colour.
function derivePaintable(m) {
  const excluded = new Set();
  const exclude = (node) => { if (isObject3D(node)) node.traverse((n) => excluded.add(n)); };
  for (const items of Object.values(m.wardrobe)) for (const item of Object.values(items)) exclude(item);
  for (const [, parts] of m.bathEntries) {
    for (const item of [...parts.dirt, ...parts.foam, ...parts.drops]) exclude(item);
  }
  for (const node of [m.meal, m.glass, m.cream, m.moustache, m.mouth, m.smile, m.noseMesh,
    ...m.eyes, ...m.pupils, ...m.brows, ...m.cheeks, ...m.crumbs, ...m.P.gloves]) exclude(node);
  const byRegion = new Map();
  m.root.traverse((mesh) => {
    if (!mesh.isMesh || excluded.has(mesh) || !mesh.material?.color || mesh.material.transparent) return;
    let region = mesh.userData.paint;
    if (!region) {
      let zone = 'belly';
      for (let n = mesh; n; n = n.parent) {
        if (['head', 'belly', 'tail', 'feet'].includes(n.userData?.zone)) { zone = n.userData.zone; break; }
      }
      region = `${zone}:fur`;
      mesh.userData.paint = region;
    }
    if (!byRegion.has(region)) byRegion.set(region, []);
    byRegion.get(region).push(mesh);
  });
  const paintable = {};
  for (const [region, meshes] of byRegion) {
    paintable[region] = {
      userData: { original: `#${meshes[0].material.color.getHexString()}` },
      apply(color) {
        for (const mesh of meshes) {
          mesh.userData.paintOriginalMaterial ??= mesh.material;
          mesh.userData.paintTintedMaterial ??= mesh.userData.paintOriginalMaterial.clone();
          mesh.userData.paintTintedMaterial.color.set(color);
          mesh.material = mesh.userData.paintTintedMaterial;
        }
      },
      restore() {
        for (const mesh of meshes) {
          if (mesh.userData.paintOriginalMaterial) mesh.material = mesh.userData.paintOriginalMaterial;
        }
      },
    };
  }
  return paintable;
}

// Merge a sculpt's joints over the built-in model: sculpt body, borrowed
// props/wardrobe/bath/meal so every game and action still renders.
export function mergeSculptModel(base, sculpt, pet) {
  const parts = sculptParts(sculpt, pet);
  if (!parts || typeof parts !== 'object') throw new Error(`sculpt for ${pet?.id ?? 'pet'} returned no joints`);
  const missing = SCULPT_REQUIRED_JOINTS.filter((key) => !isObject3D(parts[key]));
  if (missing.length) throw new Error(`sculpt for ${pet?.id ?? 'pet'} is missing joints: ${missing.join(', ')}`);
  const m = { ...base, sculpted: true };
  for (const key of SCULPT_REQUIRED_JOINTS) m[key] = parts[key];
  const under = (node, ancestor) => {
    for (let n = node; n; n = n.parent) if (n === ancestor) return true;
    return false;
  };
  const attach = (node, parent) => { if (node !== parent && !under(node, parent)) parent.add(node); };
  attach(m.torso, m.root);
  attach(m.head, m.root);
  attach(m.tail, m.root);
  attach(m.armL, m.torso);
  attach(m.armR, m.torso);
  if (isObject3D(parts.feet)) {
    m.feet = parts.feet;
    attach(m.feet, m.root);
    m.feet.userData.zone ??= 'feet';
  }
  // Poke zones: a tap must land somewhere sensible even if the sculpt
  // forgot to tag its joints (pick() also falls back to belly).
  m.head.userData.zone ??= 'head';
  m.torso.userData.zone ??= 'belly';
  m.tail.userData.zone ??= 'tail';
  m.armL.userData.zone ??= 'belly';
  m.armR.userData.zone ??= 'belly';

  m.ears = asJointArray(parts.ears);
  m.eyes = asJointArray(parts.eyes);
  m.pupils = asJointArray(parts.pupils);
  m.lids = asJointArray(parts.lids);
  m.brows = asJointArray(parts.brows);
  m.cheeks = asJointArray(parts.cheeks);
  m.whiskers = asJointArray(parts.whiskers);
  m.noseMesh = isObject3D(parts.noseMesh) ? parts.noseMesh : null;
  m.ears.forEach((ear, i) => {
    ear.userData.side ??= i === 0 ? -1 : 1;
    // Hanging dog ears droop outward; upright ears fold outward (as buildPet).
    ear.userData.droopSign ??= pet?.id === 'dog' ? ear.userData.side : -ear.userData.side;
  });
  // Mouth: the sculpt's own if it exposes one. If it exposes no face
  // joints at all, borrow the built-in mouth/smile so talking still
  // shows; if it exposes some face, trust it and dummy-fill the rest
  // rather than doubling a face the sculpt already has.
  const hasFace = m.eyes.length > 0 || isObject3D(parts.mouth) || isObject3D(parts.smile);
  if (isObject3D(parts.mouth)) {
    m.mouth = parts.mouth;
    m.tongue = isObject3D(parts.tongue) ? parts.tongue : new THREE.Group();
    m.teeth = asJointArray(parts.teeth);
  } else if (!hasFace) {
    m.mouth = base.mouth;
    m.tongue = base.tongue;
    m.teeth = base.teeth;
    m.head.add(m.mouth);
  } else {
    m.mouth = new THREE.Group();
    m.tongue = new THREE.Group();
    m.teeth = asJointArray(parts.teeth);
  }
  if (isObject3D(parts.smile)) m.smile = parts.smile;
  else if (!hasFace) { m.smile = base.smile; m.head.add(m.smile); }
  else m.smile = new THREE.Group();
  // Breathing patches come as a pair in pose(); one without the other
  // would crash it, so a lone patch is dropped (squash still breathes).
  if (isObject3D(parts.bellyPatch) && isObject3D(parts.chestPatch)) {
    m.bellyPatch = parts.bellyPatch;
    m.chestPatch = parts.chestPatch;
  } else {
    m.bellyPatch = null;
    m.chestPatch = null;
  }

  // Wardrobe, item by item: sculpt items win, borrowed items are
  // reparented onto the sculpt head/root so outfits still show.
  m.wardrobe = { head: {}, eyes: {}, neck: {} };
  for (const slot of ['head', 'eyes', 'neck']) {
    const parent = slot === 'neck' ? m.root : m.head;
    for (const [id, item] of Object.entries(base.wardrobe[slot] ?? {})) {
      parent.add(item);
      m.wardrobe[slot][id] = item;
    }
    for (const [id, item] of Object.entries(parts.wardrobe?.[slot] ?? {})) {
      if (isObject3D(item)) m.wardrobe[slot][id] = item;
    }
  }
  // Bath dirt/foam/drips, borrowed onto sculpt head/torso unless supplied.
  if (parts.bath?.head && parts.bath?.belly) {
    m.bath = parts.bath;
  } else {
    m.bath = base.bath;
    for (const item of [...m.bath.head.dirt, ...m.bath.head.foam, ...m.bath.head.drops]) m.head.add(item);
    for (const item of [...m.bath.belly.dirt, ...m.bath.belly.foam, ...m.bath.belly.drops]) m.torso.add(item);
  }
  m.bathEntries = Object.entries(m.bath);
  // Feed/milk/pie bits ride the sculpt's right paw and head.
  m.meal = isObject3D(parts.meal) ? parts.meal : base.meal;
  if (m.meal === base.meal) m.armR.add(m.meal);
  m.glass = isObject3D(parts.glass) ? parts.glass : base.glass;
  if (m.glass === base.glass) m.armR.add(m.glass);
  m.milk = isObject3D(parts.milk) ? parts.milk : base.milk;
  if (m.milk === base.milk && m.glass !== base.glass) m.glass.add(m.milk);
  m.cream = isObject3D(parts.cream) ? parts.cream : base.cream;
  if (m.cream === base.cream) m.head.add(m.cream);
  m.moustache = isObject3D(parts.moustache) ? parts.moustache : base.moustache;
  if (m.moustache === base.moustache) m.head.add(m.moustache);
  m.crumbs = asJointArray(parts.crumbs).length ? asJointArray(parts.crumbs) : base.crumbs;
  if (m.crumbs === base.crumbs) for (const crumb of m.crumbs) m.root.add(crumb);
  m.P = { ...base.P };
  const gloves = asJointArray(parts.gloves);
  if (gloves.length) m.P.gloves = gloves;
  else {
    if (m.P.gloves[0]) m.armL.add(m.P.gloves[0]);
    if (m.P.gloves[1]) m.armR.add(m.P.gloves[1]);
  }
  for (const star of m.P.stars ?? []) m.root.add(star); // dizzy stars ride the body
  const washing = m.bathEntries.flatMap(([, p]) => [...p.dirt, ...p.foam, ...p.drops]);
  m.hideable = [...m.props.children, ...(m.P.stars ?? []), ...m.P.gloves, ...m.crumbs,
    ...washing, m.cream, m.meal, m.glass, m.moustache];
  m.paintable = parts.paintable && Object.keys(parts.paintable).length
    ? parts.paintable
    : derivePaintable(m);
  return captureRests(m);
}

// Work out where every part should be for the current activity, then ease towards it.
function pose(m, v, dt, snap) {
  const { t, time } = v;
  const P = m.P;
  const calm = v.state === 'idle';
  // Reduced motion keeps the pet alive (breathing, blinking) but turns
  // decorative amplitude right down; exact game paths are never scaled.
  const motion = v.reducedMotion ? 0.22 : 1;

  // Mood layer: blend slowly toward the requested mood (~1s), so expression
  // changes melt rather than snap. Scratch objects are reused (no alloc).
  if (!v.moodCur) { v.moodCur = moodPose(v.mood); v.moodTarget = moodPose(v.mood); }
  moodPose(v.mood, v.moodTarget);
  for (const key of MOOD_KEYS) v.moodCur[key] = smoothLevel(v.moodCur[key], v.moodTarget[key], dt, 2.6, 2.6);
  const mood = v.moodCur;
  // Idle micro-surprises: rare, only when truly idle, never reduced-motion.
  if (v.autoSurprise && !v.reducedMotion && v.state === 'idle' && time >= v.nextSurpriseAt) {
    const kinds = Object.keys(SURPRISES);
    v.surpriseKind = kinds[Math.floor(Math.random() * kinds.length)];
    v.surpriseAt = time;
    v.nextSurpriseAt = time + 20 + Math.random() * 16;
  }
  const surprise = surprisePose(v.surpriseKind, time - v.surpriseAt, v.surpriseScratch ?? (v.surpriseScratch = {}));
  const surpriseOn = v.surpriseKind && time - v.surpriseAt < (SURPRISES[v.surpriseKind] ?? 0);

  // Mouth and gaze chase their targets with fast attack / slow release,
  // so neither chatters nor lags behind the pointer.
  v.mouthSmooth = smoothLevel(v.mouthSmooth, v.mouth, dt, 32, 11);
  // Talk envelope: onset accents + a viseme phase that only advances
  // while voiced, so mouth shapes follow speech, never cycle in silence.
  const talkEnv = talkEnvelope(v.talkEnv ?? (v.talkEnv = createTalkEnvelope()), v.mouth, snap ? 0 : dt);
  v.lookSmooth.x = smoothLevel(v.lookSmooth.x, v.look.x, dt, 14, 14);
  v.lookSmooth.y = smoothLevel(v.lookSmooth.y, v.look.y, dt, 14, 14);
  const look = v.lookSmooth;

  // Blinks come at uneven intervals, now and then two in a row
  // (deterministic per-pet schedule from actions.js, no Math.random).
  if (time >= v.blinkAt + 0.16) {
    v.blinkCount = (v.blinkCount ?? 0) + 1;
    v.blinkAt = time + blinkInterval(v.seed, v.blinkCount);
  }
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
  // Idle life (breathing, weight shift, wandering gaze, arm sway, tail
  // enthusiasm, one-ear twitch) is the pure idlePose from actions.js,
  // seeded per pet so a row of pets never syncs. Look-at-finger and
  // mood layer over it in the targets below.
  const idle = calm
    ? idlePose(time, { seed: v.seed, reducedMotion: v.reducedMotion, wag: mood.wag },
      v.idleScratch ?? (v.idleScratch = {}))
    : null;
  v.twitch = idle?.earTwitch ?? 0; // applied to one ear only, below
  v.twitchSide = idle?.earSide ?? 0;

  // One reused target object: the frame loop allocates nothing here.
  const T = v.target ?? (v.target = {});
  T.size = 1;
  T.x = idle?.x ?? 0; // shifting its weight
  T.y = 0;
  T.ry = 0;
  T.rz = idle?.rz ?? 0;
  T.squash = idle ? idle.squash : breath * 0.011 * (sleeping ? 1 : 0.4 + 0.6 * motion);
  T.headRx = -look.y * 0.2 + (idle?.headRx ?? 0);
  T.headRy = look.x * 0.42 + (idle?.headRy ?? 0);
  T.headRz = idle?.headRz ?? 0;
  T.headY = idle?.headY ?? 0;
  T.z = 0;
  T.rx = 0;
  T.armL = idle?.armL ?? -0.35; // arms sway, out of phase
  T.armR = idle?.armR ?? 0.35;
  T.armLx = 0; // arms swinging forwards, for punches
  T.armRx = 0;
  T.eyes = 1 - (1 - CLOSED) * blink;
  T.eyeSize = mood.eyeSize * (1 + breath * 0.006);
  T.cheek = mood.cheek;
  T.mouth = mood.mouth * 0.55; // resting mouth from mood; lip-sync adds on top
  T.smile = clamp01(mood.mouth * 1.6); // resting smile morph from mood
  T.jaw = mood.mouth * 0.35;
  T.wideW = 0; T.roundW = 0; // viseme family weights (talking sets them)
  T.wag = idle?.wag ?? mood.wag; // tail enthusiasm comes and goes
  T.brow = mood.brow;
  T.browTilt = mood.browTilt;
  T.lid = mood.lid;
  T.earDroop = mood.earDroop;
  T.pupilX = look.x * 0.055 + (idle ? idle.pupilX + v.glance.x : 0);
  T.pupilY = look.y * 0.04 + (idle ? idle.pupilY + v.glance.y : 0);
  // Loose ears swing the opposite way to whatever the head just did,
  // plus a gentle idle sway and the odd twitch.
  T.ears = (v.cur ? limit(-(v.cur.headRz.v * 0.06 + v.cur.headRy.v * 0.04 + v.cur.x.v * 0.05), 0.5) : 0)
    + (idle?.ears ?? 0);

  for (const item of m.hideable) item.visible = false;
  P.trampoline.position.y = 0; // mat dip is set by the trampoline case only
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
      // talkPose: jaw/mouth shape plus the body joining in — nods into
      // loud syllables, stretches up to project, arms gesture, ears prick.
      const talk = talkPose(v.mouthSmooth, t, v.talkScratch ?? (v.talkScratch = {}),
        { petId: m.petId, phase: talkEnv.phase, onset: talkEnv.onset, smile: mood.mouth });
      T.mouth = talk.mouth;
      T.jaw = talk.jaw; T.smile = Math.max(T.smile, talk.smile);
      T.wideW = talk.viseme.wideWeight; T.roundW = talk.viseme.roundWeight;
      T.browTilt += talk.browTilt; T.lid = Math.max(T.lid, talk.squint * 0.5);
      T.headRx += talk.headRx;
      T.headY = talk.headY;
      T.squash += talk.squash;
      T.cheek = talk.cheek;
      T.brow += talk.brow;
      T.armL = talk.armL;
      T.armR = talk.armR;
      T.ears += talk.ears;
      T.wag = talk.wag * mood.wag;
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
      // Arms droop; Biscuit's front legs stay planted at the bind
      // angle instead of splaying inward under him.
      T.armL = m.petId === 'dog' ? -0.35 : -0.14;
      T.armR = m.petId === 'dog' ? 0.35 : 0.14;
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
    // Pure pokePose (actions.js) drives the body; only the props and
    // pupil spiral that pokePose does not model stay here.
    case 'head': // duck, then a damped head-shake, ears trailing
    case 'tail': // crouch, leap, land with a squash
    case 'feet': // two happy hops, squashing each time it lands
      applyPokePose(T, v.detail, t, v.reducedMotion, v.pokeScratch ?? (v.pokeScratch = {}));
      break;

    case 'belly': // tickled: wriggling, arms flapping, hearts (burst in setState)
      applyPokePose(T, 'belly', t, v.reducedMotion, v.pokeScratch ?? (v.pokeScratch = {}));
      T.cheek = 1.25; // giggle cheeks
      break;

    case 'dizzy': {
      applyPokePose(T, 'dizzy', t, v.reducedMotion, v.pokeScratch ?? (v.pokeScratch = {}));
      // Pupils and stars share the decaying spin so it reads as one
      // woozy moment (pokePose spirals head/body/arms/ears).
      const spin = (0.3 + 0.7 * motion) * envelope(t / 2.8, 0.12, 0.45);
      T.pupilX = Math.cos(t * 11) * 0.07 * spin;
      T.pupilY = Math.sin(t * 11) * 0.06 * spin;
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
      m.meal.scale.copy(m.meal.userData.restScale).multiplyScalar(([1.6, 1.15, 0.7][taken] ?? 0) * Math.min(1, t / 0.25)); // smaller with every bite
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
        m.milk.scale.y = m.milk.userData.restScale.y * Math.max(0.02, 1 - drunk);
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
        m.moustache.scale.x = m.moustache.userData.restScale.x * clamp01((ACTIONS_MILK_END - t) / 0.4); // licked away at the end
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
        m.cream.scale.copy(m.cream.userData.restScale).multiplyScalar(1 - melt * 0.9);
        T.headRx = -0.4 * Math.exp(-u * 3);
        T.eyes = melt < 0.6 ? CLOSED : 1;
        T.mouth = u > 1.2 ? 0.7 : 0.1;
      }
      break;
    }

    case 'dance': {
      // dancePose on the groove: landing squash on the drum, stretch in
      // the hang, head/arms/ears lagging the bounce, final eased spin
      // (shrunk, never frozen, under reduced motion).
      const dance = dancePose(t, { reducedMotion: v.reducedMotion },
        v.danceScratch ?? (v.danceScratch = {}));
      T.y = dance.y; T.x = dance.x; T.rz = dance.rz; T.squash = dance.squash;
      T.ry = dance.ry;
      T.headRz = dance.headRz; T.headY = dance.headY; T.headRx = dance.headRx;
      T.armL = dance.armL; T.armR = dance.armR;
      T.ears += dance.ears;
      T.eyes = 1 - (1 - CLOSED) * dance.eyesClosed; // bliss at the hang
      T.mouth = dance.mouth;
      T.smile = dance.smile; T.jaw = dance.jaw; T.brow += dance.brow;
      T.lid = Math.max(T.lid, dance.lid);
      T.cheek = dance.cheek;
      T.wag = dance.wag;
      for (let i = 0; i < P.notes.length; i++) {
        const p = (t * 0.6 + i * 0.5) % 1;
        show(P.notes[i], (i ? 1 : -1) * (1.5 + p * 0.3) + Math.sin(p * 6 + i) * 0.15 * motion,
          2.6 + p * 1.6, 0.5, 0.6, Math.sin(p * Math.PI));
      }
      break;
    }

    case 'cheer': { // repeated crouch-leap-land hops (pokePose), arms waving overhead
      applyPokePose(T, 'cheer', t, v.reducedMotion, v.pokeScratch ?? (v.pokeScratch = {}));
      T.armL = -2.6 + Math.sin(t * 11) * 0.25 * motion;
      T.armR = 2.6 + Math.sin(t * 11 + Math.PI) * 0.25 * motion;
      T.cheek = 1.3;
      for (let i = 0; i < P.confetti.length; i++) {
        const p = (t * 0.7 + i * 0.5) % 1;
        show(P.confetti[i], (i ? 1 : -1) * 1.65, 2.2 + p * 2.2, 0.8, 0.62, Math.sin(p * Math.PI));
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

    case 'copy-me-game': {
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
      if (m.petId === 'dog') T.z = 0.55; // long quadruped body into the tub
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
          cluster.scale.copy(cluster.userData.restScale ?? cluster.userData.rest).multiplyScalar(state.foam * (1 + Math.sin(time * 3 + i) * 0.06));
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
      // trampolinePose: contact squash + mat dip land on the boing cue,
      // launch/fall stretch, apex hang, arms/ears trailing, a full spin
      // on every other bounce (calmer, no spin, under reduced motion).
      const bounce = trampolinePose(t, { reducedMotion: v.reducedMotion },
        v.trampScratch ?? (v.trampScratch = {}));
      P.trampoline.visible = true;
      P.trampoline.position.y = -bounce.mat * 0.1; // mat sinks under the pet
      T.y = 0.36 + bounce.y; // mat surface height + pose height above it
      T.squash = bounce.squash;
      T.ry = bounce.ry;
      T.armL = bounce.armL; T.armR = bounce.armR;
      T.headRx = bounce.headRx;
      T.ears += bounce.ears;
      T.mouth = bounce.mouth;
      T.smile = bounce.smile; T.jaw = bounce.jaw; T.brow += bounce.brow;
      T.lid = Math.max(T.lid, bounce.lid); T.cheek = bounce.cheek;
      T.eyeSize = bounce.eyeSize;
      T.wag = bounce.wag;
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

  // Layer mood under/over the action: full weight when idle/talking/listening,
  // a whisper during actions/games, none while asleep (sleep pose wins).
  const moodWeight = sleeping ? 0 : calm || v.state === 'talking' || v.state === 'listening' ? 1 : v.state === 'playing' ? 0.25 : 0.4;
  if (moodWeight > 0) {
    T.headRz += mood.headTilt * moodWeight;
    T.headRx += mood.headPitch * moodWeight;
    if (calm) T.mouth = Math.max(T.mouth, mood.mouth * 0.55);
  }
  if (sleeping) { T.lid = 1; T.earDroop = Math.max(T.earDroop, 0.6); T.brow = -0.1; }
  // Micro-surprise offsets (peekaboo/sneeze/hiccup/yawn), motion-scaled.
  if (surpriseOn && !sleeping) {
    const k = 0.3 + 0.7 * motion;
    T.headRx += surprise.headPitch * k;
    T.headRz += surprise.headTilt * k;
    T.squash += surprise.squash * k;
    T.y += surprise.y * k;
    T.mouth = Math.max(T.mouth, surprise.mouth);
    T.jaw = Math.max(T.jaw, surprise.mouth * 0.85);
    T.smile = Math.max(T.smile, surprise.mouth * 0.7);
    T.lid = Math.max(T.lid, surprise.lid);
    T.brow += surprise.brow;
    T.eyeSize += surprise.eyeSize;
    T.ears += surprise.ear * k; // ears trail/fly with the surprise
    T.wag *= 1 + surprise.tail * 0.5 * k; // wag burst (peekaboo/wiggle)
    if (surprise.armCover > 0.02) { // paws up to the face (peekaboo / yawn)
      const c = surprise.armCover;
      T.armL = T.armL * (1 - c) + -2.55 * c;
      T.armR = T.armR * (1 - c) + 2.55 * c;
      T.armLx = T.armLx * (1 - c) + -0.85 * c;
      T.armRx = T.armRx * (1 - c) + -0.85 * c;
    }
  }

  // Pop-in when a pet appears (switching pets rebuilds the view): a small
  // anticipation dip, then an overshoot settle with a happy hop.
  if (v.intro < 1) {
    v.intro = Math.min(1, v.intro + dt / (v.reducedMotion ? 0.3 : 0.6));
    const p = v.intro;
    const scale = v.reducedMotion ? 0.97 + 0.03 * easeInOut(p) : 0.82 + 0.18 * easeOutBack(p, 1.15);
    T.size *= scale;
    T.y += Math.sin(p * Math.PI) * 0.16 * motion;
    T.ry += (1 - easeOutBack(p, 0.9)) * -0.35 * motion;
    T.squash += (p < 0.2 ? Math.sin((p / 0.2) * Math.PI) * 0.05 : 0) * motion;
  }

  // Heart/star burst (pooled sprites, deterministic scatter, no
  // allocation). burstPose fountains them beside the head — never over
  // the eyes (PO blocker: the old face-centre spawn hid the face on
  // arrival and dance).
  const burstAge = time - v.burstAt;
  if (burstAge >= 0 && burstAge < 1.05) {
    const count = v.reducedMotion ? 7 : P.burst.length;
    const scratch = v.burstScratch ?? (v.burstScratch = {});
    for (let i = 0; i < count; i++) {
      burstPose(v.burstSeed, i, burstAge, motion, scratch);
      if (scratch.opacity <= 0) continue;
      const item = P.burst[(i + v.burstKind) % P.burst.length];
      show(item, T.x + scratch.x, T.y + scratch.y, scratch.z, scratch.scale, scratch.opacity);
      item.material.rotation = scratch.rot;
    }
  }

  // 3D confetti (pooled InstancedMesh, analytic flutter, no allocation).
  const confettiAge = time - v.confettiAt;
  if (confettiAge >= 0 && confettiAge < 2.1 && P.confettiMesh) {
    P.confettiMesh.visible = true;
    const count = v.reducedMotion ? 24 : P.confettiCount;
    const dummy = v.confettiDummy ?? (v.confettiDummy = new THREE.Object3D());
    const scratch = v.particleScratch ?? (v.particleScratch = {});
    for (let i = 0; i < P.confettiCount; i++) {
      if (i < count) {
        particlePose(v.burstSeed, i, confettiAge, scratch);
        // No motion shrink on x: particlePose's side curtains must stay
        // clear of the face even under reduced motion.
        dummy.position.set(T.x + scratch.x, T.y + scratch.y, scratch.z);
        dummy.rotation.set(scratch.rotX, scratch.rotY, scratch.rotZ);
        dummy.scale.setScalar(Math.max(0.0001, scratch.scale * scratch.opacity));
      } else {
        dummy.position.set(0, -10, 0);
        dummy.scale.setScalar(0.0001);
      }
      dummy.updateMatrix();
      P.confettiMesh.setMatrixAt(i, dummy.matrix);
    }
    P.confettiMesh.instanceMatrix.needsUpdate = true;
  }

  // Spoken-line / replay lip-sync shows in every pose except sleep and
  // eating/drinking, where the pose mouth wins.
  if (v.state !== 'sleeping' && v.state !== 'feed' && v.state !== 'milk') {
    T.mouth = Math.max(T.mouth, v.mouthSmooth * 0.95);
    if (talkEnv.talking > 0.05 && v.mouthSmooth > 0.04 && v.state !== 'talking') {
      // Spoken line over another pose: same viseme morphs as talking.
      const viseme = visemePose(v.mouthSmooth, talkEnv.phase,
        { petId: m.petId, smile: mood.mouth }, v.visemeScratch ?? (v.visemeScratch = {}));
      T.jaw = Math.max(T.jaw, viseme.jaw);
      T.smile = Math.max(T.smile, viseme.smile);
      T.wideW = viseme.wideWeight; T.roundW = viseme.roundWeight;
      T.cheek = Math.max(T.cheek, viseme.cheek);
      T.brow += viseme.brow + talkEnv.onset * 0.3;
      T.browTilt += viseme.browTilt;
    }
  }
  // Consistent opening: whatever opened the mouth (talk, poke, dance,
  // feed, game), the jaw joint follows it — the chin/muzzle skin
  // deforms, the mouth is never just a scaling decal.
  if (!sleeping) T.jaw = Math.max(T.jaw, (clamp01(T.mouth) ** 1.15) * 0.92);
  const S = v.cur ?? (v.cur = Object.fromEntries(Object.keys(T).map((key) => [key, { x: T[key], v: 0 }])));
  if (snap) for (const key in T) Object.assign(S[key], { x: T[key], v: 0 });
  else chase(S, T, dt);

  // Follow-through: the body stretches when it moves fast and squashes when it
  // lands; the head, arms, ears and tail trail a little behind the body.
  const rise = S.y.v;
  const slide = S.x.v;
  // lagPose: ears/tail/cheeks/arms/head trail body velocity, soft-limited.
  const lag = lagPose(rise, slide, v.lagScratch ?? (v.lagScratch = {}));
  if (v.airborne && S.y.x < 0.03 && rise < -1.5) S.squash.v += Math.min(4, -rise * 0.6);
  v.airborne = S.y.x > 0.05;
  // Squash-stretch, toned right down: flesh gives a little, it does not deform.
  const squash = (S.squash.x - Math.min(0.1, Math.abs(rise) * 0.02)) * 0.55;
  const squashScale = squashScales(squash, { petId: m.petId },
    v.squashScratch ?? (v.squashScratch = {}));
  // Expression morph frame (jaw/smile/blink/cheek/brow + sculpt encoding).
  const openNow = Math.max(0, S.mouth.x);
  const morph = morphPose({
    petId: m.petId, mouth: openNow, jaw: S.jaw.x, smile: S.smile.x,
    blink: clamp01(1 - S.eyes.x), lid: S.lid.x, cheek: S.cheek.x,
    brow: S.brow.x, browTilt: S.browTilt.x, eyeSize: S.eyeSize.x,
    wideWeight: S.wideW.x, roundWeight: S.roundW.x,
    nose: 1 + S.roundW.x * openNow * 0.07,
  }, v.morphScratch ?? (v.morphScratch = {}));
  // Secondary motion springs: ears/tail/arms/cheeks trail, overshoot
  // and settle per pet (bunny ears lag longest, panda ears barely move,
  // fox tail arrives late). Reduced motion turns the drive down.
  if (snap || !v.secondary) v.secondary = createSecondaryState();
  v.wagPhase += dt * 6 * S.wag.x;
  const secondary = stepSecondary(v.secondary, {
    rise, slide, headRzVel: S.headRz.v, headRyVel: S.headRy.v,
    squashVel: S.squash.v, wagPhase: v.wagPhase, wag: S.wag.x,
    armLVel: S.armL.v, armRVel: S.armR.v, reducedMotion: v.reducedMotion,
  }, snap ? 0 : dt, m.petId);

  // Rest transforms (captureRests) are the sculpt's own proportions;
  // pose motion is added on top, never substituted for them.
  m.root.position.set(m.rootRest.pos.x + S.x.x, m.rootRest.pos.y + S.y.x, m.rootRest.pos.z + S.z.x);
  m.root.rotation.set(m.rootRest.rot.x + S.rx.x, m.rootRest.rot.y + S.ry.x, m.rootRest.rot.z + S.rz.x);
  // Volume-preserving squash: flat-and-wide on a landing/dance beat,
  // tall-and-narrow in the hang; head/torso counter-scale below.
  m.root.scale.set(squashScale.x * m.rootRest.scale.x, squashScale.y * m.rootRest.scale.y,
    squashScale.z * m.rootRest.scale.z).multiplyScalar(S.size.x);
  // Muzzle travel: jaw opening drops/pushes the whole lower face.
  m.head.position.set(m.headRestPos.x, m.headRestY + S.headY.x + morph.muzzleY,
    m.headRestPos.z + morph.muzzleZ);
  m.head.scale.set(
    m.headRestScale.x * morph.headScaleX * squashScale.headX,
    m.headRestScale.y * morph.headScaleY * squashScale.headY,
    m.headRestScale.z * (1 + (morph.headScaleX - 1) * 0.5));
  m.head.rotation.set(m.headRestRot.x + S.headRx.x + lag.headRx,
    m.headRestRot.y + S.headRy.x, m.headRestRot.z + S.headRz.x + lag.headRz);
  m.armL.rotation.set(m.armLRestRot.x + S.armLx.x + secondary.armLx, m.armLRestRot.y,
    m.armLRestRot.z + S.armL.x + secondary.armLz);
  m.armR.rotation.set(m.armRRestRot.x + S.armRx.x + secondary.armRx, m.armRRestRot.y,
    m.armRRestRot.z + S.armR.x + secondary.armRz);
  // Tail: wag + velocity trail through its secondary spring, so it
  // overshoots turns/hops and settles instead of moving rigidly.
  v.tailLag = secondary.tailRz; v.tailLagZ = secondary.tailRx;
  m.tail.rotation.set(m.tailRest.rot.x + secondary.tailRx,
    m.tailRest.rot.y + secondary.tailRz * 0.7,
    m.tailRest.rot.z + secondary.tailRz);
  m.tail.position.x = m.tailRest.x + lag.tailX;
  // Ears flop in two axes, lagging head velocity; one ear twitches alone.
  for (let i = 0; i < m.ears.length; i++) {
    const ear = m.ears[i];
    const earSecZ = i === 0 ? secondary.earLz : secondary.earRz;
    const earSecX = i === 0 ? secondary.earLx : secondary.earRx;
    ear.rotation.z = ear.userData.rest + S.ears.x + earSecZ
      + ear.userData.droopSign * S.earDroop.x * 0.42 // mood droop, outward
      + Math.sin(time * 1.7 + i * 0.9) * 0.018 * motion // per-ear phase, never in sync
      + (i === v.twitchSide ? v.twitch : v.twitch * 0.25);
    ear.rotation.x = (ear.userData.restX ?? 0) + limit(S.headRx.v * 0.04, 0.2) + earSecX;
    // Secondary ear stretch: floppy ears lengthen as they swing.
    const earRest = ear.userData.restScale;
    if (earRest) {
      const stretch = (i === 0 ? secondary.earStretchL : secondary.earStretchR) * squashScale.earY;
      ear.scale.set(earRest.x, earRest.y * stretch, earRest.z);
    }
  }
  // Brows: height + tilt from mood/action, asymmetric (one brow leads).
  for (const brow of m.brows) {
    const side = brow.userData.side;
    const lead = side < 0 ? 1 : 1 - mood.asym * 0.55;
    brow.position.y = brow.userData.rest.y + morph.browLift * lead;
    brow.position.x = brow.userData.rest.x + side * morph.browTilt * 0.018;
    brow.rotation.z = brow.userData.restRz - side * morph.browTilt * 0.34 * lead;
  }
  // Eyelids: blink (T.eyes) plus mood lid heaviness slide the shell down;
  // the eye itself squashes less than before, so blinks read as lids.
  const lidClose = morph.lidClose; // blink + mood lid + smile squint
  for (let i = 0; i < m.eyes.length; i++) {
    const eye = m.eyes[i];
    const eyeRest = eye.userData.restScale;
    eye.scale.set(eyeRest.x * S.eyeSize.x * (1 + morph.smile * 0.03),
      eyeRest.y * (1 - lidClose * 0.82) * S.eyeSize.x, eyeRest.z);
    const lid = m.lids[i];
    if (lid) lid.position.y = lid.userData.restY - lidClose * 0.36;
  }
  for (const pupil of m.pupils) pupil.position.set(pupil.userData.restPos.x + S.pupilX.x, pupil.userData.restPos.y + S.pupilY.x, pupil.userData.restPos.z);
  // Cheeks lag behind vertical motion and lift when the mouth opens wide.
  const cheekLag = limit(secondary.cheekY - S.headY.v * 0.03, 0.06);
  m.cheeks.forEach((cheek, i) => {
    // One cheek lifts a touch more — asymmetric smile, not a stamp.
    // Cheeks puff, lift and push outward with the smile/jaw morph.
    const lead = i === 0 ? 1 : 1 - mood.asym * 0.07;
    cheek.scale.set(
      cheek.userData.rest.x * morph.cheekScale * lead,
      cheek.userData.rest.y * (1 + (morph.cheekScale - 1) * 0.7) * lead,
      cheek.userData.rest.z);
    cheek.position.y = cheek.userData.restY + cheekLag + morph.cheekLift * (i === 0 ? 1 : 0.82);
    cheek.position.x = cheek.userData.restX + cheek.userData.side * morph.cheekOut;
  });
  // Breathing belly: chest rises on the inhale, tummy follows a beat later.
  if (m.bellyPatch && m.chestPatch) {
    const inhale = Math.max(-1, Math.min(1, breath * 0.7));
    m.bellyPatch.scale.copy(m.bellyPatch.userData.rest).multiplyScalar(1 + inhale * 0.016 * (sleeping ? 1.6 : 1));
    m.chestPatch.scale.copy(m.chestPatch.userData.rest).multiplyScalar(1 + inhale * 0.022 * (sleeping ? 1.6 : 1));
  }
  // Belly jiggle: the torso keeps wobbling a beat after the body settles.
  const jiggle = limit(S.squash.v * 0.012, 0.05);
  m.torso.scale.set(m.torsoRestScale.x * squashScale.torsoX * (1 + jiggle),
    m.torsoRestScale.y * squashScale.torsoY,
    m.torsoRestScale.z * squashScale.torsoX * (1 + jiggle * 0.8));
  // Whiskers tremble; the nose twitches with the ear (cat/bunny especially).
  for (const w of m.whiskers) w.rotation.z = w.userData.restZ + w.userData.side * (v.twitch * 0.35 + Math.sin(time * 7 + w.userData.restZ * 9) * 0.008);
  if (m.noseMesh) m.noseMesh.scale.copy(m.noseMesh.userData.rest).multiplyScalar(morph.noseScale * (1 + v.twitch * 0.35));
  // Lip-sync shapes, not just scale: quiet = wide smile-open, mid = open,
  // loud = round "O". The jaw drops and the tongue/teeth join in as it opens.
  const open = Math.max(0, S.mouth.x);
  m.mouth.visible = open > 0.08;
  m.smile.visible = !m.mouth.visible;
  const shape = mouthShape(open, v.mouthShape ?? (v.mouthShape = {})); // reused scratch, no per-frame allocation
  // Viseme family shapes the primitive mouth too: wide syllables widen
  // and shorten it, round ones narrow it; the jaw drop moves it down
  // with the muzzle (morph.muzzleY), not just a decal rescale.
  m.mouth.scale.set(
    m.mouthRestScale.x * shape.wide * (1 + S.wideW.x * 0.2 - S.roundW.x * 0.28) * 0.94,
    m.mouthRestScale.y * shape.tall * (1 - S.wideW.x * 0.22 + S.roundW.x * 0.08) * 0.96,
    m.mouthRestScale.z);
  m.mouth.position.y = m.mouthRestY - morph.jaw * 0.09 - shape.jaw * 0.3;
  // Closed smile morphs too: wider, lifted corners as smile grows.
  if (m.smile.userData.restScale) {
    m.smile.scale.set(
      m.smile.userData.restScale.x * (1 + morph.smile * 0.3),
      m.smile.userData.restScale.y * (1 + morph.smile * 0.2),
      m.smile.userData.restScale.z);
    m.smile.position.y = m.smile.userData.restY + morph.smile * 0.035;
  }
  m.tongue.visible = open > 0.1 && shape.tongue > 0.02;
  if (m.tongue.userData.restScale) {
    m.tongue.scale.copy(m.tongue.userData.restScale)
      .multiplyScalar(Math.max(0.05, shape.tongue));
  }
  for (const tooth of m.teeth) tooth.visible = open > 0.3;
  // Sculpt skin/face follow the same springs (jaw, eyelids, pupils).
  // A sculpt update fault must not kill the frame loop: report it once
  // and keep posing the joints (the pet stays alive, face may freeze).
  if (m.sculptHandle?.update) {
    // Sculpt face inputs are only mouth/eyes/eyeSize/pupils, so encode
    // the morphs into them: jaw -> mouth (real chin-skin deformation,
    // consistent opening), blink+lid+smile-squint -> eyes, brow lift
    // -> eyeSize (lid retraction). Springs are restored afterwards.
    const savedMouth = S.mouth.x; const savedEyes = S.eyes.x; const savedEyeSize = S.eyeSize.x;
    S.mouth.x = morph.sculptOpen; S.eyes.x = morph.sculptEyes; S.eyeSize.x = morph.sculptEyeSize;
    try {
      m.sculptHandle.update(S);
    } catch (error) {
      if (!m.sculptUpdateFailed) {
        m.sculptUpdateFailed = true;
        console.warn('Talking Pets: sculpt update failed; pet keeps posing without it.', error);
      }
    }
    S.mouth.x = savedMouth; S.eyes.x = savedEyes; S.eyeSize.x = savedEyeSize;
  }
}

// ----- Stage lighting (PO reject fix: flat frontal washout) -----
// actions.js sceneLighting() owns the per-mode base values; pet3d scales
// them here. The old rig stacked a bright white RoomEnvironment, a pink
// frontal fill and a hemisphere wash on top of a high, near-frontal key,
// so modelling collapsed and pale pets (Clover/Dumpling/Sparkle/Miso)
// blew out into the pale wall. The fix is contrast, not brightness:
// ambient/env/fill are cut hard, the key goes warmer, lower and more
// side-on (window side), and two back/side rims draw the fur edge.
// Multipliers are relative to sceneLighting() so day/evening/night keep
// their relationships; night stays cool (no warm key tint after dark).
export const STAGE_LIGHTING = {
  keyIntensity: 1.18, // directional modelling carries the form now
  keyWarmth: 0.32, // lerp key colour toward warm window light (not night)
  fillIntensity: 0.45, // frontal fill was the washout; now a low bounce
  hemiIntensity: 0.62,
  envIntensity: 0.65, // white studio env also hardened fur speckle
  rimIntensity: 1.4,
  kickerRatio: 0.55, // second, weaker rim on the key side
  shaftOpacity: 0.65, // additive daylight shaft no longer veils the pet
  materialEnv: 0.6, // per-material envMapIntensity scale (sculpt + plush)
};

// How pale is this pet's coat? 0 = dark (Pebble), 1 = near-white
// (Dumpling/Sparkle). Pale pets get a stronger rim and a deeper backdrop
// pool behind them, because a white edge on a cream wall has no edge.
export function palePetAmount(colors) {
  if (!colors) return 0;
  const lum = (hex) => {
    const c = new THREE.Color(hex ?? '#888888');
    return 0.2126 * c.r + 0.7152 * c.g + 0.0722 * c.b; // linear-space luma
  };
  // The silhouette is mostly fur; a white belly alone (Pebble) must not
  // count as a pale pet, so fur dominates and belly only nudges.
  const coat = lum(colors.fur) * 0.82 + lum(colors.belly) * 0.18;
  return clamp01((coat - 0.34) / 0.55);
}

// A soft dark patch under the pet, so it looks planted on the floor.
// A wide soft falloff, a tighter core shifted forward under the belly and
// feet (the old centred core sat behind the feet, so the pet floated),
// plus a small pad under each foot. Children carry their base opacity in
// userData for the frame loop (shrink/fade while airborne).
function contactShadow() {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 256;
  const g = canvas.getContext('2d');
  const fade = g.createRadialGradient(128, 128, 0, 128, 128, 128);
  fade.addColorStop(0, 'rgba(46, 26, 14, 0.88)');
  fade.addColorStop(0.38, 'rgba(46, 26, 14, 0.34)');
  fade.addColorStop(1, 'rgba(46, 26, 14, 0)');
  g.fillStyle = fade;
  g.fillRect(0, 0, 256, 256);
  const map = new THREE.CanvasTexture(canvas);
  const group = new THREE.Group();
  // [width, depth, opacity, y, x, z] — feet sit at x ±0.42, z ≈ 0.3–0.85.
  const patches = [
    [3.4, 2.6, 0.42, 0.015, 0, 0.05], // wide falloff
    [2.1, 1.7, 0.58, 0.025, 0, 0.3], // core under belly/feet
    [1.05, 0.85, 0.5, 0.032, -0.42, 0.48], // left foot pad
    [1.05, 0.85, 0.5, 0.032, 0.42, 0.48], // right foot pad
  ];
  for (const [w, d, opacity, y, x, z] of patches) {
    const patch = new THREE.Mesh(
      new THREE.PlaneGeometry(w, d),
      new THREE.MeshBasicMaterial({ map, transparent: true, depthWrite: false, opacity }),
    );
    patch.rotation.x = -Math.PI / 2;
    patch.position.set(x, y, z);
    patch.renderOrder = 1; // above rug/floor, below the pet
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


// ---------- The room: a realistic-ish 3D backdrop behind the pet ----------
// Procedural canvas textures only (wood, wallpaper, rug, grass, tile),
// shared materials/geometries, static meshes (matrixAutoUpdate off), no
// per-frame allocation. Props sit at the edges so the pet stays readable
// and its framing/poke zones are untouched. Variants: room / park / bath,
// with pitch/gym/show/night mapped onto them (see ROOM_SCENES in actions.js).
function canvasTexture(width, height, draw, repeatX = 1, repeatY = 1) {
  const canvas = document.createElement('canvas');
  canvas.width = width; canvas.height = height;
  draw(canvas.getContext('2d'), width, height);
  const map = new THREE.CanvasTexture(canvas);
  map.wrapS = map.wrapT = THREE.RepeatWrapping;
  map.repeat.set(repeatX, repeatY);
  map.anisotropy = 8;
  map.colorSpace = THREE.SRGBColorSpace;
  return map;
}

function roomTextures() {
  const wood = canvasTexture(512, 512, (g, w, h) => {
    const rows = 6;
    for (let r = 0; r < rows; r++) {
      const y = (r * h) / rows;
      const tone = 0.9 + seededUnit(31, r, 1) * 0.22;
      g.fillStyle = `rgb(${Math.floor(148 * tone)},${Math.floor(100 * tone)},${Math.floor(58 * tone)})`; // deeper oak: feet + contact shadow read against it
      g.fillRect(0, y, w, h / rows);
      for (let i = 0; i < 46; i++) { // grain
        const gy = y + seededUnit(31, r * 60 + i, 2) * (h / rows);
        g.strokeStyle = `rgba(90,55,28,${0.08 + seededUnit(31, i, 3) * 0.16})`;
        g.lineWidth = 1 + seededUnit(31, i, 4) * 1.6;
        g.beginPath(); g.moveTo(0, gy);
        g.bezierCurveTo(w * 0.3, gy + (seededUnit(31, i, 5) - 0.5) * 7, w * 0.7, gy + (seededUnit(31, i, 6) - 0.5) * 7, w, gy);
        g.stroke();
      }
      const joint = seededUnit(31, r, 7) * w; // plank end joint, staggered
      g.fillStyle = 'rgba(70,42,20,0.55)';
      g.fillRect(joint, y, 2.5, h / rows);
      g.fillRect(0, y, w, 2.5); // gap between planks
      if (seededUnit(31, r, 8) < 0.7) { // a knot
        const kx = seededUnit(31, r, 9) * w; const ky = y + h / rows / 2;
        g.strokeStyle = 'rgba(80,48,24,0.5)';
        for (let ring = 2; ring < 9; ring += 2.4) { g.beginPath(); g.ellipse(kx, ky, ring * 1.5, ring, 0, 0, Math.PI * 2); g.stroke(); }
      }
    }
  }, 6, 11);
  const wallpaper = canvasTexture(256, 256, (g, w, h) => {
    g.fillStyle = '#d8c9ab'; g.fillRect(0, 0, w, h); // warm mid-cream, not near-white: pale pets need a darker wall
    for (let x = 0; x < w; x += 32) { g.fillStyle = 'rgba(172,150,112,0.30)'; g.fillRect(x, 0, 13, h); }
    g.fillStyle = 'rgba(146,124,90,0.38)';
    for (let y = 16; y < h; y += 42) for (let x = 16; x < w; x += 32) {
      g.beginPath(); g.arc(x + ((y / 42) % 2) * 16, y, 2.1, 0, Math.PI * 2); g.fill();
    }
    for (let i = 0; i < 900; i++) { // paper grain
      g.fillStyle = `rgba(120,105,80,${seededUnit(37, i, 1) * 0.05})`;
      g.fillRect(seededUnit(37, i, 2) * w, seededUnit(37, i, 3) * h, 1.6, 1.6);
    }
  }, 10, 4);
  const rug = canvasTexture(256, 256, (g, w, h) => {
    g.fillStyle = '#96463e'; g.fillRect(0, 0, w, h); // deeper rust rug anchors the shadow pool
    g.strokeStyle = '#e4c9a2'; g.lineWidth = 7; g.strokeRect(15, 15, w - 30, h - 30);
    g.strokeStyle = 'rgba(228,201,162,0.55)'; g.lineWidth = 3; g.strokeRect(34, 34, w - 68, h - 68);
    g.fillStyle = 'rgba(228,201,162,0.5)';
    for (let y = 56; y < h - 40; y += 36) for (let x = 56; x < w - 40; x += 36) {
      g.save(); g.translate(x, y); g.rotate(Math.PI / 4); g.fillRect(-6, -6, 12, 12); g.restore();
    }
    for (let i = 0; i < 2600; i++) { // pile
      g.fillStyle = `rgba(${seededUnit(41, i, 1) < 0.5 ? '60,28,24' : '255,220,190'},${0.05 + seededUnit(41, i, 2) * 0.08})`;
      g.fillRect(seededUnit(41, i, 3) * w, seededUnit(41, i, 4) * h, 2, 2);
    }
  });
  const fabric = canvasTexture(128, 128, (g, w, h) => {
    g.fillStyle = '#f2efe9'; g.fillRect(0, 0, w, h);
    for (let i = 0; i < w; i += 3) {
      g.fillStyle = 'rgba(90,85,75,0.10)'; g.fillRect(i, 0, 1, h); g.fillRect(0, i, w, 1);
    }
  }, 3, 3);
  const grass = canvasTexture(256, 256, (g, w, h) => {
    g.fillStyle = '#4c8a3c'; g.fillRect(0, 0, w, h); // deeper lawn so a cream pet pops outdoors too
    for (let i = 0; i < 5200; i++) {
      const x = seededUnit(43, i, 1) * w; const y = seededUnit(43, i, 2) * h;
      g.strokeStyle = `rgba(${40 + seededUnit(43, i, 3) * 50},${110 + seededUnit(43, i, 4) * 70},45,0.65)`;
      g.beginPath(); g.moveTo(x, y); g.lineTo(x + (seededUnit(43, i, 5) - 0.5) * 4, y - 4 - seededUnit(43, i, 6) * 6); g.stroke();
    }
  }, 10, 7);
  const sky = canvasTexture(512, 256, (g, w, h) => {
    const grad = g.createLinearGradient(0, 0, 0, h);
    grad.addColorStop(0, '#4f9fd8'); grad.addColorStop(0.62, '#a8d2ec'); grad.addColorStop(1, '#d9e8cf');
    g.fillStyle = grad; g.fillRect(0, 0, w, h);
    g.fillStyle = 'rgba(255,255,255,0.88)';
    for (const [cx, cy, r] of [[90, 52, 30], [130, 44, 24], [330, 66, 36], [382, 56, 26], [470, 40, 20]]) {
      g.beginPath(); g.ellipse(cx, cy, r * 1.7, r * 0.55, 0, 0, Math.PI * 2); g.fill();
    }
    g.fillStyle = '#5f9450'; // distant hills, deep enough to edge a pale head
    g.beginPath(); g.moveTo(0, h);
    g.quadraticCurveTo(w * 0.25, h * 0.72, w * 0.52, h * 0.88);
    g.quadraticCurveTo(w * 0.78, h * 0.74, w, h * 0.9);
    g.lineTo(w, h); g.fill();
  });
  const tile = canvasTexture(256, 256, (g, w, h) => {
    g.fillStyle = '#cfe4e6'; g.fillRect(0, 0, w, h);
    const cell = 64;
    for (let y = 0; y < h; y += cell) for (let x = 0; x < w; x += cell) {
      const tone = 0.94 + seededUnit(47, x + y, 1) * 0.1;
      g.fillStyle = `rgb(${Math.floor(196 * tone)},${Math.floor(226 * tone)},${Math.floor(230 * tone)})`;
      g.fillRect(x + 2, y + 2, cell - 4, cell - 4);
      g.fillStyle = 'rgba(255,255,255,0.35)';
      g.fillRect(x + 5, y + 5, cell - 10, 9); // glaze sheen
    }
  }, 14, 7);
  sky.repeat.set(1, 0.6); // keep clouds/hills in the visible slice of wall
  sky.offset.set(0, 0.04);
  return { wood, wallpaper, rug, fabric, grass, sky, tile };
}

// Repaint the window pane for day / evening / night (+ seasonal sky tint).
function paintWindowPane(pane, mode, season) {
  const g = pane.canvas.getContext('2d');
  const { width: w, height: h } = pane.canvas;
  const grad = g.createLinearGradient(0, 0, 0, h);
  if (mode === 'night') { grad.addColorStop(0, '#101a38'); grad.addColorStop(1, '#2c3a63'); }
  else if (mode === 'evening') { grad.addColorStop(0, '#5d6fae'); grad.addColorStop(0.55, '#e08a5a'); grad.addColorStop(1, '#f7c98b'); }
  else if (season === 'winter') { grad.addColorStop(0, '#a9c4e2'); grad.addColorStop(1, '#eef3f8'); }
  else if (season === 'autumn') { grad.addColorStop(0, '#8fb6d9'); grad.addColorStop(1, '#f2ddba'); }
  else { grad.addColorStop(0, '#79b4e6'); grad.addColorStop(0.6, '#c8e6f4'); grad.addColorStop(1, '#eef6e4'); }
  g.fillStyle = grad; g.fillRect(0, 0, w, h);
  if (mode === 'night') {
    g.fillStyle = '#f4ecd2';
    g.beginPath(); g.arc(w * 0.72, h * 0.26, 17, 0, Math.PI * 2); g.fill(); // moon
    g.fillStyle = '#22315c';
    g.beginPath(); g.arc(w * 0.72 + 11, h * 0.26 - 5, 14, 0, Math.PI * 2); g.fill();
    for (let i = 0; i < 90; i++) {
      g.fillStyle = `rgba(255,255,255,${0.35 + seededUnit(53, i, 1) * 0.65})`;
      g.fillRect(seededUnit(53, i, 2) * w, seededUnit(53, i, 3) * h * 0.8, 2, 2);
    }
  } else {
    g.fillStyle = mode === 'evening' ? 'rgba(255,170,90,0.95)' : 'rgba(255,244,190,0.95)';
    g.beginPath(); g.arc(w * (mode === 'evening' ? 0.68 : 0.76), h * (mode === 'evening' ? 0.66 : 0.24), 21, 0, Math.PI * 2); g.fill();
    g.fillStyle = 'rgba(255,255,255,0.85)';
    for (const [cx, cy, r] of [[58, 52, 24], [92, 44, 18], [178, 84, 27], [214, 76, 19]]) {
      g.beginPath(); g.ellipse(cx, cy, r * 1.7, r * 0.52, 0, 0, Math.PI * 2); g.fill();
    }
  }
  g.fillStyle = mode === 'night' ? '#1d2a24' : season === 'autumn' ? '#8a6a3d' : '#6f9e5f';
  g.beginPath(); g.moveTo(0, h); // hill / garden silhouette along the sill
  g.quadraticCurveTo(w * 0.35, h * 0.8, w * 0.65, h * 0.9);
  g.quadraticCurveTo(w * 0.85, h * 0.83, w, h * 0.92);
  g.lineTo(w, h); g.fill();
  pane.texture.needsUpdate = true;
}

function buildRoom() {
  const tex = roomTextures();
  const room = new THREE.Group();
  const boxGeo = new THREE.BoxGeometry(1, 1, 1);
  const ballGeo = new THREE.SphereGeometry(1, 22, 16);
  const cylGeo = new THREE.CylinderGeometry(1, 1, 1, 20);
  const std = (opts) => new THREE.MeshStandardMaterial({ roughness: 0.9, envMapIntensity: 0.2, ...opts }); // set dressing stays behind the pet
  const M = {
    floor: std({ map: tex.wood, roughness: 0.62 }),
    wall: std({ map: tex.wallpaper, roughness: 0.94 }),
    sideWall: std({ color: '#c3b294', roughness: 0.94 }), // darker than back wall: room corners fall away
    skirting: std({ color: '#f4efe4', roughness: 0.7 }),
    rug: std({ map: tex.rug, roughness: 0.98 }),
    sofa: std({ color: '#677d6e', map: tex.fabric, roughness: 0.96 }),
    cushionA: std({ color: '#c98a5a', map: tex.fabric, roughness: 0.96 }),
    cushionB: std({ color: '#a8564e', map: tex.fabric, roughness: 0.96 }),
    woodDark: std({ color: '#7a5230', roughness: 0.66 }),
    woodLight: std({ color: '#b5793f', roughness: 0.66 }),
    leaf: std({ color: '#3e6b36', roughness: 0.92 }),
    leafLight: std({ color: '#54824a', roughness: 0.92 }),
    trunk: std({ color: '#6b4a2f', roughness: 0.95 }),
    pot: std({ color: '#b06a4a', roughness: 0.85 }),
    white: std({ color: '#f6f2e9', roughness: 0.72 }),
    brass: std({ color: '#c9a24d', roughness: 0.38, metalness: 0.55 }),
  };
  const add = (parent, geo, material, pos, scale = [1, 1, 1], rot = [0, 0, 0], shadow = false) => {
    const mesh = new THREE.Mesh(geo, material);
    mesh.position.set(...pos);
    mesh.scale.set(...scale);
    mesh.rotation.set(...rot);
    mesh.castShadow = shadow;
    mesh.receiveShadow = true;
    parent.add(mesh);
    return mesh;
  };
  const box = (parent, material, pos, size, rot, shadow) => add(parent, boxGeo, material, pos, size, rot, shadow);
  const blob = (parent, material, pos, scale, rot, shadow) => add(parent, ballGeo, material, pos, scale, rot, shadow);

  // Floor + back/side walls. Generous extents so the room fills the frame
  // at any aspect and at game zoom; fog softens the far edges.
  const floor = add(room, new THREE.PlaneGeometry(38, 24), M.floor, [0, 0, 3], [1, 1, 1], [-Math.PI / 2, 0, 0]);
  floor.castShadow = false;
  const wall = add(room, new THREE.PlaneGeometry(38, 15), M.wall, [0, 5.2, -3.55]);
  wall.castShadow = false;
  for (const side of [-1, 1]) {
    const sideWall = add(room, new THREE.PlaneGeometry(15, 15), M.sideWall,
      [side * 7.4, 5.2, 1.6], [1, 1, 1], [0, -side * Math.PI / 2.6, 0]);
    sideWall.castShadow = false;
  }
  // Skirting board + a soft AO strip where wall meets floor.
  const skirting = box(room, M.skirting, [0, 0.17, -3.5], [16, 0.34, 0.07]);
  // alphaMap reads the GREEN channel, not canvas alpha: a white ->
  // transparent-white gradient is constant 1 there, so the halo/AO/
  // shaft planes rendered as hard-edged rectangles (PO: halo cut-off).
  // Fade white -> black instead, with mid stops for a long soft tail
  // that reaches zero before the plane edge.
  const fadeTex = canvasTexture(128, 128, (g, w, h) => {
    const grad = g.createRadialGradient(w / 2, h / 2, 4, w / 2, h / 2, w / 2);
    grad.addColorStop(0, '#ffffff');
    grad.addColorStop(0.45, '#b4b4b4');
    grad.addColorStop(0.75, '#4d4d4d');
    grad.addColorStop(1, '#000000');
    g.fillStyle = grad;
    g.fillRect(0, 0, w, h);
  });
  const aoStrip = add(room, new THREE.PlaneGeometry(16, 1.1),
    new THREE.MeshBasicMaterial({ color: '#3a2a1c', alphaMap: fadeTex, transparent: true, opacity: 0.34, depthWrite: false }),
    [0, 0.4, -3.52]);
  aoStrip.receiveShadow = false;

  // Backdrop pool: a soft mid-tone radial darkening on the wall behind
  // the pet. Mid-tone is the point — darker than a cream/white coat,
  // lighter than Pebble's navy — so every pet gets a readable edge
  // instead of dissolving into a pale wall. Indoor variants only;
  // applyRoom() sets its strength from how pale the pet is.
  const halo = add(room, new THREE.PlaneGeometry(7.6, 6.4),
    new THREE.MeshBasicMaterial({ color: '#6d5940', alphaMap: fadeTex, transparent: true, opacity: 0.3, depthWrite: false }),
    [0, 2.55, -3.53]); // just off the wall, behind window/sofa/art
  halo.receiveShadow = false;
  halo.castShadow = false;

  // Rug under the pet (grounds the feet with the contact shadow).
  const rug = add(room, new THREE.CircleGeometry(1, 40), M.rug, [0, 0.012, 0.35], [2.75, 1.85, 1], [-Math.PI / 2, 0, 0]);
  rug.castShadow = false;
  // Pitch line, only for the pitch variant.
  const pitchLine = box(room, M.white, [0, 0.02, 0.35], [7, 0.015, 0.14]);
  pitchLine.visible = false;

  const indoor = new THREE.Group(); room.add(indoor);
  const outdoor = new THREE.Group(); room.add(outdoor);
  const bathOnly = new THREE.Group(); room.add(bathOnly);

  // Window (left): frame, muntins, sill, curtains, repaintable pane.
  const paneCanvas = document.createElement('canvas');
  paneCanvas.width = 256; paneCanvas.height = 320;
  const paneTexture = new THREE.CanvasTexture(paneCanvas);
  paneTexture.colorSpace = THREE.SRGBColorSpace;
  const pane = { canvas: paneCanvas, texture: paneTexture };
  paintWindowPane(pane, 'day', null);
  const win = new THREE.Group();
  win.position.set(-2.2, 3.75, -3.48);
  indoor.add(win);
  const paneMesh = add(win, new THREE.PlaneGeometry(1.9, 2.5),
    new THREE.MeshBasicMaterial({ map: paneTexture, toneMapped: false }), [0, 0, 0.01]);
  paneMesh.receiveShadow = false;
  box(win, M.white, [0, 1.32, 0.05], [2.14, 0.14, 0.1]);
  box(win, M.white, [0, -1.32, 0.09], [2.3, 0.13, 0.22]); // sill
  for (const side of [-1, 1]) box(win, M.white, [side * 1.02, 0, 0.05], [0.14, 2.78, 0.1]);
  box(win, M.white, [0, 0, 0.04], [0.07, 2.5, 0.06]); // muntins
  box(win, M.white, [0, 0.42, 0.04], [1.9, 0.07, 0.06]);
  box(win, M.white, [0, -0.42, 0.04], [1.9, 0.07, 0.06]);
  const curtainMat = std({ color: '#b7c4b2', map: tex.fabric, roughness: 0.97 });
  for (const side of [-1, 1]) {
    blob(win, curtainMat, [side * 1.28, 0.1, 0.14], [0.3, 1.55, 0.16]);
    blob(win, curtainMat, [side * 1.22, -1.28, 0.14], [0.34, 0.24, 0.17]);
  }
  add(win, cylGeo, M.brass, [0, 1.52, 0.16], [0.035, 3.1, 0.035], [0, 0, Math.PI / 2]); // curtain rod

  // Daylight shaft from the window toward the rug (additive, very soft).
  const shaft = add(room, new THREE.PlaneGeometry(2.0, 5.4),
    new THREE.MeshBasicMaterial({ color: '#ffe9bf', alphaMap: fadeTex, transparent: true, opacity: 0.14, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide }),
    [-1.45, 2.0, -1.7], [1, 1, 1], [0.62, 0.18, 0.5]);
  shaft.receiveShadow = false;
  shaft.renderOrder = 2;

  // Sofa (right, low, behind the pet's shoulder line).
  const sofa = new THREE.Group();
  sofa.position.set(2.62, 0, -2.72);
  sofa.rotation.y = -0.14;
  indoor.add(sofa);
  box(sofa, M.sofa, [0, 0.42, 0], [2.7, 0.72, 1.05], [0, 0, 0], true);
  blob(sofa, M.sofa, [0, 1.02, -0.42], [1.38, 0.52, 0.3], [0, 0, 0], true); // back
  for (const side of [-1, 1]) {
    blob(sofa, M.sofa, [side * 1.32, 0.78, 0], [0.3, 0.52, 0.56], [0, 0, 0], true); // arms
    blob(sofa, side < 0 ? M.cushionA : M.cushionB, [side * 0.62, 0.86, 0.18], [0.52, 0.42, 0.2], [-0.18, side * 0.12, side * 0.08]);
    blob(sofa, M.sofa, [side * 0.64, 0.68, 0.3], [0.62, 0.24, 0.46]); // seat cushions
    add(sofa, cylGeo, M.woodDark, [side * 1.18, 0.07, 0.38], [0.055, 0.15, 0.055]);
  }

  // Floor lamp (right edge) — the evening/night practical light.
  const lamp = new THREE.Group();
  lamp.position.set(3.72, 0, -2.5);
  indoor.add(lamp);
  add(lamp, cylGeo, M.brass, [0, 0.04, 0], [0.3, 0.07, 0.3]);
  add(lamp, cylGeo, M.brass, [0, 1.25, 0], [0.035, 2.5, 0.035]);
  const shadeMat = std({ color: '#f3e2c2', roughness: 0.9, emissive: '#ffb45e', emissiveIntensity: 0 });
  add(lamp, new THREE.CylinderGeometry(0.34, 0.46, 0.62, 24, 1, true),
    shadeMat, [0, 2.72, 0]).material.side = THREE.DoubleSide;
  const lampLight = new THREE.PointLight('#ffb45e', 0, 11, 1.8);
  lampLight.position.set(3.72, 2.65, -2.2);
  room.add(lampLight);

  // Plant (far left) with layered leaves.
  const plant = new THREE.Group();
  plant.position.set(-3.35, 0, -2.35);
  indoor.add(plant);
  add(plant, new THREE.CylinderGeometry(0.42, 0.32, 0.72, 20), M.pot, [0, 0.36, 0], [1, 1, 1], [0, 0, 0], true);
  add(plant, cylGeo, M.trunk, [0, 1.05, 0], [0.05, 0.85, 0.05]);
  for (let i = 0; i < 9; i++) {
    const a = (i / 9) * Math.PI * 2;
    blob(plant, i % 2 ? M.leaf : M.leafLight,
      [Math.cos(a) * 0.42, 1.62 + (i % 3) * 0.24, Math.sin(a) * 0.42],
      [0.2, 0.52, 0.2], [Math.sin(a) * 0.55, 0, Math.cos(a) * 0.55], true);
  }
  blob(plant, M.leafLight, [0, 2.05, 0], [0.34, 0.44, 0.34]);

  // Picture frames (right wall, clear of the pet's head) with simple art.
  const art = (x, y, w, h, hue) => {
    const frame = new THREE.Group();
    frame.position.set(x, y, -3.5);
    indoor.add(frame);
    box(frame, M.woodDark, [0, 0, 0.02], [w + 0.12, h + 0.12, 0.06]);
    const picture = canvasTexture(128, 128, (g) => {
      g.fillStyle = hue; g.fillRect(0, 0, 128, 128);
      g.fillStyle = 'rgba(255,248,230,0.9)';
      g.beginPath(); g.arc(88, 38, 17, 0, Math.PI * 2); g.fill();
      g.fillStyle = 'rgba(70,105,70,0.85)';
      g.beginPath(); g.moveTo(0, 128); g.quadraticCurveTo(40, 72, 78, 104);
      g.quadraticCurveTo(104, 84, 128, 108); g.lineTo(128, 128); g.fill();
    });
    add(frame, new THREE.PlaneGeometry(w, h), std({ map: picture, roughness: 0.6 }), [0, 0, 0.06]);
  };
  art(1.92, 4.62, 1.0, 0.8, '#b9d4e4');
  art(3.18, 4.3, 0.7, 0.9, '#e8d9b8');

  // Toy shelf (right, above sofa) with books, a ball and blocks.
  const shelf = new THREE.Group();
  shelf.position.set(2.58, 2.52, -3.32);
  indoor.add(shelf);
  box(shelf, M.woodLight, [0, 0, 0], [2.3, 0.09, 0.42], [0, 0, 0], true);
  const bookColors = ['#b5524a', '#4d7a96', '#7a9a52', '#c9a24d', '#7a5a96'];
  bookColors.forEach((color, i) => {
    box(shelf, std({ color, roughness: 0.8 }), [-0.88 + i * 0.17, 0.3, 0], [0.13, 0.52 - (i % 2) * 0.07, 0.3], [0, 0, i === 4 ? -0.16 : 0]);
  });
  blob(shelf, std({ color: '#c94f4f', roughness: 0.45 }), [0.28, 0.27, 0], [0.23, 0.23, 0.23]);
  box(shelf, std({ color: '#4d96ff', roughness: 0.7 }), [0.78, 0.2, 0], [0.32, 0.32, 0.32], [0, 0.4, 0]);
  box(shelf, std({ color: '#ffd93d', roughness: 0.7 }), [0.8, 0.52, 0], [0.27, 0.27, 0.27], [0, -0.25, 0.1]);

  // Floor toys at the edges (never in the pet's footprint).
  const toyBall = blob(indoor, std({ color: '#d95f4b', roughness: 0.42 }), [-1.78, 0.3, -0.85], [0.3, 0.3, 0.3], [0, 0, 0], true);
  add(indoor, new THREE.TorusGeometry(0.3, 0.045, 10, 28), M.white, [-1.78, 0.3, -0.85], [1, 1, 1], [0.5, 0.3, 0]);
  blob(indoor, M.cushionB, [-2.05, 0.2, 0.55], [0.55, 0.22, 0.5], [0, 0.4, 0], true); // floor cushion
  void toyBall;

  // Park variant: trees, bushes, fence, flowers.
  for (const side of [-1, 1]) {
    const tree = new THREE.Group();
    tree.position.set(side * 3.25, 0, -2.9);
    outdoor.add(tree);
    add(tree, cylGeo, M.trunk, [0, 1.5, 0], [0.24, 3.1, 0.24], [0, 0, side * 0.05], true);
    blob(tree, M.leaf, [0, 3.9, 0], [1.45, 1.25, 1.25], [0, 0, 0], true);
    blob(tree, M.leafLight, [side * -0.8, 3.2, 0.3], [0.95, 0.8, 0.85], [0, 0, 0], true);
    blob(tree, M.leaf, [side * 0.75, 4.45, -0.2], [0.9, 0.75, 0.8]);
    blob(outdoor, M.leaf, [side * 2.2, 0.5, -3.05], [0.85, 0.55, 0.6], [0, 0, 0], true); // bush
    blob(outdoor, M.leafLight, [side * 1.85, 0.38, -2.8], [0.55, 0.4, 0.45]);
  }
  for (let i = 0; i < 13; i++) { // picket fence along the back
    box(outdoor, M.white, [-4.8 + i * 0.8, 0.62, -3.42], [0.34, 1.24, 0.07], [0, 0, 0], false);
  }
  box(outdoor, M.white, [0, 0.82, -3.46], [10.4, 0.12, 0.05]);
  const flowerColors = ['#e86a92', '#ffd93d', '#ffffff', '#b28dff'];
  for (let i = 0; i < 26; i++) {
    const fx = (seededUnit(59, i, 1) - 0.5) * 9;
    if (Math.abs(fx) < 2.1) continue; // keep the pet's patch clear
    const fz = -2.9 + seededUnit(59, i, 2) * 3.4;
    add(outdoor, cylGeo, M.leaf, [fx, 0.14, fz], [0.018, 0.28, 0.018]);
    blob(outdoor, std({ color: flowerColors[i % 4], roughness: 0.7 }), [fx, 0.32, fz], [0.075, 0.075, 0.075]);
  }

  // Bath variant: towel rail + rubber duck + a few still bubbles.
  box(bathOnly, M.brass, [2.5, 3.1, -3.42], [1.7, 0.06, 0.06]);
  blob(bathOnly, std({ color: '#8fc3d9', map: tex.fabric, roughness: 0.97 }), [2.2, 2.55, -3.38], [0.42, 0.62, 0.09]);
  blob(bathOnly, std({ color: '#f2e6cf', map: tex.fabric, roughness: 0.97 }), [2.92, 2.62, -3.38], [0.36, 0.55, 0.09]);
  const duck = new THREE.Group();
  duck.position.set(-1.85, 0.16, -0.7);
  bathOnly.add(duck);
  const duckMat = std({ color: '#ffd93d', roughness: 0.5 });
  blob(duck, duckMat, [0, 0, 0], [0.3, 0.24, 0.26], [0, 0, 0], true);
  blob(duck, duckMat, [0.16, 0.24, 0], [0.17, 0.17, 0.17]);
  blob(duck, std({ color: '#f28c28', roughness: 0.55 }), [0.33, 0.2, 0], [0.12, 0.06, 0.09]);
  const bubbleMat = new THREE.MeshPhysicalMaterial({ color: '#dff2ff', transparent: true, opacity: 0.32, roughness: 0.05, clearcoat: 1, depthWrite: false });
  for (let i = 0; i < 10; i++) {
    const bx = (seededUnit(61, i, 1) - 0.5) * 7;
    if (Math.abs(bx) < 1.7) continue;
    const bubble = blob(bathOnly, bubbleMat, [bx, 1.4 + seededUnit(61, i, 2) * 2.6, -2.2 + seededUnit(61, i, 3)],
      [0.14, 0.14, 0.14].map((r) => r * (0.7 + seededUnit(61, i, 4))));
    bubble.castShadow = false;
    bubble.receiveShadow = false;
  }
  outdoor.visible = false;
  bathOnly.visible = false;

  // Static scene: freeze matrices (the room group itself still parallaxes).
  room.traverse((item) => { item.updateMatrix(); item.matrixAutoUpdate = false; });
  room.matrixAutoUpdate = true;
  lampLight.matrixAutoUpdate = true;

  return {
    group: room, floor, wall, rug, skirting, aoStrip, halo, indoor, outdoor, bathOnly,
    pitchLine, pane, shaft, shadeMat, lampLight, tex,
    mats: M,
  };
}

const KEY_WARM = new THREE.Color('#ffbe78');
const KICKER_WARM = new THREE.Color('#ffd9b0');
const FOG_DEEPEN = new THREE.Color('#b49b74');
const FOG_SKY = new THREE.Color('#a9cfe8'); // outdoor day fog leans sky-blue, not grey-green

// Fog per scene. Indoors the near fog (13–30) plus the warm deepen
// lets the room edges fall away behind the pet. Outdoors that same
// fog greyed the whole garden: game zoom puts the camera 15–20 units
// from the pet (swing furthest, Clover's tall frame further still),
// so the pet itself sat a third of the way into a tan-grey fog and
// the blue sky/trees washed to grey-green. Park/pitch therefore get
// the restored 17–36 range and NO deepen; in day mode the fog colour
// also leans toward sky blue (`sky` lerp) instead of the grey-green
// base tint, so Clover (cream) and Coco (dark) both stay readable
// against a blue sky instead of a grey one. Night never deepens
// (the night fog is already deep blue) and never sky-lerps.
export function stageFog(sceneName, mode = 'day') {
  const { variant } = roomScene(sceneName);
  if (variant === 'park') return { near: 17, far: 36, deepen: 0, sky: mode === 'day' ? 0.55 : 0 };
  return { near: 13, far: 30, deepen: mode === 'night' ? 0 : 0.32, sky: 0 };
}

// Dress the room for a scene name and light it for a time of day / season.
function applyRoom(room, sceneName, mode, season, rig) {
  const { variant } = roomScene(sceneName);
  const indoorish = variant !== 'park';
  room.indoor.visible = indoorish;
  room.outdoor.visible = variant === 'park';
  room.bathOnly.visible = variant === 'bath';
  room.skirting.visible = indoorish;
  room.aoStrip.visible = indoorish;
  room.rug.visible = variant === 'room';
  room.pitchLine.visible = sceneName === 'pitch';
  room.floor.material.map = variant === 'park' ? room.tex.grass : variant === 'bath' ? room.tex.tile : room.tex.wood;
  room.floor.material.needsUpdate = true;
  room.wall.material.map = variant === 'park' ? room.tex.sky : variant === 'bath' ? room.tex.tile : room.tex.wallpaper;
  room.wall.material.needsUpdate = true;
  // Wall tint multiplies the (already deepened) wallpaper/sky/tile map.
  // Park stays untinted white: the old '#e8e4da' multiply greyed the
  // sky texture on top of the fog (the hills/trees edge a pale pet).
  room.wall.material.color.set(sceneName === 'gym' ? '#b9c0e4' : sceneName === 'show' ? '#7d4f57'
    : variant === 'park' ? '#ffffff' : variant === 'bath' ? '#dfe9e6' : '#f3ead8');
  room.shaft.visible = indoorish && variant !== 'bath';
  // Backdrop pool indoors; outdoors the deepened sky/hills do the job.
  // Stronger the paler the pet, gentler at night (wall already dark).
  room.halo.visible = indoorish;
  room.halo.material.opacity = (0.2 + 0.3 * (rig.pale ?? 0)) * (mode === 'night' ? 0.45 : 1);

  const light = sceneLighting(mode, season, rig.scratch);
  const S = STAGE_LIGHTING;
  rig.key.color.set(light.key);
  if (mode !== 'night') rig.key.color.lerp(KEY_WARM, S.keyWarmth);
  rig.key.intensity = light.keyIntensity * S.keyIntensity;
  // Key from the window side: lower and far more side-on than before, so
  // light rakes across the coat (modelling + a cast shadow to the right)
  // instead of flattening the face head-on. Evening drops lower still.
  rig.key.position.set(mode === 'evening' ? -7 : -6.2, mode === 'night' ? 6.5 : mode === 'evening' ? 4.6 : 6.4, 3.4);
  // Rims draw the fur edge against the backdrop; pale pets get more.
  const rimBoost = 1 + 0.55 * (rig.pale ?? 0);
  rig.rim.color.set(light.rim);
  rig.rim.intensity = light.rimIntensity * S.rimIntensity * rimBoost;
  if (rig.kicker) {
    rig.kicker.color.set(light.rim).lerp(KICKER_WARM, 0.45);
    rig.kicker.intensity = rig.rim.intensity * S.kickerRatio;
  }
  rig.fill.intensity = light.fillIntensity * S.fillIntensity;
  rig.hemi.intensity = light.hemiIntensity * S.hemiIntensity;
  rig.scene.environmentIntensity = light.envIntensity * S.envIntensity;
  // Fog/background per scene (stageFog): indoors a shade deeper and
  // warmer than the base value, so the room edges fall away instead
  // of glowing pale around the pet; outdoors no deepen and a later
  // onset, so the garden and the pet stay their own colours.
  const fog = stageFog(sceneName, mode);
  rig.scene.fog.near = fog.near;
  rig.scene.fog.far = fog.far;
  rig.scene.fog.color.set(light.fog);
  if (fog.deepen > 0) rig.scene.fog.color.lerp(FOG_DEEPEN, fog.deepen);
  if (fog.sky > 0) rig.scene.fog.color.lerp(FOG_SKY, fog.sky);
  rig.scene.background.copy(rig.scene.fog.color);
  rig.renderer.toneMappingExposure = light.exposure;
  room.lampLight.intensity = indoorish ? light.lampIntensity : 0;
  room.shadeMat.emissiveIntensity = indoorish && light.lampIntensity > 0 ? 0.85 : 0;
  room.shaft.material.opacity = light.shaft * S.shaftOpacity;
  room.shaft.material.color.set(mode === 'evening' ? '#ffb37a' : '#ffe9bf');
  paintWindowPane(room.pane, mode, season);
}


function createScene(pet, light, renderer = null, options = {}) {
  const scene = new THREE.Scene();
  scene.environment = light;
  // Thumbnails (no room, no applyRoom) get the same de-washed env level
  // the stage uses: sceneLighting day env × STAGE_LIGHTING.envIntensity.
  scene.environmentIntensity = 0.34;
  const withRoom = Boolean(renderer); // thumbnails stay transparent, no room
  const pale = palePetAmount(pet.colors);

  // Rig (see STAGE_LIGHTING): warm side-on key from the window (only
  // shadow caster), cool rim + warm kicker from behind for fur edges, a
  // whisper of low floor-bounce fill, and a muted hemisphere. Ambient
  // terms are deliberately weak — direction does the modelling.
  const key = new THREE.DirectionalLight('#ffd9a8', 2.8);
  key.position.set(-6.2, 6.4, 3.4);
  key.castShadow = true;
  key.shadow.mapSize.set(1024, 1024); // shadow budget adapts with frame rate
  Object.assign(key.shadow.camera, { left: -7, right: 7, top: 7, bottom: -4, near: 1, far: 32 });
  key.shadow.radius = 7;
  key.shadow.bias = -0.0002;
  // Generous normal bias: fur shells self-shadowed into speckle at 0.025.
  key.shadow.normalBias = 0.045;
  scene.add(key);
  scene.add(key.target);
  key.target.position.set(0.4, 1.2, -0.6); // shadows fall away from the window

  const rim = new THREE.DirectionalLight('#a8c8ff', 2.2);
  rim.position.set(5.2, 4.6, -4.2); // side-back: edges the shadow side
  scene.add(rim);
  const kicker = new THREE.DirectionalLight('#ffd9b0', 1.2);
  kicker.position.set(-5.5, 3.8, -4.5); // key-side edge, warm like window spill
  scene.add(kicker);

  const fill = new THREE.DirectionalLight('#ffe3c2', 0.17);
  fill.position.set(4.2, 1.4, 5.5); // low bounce off the floor, not a frontal wash
  scene.add(fill);

  const hemi = new THREE.HemisphereLight('#ffe8cc', '#5d4030', 0.23);
  scene.add(hemi);

  let room = null;
  let rig = null;
  if (withRoom) {
    scene.fog = new THREE.Fog('#cbb894', 13, 30); // indoor start; applyRoom sets per-scene fog (stageFog)
    scene.background = new THREE.Color('#cbb894'); // snapshot composites the room
    room = buildRoom();
    scene.add(room.group);
    rig = { scene, renderer, key, rim, kicker, fill, hemi, pale, scratch: {} };
    applyRoom(room, 'room', 'day', null, rig);
  } else {
    const floor = new THREE.Mesh(new THREE.PlaneGeometry(30, 30), new THREE.ShadowMaterial({ opacity: 0.17 }));
    floor.rotation.x = -Math.PI / 2;
    floor.receiveShadow = true;
    scene.add(floor);
  }
  const shadow = contactShadow();
  scene.add(shadow);

  let model = buildPet(pet);
  model.petId = pet.id; // per-pet animation profile (ears/tail/cheeks)
  // Capture rests BEFORE any sculpt binds: applySculpt poses the arms
  // into the sculpted bind pose, and pose() must keep writing spring
  // values (idle arm = bind arm), not rest-plus-spring double rotation.
  captureRests(model);
  // Sculpt route: options.sculpt is one pet's sculpt (the sculpt.js
  // module, a builder, or parts); options.sculpts / options.sculptModule
  // are containers resolveSculpt picks this pet out of. When a sculpt
  // was asked for but none resolves, applySculpt declines, or its joints
  // are incomplete, throw — app.js falls back to the neutral
  // placeholder rather than the old plush model. Thumbnails pass
  // sculptOptional: a pet without a sculpt renders its built-in model.
  const sculptSource = options.sculpt ?? options.sculpts ?? options.sculptModule;
  if (sculptSource !== undefined && sculptSource !== null) {
    const sculpt = resolveSculpt(sculptSource, pet.id);
    if (!sculpt) {
      if (!options.sculptOptional) throw new Error(`no sculpt available for ${pet.id}`);
    } else if (typeof sculpt.applySculpt === 'function') {
      const handle = sculpt.applySculpt(pet, model, options.sculptOptions ?? {});
      if (!handle) {
        if (!options.sculptOptional) throw new Error(`sculpt declined for ${pet.id}`);
      } else {
        model.sculpted = true;
        model.sculptHandle = handle;
      }
    } else {
      model = mergeSculptModel(model, sculpt, pet);
    }
    // Boxing gloves ride the sculpted paws, not the built-in paw spot
    // they were built at (see gloveLocalPosition).
    if (model.sculpted) seatGlovesOnSculptPaws(model, pet.id);
  }
  // Soften the material environment (sculpt fur included — its shader is
  // sculpt.js's, but how much white studio light it drinks is the stage's
  // call): less env flattening/speckle, broader sheen so the rim reads as
  // a soft fur edge rather than a hard sparkle. Eyes/nose keep enough
  // env to glint; the key and rims do the rest.
  {
    const seen = new Set();
    const soften = (item) => {
      const materials = Array.isArray(item.material) ? item.material : [item.material];
      for (const material of materials) {
        if (!material || seen.has(material)) continue;
        seen.add(material);
        if ('envMapIntensity' in material) material.envMapIntensity *= STAGE_LIGHTING.materialEnv;
        if (material.isMeshPhysicalMaterial) {
          if (material.sheen > 0) material.sheenRoughness = Math.max(material.sheenRoughness, 0.68);
          if (material.bumpScale) material.bumpScale *= 0.55;
        }
      }
    };
    model.root.traverse(soften);
    model.props.traverse(soften);
  }
  scene.add(model.root, model.props);

  // Gentle vignette (colour grading): darkens only the far corners.
  let vignette = null;
  if (withRoom) {
    const map = canvasTexture(256, 256, (g, w, h) => {
      const grad = g.createRadialGradient(w / 2, h / 2, w * 0.34, w / 2, h / 2, w * 0.72);
      grad.addColorStop(0, 'rgba(24,16,10,0)');
      grad.addColorStop(1, 'rgba(28,18,10,0.42)');
      g.fillStyle = grad;
      g.fillRect(0, 0, w, h);
    });
    vignette = new THREE.Mesh(new THREE.PlaneGeometry(2.3, 0.86),
      new THREE.MeshBasicMaterial({ map, transparent: true, depthWrite: false, depthTest: false, opacity: 0.78 }));
    vignette.position.set(0, 0, -1.5);
    vignette.renderOrder = 999;
  }

  const camera = new THREE.PerspectiveCamera(30, 1, 0.1, 100);
  if (vignette) { camera.add(vignette); scene.add(camera); }
  return { scene, camera, model, shadow, room, rig, key };
}

// Pull the camera back far enough to fit the pet, ears and all, at any screen shape.
// `far` (0 to 1) pulls back further still, for games that need more room.
// driftX/driftY/fov add the subtle living-camera move (0/0/30 = locked off).
// Clover's ears reach y≈5.0 (everyone else crowns near 4.1): her frame
// lifts and pulls back a touch so the ear tips keep headroom in
// landscape/square shapes instead of cropping on a hop.
const FRAME_TOP = { bunny: 5.05 };
function frame(camera, aspect, far = 0, driftX = 0, driftY = 0, fov = 30, petId = null) {
  const lift = Math.max(0, (FRAME_TOP[petId] ?? 4.1) - 4.1);
  const distance = 11.2 * Math.max(1, 0.62 / aspect) * (1 + far * 0.7) * (1 + lift * 0.07);
  camera.aspect = aspect;
  camera.fov = fov;
  camera.position.set(driftX, 3.1 + lift * 0.55 + far + driftY, distance);
  camera.lookAt(driftX * 0.55, 2.45 + lift * 0.55 + far * 1.3 + driftY * 0.55, 0);
  camera.updateProjectionMatrix();
}

// Probe for WebGL ourselves before handing three.js a canvas: when context
// creation fails inside THREE.WebGLRenderer it logs console errors, and a
// device without WebGL is a supported case (the app falls back to a big
// emoji pet), not an error worth shouting about. Cached: the answer does
// not change during a visit, and probing is not free on low-end GPUs.
let webglProbe = null;
export function hasWebGL() {
  if (webglProbe !== null) return webglProbe;
  try {
    const canvas = document.createElement('canvas');
    const gl = canvas.getContext('webgl2') || canvas.getContext('webgl');
    webglProbe = Boolean(gl);
    // Hand the probe context straight back; the real renderer makes its own.
    gl?.getExtension('WEBGL_lose_context')?.loseContext();
  } catch (error) {
    webglProbe = false;
    warnOnce('webgl-probe', 'Talking Pets: WebGL probe failed; using the non-3D pet.', error);
  }
  return webglProbe;
}

function newRenderer() {
  if (!hasWebGL()) throw new Error('WebGL unavailable on this device');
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
  burstAt: -10, burstSeed: 1, burstKind: 0, confettiAt: -10,
  mood: 'neutral', moodCur: null, moodTarget: null,
  surpriseKind: null, surpriseAt: -10, surpriseScratch: null, autoSurprise: true, nextSurpriseAt: 16,
  roomScene: 'room', roomExplicit: false, lighting: 'day', season: null, lightingExplicit: false, lightingBeforeSleep: null,
  camPunchAt: -10, tailLag: 0, tailLagZ: 0, talkEnv: null, secondary: null,
});

function disposeScene(scene) {
  scene.traverse((item) => {
    item.geometry?.dispose();
    item.material?.map?.dispose();
    item.material?.dispose();
  });
}

// Still pictures of each pet for the picker, as { id: dataURL },
// rendered from the pet's own sculpt/3D canvas (app.js calls this in
// idle time, one pet per slice; options.sculpt dresses sculpt pets).
export function renderThumbnails(pets, width = 240, height = 300, options = {}) {
  const renderer = newRenderer();
  renderer.setSize(width, height, false);
  const images = {};
  const light = studioLight(renderer);
  for (const pet of pets) {
    const { scene, camera, model } = createScene(pet, light, null, { ...options, sculptOptional: true });
    frame(camera, width / height, 0, 0, 0, 30, pet.id);
    pose(model, newViewState(), 0, true);
    renderer.render(scene, camera);
    images[pet.id] = renderer.domElement.toDataURL('image/png');
    model.sculptHandle?.dispose?.(); // removes skins; cached geometry survives
    disposeScene(scene);
  }
  light.dispose();
  renderer.dispose();
  renderer.forceContextLoss();
  return images;
}

// Put a live, animated pet inside `container`. Throws if 3D is unavailable.
// options.sculpt (builder or joints, see mergeSculptModel) swaps the
// built-in plush body for a sculpted one; every view method below —
// talk, poke, dance, feed, sleep, look, games, outfits, paint — works
// the same either way, because pose() drives the same joints.
export function createPetView(container, pet, options = {}) {
  // Cleanup on throw: every resource created below registers a disposer;
  // if construction fails part-way (no WebGL, sculpt declined, scene or
  // first-frame error) they run in reverse so no renderer/context, light,
  // observer, animation loop or canvas leaks into the placeholder.
  const disposers = [];
  try {
    return buildPetView(container, pet, options, disposers);
  } catch (error) {
    for (const dispose of disposers.reverse()) {
      try {
        dispose();
      } catch (cleanupError) {
        warnOnce(`petview-cleanup:${cleanupError?.message ?? cleanupError}`,
          'Talking Pets: cleaning up a failed 3D view also failed.', cleanupError);
      }
    }
    throw error;
  }
}

function buildPetView(container, pet, options, disposers) {
  const renderer = newRenderer();
  disposers.push(() => { renderer.dispose(); renderer.forceContextLoss(); });
  // Start below full quality (lower still on a device that reports few
  // cores / little memory); the frame loop steps up after ~2s of headroom.
  const quality = initialQuality({
    dpr: window.devicePixelRatio,
    cores: navigator.hardwareConcurrency ?? null,
    memory: navigator.deviceMemory ?? null,
  });
  let sharpness = quality.dpr;
  const maxSharpness = quality.maxDpr;
  renderer.setPixelRatio(sharpness);
  const light = studioLight(renderer);
  disposers.push(() => light.dispose());
  const { scene, camera, model, shadow, room, rig, key } = createScene(pet, light, renderer, options);
  disposers.push(() => { model.sculptHandle?.dispose?.(); disposeScene(scene); });
  const canvas = renderer.domElement;
  disposers.push(() => canvas.remove());
  container.replaceChildren(canvas);

  const v = newViewState();
  v.intro = 0; // pop in with a hop when this pet appears
  v.seed = Math.random() * 10;
  v.reducedMotion = prefersReducedMotion();
  const motionQuery = typeof window !== 'undefined' && window.matchMedia
    ? window.matchMedia('(prefers-reduced-motion: reduce)') : null;
  const onMotionChange = (event) => { v.reducedMotion = event.matches; };
  motionQuery?.addEventListener?.('change', onMotionChange);
  disposers.push(() => motionQuery?.removeEventListener?.('change', onMotionChange));
  const raycaster = new THREE.Raycaster();

  // Shadow budget follows the same adaptive quality (1024 -> 512 -> off;
  // the painted contact shadow always remains). Applied before the first
  // render, so a slow device never pays for a 1024 map it cannot afford.
  let shadowTier = 2;
  function setShadowTier(tier) {
    if (tier === shadowTier) return;
    shadowTier = tier;
    key.castShadow = tier > 0;
    const size = tier === 2 ? 1024 : 512;
    if (key.shadow.mapSize.x !== size) {
      key.shadow.mapSize.set(size, size);
      if (key.shadow.map) { key.shadow.map.dispose(); key.shadow.map = null; }
    }
  }
  setShadowTier(quality.shadowTier);

  // kind: 0 = mixed (+3D confetti), 1 = hearts first, 2 = sparkles first.
  function startBurst(kind = 0, delay = 0) {
    v.burstKind = kind;
    v.burstSeed = (v.burstSeed * 31 + 17) % 100000;
    v.burstAt = v.time + delay;
    if (kind !== 1) v.confettiAt = v.time + delay;
  }
  function refreshRoom() { applyRoom(room, v.roomScene, v.lighting, v.season, rig); }
  function punch() { if (!v.reducedMotion) v.camPunchAt = v.time; }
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
    }
    // Living camera: slow drift + look parallax + a small FOV punch on big
    // reactions. All off under reduced motion; framing otherwise unchanged.
    const drift = v.reducedMotion ? 0 : 1;
    const punchAge = v.time - v.camPunchAt;
    const punchK = drift && punchAge >= 0 && punchAge < 0.55 ? Math.sin((punchAge / 0.55) * Math.PI) : 0;
    frame(camera, camera.aspect, v.far,
      (Math.sin(v.time * 0.23) * 0.07 + v.lookSmooth.x * 0.16) * drift,
      (Math.cos(v.time * 0.19) * 0.045 + v.lookSmooth.y * 0.08) * drift,
      30 - punchK * 2.1, pet.id);
    // Room parallaxes against the look direction (depth cue, tiny).
    room.group.position.x = -v.lookSmooth.x * 0.14 * drift;
    room.group.position.y = -v.lookSmooth.y * 0.07 * drift;
    renderer.render(scene, camera);
  }

  function resize() {
    const { clientWidth: width, clientHeight: height } = container;
    if (!width || !height) return;
    renderer.setSize(width, height, false);
    frame(camera, width / height, v.far, 0, 0, 30, pet.id);
    step(0);
  }
  const observer = new ResizeObserver(resize);
  disposers.push(() => observer.disconnect());
  observer.observe(container);
  resize();
  step(0, true);

  // Adaptive quality for a steady 60fps, judged on TIME (~1s windows),
  // not frame count: the old 90-frame window took 9 seconds to notice a
  // 10fps device. Resolution steps down within a window or two when
  // frames run long, and back up only after ~2s of sustained headroom;
  // the shadow map follows the same budget. Sampling itself lives in
  // qualityWindowAverage: repeated >250ms gaps (below ~4fps) complete
  // a slow window instead of resetting it forever.
  const qualityWindow = { last: performance.now(), since: performance.now(), frames: 0, longGaps: 0 };
  let goodWindows = 0;
  disposers.push(() => renderer.setAnimationLoop(null));
  renderer.setAnimationLoop((now) => {
    // The first frame's clock can read earlier than the moment the view was
    // made. Time must never run backwards: the springs would fly apart.
    const gap = now - qualityWindow.last;
    step(Math.max(0, Math.min(0.05, gap / 1000)));
    const average = qualityWindowAverage(qualityWindow, now);
    if (average === null) return;
    const next = adaptiveDpr(sharpness, average, { min: 0.85, max: maxSharpness });
    if (next < sharpness) { // struggling: drop resolution + shadow budget
      model.sculptHandle?.thin?.(); // fur shells are fill-rate too
      sharpness = next;
      renderer.setPixelRatio(sharpness);
      setShadowTier(sharpness <= 0.9 ? 0 : 1);
      goodWindows = 0;
      resize();
    } else if (average > 21) {
      // Still struggling but DPR is already at its floor (or cannot drop
      // further): thin the fur coat independently of resolution, one
      // ladder step per slow window, instead of staying slow forever.
      if (model.sculptHandle?.thin?.()) setShadowTier(0);
      goodWindows = 0;
    } else if (average < 13 && ++goodWindows >= 2) { // ~2s of headroom
      goodWindows = 0;
      if (next > sharpness) {
        sharpness = next;
        renderer.setPixelRatio(sharpness);
        // One upgrade at a time: the shadow map earns its way up in a
        // later good window, not in the same jump as the resolution.
        setShadowTier(Math.min(shadowTier, sharpness >= 1.5 ? 2 : 1));
        resize();
      } else if (shadowTier < 2) {
        // Already at full DPR (e.g. a DPR-1 desktop): the shadow map can
        // still earn its way back to 1024.
        setShadowTier(shadowTier + 1);
      }
    } else if (average >= 13) {
      goodWindows = 0;
    }
  });

  return {
    sculpted: Boolean(model.sculpted),
    viewKind: model.sculpted ? 'sculpt-3d' : '3d',
    // `detail` is the part poked (reacting) or the button pressed (acting).
    // options.t resumes an action mid-beat (the placeholder->sculpt swap in
    // app.js hands over a dance/feed already in progress).
    setState(state, detail = null, options = {}) {
      const waking = v.state === 'sleeping' && state === 'idle';
      Object.assign(v, { state, detail, t: Math.max(0, Number(options?.t) || 0) });
      // Scene/lighting follow the activity unless the integrator pinned them
      // with setRoom()/setSceneLighting() (explicit always wins).
      if (!v.roomExplicit) {
        const wanted = state === 'playing' ? (SCENES[detail] ?? 'room') : state === 'sleeping' ? 'night' : 'room';
        if (wanted !== v.roomScene) { v.roomScene = wanted; if (!v.lightingExplicit) v.lighting = roomScene(wanted).lighting; refreshRoom(); }
      }
      if (state === 'sleeping' && !v.lightingExplicit && v.lighting !== 'night') {
        v.lightingBeforeSleep = v.lighting;
        v.lighting = 'night';
        refreshRoom();
      } else if (waking && !v.lightingExplicit && v.lightingBeforeSleep) {
        v.lighting = v.lightingBeforeSleep;
        v.lightingBeforeSleep = null;
        refreshRoom();
      }
      if (detail === 'tail' || detail === 'dizzy' || detail === 'cheer') punch();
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
    // A burst around the pet. kind: 'hearts' | 'stars' | 'confetti' | 'mixed'.
    burst(kind = 'mixed') {
      startBurst(kind === 'hearts' ? 1 : 0);
      if (kind === 'confetti' || kind === 'mixed') punch();
      step(0);
    },
    // Slow expression layer under the action pose. Moods: neutral, happy,
    // excited, curious, proud, shy, sleepy, sad, grumpy, surprised, love.
    // Unknown names fall back to neutral. Blends over ~1s.
    setMood(mood) {
      v.mood = mood;
      step(0);
    },
    // One idle micro-surprise: 'peekaboo' | 'sneeze' | 'hiccup' | 'yawn'.
    // Pass null to cancel; { auto: false } also stops the idle auto-surprises
    // (they otherwise fire rarely while idle, never under reduced motion).
    setSurprise(kind, options = {}) {
      if (options && options.auto !== undefined) v.autoSurprise = Boolean(options.auto);
      v.surpriseKind = SURPRISES[kind] ? kind : null;
      v.surpriseAt = v.time;
      v.nextSurpriseAt = v.time + 20 + Math.random() * 16;
      if (kind === 'peekaboo' || kind === 'sneeze') punch();
      step(0);
    },
    // Dress the 3D room: 'room' | 'park' | 'bath' | 'night' | 'pitch' |
    // 'gym' | 'show'. Pins the scene (auto scene-following stops) and, unless
    // lighting was pinned separately, applies the scene's default lighting.
    // Pass null to hand control back to automatic scene-following.
    setRoom(scene) {
      if (scene === null || scene === undefined) { v.roomExplicit = false; return; }
      v.roomExplicit = true;
      v.roomScene = scene;
      if (!v.lightingExplicit) v.lighting = roomScene(scene).lighting;
      refreshRoom();
      step(0);
    },
    // Time-of-day lighting: 'day' | 'evening' | 'night', with an optional
    // seasonal tint ('spring' | 'summer' | 'autumn' | 'winter' | null).
    // Pins lighting; pass null mode to unpin (season still applies).
    setSceneLighting(mode, season) {
      if (season !== undefined) v.season = season;
      if (mode === null || mode === undefined) { v.lightingExplicit = false; }
      else { v.lightingExplicit = true; v.lighting = mode; }
      refreshRoom();
      step(0);
    },
    // Seasonal tint hook on its own: 'spring'|'summer'|'autumn'|'winter'|null.
    setSeason(season) {
      v.season = season ?? null;
      refreshRoom();
      step(0);
    },
    // Photo booth: render one frame (room included) and return a PNG data URL.
    // Rendered and read in the same task, so no preserveDrawingBuffer cost.
    snapshot() {
      step(0);
      return canvas.toDataURL('image/png');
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
      // Sculpt skin is raycast by region (its mesh raycast is disabled);
      // feel() also lets the hidden primitive shapes answer below.
      model.sculptHandle?.feel?.(raycaster);
      if (model.sculptHandle?.regionAt) {
        let region = null;
        try {
          region = model.sculptHandle.regionAt(raycaster);
        } catch (error) {
          if (!model.sculptRegionFailed) {
            model.sculptRegionFailed = true;
            console.warn('Talking Pets: sculpt paint region failed; using tap shapes.', error);
          }
        }
        if (region && model.paintable[region]) {
          const entry = model.paintable[region];
          if (entry.apply) entry.apply(color); else entry.color.set(color);
          painted[region] = color;
          return region;
        }
      }
      for (const hit of raycaster.intersectObject(model.root, true)) {
        const region = hit.object.userData.paint; // eyes, nose and the like have none: look behind them
        let shown = Boolean(region) && Boolean(model.paintable[region]);
        for (let item = hit.object; item && shown; item = item.parent) shown = item.visible;
        if (!shown) continue;
        const entry = model.paintable[region];
        if (entry.apply) entry.apply(color); else entry.color.set(color);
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
      for (const [region, color] of Object.entries(colors ?? {})) {
        const entry = model.paintable[region];
        if (!entry) continue;
        if (entry.apply) entry.apply(color); else entry.color.set(color);
        painted[region] = color;
      }
      step(0);
    },
    // Back to the colours it was born with.
    clearPaint() {
      for (const region of Object.keys(painted)) {
        const entry = model.paintable[region];
        if (entry?.restore) entry.restore();
        else if (entry) entry.color.set(entry.userData.original);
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
        for (const [id, item] of Object.entries(items)) item.visible = outfit?.[slot] === id;
      }
      step(0);
    },
    // What is under this screen point: 'head', 'belly', 'tail', 'feet', a boxing pad ('pad0'…),
    // a bubble ('bubble0'…), a hiding place ('spot0'…) or null.
    pick(clientX, clientY) {
      const rect = canvas.getBoundingClientRect();
      const point = new THREE.Vector2(((clientX - rect.left) / rect.width) * 2 - 1, -((clientY - rect.top) / rect.height) * 2 + 1);
      raycaster.setFromCamera(point, camera);
      model.sculptHandle?.feel?.(raycaster); // hidden primitive shapes feel taps
      let hitSculptBody = false;
      for (const hit of raycaster.intersectObjects([model.root, model.props], true)) {
        let zone = null;
        let shown = true;
        for (let item = hit.object; item; item = item.parent) {
          zone ??= item.userData.zone;
          shown &&= item.visible;
          if (item === model.root && shown) hitSculptBody = true;
        }
        if (zone && shown) return zone;
      }
      // A sculpt mesh nobody tagged with a zone is still the pet: a tap
      // on it giggles (belly) instead of falling through as a miss.
      return model.sculpted && hitSculptBody ? 'belly' : null;
    },
    step,
    dispose() {
      motionQuery?.removeEventListener?.('change', onMotionChange);
      renderer.setAnimationLoop(null);
      observer.disconnect();
      model.sculptHandle?.dispose?.(); // skins out first; cached geometry survives
      disposeScene(scene);
      light.dispose();
      renderer.dispose();
      renderer.forceContextLoss();
      canvas.remove();
    },
  };
}
