// Prim specs for Dumpling (panda) and Clover (bunny), in the exact
// format js/sculpt.js builds for Biscuit (PRIM_SPECS.dog): { bounds,
// palette, face, prims } in pet3d root space (feet at y=0, head joint at
// y=2.0, facing +z). Design source: js/sculpt-specs.js (SCULPT_SPECS
// panda/bunny) + the hero idle artwork as visual reference — the same
// provenance/publish gate as Biscuit applies (see ASSETS.md); this file
// ships no image or model data, only ellipsoid/capsule numbers.
//
// Wired in: sculpt.js merges PRIM_SPECS_A into PRIM_SPECS, app.js lists
// 'panda'/'bunny' in SCULPT_PETS, and this file rides the sw.js lazy 3D
// chain (runtime-cached on first online sculpt pick, not precached).
//
// Region/joint vocabulary is sculpt.js's fixed list (REGIONS/JOINTS
// there). Two builder behaviours these specs lean on, both in
// attributes(): (1) ear-joint vertices facing forwards (z > 0.06) blend
// to 'head:inner' — pink for Clover, kept near-black for Dumpling so
// round ears stay black; (2) torso 'belly:fur' vertices on the front
// blend to 'belly:belly' (the pale belly patch).
//
// Per-pet face fields (noseColor/noseScale, lid region, irisGlow, blush
// position, whiskers) are read by buildFace/buildEye in sculpt.js.
// Ear-joint pivots in pet3d are per-pet (panda x ±0.76, bunny x ±0.39
// head-local), sitting under these ear bases so flop pivots correctly.

const both = (fn) => [-1, 1].map(fn).flat();

