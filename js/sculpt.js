// Sculpted pets: one seamless, furry skin over the same joints pet3d.js
// animates, polished towards the hero artwork (cream/golden coat, big
// glossy eyes, soft muzzle, floppy ears). A pet without a sculpt keeps its
// built-in primitive model — applySculpt() returns false and nothing
// changes, so the primitive pet is always the fallback.
//
// Why generated geometry instead of the PR #4 .glb: the 757KB binary
// cannot be pushed through the UTF-8 GitHub connector, and embedding it
// as base64 would ship ~1MB of text for one pet (the hero-art route).
// Instead the sculpt is a signed-distance field of ellipsoids/capsules
// (a prim spec per pet, PRIM_SPECS below) polygonised at runtime by
// marching tetrahedra, with skin weights, paint regions and fur
// direction/length derived from the same primitives. No binary model or
// image files ship. That does not by itself clear every rights question:
// the hero puppy image was used as visual reference and some code was
// ported from PR #4 — see the provenance record in ASSETS.md before
// publishing or using sculpt renders in store screenshots.
//
// Canonical spec/budget split (one of each, no duplicates):
// js/sculpt-specs.js owns SCULPT_SPECS (design specs for the five
// non-Biscuit pets) and SCULPT_BUDGET (imported and enforced here);
// PRIM_SPECS here merges the buildable primitive specs: Biscuit below,
// Dumpling/Clover from js/sculpt-prims-a.js, Tangelo/Miso/Rusty from
// js/sculpt-prims-b.js — all six hero pets. A design spec alone, or an
// id added to app.js SCULPT_PETS alone, does not make a sculpt — the
// pet needs a prim spec in PRIM_SPECS first.
//
// Generation is lazy but not cheap: polygonising Biscuit is one
// synchronous block measured at roughly 250-500ms in Node (expect the
// same order on a phone), so loadSculpts() yields first and app.js only
// warms it in idle time. Nothing here runs until loadSculpts() or
// applySculpt() is called for a sculpted pet.
//
// Ported from PR #4 (claude/project-thread-vqfcpi): the fur-shell shader,
// the glossy layered eyes with lids/glints, the proxy-layer tap trick,
// paint-region raycast and coat thinning. The GLB loader and the binary
// model are replaced by the runtime generator (provenance: ASSETS.md).

import * as THREE from '../vendor/three.module.js';
import {
  SCULPT_BUDGET,
  SCULPT_SPECS as PLANNED_SCULPT_SPECS,
} from './sculpt-specs.js';
import { PRIM_SPECS_A } from './sculpt-prims-a.js';
import { PRIM_SPECS_B } from './sculpt-prims-b.js';

export { SCULPT_BUDGET, PLANNED_SCULPT_SPECS };

const PROXY = 1; // drawing layer for the simple shapes, kept only to feel for taps
const MAX_SHELLS = SCULPT_BUDGET.maxFurShells; // high tier; plans start lower
const SHELL_STEPS = [6, 4, 2, 0]; // thin() walks down this ladder

// Report a sculpt failure once per distinct signature: generation or
// dressing can be retried on every pick, and a broken sculpt must be
// visible in the console without flooding it (no silent catches).
const warnedOnce = new Set();
function warnOnce(key, message, error) {
  if (warnedOnce.has(key)) return;
  if (warnedOnce.size >= 50) warnedOnce.clear();
  warnedOnce.add(key);
  console.warn(message, error);
}
const warnSculptFailed = (id, error) => warnOnce(
  `sculpt:${id}:${error?.name ?? 'Error'}:${error?.message ?? error}`,
  `Talking Pets: sculpt for ${id} failed, keeping the simple model.`,
  error,
);
const FIXED = { mouth: '#4a1220', tongue: '#e56b82', lip: '#7a4a3a' };
const clamp01 = (v) => Math.min(1, Math.max(0, v));
const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));

// ---------------------------------------------------------------------------
// Sculpt specs. One entry per sculpted pet; everything is in pet3d root
// space (feet at y=0, head joint at y=2.0, facing +z) so wardrobe, props
// and tap zones from the primitive model still line up.
//
// prims: smooth-min union of ellipsoids ('ell', centre c, radii r, optional
// rotZ/rotY) and tapered capsules ('cap', a->b, r->r2). 'sub' ellipsoids
// carve (eye sockets). Each prim names the joint that moves it, the paint
// region it colours, and its fur [flowX, flowY, flowZ, length]. k is the
// blend radius where it melts into its neighbours — the seamless part.
//
// To sculpt another pet: start from its design spec in
// js/sculpt-specs.js, copy a prim spec and reshape the prims (pointy
// ears are stacked flattened ellipsoids, a bunny ear is a long flattened
// ellipsoid, panda eye patches are 'head:dark' prims), set its
// palette/face (incl. noseColor/noseScale, lid region, irisGlow, blush
// position, whiskers), add it to PRIM_SPECS, and only then add its id
// to app.js SCULPT_PETS. Adding the id alone is insufficient — without
// a prim spec here hasSculpt() is false and the pet keeps its hero
// picture. Joints, fur, eyes, paint and the fallback then come for free.
// ---------------------------------------------------------------------------

const both = (fn) => [-1, 1].map(fn).flat();
const JOINTS = ['torso', 'head', 'jaw', 'armL', 'armR', 'tail', 'earL', 'earR'];
const REGIONS = [
  'head:fur', 'head:dark', 'head:inner', 'head:belly',
  'belly:fur', 'belly:belly', 'belly:limb',
  'feet:limb', 'tail:fur', 'tail:belly',
  'mouth', 'tongue', 'lip', // fixed colours, kept last (wet-look in shader)
];

