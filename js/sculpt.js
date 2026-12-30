// Sculpted pets: one seamless, furry skin over the same joints pet3d.js
// animates, polished towards the Gemini turnarounds (2026-12-30):
// Biscuit is the quadruped cream puppy (front legs on the arm joints),
// the other five are upright. Big glossy eyes, soft muzzles throughout. A pet without a sculpt keeps its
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
const smooth01 = (t) => { const u = clamp01(t); return u * u * (3 - 2 * u); };

// Marking feather: smoothstep over a wider prim-distance band than the
// old linear 3.4x ramp, so tabby stripes / panda patches / bib edges
// melt into the coat (plush-toy finish) instead of stair-stepping at
// vertex resolution.
export function markingMix(distanceGap) {
  // Narrower feather than the old 2.3 ramp: at 2.3 the black/white
  // panda boundary (and every tabby edge) carried a wide grey band
  // that read as grey fur in review screenshots.
  return smooth01(0.5 + distanceGap * 3.2);
}

// SDF ambient occlusion + cavity shading, evaluated once per vertex at
// build time (zero per-frame cost). Five rays fan out of the surface
// point (normal + four 37-degree tilts); along each, the field value
// says how much empty space actually exists versus how much an open
// surface would have. Where another part of the body crowds the ray
// (armpit, under chin, ear root, toe webs, eye socket) the field stays
// small and the vertex darkens — the contact shadow the flat vertex
// shade could never draw. A Laplacian term adds cavity darkening in
// grooves and a whisper of highlight on ridges. sample(x,y,z) is the
// grid field from polygonise(); returns a 0.3..1.02 shade multiplier.
export function sculptVertexShade(sample, x, y, z, nx, ny, nz) {
  // Tangent basis (any stable perpendicular pair).
  const ax = Math.abs(ny) < 0.9 ? 0 : 1;
  const ay = Math.abs(ny) < 0.9 ? 1 : 0;
  let t1x = ay * nz, t1y = -ax * nz, t1z = ax * ny - ay * nx;
  const t1l = Math.hypot(t1x, t1y, t1z) || 1;
  t1x /= t1l; t1y /= t1l; t1z /= t1l;
  const t2x = ny * t1z - nz * t1y, t2y = nz * t1x - nx * t1z, t2z = nx * t1y - ny * t1x;
  let occlusion = 0;
  const steps = [[0.08, 0.55], [0.26, 0.45]];
  for (const [sx, sy, sz, weight] of [
    [0, 0, 0, 0.36], [0.75, 0, 0, 0.16], [-0.75, 0, 0, 0.16],
    [0, 0.75, 0, 0.16], [0, -0.75, 0, 0.16],
  ]) {
    let dx = nx + t1x * sx + t2x * sy;
    let dy = ny + t1y * sx + t2y * sy;
    let dz = nz + t1z * sx + t2z * sy;
    const dl = Math.hypot(dx, dy, dz) || 1;
    dx /= dl; dy /= dl; dz /= dl;
    let ray = 0;
    for (const [t, w] of steps) {
      const d = sample(x + dx * t, y + dy * t, z + dz * t);
      ray += w * clamp01((t - d) / t);
    }
    occlusion += weight * ray;
  }
  const ao = 1 - clamp01(occlusion * 1.55);
  // Curvature: Laplacian of the field. Convex coat (sphere-like) sits
  // near +2/R; grooves go negative. Only the groove side darkens much.
  const e = 0.15;
  const lap = (sample(x + e, y, z) + sample(x - e, y, z)
    + sample(x, y + e, z) + sample(x, y - e, z)
    + sample(x, y, z + e) + sample(x, y, z - e)
    ) / (e * e); // centre field is ~0 on the surface
  const cavity = clamp(1 + (lap - 1.1) * 0.028, 0.88, 1.03);
  return clamp((0.5 + 0.5 * ao) * cavity, 0.34, 1.02);
}

// Per-pet body language, applied as a gentle warp of the polygonised
// skin (the prim specs share one pear-body template; this breaks it):
// Miso slim, Clover slender, Dumpling round, Tangelo chubby-bellied,
// Rusty tapered waist under a wide cheek ruff. Biscuit is quadruped
// and authored at final proportions, so his warp is the identity —
// the upright width/belly profile would distort his horizontal body.
// Head/face geometry is untouched except the cheek ramp outside the
// eye line, so eyes/muzzle/blush stay registered.
const BODY_WARP = {
  dog: { hip: 1, waist: 1, chest: 1, neck: 1, belly: 1, cheek: 1, height: 1 }, // quadruped: authored proportions, no upright warp
  cat: { hip: 0.94, waist: 0.90, chest: 0.95, neck: 0.94, belly: 0.94, cheek: 0.98, height: 1.02 },
  tangelo: { hip: 1.09, waist: 1.05, chest: 1.02, neck: 1.0, belly: 1.10, cheek: 1.04, height: 0.97 },
  bunny: { hip: 0.92, waist: 0.86, chest: 0.90, neck: 0.88, belly: 0.90, cheek: 0.94, height: 1.03 },
  panda: { hip: 1.10, waist: 1.06, chest: 1.05, neck: 1.04, belly: 1.08, cheek: 1.05, height: 0.96 },
  fox: { hip: 0.97, waist: 0.88, chest: 0.96, neck: 0.94, belly: 0.96, cheek: 1.08, height: 1.02 },
};
export function warpSculptPoint(id, x, y, z) {
  const w = BODY_WARP[id];
  if (!w) return [x, y, z];
  // Width profile down the body, fading to 1 at the jaw.
  const profile = [[-0.1, w.hip], [0.55, w.hip], [1.05, w.waist],
    [1.65, w.chest], [2.15, w.neck], [2.5, 1]];
  let width = 1;
  for (let i = 0; i < profile.length - 1; i++) {
    const [y0, v0] = profile[i];
    const [y1, v1] = profile[i + 1];
    if (y >= y0 && y <= y1) { width = v0 + (v1 - v0) * smooth01((y - y0) / (y1 - y0)); break; }
  }
  let nx = x * width;
  // Belly depth on the front only, strongest low.
  const bellyZone = smooth01((y - 0.25) / 0.5) * (1 - smooth01((y - 1.45) / 0.6));
  let nz = z > 0 ? z * (1 + (w.belly - 1) * bellyZone) : z;
  // Cheek/ruff width outside the eye line (|x| > 0.55), jaw height.
  const cheekZone = smooth01((Math.abs(x) - 0.55) / 0.35)
    * smooth01((y - 2.05) / 0.3) * (1 - smooth01((y - 2.85) / 0.35));
  nx *= 1 + (w.cheek - 1) * cheekZone;
  // Body height, feet planted, fading out through the neck.
  const ny = y * (w.height + (1 - w.height) * smooth01((y - 1.7) / 0.6));
  return [nx, ny, nz];
}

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