// ---------------------------------------------------------------- Dumpling
// Widest head of the cast, round black ears, tilted black eye patches
// (eye in the upper-inner third), black shoulder band/arms/legs, white
// belly. Black/white boundaries want small k + short patch fur so they
// stay crisp instead of melting into grey.
const PANDA = {
  bellyPatch: { rx: 0.62, cy: 1.02, ry: 0.72, strength: 0.9 },
  bounds: { min: [-1.40, -0.08, -1.12], max: [1.40, 4.16, 1.18] },
  // True black, not grey (PR9 review): the old #25252b washed to
  // grey under sheen/fresnel/marking feather. #101014 survives the
  // lighting as black while still modelling.
  palette: {
    'head:fur': '#fafaf6', 'head:dark': '#101014', 'head:inner': '#101014',
    'head:belly': '#fafaf6', 'belly:fur': '#fafaf6', 'belly:belly': '#ffffff',
    'belly:limb': '#101014', 'feet:limb': '#101014',
    'tail:fur': '#fafaf6', 'tail:belly': '#fafaf6',
  },
  face: {
    eye: { x: 0.43, y: 0.95, z: 0.68, r: 0.24 }, // head-local, inside the patch
    iris: '#4a3222', irisGlow: '#c98a5a', lid: 'head:dark', // lids vanish into the patch
    // …so the closed-eye read comes from the lash line: a soft cream
    // rim (the default dark brown was invisible on the black patch and
    // sleep read as eyes simply missing). Awake it sits as a pale
    // eyelid crease over the iris.
    lidLine: '#f3e6cf', lidRim: 0.08,
    nose: [0, 0.68, 0.95], noseColor: '#101014', noseScale: [1.05, 0.9, 1],
    blush: [0.90, 0.48, 0.55], blushOpacity: 0.7, whiskers: 0,
    mouth: [0, 0.42, 0.94],
    jawAt: [0, 0.30, 0.30],
    jawOpen: 0.45,
    armBind: 0.35,
  },
  prims: [
    // Head: broad round skull, full cheeks, soft jawline.
    { shape: 'ell', c: [0, 2.88, -0.02], r: [1.14, 0.90, 0.88], joint: 'head', region: 'head:fur', hair: [0, -0.55, -0.45, 0.55], k: 0.22 },
    { shape: 'ell', c: [0, 3.22, -0.08], r: [0.86, 0.60, 0.78], joint: 'head', region: 'head:fur', hair: [0, -0.4, -0.6, 0.5], k: 0.22 },
    ...both((s) => [
      { shape: 'ell', c: [s * 0.68, 2.54, 0.30], r: [0.48, 0.44, 0.46], joint: 'head', region: 'head:fur', hair: [s * 0.35, -0.8, 0.1, 0.6], k: 0.2 },
    ]),
    { shape: 'ell', c: [0, 2.32, 0.16], r: [0.66, 0.38, 0.56], joint: 'head', region: 'head:fur', hair: [0, -0.9, 0.05, 0.6], k: 0.22 },
    // Eye patches (PO reject: smooth teardrops, rounder): a broad round
    // oval over the eye (gentle rotZ only — the old 0.48 tilt read as
    // an angular mask), a near-twin core inside it, and a small round
    // lower-inner prim that tapers the patch smoothly down the cheek
    // like a teardrop tail. attributes() mixes nearest/second prim
    // colours, so with the nearest two prims both 'head:dark' the core
    // saturates solid black and only the rim (skull second-nearest)
    // feathers — k is wider than before so that rim melts smoothly
    // instead of cutting a hard edge. Fronts sit ~0.04 proud: colour,
    // not bulge.
    ...both((s) => [
      { shape: 'ell', c: [s * 0.52, 3.02, 0.48], r: [0.35, 0.48, 0.42], rotZ: -s * 0.30, joint: 'head', region: 'head:dark', hair: [s * 0.2, -0.7, 0.2, 0.18], k: 0.11 },
      { shape: 'ell', c: [s * 0.54, 2.97, 0.46], r: [0.32, 0.44, 0.41], rotZ: -s * 0.34, joint: 'head', region: 'head:dark', hair: [s * 0.2, -0.7, 0.2, 0.18], k: 0.11 },
      { shape: 'ell', c: [s * 0.41, 2.71, 0.54], r: [0.22, 0.30, 0.36], rotZ: -s * 0.20, joint: 'head', region: 'head:dark', hair: [s * 0.15, -0.75, 0.2, 0.18], k: 0.11 },
    ]),
    // Muzzle: small, flat, white; chin rides the jaw joint.
    { shape: 'ell', c: [0, 2.56, 0.72], r: [0.36, 0.25, 0.30], joint: 'head', region: 'head:belly', hair: [0, -0.3, 0.4, 0.08], k: 0.12 },
    ...both((s) => [
      { shape: 'ell', c: [s * 0.17, 2.52, 0.84], r: [0.18, 0.16, 0.18], joint: 'head', region: 'head:belly', hair: [s * 0.2, -0.3, 0.4, 0.06], k: 0.1 },
    ]),
    { shape: 'ell', c: [0, 2.32, 0.58], r: [0.32, 0.20, 0.28], joint: 'jaw', region: 'head:belly', hair: [0, -0.7, 0.3, 0.25], k: 0.16 },
    // Round black ears, sitting on the ear joints.
    ...both((s) => [
      { shape: 'ell', c: [s * 0.78, 3.48, 0], r: [0.32, 0.32, 0.24], joint: s < 0 ? 'earL' : 'earR', region: 'head:dark', hair: [s * 0.2, -0.6, 0, 0.65], k: 0.16 },
      { shape: 'ell', c: [s * 0.94, 3.68, -0.02], r: [0.40, 0.40, 0.25], joint: s < 0 ? 'earL' : 'earR', region: 'head:dark', hair: [s * 0.25, -0.5, 0, 0.7], k: 0.14 },
    ]),
    // Body: white pear belly; black shoulder band + neck wrap above it.
    { shape: 'ell', c: [0, 1.00, 0.02], r: [0.92, 0.95, 0.78], joint: 'torso', region: 'belly:fur', hair: [0, -1, -0.1, 0.65], k: 0.24 },
    { shape: 'ell', c: [0, 1.78, -0.02], r: [0.72, 0.52, 0.62], joint: 'torso', region: 'belly:limb', hair: [0, -1, -0.05, 0.6], k: 0.2 },
    { shape: 'ell', c: [0, 2.12, 0.02], r: [0.60, 0.42, 0.54], joint: 'torso', region: 'belly:limb', hair: [0, -0.9, 0, 0.65], k: 0.22 },
    // Black hips/legs at the sides; the white belly wins the front.
    ...both((s) => [
      { shape: 'ell', c: [s * 0.52, 0.52, 0.02], r: [0.42, 0.52, 0.48], joint: 'torso', region: 'belly:limb', hair: [s * 0.2, -0.9, 0, 0.6], k: 0.2 },
      { shape: 'ell', c: [s * 0.58, 0.48, 0.30], r: [0.36, 0.44, 0.40], joint: 'torso', region: 'belly:limb', hair: [s * 0.15, -0.9, 0.15, 0.55], k: 0.18 },
    ]),
    // Thick black arms resting on the belly, paws forward.
    ...both((s) => [
      { shape: 'ell', c: [s * 0.66, 1.70, 0.14], r: [0.32, 0.34, 0.32], joint: s < 0 ? 'armL' : 'armR', region: 'belly:limb', hair: [s * 0.2, -0.9, 0.1, 0.6], k: 0.2 },
      { shape: 'cap', a: [s * 0.66, 1.64, 0.26], b: [s * 0.58, 1.02, 0.54], r: 0.28, r2: 0.26, joint: s < 0 ? 'armL' : 'armR', region: 'belly:limb', hair: [s * 0.1, -1, 0.15, 0.6], k: 0.16 },
      { shape: 'ell', c: [s * 0.57, 0.94, 0.58], r: [0.27, 0.30, 0.27], joint: s < 0 ? 'armL' : 'armR', region: 'belly:limb', hair: [s * 0.1, -0.9, 0.25, 0.5], k: 0.14 },
    ]),
    // Black feet with toe bumps.
    ...both((s) => [
      { shape: 'ell', c: [s * 0.47, 0.34, 0.16], r: [0.32, 0.30, 0.34], joint: 'torso', region: 'feet:limb', hair: [0, -0.6, 0.3, 0.4], k: 0.2 },
      { shape: 'ell', c: [s * 0.45, 0.20, 0.34], r: [0.37, 0.21, 0.50], joint: 'torso', region: 'feet:limb', hair: [0, -0.4, 0.5, 0.35], k: 0.16 },
      ...[-0.17, 0, 0.17].map((off) => ({
        shape: 'ell', c: [s * 0.45 + off, 0.17, 0.76], r: [0.14, 0.14, 0.16],
        joint: 'torso', region: 'feet:limb', hair: [0, -0.3, 0.6, 0.3], k: 0.1,
      })),
    ]),
    // White tail puff peeking out at the pet-left (+x) hip: centred
    // behind the body it was invisible and unpokeable from the front
    // (QA fail), so it sits beside the hip with a clear crescent past
    // the flank. The pet3d proxy blob mirrors this spot for pick().
    { shape: 'cap', a: [0.30, 0.74, -0.52], b: [0.76, 0.78, -0.60], r: 0.17, r2: 0.20, joint: 'tail', region: 'tail:fur', hair: [0.3, 0.3, -0.6, 0.7], k: 0.14 },
    { shape: 'ell', c: [0.92, 0.80, -0.60], r: [0.25, 0.25, 0.22], joint: 'tail', region: 'tail:belly', hair: [0.4, 0.4, -0.5, 0.75], k: 0.12 },
    // Eye sockets carved through the patches.
    ...both((s) => [
      { shape: 'sub', c: [s * 0.45, 3.00, 0.86], r: [0.32, 0.33, 0.30], k: 0.06 },
    ]),
  ],
};