const DOG = {
  bounds: { min: [-1.45, -0.08, -1.25], max: [1.45, 4.02, 1.25] },
  // Hero-image palette: cream/golden, belly and muzzle paler, ears a
  // shade deeper. Applied to the model's paintable colours (and their
  // reset originals) so painting and reset stay consistent.
  // Ear/arm separation (PO reject): the ear-front repaint lands on
  // 'head:inner', so that region is now a deeper gold than the head
  // instead of paler (the old #f3d9b0 washed the ears into the skull),
  // arms ('belly:limb') deepen against the body, and paws/feet
  // ('feet:limb') go paler against the arms.
  palette: {
    'head:fur': '#f0d6a8', 'head:dark': '#dfb47c', 'head:inner': '#dfae72',
    'head:belly': '#f6e3bd', 'belly:fur': '#eac891', 'belly:belly': '#f4e2ba',
    'belly:limb': '#d8a55f', 'feet:limb': '#f6e3ba',
    'tail:fur': '#eac891', 'tail:belly': '#fbf0d8',
  },
  face: {
    // Head-local. Deliberately smaller and wider-set than the first
    // sculpt: at r=0.265 the eyes read as black discs, not the hero's
    // warm brown eyes with a visible white crescent.
    eye: { x: 0.42, y: 0.96, z: 0.65, r: 0.235 },
    iris: '#6b3a1a', irisGlow: '#ffc27a', lid: 'head:fur',
    nose: [0, 0.68, 1.0], noseColor: '#4a2c20', noseScale: [1, 1, 1],
    blush: [0.84, 0.52, 0.58], whiskers: 0,
    mouth: [0, 0.40, 0.98],
    jawAt: [0, 0.30, 0.30], // jaw pivot, head-local
    jawOpen: 0.5,
    armBind: 0.35, // idle arm swing the skin is sculpted in (pose() rest)
  },
  prims: [
    // Head: broad skull wider than the chest (baby proportions, hero),
    // forehead dome, cheek puffs, soft jawline. Shorter hair than the
    // first sculpt everywhere except the ears: long shell offsets were
    // the speckled halo in screenshots.
    { shape: 'ell', c: [0, 2.88, -0.04], r: [1.10, 0.86, 0.88], joint: 'head', region: 'head:fur', hair: [0, -0.55, -0.45, 0.30], k: 0.20 },
    { shape: 'ell', c: [0, 3.24, -0.12], r: [0.86, 0.60, 0.76], joint: 'head', region: 'head:fur', hair: [0, -0.4, -0.6, 0.29], k: 0.20 },
    { shape: 'ell', c: [0, 3.22, 0.48], r: [0.68, 0.34, 0.42], joint: 'head', region: 'head:fur', hair: [0, -0.5, -0.3, 0.30], k: 0.16 },
    ...both((s) => [
      { shape: 'ell', c: [s * 0.64, 2.56, 0.30], r: [0.48, 0.42, 0.44], joint: 'head', region: 'head:fur', hair: [s * 0.35, -0.8, 0.1, 0.36], k: 0.18 },
    ]),
    { shape: 'ell', c: [0, 2.36, 0.16], r: [0.66, 0.34, 0.54], joint: 'head', region: 'head:fur', hair: [0, -0.9, 0.05, 0.40], k: 0.20 },
    // Muzzle: pale, wide and flat (never a snout cone), two lobes;
    // chin rides the jaw joint.
    { shape: 'ell', c: [0, 2.54, 0.72], r: [0.52, 0.29, 0.33], joint: 'head', region: 'head:belly', hair: [0, -0.3, 0.4, 0.07], k: 0.12 },
    ...both((s) => [
      { shape: 'ell', c: [s * 0.27, 2.50, 0.86], r: [0.26, 0.20, 0.20], joint: 'head', region: 'head:belly', hair: [s * 0.2, -0.3, 0.4, 0.06], k: 0.10 },
    ]),
    { shape: 'ell', c: [0, 2.30, 0.60], r: [0.38, 0.21, 0.30], joint: 'jaw', region: 'head:belly', hair: [0, -0.7, 0.3, 0.15], k: 0.18 },
    // The hero's little sprout of head fur, kept small and soft.
    { shape: 'cap', a: [0.02, 3.72, 0.0], b: [0.14, 3.90, 0.08], r: 0.07, r2: 0.028, joint: 'head', region: 'head:fur', hair: [0.3, 0.6, 0.1, 0.5], k: 0.09 },
    { shape: 'cap', a: [-0.08, 3.70, -0.02], b: [-0.18, 3.84, 0.04], r: 0.055, r2: 0.024, joint: 'head', region: 'head:fur', hair: [-0.3, 0.6, 0.1, 0.5], k: 0.09 },
    // Floppy ears with real volume: three tapered, thick (z) prims
    // angled out then down, so quarter views show a plush ear, not a
    // flat flap. Longest fur on the body, like the hero. Pushed out
    // and back with tight blend radii (PO reject) so a groove separates
    // ear from cheek instead of melting into the skull.
    ...both((s) => [
      { shape: 'ell', c: [s * 0.94, 3.18, -0.05], r: [0.33, 0.34, 0.30], joint: s < 0 ? 'earL' : 'earR', region: 'head:dark', hair: [s * 0.2, -0.9, 0, 0.62], k: 0.08 },
      { shape: 'ell', c: [s * 1.10, 2.82, -0.01], r: [0.32, 0.52, 0.30], rotZ: s * 0.24, rotY: -s * 0.10, joint: s < 0 ? 'earL' : 'earR', region: 'head:dark', hair: [s * 0.15, -1, 0, 0.64], k: 0.07 },
      { shape: 'ell', c: [s * 1.16, 2.40, 0.03], r: [0.27, 0.36, 0.26], rotZ: s * 0.20, rotY: -s * 0.08, joint: s < 0 ? 'earL' : 'earR', region: 'head:dark', hair: [s * 0.15, -1, 0, 0.62], k: 0.07 },
    ]),
    // Body: a pear, not a column — narrow chest/neck melting under
    // the head, wide low belly and hips.
    { shape: 'ell', c: [0, 0.98, 0.0], r: [0.98, 0.90, 0.78], joint: 'torso', region: 'belly:fur', hair: [0, -1, -0.1, 0.38], k: 0.20 },
    { shape: 'ell', c: [0, 1.64, -0.04], r: [0.68, 0.58, 0.58], joint: 'torso', region: 'belly:fur', hair: [0, -1, -0.05, 0.36], k: 0.20 },
    { shape: 'ell', c: [0, 2.04, 0.0], r: [0.62, 0.44, 0.52], joint: 'torso', region: 'belly:fur', hair: [0, -0.9, 0, 0.40], k: 0.20 },
    ...both((s) => [
      { shape: 'ell', c: [s * 0.58, 0.50, 0.0], r: [0.46, 0.50, 0.50], joint: 'torso', region: 'belly:fur', hair: [s * 0.2, -0.9, 0, 0.44], k: 0.18 },
      { shape: 'ell', c: [s * 0.58, 0.46, 0.28], r: [0.36, 0.42, 0.40], joint: 'torso', region: 'belly:fur', hair: [s * 0.15, -0.9, 0.15, 0.40], k: 0.14 },
    ]),
    // Arms hang diagonally in front of the belly, paws forward and
    // in, like the hero. Tight blend radii (k) keep a groove between
    // arm and torso instead of melting them into one column; the
    // deeper limb colour finishes the separation.
    ...both((s) => [
      { shape: 'ell', c: [s * 0.71, 1.70, 0.20], r: [0.27, 0.30, 0.28], joint: s < 0 ? 'armL' : 'armR', region: 'belly:limb', hair: [s * 0.2, -0.9, 0.1, 0.40], k: 0.08 },
      { shape: 'cap', a: [s * 0.71, 1.64, 0.34], b: [s * 0.45, 1.24, 0.64], r: 0.24, r2: 0.21, joint: s < 0 ? 'armL' : 'armR', region: 'belly:limb', hair: [s * 0.1, -1, 0.15, 0.34], k: 0.05 },
      { shape: 'ell', c: [s * 0.43, 1.12, 0.68], r: [0.25, 0.25, 0.23], joint: s < 0 ? 'armL' : 'armR', region: 'feet:limb', hair: [s * 0.1, -0.9, 0.25, 0.30], k: 0.05 },
    ]),
    // Wide, flat planted feet with toe bumps, stance wider than the
    // chest so the silhouette grounds like the hero.
    ...both((s) => [
      { shape: 'ell', c: [s * 0.52, 0.34, 0.14], r: [0.30, 0.30, 0.34], joint: 'torso', region: 'feet:limb', hair: [0, -0.6, 0.3, 0.28], k: 0.16 },
      { shape: 'ell', c: [s * 0.50, 0.18, 0.36], r: [0.40, 0.20, 0.50], joint: 'torso', region: 'feet:limb', hair: [0, -0.4, 0.5, 0.24], k: 0.12 },
      ...[-0.18, 0, 0.18].map((off) => ({
        shape: 'ell', c: [s * 0.50 + off, 0.15, 0.78], r: [0.14, 0.13, 0.16],
        joint: 'torso', region: 'belly:limb', hair: [0, -0.3, 0.6, 0.16], k: 0.07,
      })),
    ]),
    // Tail curling up behind and out to the side, pale tip — visible
    // in quarter view, wagging clear of the hip.
    { shape: 'cap', a: [0.10, 0.72, -0.55], b: [0.68, 0.98, -0.86], r: 0.19, r2: 0.15, joint: 'tail', region: 'tail:fur', hair: [0.3, 0.4, -0.5, 0.55], k: 0.14 },
    { shape: 'ell', c: [0.72, 1.05, -0.84], r: [0.17, 0.18, 0.16], joint: 'tail', region: 'tail:belly', hair: [0.3, 0.5, -0.4, 0.58], k: 0.11 },
    // Eye sockets carved so the glossy balls seat into the skull.
    ...both((s) => [
      { shape: 'sub', c: [s * 0.45, 2.99, 0.82], r: [0.29, 0.30, 0.26], k: 0.05 },
    ]),
  ],
};

export const PRIM_SPECS = { dog: DOG, ...PRIM_SPECS_A, ...PRIM_SPECS_B };
export const hasSculpt = (id) => Object.hasOwn(PRIM_SPECS, id);

// Imported design metadata, wired in rather than precached dead: what is
// planned for a pet (sculpt-specs.js) vs what can actually be built today
// (PRIM_SPECS here — all six hero pets), under the one canonical budget.
export function sculptMetadata(id) {
  return {
    id,
    buildable: hasSculpt(id),
    planned: PLANNED_SCULPT_SPECS[id] ?? null,
    budget: SCULPT_BUDGET,
  };
}

// Adaptive quality: fur shells are the fill-rate cost (each shell redraws
// the whole skin), grid cell is the one-off generation cost + silhouette
// smoothness. pet3d's frame loop can still thin() further at runtime.
export function shellPlan({ cores = null, memory = null, dpr = 1 } = {}) {
  // Conservative starts, counted as drawn triangles (skin x (shells+1))
  // against SCULPT_BUDGET: low ~27k x 3, default ~38k x 5, high ~38k x 7.
  // pet3d's frame loop thins further if the device still struggles, so
  // starting low costs a slightly thinner coat, never a janky first minute.
  if ((cores !== null && cores <= 4) || (memory !== null && memory <= 2)) {
    return { shells: SCULPT_BUDGET.lowFurShells, cell: 0.095 };
  }
  if (cores !== null && cores >= 8 && dpr >= 1.5) {
    return { shells: SCULPT_BUDGET.maxFurShells, cell: 0.083 };
  }
  return { shells: SCULPT_BUDGET.defaultFurShells, cell: 0.083 };
}

function deviceHints() {
  if (typeof navigator === 'undefined') return {};
  return {
    cores: navigator.hardwareConcurrency ?? null,
    memory: navigator.deviceMemory ?? null,
    dpr: typeof window !== 'undefined' ? window.devicePixelRatio ?? 1 : 1,
  };
}

// ---------------------------------------------------------------------------
// Signed-distance field over a spec's primitives.
// ---------------------------------------------------------------------------