// Biscuit, rebuilt QUADRUPED to the Gemini turnaround
// (assets-src/gemini-turnarounds-2026-12-30/biscuit.jpg +
// BISCUIT_TURNAROUND in js/sculpt-specs.js): cream puppy standing on
// four short legs, horizontal body running back (-z) from a big head
// that still faces the camera, deeper-gold floppy ears, short pale
// muzzle, tail curving UP behind the hindquarters and out to the
// pet's left so it stays visible/pokeable from the front.
//
// Articulation contract (arms -> front legs): the front legs are the
// armL/armR joints — separate rigid surfaces, exactly like the other
// pets' arms — so talk/poke/dance/boxing/feed keep working: idle
// (±0.35 rad) is the bind pose, so the legs stand vertical; dance and
// cheer raise them like a puppy rearing up, boxing guard/punches lift
// them in front of the chest, and the gloves/meal ride the front paws
// (pet3d SCULPT_PAWS). Hind legs ride the torso joint (planted).
// Head/jaw/ear/tail joints and face anchors are unchanged from the
// upright sculpt, so hats, shades and poke zones still line up; the
// tail pivot in pet3d buildPet moved to the rump so the wag pivots
// there instead of swinging the whole tail from the old hip point.
const DOG = {
  bounds: { min: [-1.5, -0.08, -2.85], max: [1.5, 4.02, 1.3] },
  // Turnaround palette (BISCUIT_TURNAROUND): cream coat, deeper gold
  // ears, paler muzzle/chest/belly/paws/tail tip. Region shades are
  // the spec colours with a whisper of modelling variation so the
  // chest, legs and paws separate on an all-cream puppy.
  palette: {
    'head:fur': '#f2ddba', 'head:dark': '#e3b978', 'head:inner': '#e8c48c',
    'head:belly': '#f8ecd4', 'belly:fur': '#eed3ab', 'belly:belly': '#f8ecd4',
    'belly:limb': '#f2ddba', 'feet:limb': '#f8ecd4',
    'tail:fur': '#eed3ab', 'tail:belly': '#fbf3df',
  },
  // Pale chest bib between the front legs (turnaround front view).
  bellyPatch: { rx: 0.42, cy: 1.42, ry: 0.55, strength: 0.62 },
  // The quadruped skin is larger than the upright one (long body +
  // four legs); capping Biscuit at 5 fur shells keeps drawn triangles
  // inside SCULPT_BUDGET at the high tier (skin x 6 layers).
  maxShells: 5,
  // Same reason, grid side: a 7% coarser cell keeps the bigger
  // quadruped skin inside the skin-triangle budget (fur shells cover
  // the grid; the silhouette is unchanged at phone size).
  cellScale: 1.07,
  face: {
    // Head-local, unchanged anchors: big round brown eyes (turnaround
    // iris #5a3418 with an amber ring), short muzzle, open smile.
    eye: { x: 0.42, y: 0.96, z: 0.63, r: 0.24 },
    iris: '#5a3418', irisGlow: '#d99a55', pupilRatio: 0.64, lid: 'head:fur',
    nose: [0, 0.66, 1.0], noseColor: '#4a3226', noseScale: [1.05, 1, 1],
    blush: [0.82, 0.5, 0.56], blushOpacity: 0.15, blushScale: 0.6, whiskers: 0,
    mouth: [0, 0.38, 0.98], mouthScale: 1.15,
    jawAt: [0, 0.28, 0.28], // jaw pivot, head-local
    jawOpen: 0.5,
    armBind: 0.35, // = idle arm angle: front legs sculpted vertical
  },
  prims: [
    // Head: broad skull (baby proportions), forehead dome, cheek
    // puffs, soft jawline and a throat ruff melting into the chest.
    { shape: 'ell', c: [0, 2.9, -0.04], r: [1.04, 0.85, 0.87], joint: 'head', region: 'head:fur', hair: [0, -0.55, -0.45, 0.3], k: 0.2 },
    { shape: 'ell', c: [0, 3.24, -0.14], r: [0.82, 0.58, 0.74], joint: 'head', region: 'head:fur', hair: [0, -0.4, -0.6, 0.29], k: 0.2 },
    { shape: 'ell', c: [0, 3.2, 0.42], r: [0.66, 0.34, 0.42], joint: 'head', region: 'head:fur', hair: [0, -0.5, -0.3, 0.3], k: 0.16 },
    ...both((s) => [
      { shape: 'ell', c: [s * 0.6, 2.56, 0.28], r: [0.47, 0.42, 0.44], joint: 'head', region: 'head:fur', hair: [s * 0.35, -0.8, 0.1, 0.36], k: 0.18 },
    ]),
    { shape: 'ell', c: [0, 2.38, 0.12], r: [0.64, 0.34, 0.54], joint: 'head', region: 'head:fur', hair: [0, -0.9, 0.05, 0.4], k: 0.2 },
    { shape: 'ell', c: [0, 2.16, -0.02], r: [0.62, 0.44, 0.58], joint: 'head', region: 'head:fur', hair: [0, -0.9, 0.1, 0.42], k: 0.2 },
    // Muzzle: pale, wide and flat (never a snout cone), two lobes;
    // chin rides the jaw joint so talking drops the lower muzzle.
    { shape: 'ell', c: [0, 2.54, 0.7], r: [0.52, 0.29, 0.34], joint: 'head', region: 'head:belly', hair: [0, -0.3, 0.4, 0.07], k: 0.12 },
    ...both((s) => [
      { shape: 'ell', c: [s * 0.27, 2.5, 0.85], r: [0.26, 0.2, 0.2], joint: 'head', region: 'head:belly', hair: [s * 0.2, -0.3, 0.4, 0.06], k: 0.1 },
    ]),
    { shape: 'ell', c: [0, 2.3, 0.58], r: [0.38, 0.21, 0.3], joint: 'jaw', region: 'head:belly', hair: [0, -0.7, 0.3, 0.15], k: 0.18 },
    // The turnaround's little sprout of head fur, kept small and soft.
    { shape: 'cap', a: [0.02, 3.68, -0.02], b: [0.13, 3.85, 0.05], r: 0.065, r2: 0.026, joint: 'head', region: 'head:fur', hair: [0.3, 0.6, 0.1, 0.5], k: 0.09 },
    { shape: 'cap', a: [-0.08, 3.66, -0.04], b: [-0.17, 3.79, 0.01], r: 0.05, r2: 0.022, joint: 'head', region: 'head:fur', hair: [-0.3, 0.6, 0.1, 0.5], k: 0.09 },
    // Floppy gold ears with real volume: three tapered, thick (z)
    // prims angled out then down past the cheeks, longest fur on the
    // body. Tight blend radii keep a groove between ear and cheek.
    ...both((s) => [
      { shape: 'ell', c: [s * 0.9, 3.16, -0.05], r: [0.32, 0.34, 0.3], joint: s < 0 ? 'earL' : 'earR', region: 'head:dark', hair: [s * 0.2, -0.9, 0, 0.62], k: 0.08 },
      { shape: 'ell', c: [s * 1.08, 2.8, -0.02], r: [0.31, 0.52, 0.3], rotZ: s * 0.22, rotY: -s * 0.1, joint: s < 0 ? 'earL' : 'earR', region: 'head:dark', hair: [s * 0.15, -1, 0, 0.64], k: 0.07 },
      { shape: 'ell', c: [s * 1.13, 2.38, 0.02], r: [0.26, 0.36, 0.26], rotZ: s * 0.18, rotY: -s * 0.08, joint: s < 0 ? 'earL' : 'earR', region: 'head:dark', hair: [s * 0.15, -1, 0, 0.62], k: 0.07 },
    ]),
    // Body: a horizontal barrel running back from the chest to the
    // hips — back at y≈2.35, belly underside pale, chest under the
    // head so the front view is head + bib + front legs, as drawn.
    { shape: 'ell', c: [0, 1.8, 0.02], r: [0.72, 0.62, 0.66], joint: 'torso', region: 'belly:fur', hair: [0, -0.7, -0.3, 0.38], k: 0.2 },
    { shape: 'ell', c: [0, 1.36, 0.1], r: [0.7, 0.58, 0.62], joint: 'torso', region: 'belly:fur', hair: [0, -0.9, 0.1, 0.36], k: 0.2 },
    { shape: 'cap', a: [0, 1.64, 0.1], b: [0, 1.68, -1.5], r: 0.7, r2: 0.74, joint: 'torso', region: 'belly:fur', hair: [0, -0.35, -0.85, 0.36], k: 0.2 },
    { shape: 'ell', c: [0, 1.14, -0.72], r: [0.6, 0.42, 1.02], joint: 'torso', region: 'belly:belly', hair: [0, -0.8, -0.3, 0.3], k: 0.18 },
    { shape: 'ell', c: [0, 1.7, -1.7], r: [0.78, 0.72, 0.62], joint: 'torso', region: 'belly:fur', hair: [0, -0.4, -0.8, 0.4], k: 0.2 },
    { shape: 'ell', c: [0, 1.78, -2.0], r: [0.66, 0.62, 0.45], joint: 'torso', region: 'belly:fur', hair: [0, -0.3, -0.9, 0.42], k: 0.18 },
    // Shoulder mounds behind the front legs and chunky thighs over
    // the hind legs, so the legs grow out of the body, not off it.
    ...both((s) => [
      { shape: 'ell', c: [s * 0.55, 1.66, 0.14], r: [0.38, 0.48, 0.48], joint: 'torso', region: 'belly:fur', hair: [s * 0.2, -0.8, 0, 0.4], k: 0.16 },
      { shape: 'ell', c: [s * 0.64, 1.36, -1.66], r: [0.4, 0.56, 0.52], joint: 'torso', region: 'belly:fur', hair: [s * 0.2, -0.8, -0.2, 0.42], k: 0.16 },
    ]),
    // Hind legs (torso joint, planted): thigh into a slight hock,
    // then a forward paw with toe bumps. Set a touch wider than the
    // front legs so the hind paws peek out beside them from the
    // front, like the turnaround's front view.
    ...both((s) => [
      { shape: 'cap', a: [s * 0.64, 1.42, -1.76], b: [s * 0.68, 0.78, -1.68], r: 0.32, r2: 0.25, joint: 'torso', region: 'belly:limb', hair: [s * 0.1, -0.9, -0.1, 0.34], k: 0.12 },
      { shape: 'cap', a: [s * 0.68, 0.8, -1.68], b: [s * 0.68, 0.32, -1.52], r: 0.24, r2: 0.22, joint: 'torso', region: 'belly:limb', hair: [s * 0.1, -0.9, 0.1, 0.3], k: 0.1 },
      { shape: 'ell', c: [s * 0.68, 0.2, -1.4], r: [0.3, 0.2, 0.42], joint: 'torso', region: 'feet:limb', hair: [0, -0.5, 0.4, 0.24], k: 0.1 },
      ...[-0.16, 0, 0.16].map((off) => ({
        shape: 'ell', c: [s * 0.68 + off, 0.15, -1.06], r: [0.13, 0.13, 0.15],
        joint: 'torso', region: 'belly:limb', hair: [0, -0.3, 0.6, 0.16], k: 0.07,
      })),
    ]),
    // Front legs = the arm joints (separate rigid surfaces): chunky
    // vertical puppy legs under the chest, wide flat paws with toe
    // bumps. Tight blend radii keep a groove against the chest.
    ...both((s) => [
      { shape: 'ell', c: [s * 0.52, 1.66, 0.36], r: [0.32, 0.4, 0.36], joint: s < 0 ? 'armL' : 'armR', region: 'belly:limb', hair: [s * 0.15, -0.9, 0.1, 0.38], k: 0.08 },
      { shape: 'cap', a: [s * 0.52, 1.62, 0.38], b: [s * 0.52, 0.48, 0.42], r: 0.27, r2: 0.23, joint: s < 0 ? 'armL' : 'armR', region: 'belly:limb', hair: [s * 0.1, -1, 0.1, 0.32], k: 0.06 },
      { shape: 'ell', c: [s * 0.52, 0.22, 0.52], r: [0.3, 0.21, 0.42], joint: s < 0 ? 'armL' : 'armR', region: 'feet:limb', hair: [0, -0.5, 0.45, 0.24], k: 0.08 },
      ...[-0.16, 0, 0.16].map((off) => ({
        shape: 'ell', c: [s * 0.52 + off, 0.15, 0.88], r: [0.135, 0.13, 0.16],
        joint: s < 0 ? 'armL' : 'armR', region: 'belly:limb', hair: [0, -0.3, 0.6, 0.16], k: 0.07,
      })),
    ]),
    // Tail curving up behind the rump and out to the pet's left,
    // pale tip — visible beside the head from the front, wagging
    // clear of the hindquarters (turnaround side/back views).
    { shape: 'cap', a: [0.18, 2.05, -2.16], b: [0.62, 2.62, -2.42], r: 0.2, r2: 0.17, joint: 'tail', region: 'tail:fur', hair: [0.3, 0.5, -0.5, 0.52], k: 0.12 },
    { shape: 'cap', a: [0.62, 2.62, -2.42], b: [1.08, 3.08, -2.38], r: 0.17, r2: 0.14, joint: 'tail', region: 'tail:fur', hair: [0.3, 0.6, -0.4, 0.55], k: 0.1 },
    { shape: 'ell', c: [1.14, 3.18, -2.34], r: [0.17, 0.22, 0.17], joint: 'tail', region: 'tail:belly', hair: [0.3, 0.6, -0.4, 0.56], k: 0.1 },
    // Eye sockets carved so the glossy balls seat into the skull.
    ...both((s) => [
      { shape: 'sub', c: [s * 0.45, 2.99, 0.8], r: [0.29, 0.3, 0.26], k: 0.05 },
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
  // Cell 0.087 (was 0.083): the separate closed arm surfaces added
  // ~2k skin triangles, and 0.083 pushed the high tier over the drawn
  // budget; fur shells cover the slightly coarser grid.
  // pet3d's frame loop thins further if the device still struggles, so
  // starting low costs a slightly thinner coat, never a janky first minute.
  if ((cores !== null && cores <= 4) || (memory !== null && memory <= 2)) {
    return { shells: SCULPT_BUDGET.lowFurShells, cell: 0.095 };
  }
  if (cores !== null && cores >= 8 && dpr >= 1.5) {
    return { shells: SCULPT_BUDGET.maxFurShells, cell: 0.087 };
  }
  return { shells: SCULPT_BUDGET.defaultFurShells, cell: 0.087 };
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
// options.rigidJoint: every vertex weights 100% to that joint (the
// separate arm surfaces — see buildSculpt). options.contactPrims:
// prims of another part whose nearness darkens this part (armpit
// contact shadow on the torso where the arm rests against it).
function attributes(spec, prims, positions, sample, cell, fieldPositions = positions, options = {}) {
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
    // Field queries (normal, AO) run at the pre-warp point: a slimming
    // warp moves the vertex inside the original field, which would
    // fake occlusion over the whole body (Miso/Clover went muddy).
    const fx = fieldPositions[v * 3], fy = fieldPositions[v * 3 + 1], fz = fieldPositions[v * 3 + 2];
    let gx = sample(fx + eps, fy, fz) - sample(fx - eps, fy, fz);
    let gy = sample(fx, fy + eps, fz) - sample(fx, fy - eps, fz);
    let gz = sample(fx, fy, fz + eps) - sample(fx, fy, fz - eps);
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
    let mix = a.region === b.region ? 1 : markingMix(distances[second] - distances[nearest]);

    // Pale belly/chest patch on the front of the torso (hero artwork),
    // and paler inner ears where the ear faces forwards.
    const patch = spec.bellyPatch ?? {};
    const patchEllipse = (x / (patch.rx ?? 0.58)) ** 2 + ((y - (patch.cy ?? 1.08)) / (patch.ry ?? 0.68)) ** 2;
    if (a.joint === 'torso' && a.region === 'belly:fur' && z > 0.28 && patchEllipse < 1.25) {
      from = to;
      to = REGIONS.indexOf('belly:belly');
      mix = smooth01((1.32 - patchEllipse) / 0.95) * smooth01((z - 0.24) / 0.3) * (patch.strength ?? 0.82);
    } else if ((a.joint === 'earL' || a.joint === 'earR') && z > 0.06) {
      from = to;
      to = REGIONS.indexOf('head:inner');
      mix = smooth01((z - 0.04) / 0.22) * 0.85;
    }

    // Warm crease shading: SDF AO + curvature (sculptVertexShade) does
    // the heavy lifting — armpits, ear roots, under-chin, toe webs and
    // the arm/torso groove finally separate — then small authored
    // zones polish the face and ground the feet. Undersides darken
    // towards warm brown in the shader, never grey.
    let shade = (0.9 + 0.1 * clamp01(gy * 0.5 + 0.5))
      * sculptVertexShade(sample, fx, fy, fz, gx, gy, gz);
    // Under the chin / jaw shadow shelf.
    shade *= 1 - 0.13 * smooth01((y - 1.9) / 0.25) * (1 - smooth01((y - 2.3) / 0.25))
      * smooth01((z - 0.1) / 0.35);
    // Eye-socket ring + brow lift, so the glossy ball seats in shadow.
    const face = spec.face;
    if (z > 0.3 && y > 2.55 && y < 3.45) {
      for (const s of [-1, 1]) {
        const dx = x - s * face.eye.x;
        const dy = y - (2 + face.eye.y);
        const dist = Math.hypot(dx, dy);
        const ring = Math.exp(-((dist - face.eye.r * 1.02) ** 2) / (2 * 0.085 ** 2));
        shade *= 1 - 0.15 * ring;
        shade *= 1 + 0.035 * Math.exp(-((dy - face.eye.r * 1.5) ** 2) / (2 * 0.12 ** 2))
          * Math.exp(-(dx ** 2) / (2 * 0.22 ** 2)); // brow highlight
      }
    }
    // Muzzle modelling: pale bridge centre, soft shadow under the nose
    // lobes and at the muzzle/cheek boundary.
    if (z > 0.55 && y > 2.15 && y < 2.95 && Math.abs(x) < 0.75) {
      const muzzle = Math.exp(-((x / 0.34) ** 2) - (((y - 2.58) / 0.3) ** 2));
      shade *= 1 + 0.02 * muzzle;
      const lobeShadow = Math.exp(-(((Math.abs(x) - 0.3) / 0.16) ** 2)
        - (((y - 2.38) / 0.14) ** 2));
      shade *= 1 - 0.1 * lobeShadow;
    }
    // Arm separation: the torso-facing side of each arm falls into
    // shadow, the outer side catches light — arms read as arms.
    if ((a.joint === 'armL' || a.joint === 'armR') && Math.abs(x) > 0.2) {
      shade *= 1 - 0.14 * clamp01(-gx * Math.sign(x));
      shade *= 1 - 0.06 * clamp01(-gy); // paw undersides
    }
    // Armpit contact shadow: the torso surface the separate arm rests
    // against (shoulder height only, so a raised arm reveals a soft
    // armpit shade, never a dark paw print on the belly front).
    if (options.contactPrims?.length && a.joint === 'torso' && y > 1.25 && Math.abs(x) > 0.35) {
      let contact = Infinity;
      for (const p of options.contactPrims) contact = Math.min(contact, primDistance(p, x, y, z));
      shade *= 1 - 0.17 * smooth01((0.2 - contact) / 0.2);
    }
    // Feet grounding: contact gradient into the floor plus toe-web
    // grooves, so pale feet stop floating on pale rugs.
    if (y < 0.42) {
      shade *= 0.66 + 0.34 * smooth01(y / 0.42);
      if (z > 0.4 && y < 0.34) {
        for (const gxToe of [-0.68, -0.5, -0.32, 0.32, 0.5, 0.68]) {
          shade *= 1 - 0.13 * Math.exp(-(((x - gxToe) / 0.045) ** 2))
            * smooth01((z - 0.4) / 0.3);
        }
      }
    }
    colours.set([from, to, mix * 255, clamp(shade, 0.32, 1) * 255], v * 4);

    const flow = a.hair ?? [0, -1, 0, 0.6];
    hair.set([flow[0], flow[1], flow[2], flow[3]], v * 4);

    if (options.rigidJoint !== undefined) {
      // Separate arm surface: rigid to its shoulder joint. No torso
      // weight anywhere on the arm and (body part) no arm weight
      // anywhere on the torso — the bat-wing web a blended weight
      // dragged out of the belly on a raised arm cannot form.
      skinIndex.set([options.rigidJoint, 0, 0, 0], v * 4);
      skinWeight.set([1, 0, 0, 0], v * 4);
      continue;
    }
    // Joint influence falls off with distance from each prim's surface;
    // neck, shoulders and ear roots blend instead of tearing.
    // Softmax by distance: the nearest prim's joint owns the vertex,
    // with real blending only where prims genuinely overlap (neck,
    // ear roots). Arms are not in this field at all (separate rigid
    // surfaces), so no belly vertex can carry arm weight.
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
export function buildSculpt(id, { cell: requestedCell = shellPlan(deviceHints()).cell } = {}) {
  const spec = PRIM_SPECS[id];
  if (!spec) return null;
  // Per-pet grid scale (Biscuit's quadruped skin is larger; see DOG).
  const cell = requestedCell * (spec.cellScale ?? 1);
  const key = `${id}@${cell}`;
  if (cache.has(key)) {
    const hit = cache.get(key);
    cache.delete(key); // refresh LRU order
    cache.set(key, hit);
    return hit;
  }
  const started = performance.now();
  const prims = prepare(spec);
  // Arms are SEPARATE closed surfaces, merged into the one geometry.
  // The old single smooth-min union fused each arm into the belly:
  // belly vertices carried partial arm weight, so a fully raised arm
  // dragged a bat-wing sheet of belly skin up with it (all six pets,
  // PR9 review), and the union surface had no belly under the paw.
  // Now the body field excludes arm prims (complete torso underneath)
  // and each arm field is only its own prims, rigidly weighted to its
  // shoulder joint; the shoulder ball overlaps the torso so the seam
  // hides at rest and the arm rotates cleanly overhead. One merged
  // geometry keeps one SkinnedMesh per fur shell, paint raycasts and
  // the preview tooling exactly as before.
  const armPrims = prims.filter((p) => p.joint === 'armL' || p.joint === 'armR');
  const parts = [{
    name: 'body',
    prims: prims.filter((p) => p.joint !== 'armL' && p.joint !== 'armR'),
    bounds: spec.bounds,
    options: { contactPrims: armPrims },
  }];
  for (const joint of ['armL', 'armR']) {
    const own = prims.filter((p) => p.joint === joint);
    if (!own.length) continue;
    // Tight grid around the arm (margin covers the smooth-min bulge).
    const min = [Infinity, Infinity, Infinity];
    const max = [-Infinity, -Infinity, -Infinity];
    for (const p of own) {
      const reach = p.br + 0.3;
      for (let axis = 0; axis < 3; axis++) {
        const centre = [p.bcx, p.bcy, p.bcz][axis];
        min[axis] = Math.min(min[axis], centre - reach);
        max[axis] = Math.max(max[axis], centre + reach);
      }
    }
    parts.push({
      name: joint, prims: own, bounds: { min, max },
      options: { rigidJoint: JOINTS.indexOf(joint) },
    });
  }
  const merged = {
    positions: [], normals: [], colours: [], hair: [],
    skinIndex: [], skinWeight: [], index: [],
  };
  const partStats = [];
  let gridMs = 0;
  for (const part of parts) {
    // Arms polygonise on a coarser grid: they are small, rigid and
    // fur-covered, and the separate surfaces would otherwise push
    // Rusty over the skin-triangle budget (47k vs 45k at cell 0.083).
    const partCell = part.name === 'body' ? cell : Math.min(cell * 1.3, 0.105);
    const { positions, index, sample } = polygonise(part, part.prims, partCell);
    gridMs = Math.round(performance.now() - started);
    // Break the shared body template per pet (see BODY_WARP).
    // Attributes are evaluated at the warped point; the warp is gentle
    // enough that field-gradient normals and prim distances stay
    // truthful. Arm attributes come from arm prims only, so no belly
    // colour/shade can be painted onto the arm or vice versa.
    const fieldPositions = positions.slice();
    for (let i = 0; i < positions.length; i += 3) {
      const [wx, wy, wz] = warpSculptPoint(id, positions[i], positions[i + 1], positions[i + 2]);
      positions[i] = wx; positions[i + 1] = wy; positions[i + 2] = wz;
    }
    const attrs = attributes(spec, part.prims, positions, sample, partCell, fieldPositions, part.options);
    const offset = merged.positions.length / 3;
    merged.positions.push(...positions);
    merged.normals.push(...attrs.normals);
    merged.colours.push(...attrs.colours);
    merged.hair.push(...attrs.hair);
    merged.skinIndex.push(...attrs.skinIndex);
    merged.skinWeight.push(...attrs.skinWeight);
    for (const vertex of index) merged.index.push(vertex + offset);
    partStats.push({
      name: part.name,
      vertices: positions.length / 3,
      triangles: index.length / 3,
    });
  }
  const positions = new Float32Array(merged.positions);
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geometry.setAttribute('normal', new THREE.BufferAttribute(new Float32Array(merged.normals), 3));
  geometry.setAttribute('colours', new THREE.BufferAttribute(new Float32Array(merged.colours), 4));
  geometry.setAttribute('hair', new THREE.BufferAttribute(new Float32Array(merged.hair), 4));
  geometry.setAttribute('skinIndex', new THREE.BufferAttribute(new Uint16Array(merged.skinIndex), 4));
  geometry.setAttribute('skinWeight', new THREE.BufferAttribute(new Float32Array(merged.skinWeight), 4));
  geometry.setIndex(merged.index);
  geometry.computeBoundingBox();
  const sculpt = {
    id, spec, geometry, regions: REGIONS, joints: JOINTS, parts: partStats,
    stats: {
      vertices: positions.length / 3,
      triangles: merged.index.length / 3,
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
    // Plush, not plastic: high roughness, soft sheen so rims glow.
    // Sheen tinted from the coat itself — a fixed cream sheen washed
    // Miso's grey and Rusty's orange out. (Alpha-to-coverage was tried
    // for strand tips and stippled worse under SwiftShader/MSAA — the
    // shells below are solid plush volume with clumped outer edges.)
    roughness: 0.94, envMapIntensity: 0.3,
    // Sheen kept modest and barely whitened: the old cream sheen
    // washed Dumpling's black coat grey and smoothed every pet into
    // plastic (PR9 review).
    sheen: layer ? 0.16 : 0.32, sheenRoughness: 0.72,
    sheenColor: palette[0].clone().lerp(new THREE.Color('#ffffff'), 0.18),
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
        // Creases go warm brown, never grey; AO shade is nonlinear so
        // open coat stays bright while grooves deepen.
        vTint *= mix(vec3(0.5, 0.37, 0.33), vec3(1.02), pow(shade, 1.25));
        #ifdef FUR
          // Shells droop as they grow (gravity + flow direction).
          // Growth is long enough for the clumped outer shells to
          // break the silhouette into fur tufts (PR9 review: the old
          // 0.085 read as smooth plastic), still short of a halo.
          vec3 grow = normalize(objectNormal) * height * 0.85
            + hair.xyz * height * height * 0.7
            + vec3(0.0, -0.22, 0.0) * height * height;
          transformed += grow * max(0.0, hair.w) * 0.12;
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
        // A whisper of saturation and broad tonal drift so no patch of
        // coat is one flat colour — far below grain visibility.
        float luma = dot(diffuseColor.rgb, vec3(0.299, 0.587, 0.114));
        diffuseColor.rgb = mix(vec3(luma), diffuseColor.rgb, 1.07);
        diffuseColor.rgb *= 0.992 + 0.012 * sin(vSpot.x * 5.0 + sin(vSpot.y * 7.0)) * sin(vSpot.y * 4.0 + vSpot.z * 6.0);
        #ifdef FUR
          // Visible fur clumps, not strand speckle and not smooth
          // plastic (PR9 review). Inner shells stay opaque offset
          // skin; from mid-height the coat breaks into large clumps
          // (cell ~0.075 world units) with per-clump tonal variation,
          // so both the surface and the silhouette read as tufted
          // plush. Clumps are big enough to survive at phone size.
          if (vCoat.x < 0.02) discard;
          vec3 cell = vSpot * 13.0;
          vec3 id = floor(cell);
          vec3 random = scatter(id + 71.0);
          if (height > 0.38) {
            float strand = length(fract(cell) - 0.5 - (random - 0.5) * 0.3);
            float tip = 0.62 + 0.38 * random.z;
            float keep = smoothstep(0.8, 0.28, strand * (0.65 + 0.65 * height / tip))
              * smoothstep(tip + 0.12, tip - 0.28, height);
            if (keep < 0.42) discard;
          }
          // Per-clump tone + roots in shade, tips catching light:
          // neighbouring tufts differ enough to see, never grain.
          diffuseColor.rgb *= mix(1.0, 0.85 + 0.3 * random.x, smoothstep(0.3, 0.85, height));
          diffuseColor.rgb *= mix(0.74, 1.03, height);
        #else
          diffuseColor.rgb *= mix(1.0, 0.88, smoothstep(0.03, 0.3, vCoat.x));
          // Faint clump patchiness on the skin itself, same cell size
          // as the shells, so the coat base is not one smooth surface.
          diffuseColor.rgb *= 0.97 + 0.055 * scatter(floor(vSpot * 13.0) + 71.0).x
            * smoothstep(0.05, 0.35, vCoat.x);
        #endif`)
      .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
        roughnessFactor = mix(roughnessFactor, 0.22, vCoat.y);`)
      // Fresnel rim + back-scatter glow: the soft halo a plush toy gets
      // from a window behind it, tinted by the coat, strongest on skin
      // (shells already soften the silhouette). Kept faint — this is
      // modelling, not a glow effect.
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
        {
          vec3 viewDir = normalize(vViewPosition);
          float fresnel = pow(1.0 - clamp(dot(normal, viewDir), 0.0, 1.0), 3.0);
          totalEmissiveRadiance += vTint * fresnel * ${layer ? '0.02' : '0.035'};
        }`);
  };
  return material;
}

// ---------------------------------------------------------------------------
// Face: glossy layered eyes (PR #4), nose, smile/open mouth, blush. These
// ride the head joint as ordinary meshes; the skin underneath is sculpted.
// ---------------------------------------------------------------------------

function irisTexture(color, glowColor = '#ffc27a', { pupilRatio = 0.58, glowStrength = 1 } = {}) {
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
  // Large dark round eye (PR9 review): the pupil and a deep iris
  // dominate, with the pet's own colour as a ring/glow low in the
  // iris (amber for Biscuit, blue for Miso) rather than a pale disc.
  // Pupil ~58% of the iris diameter; baked lid shadow kept faint so
  // a resting eye does not read sleepy.
  disc(128, 128, 128, css('#160b06', 0.62));
  const glow = g.createRadialGradient(128, 184, 8, 128, 128, 120);
  glow.addColorStop(0, css(glowColor, 0.5 * glowStrength));
  glow.addColorStop(0.45, css(glowColor, 0.28 * glowStrength));
  glow.addColorStop(0.82, css(glowColor, 0.1 * glowStrength));
  glow.addColorStop(1, css('#160b06', 0.58));
  disc(128, 128, 118, glow);
  const glowRgb = new THREE.Color(glowColor);
  g.strokeStyle = `rgba(${Math.round(glowRgb.r * 255)},${Math.round(glowRgb.g * 255)},${Math.round(glowRgb.b * 255)},0.14)`;
  g.lineWidth = 3;
  for (let i = 0; i < 36; i++) {
    const a = (i / 36) * Math.PI * 2;
    g.beginPath();
    g.moveTo(128 + Math.cos(a) * 62, 128 + Math.sin(a) * 62);
    g.lineTo(128 + Math.cos(a) * 110, 128 + Math.sin(a) * 110);
    g.stroke();
  }
  // Pupil diameter as a fraction of the 236px iris (default 58%; a pale
  // amber iris like Rusty's needs a bigger pupil or it reads glassy).
  disc(128, 127, 118 * pupilRatio, '#0d0603');
  // A whisper of upper-lid shadow and a soft limbal ring: depth
  // without the sleepy half-closed look the old 0.42 shadow gave.
  const lidShadow = g.createLinearGradient(0, 0, 0, 150);
  lidShadow.addColorStop(0, 'rgba(20,8,4,0.2)');
  lidShadow.addColorStop(0.55, 'rgba(20,8,4,0.05)');
  lidShadow.addColorStop(1, 'rgba(20,8,4,0)');
  disc(128, 128, 118, lidShadow);
  g.strokeStyle = 'rgba(24,10,5,0.4)';
  g.lineWidth = 9;
  g.beginPath();
  g.arc(128, 128, 113, 0, Math.PI * 2);
  g.stroke();
  const map = new THREE.CanvasTexture(canvas);
  map.colorSpace = THREE.SRGBColorSpace;
  return map;
}

// Per-pet eye language, still varied by species but every eye large,
// dark and round (PR9 review: the old almond/tall-oval shapes with a
// white crescent read sleepy and bulging). sx/sy shape the whole eye
// (kept near 1 = round); cap is the iris coverage (near the equator,
// so pupil+iris dominate and only a sliver of white shows); tilt
// angles the lid line, kept gentle so resting eyes look awake.
const EYE_STYLE = {
  dog: { sx: 1, sy: 1, cap: 0.98, tilt: 0.08 },
  cat: { sx: 0.98, sy: 1.03, cap: 0.98, tilt: 0.1 },
  tangelo: { sx: 1.02, sy: 1, cap: 0.98, tilt: 0.07 },
  bunny: { sx: 0.97, sy: 1.06, cap: 0.98, tilt: 0.05 },
  panda: { sx: 0.98, sy: 1, cap: 0.96, tilt: 0.06 },
  fox: { sx: 1.05, sy: 0.96, cap: 0.94, tilt: 0.14 },
};

// Lid pose from the pose spring's eye opening (1 = open, ~0.05 =
// blink/sleep). Resting neutral arrives around 0.9 (mood lid +
// smile-squint are encoded into it), so the open end saturates by
// 0.82: a resting eye is fully open, not sleepy. Only the blink
// range below that closes the lids; a sleepy mood (~0.5) still
// half-closes. Pure + exported so tests pin the resting pose.
export function lidPose(lift) {
  const t = smooth01((clamp(lift, 0, 1.15) - 0.04) / 0.78);
  return {
    t,
    // Lid domes point +Y (upper) / -Y (lower); covering the ball's
    // front (+Z) needs a ~quarter turn. The old closed values
    // (0.38 / 0.18) only tilted the domes, leaving eyes wide open
    // in blink/sleep (PR9 QA screenshots + sculpt-render eyes=0.05).
    upper: 1.42 - t * 2.6, // closed over the ball -> retracted open (-1.18)
    lower: -1.42 + t * 2.27, // closed over the ball -> dropped open (0.85)
  };
}

let sharedSocketTexture = null;
function socketTexture() {
  if (sharedSocketTexture) return sharedSocketTexture;
  if (typeof document === 'undefined') return null;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 128;
  const g = canvas.getContext('2d');
  const grad = g.createRadialGradient(64, 64, 30, 64, 64, 63);
  grad.addColorStop(0, 'rgba(43,24,16,0)');
  grad.addColorStop(0.72, 'rgba(43,24,16,0.28)');
  grad.addColorStop(1, 'rgba(43,24,16,0)');
  g.fillStyle = grad;
  g.fillRect(0, 0, 128, 128);
  sharedSocketTexture = new THREE.CanvasTexture(canvas);
  return sharedSocketTexture;
}

function buildEye(head, side, face, lidColor, irisMap, petId = '') {
  const { eye: EYE } = face;
  const style = EYE_STYLE[petId] ?? { sx: 1, sy: 1, tilt: 0.08 };
  // Large round eye (PR9 review): near the prim spec's full radius
  // (the old 0.75 shrink read small/sleepy), seated deeper with a
  // front-flattened ball so the wider disc does not bulge.
  const r = EYE.r * 0.94 * (style.scale ?? 1);
  const eye = new THREE.Group();
  eye.position.set(side * EYE.x, EYE.y, EYE.z - 0.06);
  eye.userData.baseScale = [style.sx, style.sy];
  eye.scale.set(style.sx, style.sy, 1);
  const part = (parent, geometry, material) => {
    const mesh = new THREE.Mesh(geometry, material);
    parent.add(mesh);
    return mesh;
  };
  // Lid colour is a paint region, shared so painting reaches the lids.
  const skin = new THREE.MeshStandardMaterial({ roughness: 1, envMapIntensity: 0.45 });
  skin.color = lidColor;
  // Socket mound: a flattened fur-coloured cap behind the ball fills
  // the carved socket — no dark gap ring, and the ball reads seated
  // rather than stuck on. Flat (scale.z) so it never domes out.
  const mound = part(eye, new THREE.SphereGeometry(r * 1.22, 32, 20), skin);
  mound.position.z = -r * 0.82;
  mound.scale.z = 0.46;
  // Socket shadow ring around the ball: seats the eye into the skull
  // (with the vertex AO ring) instead of a ball stuck on fur.
  const socket = part(eye, new THREE.CircleGeometry(r * 1.26, 36),
    new THREE.MeshBasicMaterial({
      map: socketTexture(), transparent: true, depthWrite: false,
      opacity: socketTexture() ? 1 : 0,
    }));
  socket.position.z = r * 0.04;
  socket.renderOrder = 1;
  const ball = new THREE.Group();
  ball.scale.z = 0.84; // flattened front: big disc, no bulging marble
  // face.eyeGloss < 1 softens the wet-glass look (Rusty's amber eyes
  // stared like marbles at full gloss); default keeps the hero shine.
  const gloss = face.eyeGloss ?? 1;
  part(ball, new THREE.SphereGeometry(r, 32, 24), new THREE.MeshPhysicalMaterial({
    color: '#fffaf4', roughness: 0.38 - 0.2 * gloss,
    clearcoat: 0.8 * gloss, clearcoatRoughness: 0.34 - 0.24 * gloss,
  }));
  // Iris cap near the ball's equator: pupil + dark iris fill the eye
  // (large dark round, PR9 review) with only a sliver of white at the
  // corners. face.irisCap can still pull it back per pet.
  const capAngle = face.irisCap ?? style.cap ?? 0.98;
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
    [-0.30 * r, 0.36 * r, 0.25 * r * glint, 0.98 * Math.min(1, glint + 0.15)],
    [0.34 * r, -0.34 * r, 0.1 * r * glint, 0.92 * Math.min(1, glint + 0.15)],
  ]) {
    const dot = part(glints, new THREE.SphereGeometry(size, 16, 12),
      new THREE.MeshBasicMaterial({ color: '#ffffff', transparent: true, opacity, depthWrite: false }));
    dot.position.set(x, y, Math.sqrt((1.02 * r) ** 2 - x * x - y * y) * 0.84 + 0.01);
    dot.scale.set(1.3, 0.82, 0.3); // window-shaped, not a bead
    dot.renderOrder = 3;
  }
  // Lower crescent reflection (bounce off the muzzle): a faint arc
  // under the iris, the wet-eye cue flat glints alone never give.
  const crescent = part(glints,
    new THREE.TorusGeometry(r * 0.6, r * 0.05, 8, 36, Math.PI * 0.72),
    new THREE.MeshBasicMaterial({ color: '#fff4e6', transparent: true, opacity: 0.3 * glint, depthWrite: false }));
  crescent.position.z = r * 0.68;
  crescent.rotation.z = Math.PI * 1.14;
  crescent.renderOrder = 3;
  // Lids: half-shells that turn over the ball. The upper lid carries a
  // real rim — a dark lash line thick enough to read as an eyelid edge
  // over the iris (PO), not the old hairline; the lower rim stays fine.
  const line = new THREE.MeshStandardMaterial({ color: face.lidLine ?? '#54382a', roughness: 0.5 });
  const lids = [1, -1].map((up) => {
    const lid = new THREE.Group();
    const shell = new THREE.SphereGeometry(r * 1.04, 32, 12, 0, Math.PI * 2, 0, Math.PI / 2);
    if (up < 0) shell.rotateX(Math.PI);
    const shellMesh = part(lid, shell, skin);
    // Flattened lid dome (PR9 review): a full hemisphere shell read
    // as a bulging closed eye; at 0.58 depth the closed lid is a
    // shallow cap with a lash line, like a plush toy's.
    shellMesh.scale.z = 0.58;
    shellMesh.position.z = -r * 0.04;
    // face.lidRim thins the upper lash line where it read as a heavy
    // brow (Rusty); the lower rim stays fine for everyone.
    const rim = part(lid, new THREE.TorusGeometry(r * 1.04, up > 0 ? r * (face.lidRim ?? 0.062) : r * 0.022, 10, 44), line);
    rim.rotation.x = Math.PI / 2;
    rim.scale.set(1, 0.62, 1); // ring flattened front-to-back with the shell
    rim.position.z = -r * 0.04;
    lid.rotation.z = -side * style.tilt; // outer corners lower; Rusty flattest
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
  grad.addColorStop(0, 'rgba(250,142,152,0.62)');
  grad.addColorStop(0.35, 'rgba(248,144,154,0.3)');
  grad.addColorStop(0.65, 'rgba(246,150,156,0.1)');
  grad.addColorStop(1, 'rgba(246,150,156,0)');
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
      blob(group, new THREE.MeshStandardMaterial({ color: '#2e201c', roughness: 0.65, transparent: true, opacity: 0.55 }),
        1, [s * 0.064 * noseScale[0], face.nose[1] - 0.024, face.nose[2] + 0.09 * noseScale[2]],
        [0.036 * noseScale[0] / baseNose[0], 0.027 * noseScale[1] / baseNose[1], 0.02]);
    }
  }
  blob(group, new THREE.MeshBasicMaterial({ color: '#ffffff', transparent: true, opacity: bigNose ? 0.3 : 0.4, depthWrite: false }),
    1, [-0.058 * noseScale[0], face.nose[1] + 0.052 * noseScale[1], face.nose[2] + 0.094 * noseScale[2]],
    [0.07 * noseScale[0], 0.024 * noseScale[1], 0.015]);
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
  const lipMat = new THREE.MeshStandardMaterial({ color: '#96584a', roughness: 0.5 });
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
    new THREE.TubeGeometry(new THREE.CatmullRomCurve3(smilePoints), 36, 0.0115, 8),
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
  // PO gate: blush was a sticker. Everything drops to roughly half the
  // old strength; Clover/Dumpling stay the rosiest, Rusty barely there.
  const blushOpacity = strongest
    ? Math.min(0.58, Math.max(0.52, asked * 0.78))
    : asked < 0.5 // a spec asking soft gets soft, no visibility floor
      ? asked * 0.62
      : Math.min(0.48, Math.max(0.42, asked * 0.7));
  for (const s of [-1, 1]) {
    const cheek = new THREE.Mesh(
      new THREE.CircleGeometry(0.19, 36),
      new THREE.MeshBasicMaterial({
        color: '#f2aeb6', map: blushTexture(), transparent: true,
        depthWrite: false, opacity: blushOpacity,
      }),
    );
    const blushScale = face.blushScale ?? 1;
    cheek.scale.set(1.6 * blushScale, 0.85 * blushScale, 1);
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
    const whiskerMat = new THREE.MeshBasicMaterial({
      color: face.whiskerColor ?? '#ffffff', transparent: true, opacity: 0.45, depthWrite: false,
    });
    for (const s of [-1, 1]) {
      for (let i = 0; i < whiskerCount; i++) {
        const tilt = whiskerCount === 1 ? 0 : -0.16 + (0.32 * i) / (whiskerCount - 1);
        // Gently drooping curve from the muzzle, not a straight scratch.
        const y0 = face.nose[1] - 0.08 + tilt * 0.4;
        const curve = new THREE.QuadraticBezierCurve3(
          new THREE.Vector3(s * 0.24, y0, face.nose[2] - 0.06),
          new THREE.Vector3(s * 0.62, y0 + tilt * 0.5 + 0.03, face.nose[2] - 0.16),
          new THREE.Vector3(s * 0.88, y0 + tilt * 0.9 - 0.05, face.nose[2] - 0.3),
        );
        const whisker = new THREE.Mesh(new THREE.TubeGeometry(curve, 14, 0.0042, 5), whiskerMat);
        whisker.castShadow = false;
        whisker.renderOrder = 2;
        group.add(whisker);
      }
    }
  }
  return { group, smile, mouth };
}

// ---------------------------------------------------------------------------
// Fur fins / tufts: sculpted clump blades at the places a plush toy's
// coat breaks into points — cheek ruff, jaw, chest bib, forehead
// sprout. Each tuft is a fan of wide tapered blades (3-segment bend,
// root-dark to tip-light vertex colours multiplied by the paint region
// colour, so painting reaches them). A few hundred triangles total,
// no alpha sorting, no texture. Blades start buried in the coat so
// quarter views never show a floating spike.
// ---------------------------------------------------------------------------

function tuftGeometry({ blades = 7, length = 0.34, width = 0.11, spread = 0.85 }) {
  const positions = [];
  const colours = [];
  const index = [];
  for (let b = 0; b < blades; b++) {
    const f = blades === 1 ? 0 : b / (blades - 1) - 0.5;
    const angle = f * spread;
    const len = length * (1 - Math.abs(f) * 0.38);
    const wid = width * (1 - Math.abs(f) * 0.3);
    const dirX = Math.sin(angle);
    const dirY = Math.cos(angle);
    const perpX = dirY;
    const perpY = -dirX;
    const base = positions.length / 3;
    // 4 rows root->tip: width tapers to a soft point, blade bends
    // forwards (+z) and lifts off the coat as it grows.
    // Tip row keeps 22% width: a rounded scallop, never a spike point.
    const rows = [[-0.35, 0.62, 0.8], [0, 1, 0.9], [0.55, 0.82, 0.97], [1, 0.22, 1.0]];
    for (const [t, wScale, shade] of rows) {
      const cx = dirX * len * t;
      const cy = dirY * len * t;
      const cz = 0.05 * t * t + 0.02 * Math.abs(f);
      const hw = (wid / 2) * wScale;
      positions.push(cx - perpX * hw, cy - perpY * hw, cz, cx + perpX * hw, cy + perpY * hw, cz);
      colours.push(shade, shade, shade, shade, shade, shade);
    }
    for (let row = 0; row < 3; row++) {
      const a = base + row * 2;
      index.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('color', new THREE.Float32BufferAttribute(colours, 3));
  geometry.setIndex(index);
  geometry.computeVertexNormals();
  return geometry;
}

function buildTufts(petId, { head, torso }, paintable, register) {
  const tuft = (parent, region, pos, dir, opts, roll = 0) => {
    const material = new THREE.MeshStandardMaterial({
      roughness: 0.96, envMapIntensity: 0.35,
      vertexColors: true, side: THREE.DoubleSide,
    });
    material.color = paintable[region]?.color ?? new THREE.Color('#ffffff');
    const mesh = new THREE.Mesh(tuftGeometry(opts), material);
    mesh.name = 'fur-tuft';
    mesh.position.set(...pos);
    mesh.quaternion.setFromUnitVectors(
      new THREE.Vector3(0, 1, 0), new THREE.Vector3(...dir).normalize(),
    );
    mesh.rotateY(roll);
    mesh.castShadow = false;
    parent.add(mesh);
    register(parent, mesh);
    return mesh;
  };
  // Species tuft language: Rusty's ruff is the big one (cream), Clover
  // barely-there, Dumpling soft round cheeks, cats cheek points.
  const cheek = {
    dog: { length: 0.24, width: 0.13, region: 'head:fur' },
    cat: { length: 0.22, width: 0.12, region: 'head:fur' },
    tangelo: { length: 0.24, width: 0.12, region: 'head:fur' },
    bunny: { length: 0.18, width: 0.13, region: 'head:fur' },
    panda: { length: 0.27, width: 0.13, region: 'head:fur' },
    fox: { length: 0.46, width: 0.13, region: 'head:belly' },
  }[petId] ?? { length: 0.3, width: 0.11, region: 'head:fur' };
  for (const side of [-1, 1]) {
    // Cheek tufts: shorter, wider blades, tighter fan — soft scallops
    // of fur, never spikes (PR9 review).
    tuft(head, cheek.region, [side * 0.82, 0.44, 0.26],
      [side * 0.55, -0.85, 0.18],
      { blades: 6, length: cheek.length * 0.82, width: cheek.width * 1.45, spread: 0.65 },
      side * 0.4);
    // Jaw tufts only on the cats/dog, softened to a whisper. On
    // Dumpling and Rusty the pale jaw blades read as white spikes/
    // fangs against the dark shoulder band and cream ruff, and on
    // Clover as white fangs — removed for all three (PR9 review).
    if (petId === 'dog' || petId === 'cat' || petId === 'tangelo') {
      tuft(head, cheek.region, [side * 0.72, 0.27, 0.3],
        [side * 0.5, -1, 0.22],
        { blades: 4, length: cheek.length * 0.5, width: cheek.width * 1.3, spread: 0.55 },
        side * 0.3);
    }
  }
  // Chest bib fluff only on Rusty, shorter and wider; Dumpling's
  // white chest blades showed as drips/spikes, so his are gone.
  if (petId === 'fox') {
    tuft(torso, 'belly:belly', [0, 1.82, 0.5], [0, -1, 0.38],
      { blades: 6, length: 0.3, width: 0.2, spread: 0.65 });
  }
  // Forehead sprout (not Clover — her ears are the silhouette — and
  // only a whisper on Dumpling).
  if (petId === 'dog' || petId === 'fox' || petId === 'tangelo') {
    tuft(head, 'head:fur', [0, 1.74, 0.02], [0.18, 1, 0.12],
      { blades: 5, length: petId === 'fox' ? 0.13 : 0.15, width: 0.14, spread: 0.6 });
  }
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
  const added = { jaw: null, skins: [], eyes: [], faceGroup: null, seeded: [], tufts: [] };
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
    for (const [parent, mesh] of added.tufts) {
      parent.remove(mesh);
      mesh.geometry.dispose();
      mesh.material.dispose();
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
    // Arm language per pet (outward delta from the sculpted bind; a
    // smaller bind magnitude rotates the arm out at rest): Dumpling
    // arms wide, Miso/Clover paws tucked in, Tangelo one paw cockier
    // than the other, Rusty near his sculpted pose. Biscuit's delta
    // is zero: his arms are front legs and must stand vertical at
    // idle (bind == idle angle), not splay like arms.
    const armOut = {
      dog: [0, 0], cat: [-0.1, -0.1], tangelo: [0.02, -0.16],
      bunny: [-0.07, -0.07], panda: [0.17, 0.17], fox: [-0.03, 0.07],
    }[pet.id] ?? [0, 0];
    armL.rotation.set(0, 0, -(spec.face.armBind - armOut[0]));
    armR.rotation.set(0, 0, spec.face.armBind - armOut[1]);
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

    shells = clamp(options.shells ?? plan.shells, 0, Math.min(MAX_SHELLS, spec.maxShells ?? MAX_SHELLS));
    showShells();
    // One shared canvas iris texture for both eyes (SCULPT_BUDGET).
    const irisMap = irisTexture(spec.face.iris, spec.face.irisGlow, {
      pupilRatio: spec.face.pupilRatio, glowStrength: spec.face.glowStrength,
    });
    eyes = [];
    for (const side of [-1, 1]) {
      // Lid colour is a paint region: fur for most pets, the dark patch
      // for Dumpling, so painting reaches the lids too.
      const built = buildEye(head, side, spec.face, paintable[spec.face.lid ?? 'head:fur'].color, irisMap, pet.id);
      eyes.push(built);
      added.eyes.push(built);
    }
    face = buildFace(head, spec.face, (group) => { added.faceGroup = group; }, pet.id);
    buildTufts(pet.id, { head, torso }, paintable,
      (parent, mesh) => added.tufts.push([parent, mesh]));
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
      const lids = lidPose(lift); // resting (~0.9) saturates fully open
      for (const { eye, ball, glints, upper, lower } of eyes) {
        const [bsx, bsy] = eye.userData.baseScale ?? [1, 1];
        eye.scale.set(bsx * (1 + wide * 0.35), bsy * (1 + wide * 0.35), 1);
        ball.rotation.set(-S.pupilY.x * 5, S.pupilX.x * 6, 0);
        // face.lidOpen retracts the upper lid further at rest (Rusty's
        // heavy brow); scaled by openness so blinks still fully close.
        upper.rotation.x = lids.upper - wide * 0.35 + (spec.face.lidOpen ?? 0) * lids.t;
        glints.visible = lids.t > 0.25;
        lower.rotation.x = lids.lower;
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
      shells = clamp(Math.round(count), 0, Math.min(MAX_SHELLS, spec.maxShells ?? MAX_SHELLS));
      showShells();
    },
    // Let tap raycasts feel the hidden primitive shapes (same zones).
    feel(raycaster) { raycaster.layers.enable(PROXY); },
    // Remove the sculpt and restore the primitive model exactly
    // (layers, paintable colours/originals and joint rotations).
    dispose: restore,
  };
}