// ------------------------------------------------------------------ Clover
// Cream long-plush bunny: tall flattened ears with a raised pink inner
// pad (cream rim kept), big blue eyes, tiny muzzle, small paws together
// on the belly, long feet, white tail puff. Ears carry the silhouette,
// so bounds run taller than Biscuit's — framing must be checked.
//
// Near-white (PR9 review: the deepened cream read tan). The coat is
// now white with only a whisper of warm shading in the AO regions
// (ear outers/head sides, flanks, feet a few percent deeper), so the
// form models via AO shade, blush and the pink inner ears instead of
// tan pigment. AO prims below paint those slightly-deeper regions.
const BUNNY = {
  bounds: { min: [-1.12, -0.08, -1.02], max: [1.32, 5.05, 1.12] }, // +x wider: side tail puff
  palette: {
    'head:fur': '#fdf6ea', 'head:dark': '#f0dfc8', 'head:inner': '#ff9db5',
    'head:belly': '#ffffff', 'belly:fur': '#faf0dd', 'belly:belly': '#ffffff',
    'belly:limb': '#f3e3cb', 'feet:limb': '#f6e8d2',
    'tail:fur': '#ffffff', 'tail:belly': '#ffffff',
  },
  face: {
    eye: { x: 0.37, y: 0.92, z: 0.64, r: 0.27 }, // head-local, big like the hero
    iris: '#3d9be0', irisGlow: '#bfe6ff', lid: 'head:fur',
    nose: [0, 0.66, 0.92], noseColor: '#ff6f96', noseScale: [0.55, 0.48, 0.65],
    blush: [0.72, 0.46, 0.60], blushOpacity: 0.75, whiskers: 3, whiskerColor: '#c9a8a8',
    mouth: [0, 0.40, 0.90],
    jawAt: [0, 0.30, 0.30],
    jawOpen: 0.45,
    armBind: 0.30,
  },
  prims: [
    // Head: narrower skull than Dumpling, cheek fluff wider than skull.
    { shape: 'ell', c: [0, 2.84, -0.02], r: [0.94, 0.84, 0.82], joint: 'head', region: 'head:fur', hair: [0, -0.55, -0.45, 0.7], k: 0.22 },
    { shape: 'ell', c: [0, 3.14, -0.08], r: [0.76, 0.58, 0.72], joint: 'head', region: 'head:fur', hair: [0, -0.4, -0.6, 0.65], k: 0.22 },
    ...both((s) => [
      { shape: 'ell', c: [s * 0.55, 2.52, 0.30], r: [0.44, 0.42, 0.42], joint: 'head', region: 'head:fur', hair: [s * 0.35, -0.8, 0.1, 0.8], k: 0.2 },
    ]),
    { shape: 'ell', c: [0, 2.32, 0.16], r: [0.58, 0.36, 0.52], joint: 'head', region: 'head:fur', hair: [0, -0.9, 0.05, 0.75], k: 0.22 },
    // AO shading prims: deeper-cream head sides (recessed behind the
    // cheek puffs, proud only at the silhouette edge) so the pale face
    // centre and pink inner ears read against shaded cream, not glare.
    ...both((s) => [
      { shape: 'ell', c: [s * 0.74, 2.78, -0.08], r: [0.30, 0.54, 0.62], joint: 'head', region: 'head:dark', hair: [s * 0.3, -0.7, -0.1, 0.7], k: 0.18 },
    ]),
    // Tiny flat muzzle, two lobes; chin rides the jaw joint.
    { shape: 'ell', c: [0, 2.54, 0.68], r: [0.32, 0.23, 0.28], joint: 'head', region: 'head:belly', hair: [0, -0.3, 0.4, 0.08], k: 0.12 },
    ...both((s) => [
      { shape: 'ell', c: [s * 0.15, 2.50, 0.80], r: [0.16, 0.15, 0.17], joint: 'head', region: 'head:belly', hair: [s * 0.2, -0.3, 0.4, 0.06], k: 0.1 },
    ]),
    { shape: 'ell', c: [0, 2.32, 0.56], r: [0.30, 0.20, 0.27], joint: 'jaw', region: 'head:belly', hair: [0, -0.7, 0.3, 0.3], k: 0.16 },
    // Tall ears: flattened ellipsoids tipping slightly outwards, deeper
    // cream outside ('head:dark'), raised pink inner pad in front.
    ...both((s) => [
      { shape: 'ell', c: [s * 0.40, 3.48, 0], r: [0.24, 0.30, 0.16], joint: s < 0 ? 'earL' : 'earR', region: 'head:dark', hair: [s * 0.15, -0.5, 0, 0.6], k: 0.16 },
      { shape: 'ell', c: [s * 0.50, 4.18, -0.02], r: [0.27, 0.74, 0.14], rotZ: -s * 0.09, joint: s < 0 ? 'earL' : 'earR', region: 'head:dark', hair: [s * 0.1, -0.4, -0.2, 0.55], k: 0.14 },
      { shape: 'ell', c: [s * 0.56, 4.55, -0.02], r: [0.23, 0.42, 0.13], rotZ: -s * 0.12, joint: s < 0 ? 'earL' : 'earR', region: 'head:dark', hair: [s * 0.15, -0.3, -0.2, 0.55], k: 0.12 },
      { shape: 'ell', c: [s * 0.51, 4.22, 0.07], r: [0.155, 0.58, 0.10], rotZ: -s * 0.09, joint: s < 0 ? 'earL' : 'earR', region: 'head:inner', hair: [0, -0.4, 0.3, 0.12], k: 0.05 },
    ]),
    // Body: soft pear, chest and neck ruff melting into the head.
    { shape: 'ell', c: [0, 1.02, 0.02], r: [0.80, 0.95, 0.70], joint: 'torso', region: 'belly:fur', hair: [0, -1, -0.1, 0.8], k: 0.24 },
    { shape: 'ell', c: [0, 1.66, -0.02], r: [0.62, 0.60, 0.55], joint: 'torso', region: 'belly:fur', hair: [0, -1, -0.05, 0.75], k: 0.24 },
    { shape: 'ell', c: [0, 2.08, 0.02], r: [0.54, 0.42, 0.48], joint: 'torso', region: 'belly:fur', hair: [0, -0.9, 0, 0.8], k: 0.24 },
    ...both((s) => [
      { shape: 'ell', c: [s * 0.44, 0.52, 0.02], r: [0.40, 0.52, 0.44], joint: 'torso', region: 'belly:fur', hair: [s * 0.2, -0.9, 0, 0.75], k: 0.22 },
      { shape: 'ell', c: [s * 0.50, 0.48, 0.28], r: [0.33, 0.44, 0.38], joint: 'torso', region: 'belly:fur', hair: [s * 0.15, -0.9, 0.15, 0.7], k: 0.2 },
    ]),
    // AO shading prims: neck-crease shadow under the chin and deeper
    // flanks, so head/body and belly/flank separate tonally. Both sit
    // mostly inside the body prims, breaking the surface only where
    // the shading belongs (proud ~0.06 at the flank silhouette).
    ...both((s) => [
      { shape: 'ell', c: [s * 0.46, 2.16, 0.12], r: [0.36, 0.28, 0.44], joint: 'torso', region: 'belly:limb', hair: [s * 0.2, -0.9, 0.05, 0.7], k: 0.18 },
      { shape: 'ell', c: [s * 0.58, 1.02, -0.02], r: [0.30, 0.74, 0.60], joint: 'torso', region: 'belly:limb', hair: [s * 0.25, -0.95, 0, 0.75], k: 0.2 },
    ]),
    // Small arms, paws together on the belly front like the hero.
    ...both((s) => [
      { shape: 'ell', c: [s * 0.54, 1.66, 0.16], r: [0.27, 0.30, 0.27], joint: s < 0 ? 'armL' : 'armR', region: 'belly:limb', hair: [s * 0.2, -0.9, 0.1, 0.7], k: 0.2 },
      { shape: 'cap', a: [s * 0.54, 1.60, 0.28], b: [s * 0.34, 1.08, 0.56], r: 0.22, r2: 0.20, joint: s < 0 ? 'armL' : 'armR', region: 'belly:limb', hair: [s * 0.1, -1, 0.15, 0.7], k: 0.16 },
      { shape: 'ell', c: [s * 0.30, 1.00, 0.60], r: [0.21, 0.26, 0.22], joint: s < 0 ? 'armL' : 'armR', region: 'belly:limb', hair: [s * 0.1, -0.9, 0.25, 0.6], k: 0.14 },
    ]),
    // Long bunny feet with toe bumps, planted at the front.
    ...both((s) => [
      { shape: 'ell', c: [s * 0.42, 0.36, 0.12], r: [0.28, 0.32, 0.32], joint: 'torso', region: 'feet:limb', hair: [0, -0.6, 0.3, 0.5], k: 0.2 },
      { shape: 'ell', c: [s * 0.40, 0.20, 0.38], r: [0.32, 0.21, 0.56], joint: 'torso', region: 'feet:limb', hair: [0, -0.4, 0.5, 0.45], k: 0.16 },
      ...[-0.15, 0, 0.15].map((off) => ({
        shape: 'ell', c: [s * 0.40 + off, 0.17, 0.86], r: [0.13, 0.14, 0.16],
        joint: 'torso', region: 'feet:limb', hair: [0, -0.3, 0.6, 0.4], k: 0.1,
      })),
    ]),
    // Round white tail puff peeking out at the pet-left (+x) hip:
    // centred behind the body it was invisible and unpokeable from
    // the front (QA fail), so it sits beside the hip with a clear
    // crescent past the flank. The pet3d proxy blob mirrors this
    // spot for pick().
    { shape: 'cap', a: [0.28, 0.76, -0.50], b: [0.82, 0.80, -0.56], r: 0.19, r2: 0.23, joint: 'tail', region: 'tail:fur', hair: [0.3, 0.3, -0.6, 0.85], k: 0.14 },
    { shape: 'ell', c: [0.96, 0.82, -0.56], r: [0.27, 0.27, 0.24], joint: 'tail', region: 'tail:belly', hair: [0.4, 0.4, -0.5, 0.9], k: 0.12 },
    // Eye sockets carved so the glossy balls seat into the skull.
    ...both((s) => [
      { shape: 'sub', c: [s * 0.40, 2.95, 0.82], r: [0.33, 0.34, 0.30], k: 0.06 },
    ]),
  ],
};

export const PRIM_SPECS_A = { panda: PANDA, bunny: BUNNY };