function prepare(spec) {
  // Flattened numeric fields: the field is evaluated ~150k times per
  // build, so this loop avoids array indexing and property lookups.
  return spec.prims.map((prim) => {
    const p = { ...prim, k: prim.k ?? 0.18, jointIndex: JOINTS.indexOf(prim.joint) };
    if (p.shape === 'cap') {
      [p.ax, p.ay, p.az] = p.a;
      p.bax = p.b[0] - p.a[0]; p.bay = p.b[1] - p.a[1]; p.baz = p.b[2] - p.a[2];
      p.len2 = p.bax * p.bax + p.bay * p.bay + p.baz * p.baz;
      p.bcx = (p.a[0] + p.b[0]) / 2; p.bcy = (p.a[1] + p.b[1]) / 2; p.bcz = (p.a[2] + p.b[2]) / 2;
      p.br = Math.sqrt(p.len2) / 2 + Math.max(p.r, p.r2 ?? p.r);
    } else {
      [p.cx, p.cy, p.cz] = p.c;
      [p.irx, p.iry, p.irz] = p.r.map((v) => 1 / v);
      [p.irx2, p.iry2, p.irz2] = p.r.map((v) => 1 / (v * v));
      p.minR = Math.min(...p.r);
      p.bcx = p.cx; p.bcy = p.cy; p.bcz = p.cz;
      p.br = Math.max(...p.r);
      if (p.rotZ) { p.cosZ = Math.cos(-p.rotZ); p.sinZ = Math.sin(-p.rotZ); }
      if (p.rotY) { p.cosY = Math.cos(-p.rotY); p.sinY = Math.sin(-p.rotY); }
    }
    return p;
  });
}

function primDistance(p, x, y, z) {
  if (p.shape === 'cap') {
    const pax = x - p.ax, pay = y - p.ay, paz = z - p.az;
    const t = clamp01((pax * p.bax + pay * p.bay + paz * p.baz) / p.len2);
    const dx = pax - p.bax * t, dy = pay - p.bay * t, dz = paz - p.baz * t;
    return Math.sqrt(dx * dx + dy * dy + dz * dz) - (p.r + ((p.r2 ?? p.r) - p.r) * t);
  }
  let px = x - p.cx, py = y - p.cy, pz = z - p.cz;
  if (p.cosZ !== undefined) [px, py] = [px * p.cosZ - py * p.sinZ, px * p.sinZ + py * p.cosZ];
  if (p.cosY !== undefined) [px, pz] = [px * p.cosY - pz * p.sinY, px * p.sinY + pz * p.cosY];
  const ax = px * p.irx, ay = py * p.iry, az = pz * p.irz;
  const bx = px * p.irx2, by = py * p.iry2, bz = pz * p.irz2;
  const k0 = Math.sqrt(ax * ax + ay * ay + az * az);
  const k1 = Math.sqrt(bx * bx + by * by + bz * bz);
  return k1 === 0 ? -p.minR : (k0 * (k0 - 1)) / k1;
}

const smin = (a, b, k) => {
  const h = clamp01(0.5 + (0.5 * (b - a)) / k);
  return b + (a - b) * h - k * h * (1 - h);
};

// Field value only (grid + normals). Bounding-sphere early-out keeps the
// grid evaluations cheap: a prim far beyond the current best plus its
// blend radius cannot move the smooth-min.
function field(prims, x, y, z) {
  let d = 100; // finite seed: smin(Infinity, b) would be NaN via Inf * 0
  for (const p of prims) {
    if (p.shape === 'sub') continue;
    const reach = d + p.k + p.br;
    if (reach > 0) {
      const dx = x - p.bcx, dy = y - p.bcy, dz = z - p.bcz;
      if (dx * dx + dy * dy + dz * dz > reach * reach) continue;
    }
    d = smin(d, primDistance(p, x, y, z), p.k);
  }
  for (const p of prims) {
    if (p.shape === 'sub') d = -smin(-d, primDistance(p, x, y, z), p.k); // smooth subtract
  }
  return d;
}

// ---------------------------------------------------------------------------
// Marching tetrahedra: indexed, vertices shared across cells so shading,
// fur shells and skinning are smooth. Attributes are evaluated at each
// surface vertex from the primitives themselves (nearest prim colours it,
// joint influence falls off with distance), which is what makes region
// boundaries and joint blends land in the right places.
// ---------------------------------------------------------------------------

const CORNERS = [[0, 0, 0], [1, 0, 0], [0, 1, 0], [1, 1, 0], [0, 0, 1], [1, 0, 1], [0, 1, 1], [1, 1, 1]];
const TETS = [[0, 1, 3, 7], [0, 3, 2, 7], [0, 2, 6, 7], [0, 6, 4, 7], [0, 4, 5, 7], [0, 5, 1, 7]];

function polygonise(spec, prims, cell) {
  const { min, max } = spec.bounds;
  const n = [0, 1, 2].map((i) => Math.ceil((max[i] - min[i]) / cell));
  const [nx, ny, nz] = n;
  const values = new Float32Array((nx + 1) * (ny + 1) * (nz + 1));
  const at = (i, j, k) => (k * (ny + 1) + j) * (nx + 1) + i;
  // Sparse evaluation: exact field on a coarse (every-other) grid first,
  // then exact values only for fine corners near the surface. Corners
  // deep inside/outside get a same-sign approximation — the field is
  // ~1-Lipschitz, so a coarse neighbourhood beyond +/-0.17 cannot straddle
  // zero at the fine corner, and crossing edges always have exact ends.
  for (let k = 0; k <= nz; k += 2) {
    for (let j = 0; j <= ny; j += 2) {
      for (let i = 0; i <= nx; i += 2) {
        values[at(i, j, k)] = field(prims, min[0] + i * cell, min[1] + j * cell, min[2] + k * cell);
      }
    }
  }
  // Coarse neighbours bracketing each fine index, per axis.
  const bracket = (count) => Array.from({ length: count + 1 }, (_, i) => {
    const lo = Math.min(count - (count % 2), Math.max(0, (i >> 1) * 2 - (i % 2 ? 0 : 2)));
    return [lo, Math.min(count - (count % 2), lo + 2)];
  });
  const bx = bracket(nx), by = bracket(ny), bz = bracket(nz);
  for (let k = 0; k <= nz; k++) {
    for (let j = 0; j <= ny; j++) {
      for (let i = 0; i <= nx; i++) {
        if (i % 2 === 0 && j % 2 === 0 && k % 2 === 0) continue;
        let lo = Infinity, hi = -Infinity;
        for (let dk = 0; dk < 2; dk++) {
          for (let dj = 0; dj < 2; dj++) {
            const row = at(0, by[j][dj], bz[k][dk]);
            const v0 = values[row + bx[i][0]];
            const v1 = values[row + bx[i][1]];
            if (v0 < lo) lo = v0;
            if (v1 < lo) lo = v1;
            if (v0 > hi) hi = v0;
            if (v1 > hi) hi = v1;
          }
        }
        values[at(i, j, k)] = lo > 0.17 ? lo - 0.05
          : hi < -0.17 ? hi + 0.05
            : field(prims, min[0] + i * cell, min[1] + j * cell, min[2] + k * cell);
      }
    }
  }

  const positions = [];
  const index = [];
  const vertexOnEdge = new Map();

  function edgeVertex(a, b) {
    // a/b: {id, pos, value}; interpolate where the field crosses zero.
    const key = a.id < b.id ? a.id * values.length + b.id : b.id * values.length + a.id;
    let vertex = vertexOnEdge.get(key);
    if (vertex === undefined) {
      const t = a.value / (a.value - b.value);
      vertex = positions.length / 3;
      positions.push(
        a.pos[0] + (b.pos[0] - a.pos[0]) * t,
        a.pos[1] + (b.pos[1] - a.pos[1]) * t,
        a.pos[2] + (b.pos[2] - a.pos[2]) * t,
      );
      vertexOnEdge.set(key, vertex);
    }
    return vertex;
  }

  function triangle(verts, insideCentre) {
    // Wind so the face normal points away from the solid.
    const a = verts[0] * 3, b = verts[1] * 3, c = verts[2] * 3;
    const ux = positions[b] - positions[a], uy = positions[b + 1] - positions[a + 1], uz = positions[b + 2] - positions[a + 2];
    const vx = positions[c] - positions[a], vy = positions[c + 1] - positions[a + 1], vz = positions[c + 2] - positions[a + 2];
    const dot = (uy * vz - uz * vy) * ((positions[a] + positions[b] + positions[c]) / 3 - insideCentre[0])
      + (uz * vx - ux * vz) * ((positions[a + 1] + positions[b + 1] + positions[c + 1]) / 3 - insideCentre[1])
      + (ux * vy - uy * vx) * ((positions[a + 2] + positions[b + 2] + positions[c + 2]) / 3 - insideCentre[2]);
    if (dot < 0) index.push(verts[0], verts[2], verts[1]);
    else index.push(verts[0], verts[1], verts[2]);
  }

  const cornerOffsets = CORNERS.map(([di, dj, dk]) => at(di, dj, dk));
  for (let k = 0; k < nz; k++) {
    for (let j = 0; j < ny; j++) {
      for (let i = 0; i < nx; i++) {
        const base = at(i, j, k);
        let anyIn = false, anyOut = false;
        for (const offset of cornerOffsets) {
          if (values[base + offset] < 0) anyIn = true; else anyOut = true;
        }
        if (!anyIn || !anyOut) continue;
        const corners = CORNERS.map(([di, dj, dk], c) => ({
          id: base + cornerOffsets[c],
          pos: [min[0] + (i + di) * cell, min[1] + (j + dj) * cell, min[2] + (k + dk) * cell],
          value: values[base + cornerOffsets[c]],
        }));
        for (const tet of TETS) {
          const pts = tet.map((c) => corners[c]);
          const inside = pts.filter((p) => p.value < 0);
          if (!inside.length || inside.length === 4) continue;
          const outside = pts.filter((p) => p.value >= 0);
          const centre = [0, 1, 2].map((axis) => inside.reduce((sum, p) => sum + p.pos[axis], 0) / inside.length);
          if (inside.length === 1) {
            triangle(outside.map((o) => edgeVertex(inside[0], o)), centre);
          } else if (inside.length === 3) {
            triangle(inside.map((p) => edgeVertex(outside[0], p)), centre);
          } else {
            const [a, b] = inside;
            const [c, d] = outside;
            const ac = edgeVertex(a, c), ad = edgeVertex(a, d);
            const bc = edgeVertex(b, c), bd = edgeVertex(b, d);
            triangle([ac, ad, bd], centre);
            triangle([ac, bd, bc], centre);
          }
        }
      }
    }
  }
  // Trilinear sample of the grid field: gradient normals from this are
  // far cheaper than six fresh field evaluations per vertex.
  const sample = (x, y, z) => {
    const fx = clamp((x - min[0]) / cell, 0, nx - 0.001);
    const fy = clamp((y - min[1]) / cell, 0, ny - 0.001);
    const fz = clamp((z - min[2]) / cell, 0, nz - 0.001);
    const i = Math.floor(fx), j = Math.floor(fy), k = Math.floor(fz);
    const tx = fx - i, ty = fy - j, tz = fz - k;
    const lerp = (a, b, t) => a + (b - a) * t;
    return lerp(
      lerp(lerp(values[at(i, j, k)], values[at(i + 1, j, k)], tx),
        lerp(values[at(i, j + 1, k)], values[at(i + 1, j + 1, k)], tx), ty),
      lerp(lerp(values[at(i, j, k + 1)], values[at(i + 1, j, k + 1)], tx),
        lerp(values[at(i, j + 1, k + 1)], values[at(i + 1, j + 1, k + 1)], tx), ty),
      tz);
  };
  return { positions: new Float32Array(positions), index, sample };
}

// Per-vertex normal (field gradient), paint regions, fur and skin weights.
function attributes(spec, prims, positions, sample, cell) {
  const count = positions.length / 3;
  const normals = new Float32Array(count * 3);
  const colours = new Float32Array(count * 4); // regionFrom, regionTo, mix, shade (0..255)
  const hair = new Float32Array(count * 4); // flow xyz, length
  const skinIndex = new Uint16Array(count * 4);
  const skinWeight = new Float32Array(count * 4);
  const eps = cell;
  const distances = new Float32Array(prims.length);

  for (let v = 0; v < count; v++) {
    const x = positions[v * 3], y = positions[v * 3 + 1], z = positions[v * 3 + 2];
    let gx = sample(x + eps, y, z) - sample(x - eps, y, z);
    let gy = sample(x, y + eps, z) - sample(x, y - eps, z);
    let gz = sample(x, y, z + eps) - sample(x, y, z - eps);
    const gl = Math.hypot(gx, gy, gz) || 1;
    gx /= gl; gy /= gl; gz /= gl;
    normals.set([gx, gy, gz], v * 3);

    // Exact prim distances only where they can matter (nearest/second
    // for colour, within falloff range for weights): bounding-sphere
    // lower bounds first, exact for anything near the best bound.
    let bestBound = Infinity;
    for (let i = 0; i < prims.length; i++) {
      const p = prims[i];
      if (p.shape === 'sub') { distances[i] = Infinity; continue; }
      const dx = x - p.bcx, dy = y - p.bcy, dz = z - p.bcz;
      distances[i] = Math.sqrt(dx * dx + dy * dy + dz * dz) - p.br;
      if (distances[i] < bestBound) bestBound = distances[i];
    }
    let nearest = -1, second = -1;
    for (let i = 0; i < prims.length; i++) {
      if (distances[i] === Infinity) continue;
      if (distances[i] < bestBound + 0.6) distances[i] = primDistance(prims[i], x, y, z);
      if (nearest < 0 || distances[i] < distances[nearest]) { second = nearest; nearest = i; }
      else if (second < 0 || distances[i] < distances[second]) second = i;
    }
    const a = prims[nearest];
    const b = prims[second];
    let from = REGIONS.indexOf(b.region);
    let to = REGIONS.indexOf(a.region);
    let mix = a.region === b.region ? 1 : clamp01(0.5 + (distances[second] - distances[nearest]) * 3.4); // crisp markings, still feathered

    // Pale belly/chest patch on the front of the torso (hero artwork),
    // and paler inner ears where the ear faces forwards.
    const patch = spec.bellyPatch ?? {};
    const patchEllipse = (x / (patch.rx ?? 0.58)) ** 2 + ((y - (patch.cy ?? 1.08)) / (patch.ry ?? 0.68)) ** 2;
    if (a.joint === 'torso' && a.region === 'belly:fur' && z > 0.28 && patchEllipse < 1.25) {
      from = to;
      to = REGIONS.indexOf('belly:belly');
      mix = clamp01((1.25 - patchEllipse) / 0.8) * clamp01((z - 0.28) / 0.25) * (patch.strength ?? 0.82);
    } else if ((a.joint === 'earL' || a.joint === 'earR') && z > 0.06) {
      from = to;
      to = REGIONS.indexOf('head:inner');
      mix = clamp01((z - 0.06) / 0.16) * 0.85;
    }

    // Warm crease shading: undersides and the shadow under the chin/ears
    // darken towards warm brown in the shader, never grey.
    let shade = 0.89 + 0.11 * clamp01(gy * 0.5 + 0.5);
    if (y > 1.95 && y < 2.45 && z > 0.25) shade -= 0.07; // under the chin
    if (y < 0.3) shade -= 0.04; // where feet meet the floor
    colours.set([from, to, mix * 255, clamp(shade, 0.62, 1) * 255], v * 4);

    const flow = a.hair ?? [0, -1, 0, 0.6];
    hair.set([flow[0], flow[1], flow[2], flow[3]], v * 4);

    // Joint influence falls off with distance from each prim's surface;
    // neck, shoulders and ear roots blend instead of tearing.
    // Softmax by distance: the nearest prim's joint owns the vertex,
    // with real blending only where prims genuinely overlap (neck,
    // shoulders, ear roots). A linear falloff let the torso claim half
    // the paw (it is embedded in the belly prim) and webbed on a wave.
    const influence = new Float32Array(JOINTS.length);
    for (let i = 0; i < prims.length; i++) {
      if (prims[i].shape === 'sub' || distances[i] > 0.6) continue;
      const weight = Math.exp(-clamp(distances[i], -0.35, 0.6) * 9);
      const joint = prims[i].jointIndex;
      influence[joint] = Math.max(influence[joint], weight);
    }
    const top = [-1, -1, -1, -1];
    for (let joint = 0; joint < JOINTS.length; joint++) {
      if (influence[joint] <= 0) continue;
      let slot = 0;
      while (slot < 4 && top[slot] >= 0 && influence[top[slot]] >= influence[joint]) slot++;
      if (slot < 4) { top.splice(slot, 0, joint); top.length = 4; }
    }
    let total = 0;
    for (const joint of top) if (joint >= 0) total += influence[joint];
    total = total || 1;
    top.forEach((joint, slot) => {
      skinIndex[v * 4 + slot] = Math.max(0, joint);
      skinWeight[v * 4 + slot] = joint >= 0 ? influence[joint] / total : 0;
    });
  }
  return { normals, colours, hair, skinIndex, skinWeight };
}

// Bounded geometry cache: each entry is ~19k vertices of attributes, and
// cell size varies by device tier, so an unbounded Map would grow with
// every quality variant ever built. LRU, oldest evicted and disposed.
const MAX_CACHED_SCULPTS = 4;
const cache = new Map();
export const sculptCacheSize = () => cache.size;

// Build (or fetch the cached) sculpt geometry for a pet. Pure geometry:
// no DOM, so tests can build it in Node. Returns null for unsculpted pets.
// A cache miss is one synchronous polygonisation (~250-500ms measured in
// Node for Biscuit) — callers must not run it on a tap's critical path.
export function buildSculpt(id, { cell = shellPlan(deviceHints()).cell } = {}) {
  const spec = PRIM_SPECS[id];
  if (!spec) return null;
  const key = `${id}@${cell}`;
  if (cache.has(key)) {
    const hit = cache.get(key);
    cache.delete(key); // refresh LRU order
    cache.set(key, hit);
    return hit;
  }
  const started = performance.now();
  const prims = prepare(spec);
  const { positions, index, sample } = polygonise(spec, prims, cell);
  const gridMs = Math.round(performance.now() - started);
  const attrs = attributes(spec, prims, positions, sample, cell);
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geometry.setAttribute('normal', new THREE.BufferAttribute(attrs.normals, 3));
  geometry.setAttribute('colours', new THREE.BufferAttribute(attrs.colours, 4));
  geometry.setAttribute('hair', new THREE.BufferAttribute(attrs.hair, 4));
  geometry.setAttribute('skinIndex', new THREE.BufferAttribute(attrs.skinIndex, 4));
  geometry.setAttribute('skinWeight', new THREE.BufferAttribute(attrs.skinWeight, 4));
  geometry.setIndex(index);
  geometry.computeBoundingBox();
  const sculpt = {
    id, spec, geometry, regions: REGIONS, joints: JOINTS,
    stats: {
      vertices: positions.length / 3,
      triangles: index.length / 3,
      cell,
      buildMs: Math.round(performance.now() - started), gridMs,
      bounds: geometry.boundingBox,
    },
  };
  cache.set(key, sculpt);
  while (cache.size > MAX_CACHED_SCULPTS) {
    const [oldestKey, oldest] = cache.entries().next().value;
    cache.delete(oldestKey);
    oldest.geometry.dispose();
  }
  return sculpt;
}

// Pre-generate sculpts off the critical path. Never throws: a pet whose
// generation fails keeps its primitive model (applySculpt returns false).
export async function loadSculpts(ids = Object.keys(PRIM_SPECS)) {
  for (const id of ids) {
    if (!hasSculpt(id)) continue;
    // Yield first so the fallback pet can paint before generation runs.
    // Honest cost: buildSculpt is then one synchronous block of roughly
    // 250-500ms (measured in Node; a phone may be slower) that cannot be
    // interrupted — app.js therefore warms this only in idle time, and a
    // pick that cannot wait keeps the hero picture until it finishes.
    await new Promise((resolve) => setTimeout(resolve, 0));
    try {
      buildSculpt(id);
    } catch (error) {
      warnSculptFailed(id, error);
    }
  }
}

// ---------------------------------------------------------------------------
// Fur material: one skin layer plus shell layers above it (PR #4 shader,
// retuned for the hero coat — shorter, finer, creamier sheen).
// ---------------------------------------------------------------------------

function furMaterial(palette, layer) {
  const height = { value: layer };
  const material = new THREE.MeshPhysicalMaterial({
    // Plush, not plastic: high roughness, but a strong soft sheen so
    // rims glow like the hero. Sheen tinted from the coat itself — a
    // fixed cream sheen washed Miso's grey and Rusty's orange out.
    roughness: 0.9, envMapIntensity: 0.5,
    sheen: layer ? 0.4 : 0.75, sheenRoughness: 0.55,
    sheenColor: palette[0].clone().lerp(new THREE.Color('#ffffff'), 0.55),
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
        vCoat = vec2(max(0.0, hair.w), step(9.5, colours.x + (colours.y - colours.x) * step(127.5, colours.z)));
        vTint = mix(palette[int(colours.x + 0.5)], palette[int(colours.y + 0.5)], colours.z / 255.0);
        float shade = colours.w / 255.0;
        vTint *= mix(vec3(0.66, 0.52, 0.46), vec3(1.0), shade); // creases go warm, not grey
        #ifdef FUR
          transformed += (normalize(objectNormal) * height + hair.xyz * height * (0.3 + 0.7 * height)) * max(0.0, hair.w) * 0.09;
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
        diffuseColor.rgb *= 0.985 + 0.025 * sin(vSpot.x * 7.0 + sin(vSpot.y * 9.0)) * sin(vSpot.y * 6.0 + vSpot.z * 8.0);
        #ifdef FUR
          if (vCoat.x < 0.03) discard;
          // Fine, dense strands with a wide keep-radius and low
          // per-strand contrast: the old coarse cells (58, 0.74,
          // +/-7% brightness) read as speckle/dandruff in screenshots.
          vec3 cell = vSpot * 128.0;
          vec3 id = floor(cell);
          vec3 random = scatter(id + 71.0);
          float strand = length(fract(cell) - 0.5 - (random - 0.5) * 0.3);
          float tip = 0.55 + 0.45 * random.z;
          if (height > tip || strand > 1.08 * (1.0 - height / tip * 0.55)) discard;
          diffuseColor.rgb *= mix(0.93, 1.07, height) * (0.975 + 0.05 * random.x);
        #else
          diffuseColor.rgb *= mix(1.0, 0.91, smoothstep(0.03, 0.3, vCoat.x));
        #endif`)
      .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
        roughnessFactor = mix(roughnessFactor, 0.22, vCoat.y);`);
  };
  return material;
}

// ---------------------------------------------------------------------------
// Face: glossy layered eyes (PR #4), nose, smile/open mouth, blush. These
// ride the head joint as ordinary meshes; the skin underneath is sculpted.
// ---------------------------------------------------------------------------

function irisTexture(color, glowColor = '#ffc27a', { pupilRatio = 0.48, glowStrength = 1 } = {}) {
  if (typeof document === 'undefined') return null; // Node tests: plain iris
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
  // Coloured iris, never a black disc: dark limbal ring, the pet's own
  // glow colour low in the iris (amber for Biscuit, blue for Miso — a
  // fixed amber glow muddied blue/green irises), striations, and a pupil
  // at ~48% of the iris diameter (PO face pass: 45-55%).
  disc(128, 128, 128, css('#2a1408', 0.55));
  const glow = g.createRadialGradient(128, 184, 8, 128, 128, 120);
  glow.addColorStop(0, css(glowColor, 0.72 * glowStrength));
  glow.addColorStop(0.45, css(glowColor, 0.42 * glowStrength));
  glow.addColorStop(0.82, css(glowColor, 0.16 * glowStrength));
  glow.addColorStop(1, css('#2a1408', 0.5));
  disc(128, 128, 118, glow);
  const glowRgb = new THREE.Color(glowColor);
  g.strokeStyle = `rgba(${Math.round(glowRgb.r * 255)},${Math.round(glowRgb.g * 255)},${Math.round(glowRgb.b * 255)},0.20)`;
  g.lineWidth = 3;
  for (let i = 0; i < 36; i++) {
    const a = (i / 36) * Math.PI * 2;
    g.beginPath();
    g.moveTo(128 + Math.cos(a) * 62, 128 + Math.sin(a) * 62);
    g.lineTo(128 + Math.cos(a) * 110, 128 + Math.sin(a) * 110);
    g.stroke();
  }
  // Pupil diameter as a fraction of the 236px iris (default 48%; a pale
  // amber iris like Rusty's needs a bigger pupil or it reads glassy).
  disc(128, 127, 118 * pupilRatio, '#160b06');
  const map = new THREE.CanvasTexture(canvas);
  map.colorSpace = THREE.SRGBColorSpace;
  return map;
}

function buildEye(head, side, face, lidColor, irisMap) {
  const { eye: EYE } = face;
  // PO face pass: eyes 25% smaller in diameter than the prim specs ask
  // for (the specs are another team's file; the shrink lives here) and
  // seated 0.035 further back, so they sit in the socket instead of
  // bulging out of it.
  const r = EYE.r * 0.75;
  const eye = new THREE.Group();
  eye.position.set(side * EYE.x, EYE.y, EYE.z - 0.035);
  const part = (parent, geometry, material) => {
    const mesh = new THREE.Mesh(geometry, material);
    parent.add(mesh);
    return mesh;
  };
  // Lid colour is a paint region, shared so painting reaches the lids.
  const skin = new THREE.MeshStandardMaterial({ roughness: 1, envMapIntensity: 0.45 });
  skin.color = lidColor;
  // Socket mound: a fur-coloured cap behind the smaller ball fills the
  // socket the prims carved for the old, bigger eye — no dark gap ring,
  // and the ball reads seated rather than stuck on.
  const mound = part(eye, new THREE.SphereGeometry(r * 1.3, 32, 20), skin);
  mound.position.z = -r * 0.72;
  mound.scale.z = 0.62;
  const ball = new THREE.Group();
  // face.eyeGloss < 1 softens the wet-glass look (Rusty's amber eyes
  // stared like marbles at full gloss); default keeps the hero shine.
  const gloss = face.eyeGloss ?? 1;
  part(ball, new THREE.SphereGeometry(r, 32, 24), new THREE.MeshPhysicalMaterial({
    color: '#fffaf4', roughness: 0.38 - 0.2 * gloss,
    clearcoat: 0.8 * gloss, clearcoatRoughness: 0.34 - 0.24 * gloss,
  }));
  // Iris cap well short of the ball's equator: a white crescent shows
  // around the coloured iris (hero), instead of an all-dark eye.
  // face.irisCap < 0.9 shrinks the iris disc so a white crescent shows
  // around it (Rusty/Tangelo read as solid marbles without one).
  const capAngle = face.irisCap ?? 0.9;
  const cap = new THREE.SphereGeometry(r * 1.015, 40, 14, 0, Math.PI * 2, 0, capAngle);
  cap.rotateX(Math.PI / 2); // faces forwards
  const { position, uv } = cap.attributes;
  const reach = r * 1.015 * Math.sin(capAngle) * 2;
  for (let i = 0; i < position.count; i++) uv.setXY(i, 0.5 + position.getX(i) / reach, 0.5 + position.getY(i) / reach);
  part(ball, cap, new THREE.MeshPhysicalMaterial({
    ...(irisMap ? { map: irisMap } : { color: face.iris }),
    roughness: 0.3 - 0.22 * gloss, clearcoat: gloss, clearcoatRoughness: 0.3 - 0.26 * gloss,
  }));
  // Highlights (PO: one main + one tiny): a main catchlight upper-left
  // at 20% of the eye diameter and a tiny bounce lower-right at 7.5%.
  // They stay put while the ball moves, as real reflections do.
  const glints = new THREE.Group();
  eye.add(glints);
  const glint = face.glintScale ?? 1;
  for (const [x, y, size, opacity] of [
    [-0.30 * r, 0.34 * r, 0.20 * r * glint, 0.96 * Math.min(1, glint + 0.15)],
    [0.32 * r, -0.32 * r, 0.075 * r * glint, 0.9 * Math.min(1, glint + 0.15)],
  ]) {
    const dot = part(glints, new THREE.SphereGeometry(size, 16, 12),
      new THREE.MeshBasicMaterial({ color: '#ffffff', transparent: true, opacity }));
    dot.position.set(x, y, Math.sqrt((1.02 * r) ** 2 - x * x - y * y) + 0.002);
    dot.scale.z = 0.3;
  }
  // Lids: half-shells that turn over the ball. The upper lid carries a
  // real rim — a dark lash line thick enough to read as an eyelid edge
  // over the iris (PO), not the old hairline; the lower rim stays fine.
  const line = new THREE.MeshStandardMaterial({ color: face.lidLine ?? '#3d241a', roughness: 0.55 });
  const lids = [1, -1].map((up) => {
    const lid = new THREE.Group();
    const shell = new THREE.SphereGeometry(r * 1.06, 32, 12, 0, Math.PI * 2, 0, Math.PI / 2);
    if (up < 0) shell.rotateX(Math.PI);
    part(lid, shell, skin);
    // face.lidRim thins the upper lash line where it read as a heavy
    // brow (Rusty); the lower rim stays fine for everyone.
    const rim = part(lid, new THREE.TorusGeometry(r * 1.06, up > 0 ? r * (face.lidRim ?? 0.085) : r * 0.04, 10, 44), line);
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

let sharedBlushTexture = null;
function blushTexture() {
  if (sharedBlushTexture) return sharedBlushTexture;
  if (typeof document === 'undefined') return null; // Node tests: no canvas
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 128;
  const g = canvas.getContext('2d');
  // Soft and diffuse but actually visible (PO): a saturated rose core
  // that feathers out over most of the disc instead of the old pale
  // wash that vanished into cream/orange coats.
  const grad = g.createRadialGradient(64, 64, 2, 64, 64, 62);
  grad.addColorStop(0, 'rgba(250,138,148,0.9)');
  grad.addColorStop(0.35, 'rgba(248,140,150,0.5)');
  grad.addColorStop(0.65, 'rgba(246,148,154,0.2)');
  grad.addColorStop(1, 'rgba(246,148,154,0)');
  g.fillStyle = grad;
  g.fillRect(0, 0, 128, 128);
  sharedBlushTexture = new THREE.CanvasTexture(canvas);
  sharedBlushTexture.colorSpace = THREE.SRGBColorSpace;
  return sharedBlushTexture;
}

// Mouth cavity / tongue gradients (shared, generated once). The maps
// multiply the material colour, so they are painted as ratios: dark
// throat at the top of the cavity warming to deep red at the floor,
// tongue pale at its top edge deepening downwards. In Node (no canvas)
// the flat material colours carry the same shapes.
const gradientTextures = {};
function gradientTexture(name, stops) {
  if (gradientTextures[name]) return gradientTextures[name];
  if (typeof document === 'undefined') return null;
  const canvas = document.createElement('canvas');
  canvas.width = 64;
  canvas.height = 128;
  const g = canvas.getContext('2d');
  const grad = g.createLinearGradient(0, 0, 0, 128);
  for (const [at, colour] of stops) grad.addColorStop(at, colour);
  g.fillStyle = grad;
  g.fillRect(0, 0, 64, 128);
  // Inner shadow: darken towards the rim so the cavity reads recessed.
  const shade = g.createRadialGradient(32, 64, 18, 32, 64, 74);
  shade.addColorStop(0, 'rgba(0,0,0,0)');
  shade.addColorStop(1, 'rgba(0,0,0,0.45)');
  g.fillStyle = shade;
  g.fillRect(0, 0, 64, 128);
  const map = new THREE.CanvasTexture(canvas);
  map.colorSpace = THREE.SRGBColorSpace;
  gradientTextures[name] = map;
  return map;
}
const mouthTexture = () => gradientTexture('mouth', [
  [0, '#4a2a30'], [0.45, '#8a4a52'], [1, '#c46a72'],
]);
const tongueTexture = () => gradientTexture('tongue', [
  [0, '#ffffff'], [0.55, '#f3c3cb'], [1, '#d98a97'],
]);

function buildFace(head, face, register = () => {}, petId = '') {
  const group = new THREE.Group();
  head.add(group);
  register(group); // tracked before any part can throw (rollback)
  const blob = (parent, material, radius, pos, scale = [1, 1, 1], rot = [0, 0, 0]) => {
    const mesh = new THREE.Mesh(new THREE.SphereGeometry(radius, 28, 20), material);
    mesh.position.set(...pos);
    mesh.scale.set(...scale);
    mesh.rotation.set(...rot);
    mesh.castShadow = false;
    parent.add(mesh);
    return mesh;
  };
  // Nose: per-pet colour/size (brown for Biscuit, tiny pink for the
  // cats/bunny), nostrils only where the nose is big enough to carry
  // them, and a soft highlight scaled with it. PO face pass: Biscuit's
  // and Dumpling's noses shrink 20% with a softer, less plastic gloss
  // (higher roughness, weaker clearcoat, dimmer highlight).
  const bigNose = petId === 'dog' || petId === 'panda';
  const baseNose = face.noseScale ?? [1, 1, 1];
  const noseScale = bigNose
    ? [baseNose[0] * 0.8, baseNose[1] * 0.8, baseNose[2] * 0.85]
    : baseNose;
  const noseMat = new THREE.MeshPhysicalMaterial(bigNose
    ? { color: face.noseColor ?? '#4a2c20', roughness: 0.48, clearcoat: 0.4, clearcoatRoughness: 0.55, envMapIntensity: 0.55 }
    : { color: face.noseColor ?? '#4a2c20', roughness: 0.34, clearcoat: 0.7, clearcoatRoughness: 0.35, envMapIntensity: 0.75 });
  blob(group, noseMat, 1, face.nose, [0.205 * noseScale[0], 0.148 * noseScale[1], 0.115 * noseScale[2]]);
  if (baseNose[0] >= 0.8) {
    for (const s of [-1, 1]) {
      blob(group, new THREE.MeshStandardMaterial({ color: '#2e201c', roughness: 0.65, transparent: true, opacity: 0.85 }),
        1, [s * 0.064 * noseScale[0], face.nose[1] - 0.024, face.nose[2] + 0.09 * noseScale[2]],
        [0.036 * noseScale[0] / baseNose[0], 0.027 * noseScale[1] / baseNose[1], 0.02]);
    }
  }
  blob(group, new THREE.MeshBasicMaterial({ color: '#ffffff', transparent: true, opacity: bigNose ? 0.38 : 0.45 }),
    1, [-0.058 * noseScale[0], face.nose[1] + 0.052 * noseScale[1], face.nose[2] + 0.094 * noseScale[2]],
    [0.046 * noseScale[0], 0.026 * noseScale[1], 0.015]);
  // Philtrum line down to the smile.
  const philtrum = new THREE.Mesh(
    new THREE.CylinderGeometry(0.008, 0.008, 0.1, 8),
    new THREE.MeshStandardMaterial({ color: '#8a6a52', roughness: 0.7 }),
  );
  philtrum.position.set(0, face.nose[1] - 0.14, face.nose[2] + 0.03);
  philtrum.rotation.x = 0.25;
  group.add(philtrum);
  // Mouth, rebuilt (PO): a shaped cavity — flattish top lip, rounded
  // floor, upturned corners — with a dark gradient throat and a pink
  // tongue filling the lower third, instead of the old dark oval blob
  // with a tongue sliver. Shapes are bent back at the edges (z falls
  // with x^2) so they hug the muzzle instead of floating as a sticker.
  const lipMat = new THREE.MeshStandardMaterial({ color: '#8a4a3d', roughness: 0.55 });
  const mouthShape = (w, top, bottom, corner) => {
    const shape = new THREE.Shape();
    shape.moveTo(-w, corner);
    shape.quadraticCurveTo(-w * 0.55, top, 0, top);
    shape.quadraticCurveTo(w * 0.55, top, w, corner);
    shape.quadraticCurveTo(w * 0.94, bottom * 0.5, w * 0.55, bottom);
    shape.quadraticCurveTo(0, bottom * 1.1, -w * 0.55, bottom);
    shape.quadraticCurveTo(-w * 0.94, bottom * 0.5, -w, corner);
    return shape;
  };
  const shaped = (parent, shape, material, z) => {
    const geometry = new THREE.ShapeGeometry(shape, 24);
    const pos = geometry.attributes.position;
    const uv = geometry.attributes.uv;
    geometry.computeBoundingBox();
    const { min, max } = geometry.boundingBox;
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i);
      pos.setZ(i, -0.55 * x * x);
      uv.setXY(i, (x - min.x) / (max.x - min.x), (pos.getY(i) - min.y) / (max.y - min.y));
    }
    geometry.computeVertexNormals();
    const mesh = new THREE.Mesh(geometry, material);
    mesh.position.z = z;
    mesh.castShadow = false;
    parent.add(mesh);
    return mesh;
  };
  // Smile-corner crease: a short upturned stroke past each corner.
  const cornerCrease = (parent, s, x, y, z) => {
    const curve = new THREE.QuadraticBezierCurve3(
      new THREE.Vector3(s * x, y, z - 0.55 * x * x),
      new THREE.Vector3(s * (x + 0.028), y + 0.012, z - 0.55 * (x + 0.028) ** 2),
      new THREE.Vector3(s * (x + 0.042), y + 0.04, z - 0.55 * (x + 0.042) ** 2),
    );
    const mesh = new THREE.Mesh(new THREE.TubeGeometry(curve, 10, 0.0095, 8), lipMat);
    mesh.castShadow = false;
    parent.add(mesh);
  };
  // Closed smile (swapped for the open mouth while talking, like pet3d):
  // a curved tube, deepest at the centre, ends lifting into the corner
  // creases — a smile line, not a flattened torus arc.
  const smile = new THREE.Group();
  smile.position.set(0, face.mouth[1] + 0.045, face.mouth[2] + 0.055);
  smile.scale.setScalar(face.mouthScale ?? 1);
  const smilePoints = [];
  for (let i = 0; i <= 16; i++) {
    const t = -1 + (2 * i) / 16;
    const x = t * 0.205;
    smilePoints.push(new THREE.Vector3(x, -0.075 + 0.09 * t * t, -0.55 * x * x));
  }
  const smileLine = new THREE.Mesh(
    new THREE.TubeGeometry(new THREE.CatmullRomCurve3(smilePoints), 36, 0.0135, 8),
    lipMat,
  );
  smileLine.castShadow = false;
  smile.add(smileLine);
  for (const s of [-1, 1]) cornerCrease(smile, s, 0.205, 0.015, 0);
  group.add(smile);
  // Open mouth: lip rim, gradient cavity, tongue in the lower third
  // with a centre groove, corner creases. No teeth (hero / cute rules).
  const mouth = new THREE.Group();
  mouth.position.set(...face.mouth);
  shaped(mouth, mouthShape(0.218, 0.108, -0.188, 0.038), lipMat, 0.03);
  shaped(mouth, mouthShape(0.202, 0.092, -0.172, 0.03),
    new THREE.MeshStandardMaterial({
      color: '#7d2233', map: mouthTexture(), roughness: 0.6,
    }), 0.042);
  shaped(mouth, mouthShape(0.118, -0.076, -0.166, -0.096),
    new THREE.MeshPhysicalMaterial({
      color: '#f08a9c', map: tongueTexture(), roughness: 0.34,
      clearcoat: 0.6, clearcoatRoughness: 0.35,
    }), 0.054);
  const groove = new THREE.Mesh(
    new THREE.TubeGeometry(new THREE.CatmullRomCurve3([
      new THREE.Vector3(0, -0.094, 0.056),
      new THREE.Vector3(0, -0.122, 0.058),
      new THREE.Vector3(0, -0.146, 0.056),
    ]), 10, 0.0055, 6),
    new THREE.MeshStandardMaterial({ color: '#c85a70', roughness: 0.5 }),
  );
  groove.castShadow = false;
  mouth.add(groove);
  for (const s of [-1, 1]) cornerCrease(mouth, s, 0.21, 0.032, 0.042);
  mouth.visible = false;
  group.add(mouth);
  // Soft diffuse blush (PO: visible on every pet, strongest on Clover
  // and Dumpling; Rusty's was clownish at that strength on his cream
  // ruff, so he drops out of the strongest tier and his spec asks for
  // a soft, smaller disc). The old plane sat at blush z + 0.06, behind
  // the cheek fur surface, so only its edges ever showed; the ellipse
  // now rides 0.17 in front of the spec point, clear of the shells,
  // with the radial-gradient texture feathering the edge into the coat.
  const blush = face.blush ?? [0.84, 0.52, 0.58];
  const strongest = petId === 'bunny' || petId === 'panda';
  const asked = face.blushOpacity ?? 0.55;
  const blushOpacity = strongest
    ? Math.min(0.97, Math.max(0.93, asked * 1.3))
    : asked < 0.5 // a spec asking soft gets soft, no visibility floor
      ? asked * 1.18
      : Math.min(0.82, Math.max(0.74, asked * 1.18));
  for (const s of [-1, 1]) {
    const cheek = new THREE.Mesh(
      new THREE.CircleGeometry(0.19, 36),
      new THREE.MeshBasicMaterial({
        color: '#f2aeb6', map: blushTexture(), transparent: true,
        depthWrite: false, opacity: blushOpacity,
      }),
    );
    const blushScale = face.blushScale ?? 1;
    cheek.scale.set(1.4 * blushScale, 0.8 * blushScale, 1);
    // Rusty's cheek ruff is wider than the others': his blush rides
    // further out and forwards or the ruff fur swallows it.
    const ruff = petId === 'fox';
    cheek.position.set(
      s * (blush[0] - (ruff ? 0.02 : 0.06)),
      blush[1] + 0.02,
      blush[2] + (ruff ? 0.25 : 0.17),
    );
    cheek.rotation.set(0, s * 0.52, -s * 0.12);
    cheek.renderOrder = 2;
    cheek.castShadow = false;
    group.add(cheek);
  }
  // Whiskers for the cats, fox and bunny (face.whiskers per side): fine
  // pale cylinders fanning from the muzzle, riding the head joint.
  const whiskerCount = face.whiskers ?? 0;
  if (whiskerCount > 0) {
    const whiskerGeo = new THREE.CylinderGeometry(0.007, 0.0035, 0.72, 6);
    const whiskerMat = new THREE.MeshBasicMaterial({ color: face.whiskerColor ?? '#ffffff', transparent: true, opacity: 0.9 });
    for (const s of [-1, 1]) {
      for (let i = 0; i < whiskerCount; i++) {
        const tilt = whiskerCount === 1 ? 0 : -0.18 + (0.36 * i) / (whiskerCount - 1);
        const whisker = new THREE.Mesh(whiskerGeo, whiskerMat);
        whisker.position.set(s * 0.60, face.nose[1] - 0.10 + tilt * 0.45, face.nose[2] - 0.14);
        whisker.rotation.set(0, s * 0.35, Math.PI / 2 + s * tilt);
        whisker.castShadow = false;
        group.add(whisker);
      }
    }
  }
  return { group, smile, mouth };
}

// ---------------------------------------------------------------------------
// Dress a pet3d model in its sculpt. Returns a handle, or false if this
// pet has no sculpt / generation or dressing failed — transactionally,
// so a failure leaves the primitive model untouched (see restore()).
// options: { shells, cell, cores, memory, dpr } — quality overrides.
// ---------------------------------------------------------------------------

export function applySculpt(pet, model, options = {}) {
  if (!hasSculpt(pet?.id) || !model?.root) return false;
  const plan = shellPlan({ ...deviceHints(), ...options });
  let sculpt;
  try {
    sculpt = buildSculpt(pet.id, { cell: options.cell ?? plan.cell });
  } catch (error) {
    warnSculptFailed(pet.id, error);
    return false;
  }
  const { spec } = sculpt;
  const { root, head, torso, armL, armR, tail, ears, paintable } = model;

  // Transactional dressing: snapshot everything mutated below (paintable
  // colours + reset originals, joint rotations, proxy layers) and track
  // everything added (jaw, skins, eyes, face). Any throw mid-dress rolls
  // back to the untouched primitive model and returns false; dispose()
  // runs the same restore, so the primitive pet comes back exactly —
  // colours and rotations included, not just visible layers.
  const snapshot = {
    colours: Object.entries(paintable ?? {}).map(([region, entry]) => ({
      region,
      hex: entry?.color ? `#${entry.color.getHexString()}` : null,
      original: entry?.userData?.original,
    })),
    rotations: [armL, armR, tail].map((joint) => ({
      joint, x: joint.rotation.x, y: joint.rotation.y, z: joint.rotation.z,
    })),
  };
  const added = { jaw: null, skins: [], eyes: [], faceGroup: null, seeded: [] };
  const proxied = []; // [mesh, originalLayerMask]
  let disposed = false;
  const restore = () => {
    if (disposed) return;
    disposed = true;
    for (const skin of added.skins) {
      root.remove(skin);
      skin.material.dispose();
    }
    for (const { eye } of added.eyes) {
      head.remove(eye);
      eye.traverse((item) => {
        item.geometry?.dispose();
        item.material?.map?.dispose();
        item.material?.dispose();
      });
    }
    if (added.faceGroup) {
      head.remove(added.faceGroup);
      added.faceGroup.traverse((item) => { item.geometry?.dispose(); item.material?.dispose(); });
    }
    if (added.jaw) head.remove(added.jaw);
    for (const [mesh, mask] of proxied) mesh.layers.mask = mask;
    // Seeded paintable regions (below) were not in the model before:
    // removing them restores the primitive model exactly.
    for (const region of added.seeded) delete paintable[region];
    for (const { region, hex, original } of snapshot.colours) {
      const entry = paintable?.[region];
      if (!entry) continue;
      if (hex && entry.color) entry.color.set(hex);
      if (entry.userData) entry.userData.original = original;
    }
    for (const { joint, x, y, z } of snapshot.rotations) joint.rotation.set(x, y, z);
    // Geometry stays in the bounded module cache for the next pick.
  };

  let shells;
  let eyes;
  let face;
  let jaw;
  try {
    // The simple shapes stay, unseen, so taps land on the same places as
    // before (feel() enables their layer for raycasts). Wardrobe and props
    // stay visible: hats, shades and held items still work on the sculpt.
    const keep = new Set([...model.hideable, ...Object.values(model.wardrobe).flatMap((items) => Object.values(items))]);
    const hide = (item) => {
      if (keep.has(item)) return;
      if (item.isMesh) { proxied.push([item, item.layers.mask]); item.layers.set(PROXY); }
      item.children.forEach(hide);
    };
    root.children.forEach(hide);

    // Hero palette into the paintable colours (+ reset originals), so the
    // coat, painting and reset all agree. Palette uniforms reference these
    // same Color objects, so later painting recolours the fur live. The
    // primitive model lacks some sculpt regions (e.g. a panda has no
    // tail:fur mesh, a fox no head:inner): seed those entries from the
    // spec palette so the coat colour, regionAt() painting and reset all
    // work instead of falling back to pet.colors.fur. Seeded entries are
    // removed again by restore()/dispose().
    for (const [region, hex] of Object.entries(spec.palette)) {
      if (!paintable[region]) {
        paintable[region] = Object.assign(
          new THREE.MeshStandardMaterial({ color: hex }),
          { userData: { original: hex } },
        );
        added.seeded.push(region);
      }
      paintable[region].color.set(hex);
      paintable[region].userData.original = hex;
    }
    const palette = sculpt.regions.map((name) => paintable[name]?.color ?? new THREE.Color(FIXED[name] ?? pet.colors.fur));

    // Pose the joints the way the skin was sculpted, then bind. pose()
    // overwrites these rotations every frame; the bind inverses captured
    // here turn them into deltas from the sculpted rest pose.
    jaw = new THREE.Group();
    added.jaw = jaw;
    jaw.position.set(...spec.face.jawAt);
    head.add(jaw);
    armL.rotation.set(0, 0, -spec.face.armBind);
    armR.rotation.set(0, 0, spec.face.armBind);
    tail.rotation.set(0, 0, 0);
    const jointObjects = { torso, head, jaw, armL, armR, tail, earL: ears[0], earR: ears[1] };
    root.updateMatrixWorld(true);
    const skeleton = new THREE.Skeleton(sculpt.joints.map((name) => jointObjects[name]));

    for (let i = 0; i <= MAX_SHELLS; i++) {
      const mesh = new THREE.SkinnedMesh(sculpt.geometry, furMaterial(palette, i / MAX_SHELLS));
      added.skins.push(mesh);
      mesh.frustumCulled = false;
      mesh.castShadow = i === 0;
      mesh.receiveShadow = true;
      mesh.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 2, 0), 6);
      mesh.raycast = () => {}; // paint/taps go through regionAt()/feel()
      root.add(mesh);
      mesh.updateMatrixWorld(true);
      mesh.bind(skeleton);
    }

    shells = clamp(options.shells ?? plan.shells, 0, MAX_SHELLS);
    showShells();
    // One shared canvas iris texture for both eyes (SCULPT_BUDGET).
    const irisMap = irisTexture(spec.face.iris, spec.face.irisGlow, {
      pupilRatio: spec.face.pupilRatio, glowStrength: spec.face.glowStrength,
    });
    eyes = [];
    for (const side of [-1, 1]) {
      // Lid colour is a paint region: fur for most pets, the dark patch
      // for Dumpling, so painting reaches the lids too.
      const built = buildEye(head, side, spec.face, paintable[spec.face.lid ?? 'head:fur'].color, irisMap);
      eyes.push(built);
      added.eyes.push(built);
    }
    face = buildFace(head, spec.face, (group) => { added.faceGroup = group; }, pet.id);
  } catch (error) {
    restore(); // roll back: primitive model exactly as it was
    warnSculptFailed(pet.id, error);
    return false;
  }

  function showShells() {
    // Skin always; shells spread evenly so the outermost layer (full fur
    // length) survives every thinning step.
    const shown = new Set([0]);
    for (let i = 1; i <= shells; i++) shown.add(Math.round((i * MAX_SHELLS) / shells));
    added.skins.forEach((skin, i) => { skin.visible = shown.has(i); });
  }

  return {
    stats: sculpt.stats,
    get shells() { return shells; },
    // Called at the end of every pose, with the springs' current values
    // (S.mouth / S.eyes / S.eyeSize / S.pupilX / S.pupilY).
    update(S) {
      const open = clamp01(S.mouth.x);
      jaw.rotation.x = open * spec.face.jawOpen;
      face.mouth.visible = open > 0.08;
      face.smile.visible = !face.mouth.visible;
      if (face.mouth.visible) {
        // Talk shape (PO): width and height both travel with the voice —
        // a narrow slit at low open widening and deepening to a full
        // smile-shaped mouth, never a fixed oval scaled in one axis.
        const mouthScale = spec.face.mouthScale ?? 1;
        face.mouth.scale.set((0.86 + open * 0.5) * mouthScale, (0.24 + open * 1.02) * mouthScale, 1);
        face.mouth.position.y = spec.face.mouth[1] - open * 0.045;
      }
      const lift = clamp(S.eyes.x, 0, 1.15);
      const wide = S.eyeSize.x - 1;
      for (const { eye, ball, glints, upper, lower } of eyes) {
        eye.scale.setScalar(1 + wide * 0.35);
        ball.rotation.set(-S.pupilY.x * 5, S.pupilX.x * 6, 0);
        // face.lidOpen retracts the upper lid further at rest (Rusty's
        // heavy brow); scaled by lift so blinks still fully close.
        upper.rotation.x = 0.42 - lift * 1.27 - wide * 0.5 + (spec.face.lidOpen ?? 0) * lift;
        glints.visible = lift > 0.45;
        lower.rotation.x = 0.35 + lift * 0.45;
      }
    },
    // Which paintable region a ray lands on (null = not paintable here).
    regionAt(raycaster) {
      const hits = [];
      THREE.SkinnedMesh.prototype.raycast.call(added.skins[0], raycaster, hits);
      hits.sort((a, b) => a.distance - b.distance);
      if (!hits.length) return null;
      const { colours } = sculpt.geometry.attributes;
      const i = hits[0].face.a;
      const region = sculpt.regions[colours.getZ(i) > 127 ? colours.getY(i) : colours.getX(i)];
      return paintable[region] ? region : null;
    },
    // Thin the coat on a device that is struggling (call from pet3d's
    // adaptive-quality step-down). Returns false when it can go no thinner.
    thin() {
      const next = SHELL_STEPS.find((step) => step < shells);
      if (next === undefined) return false;
      shells = next;
      showShells();
      return true;
    },
    setShells(count) {
      shells = clamp(Math.round(count), 0, MAX_SHELLS);
      showShells();
    },
    // Let tap raycasts feel the hidden primitive shapes (same zones).
    feel(raycaster) { raycaster.layers.enable(PROXY); },
    // Remove the sculpt and restore the primitive model exactly
    // (layers, paintable colours/originals and joint rotations).
    dispose: restore,
  };
}
