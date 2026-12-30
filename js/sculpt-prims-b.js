// Primitive sculpt specs, batch B: Tangelo (tangelo), Miso (cat) and
// Rusty (fox) — the exact { bounds, palette, face, prims } format of the
// dog spec in js/sculpt.js (PRIM_SPECS.dog), in the same pet3d root space
// (feet at y=0, head joint at y=2.0 scaled 1.03, facing +z, arm pivots
// at x=±0.74/y=1.72, tail pivot at [0, 0.75, -0.65]).
//
// Standalone data (no imports, no sculpt.js cycle); sculpt.js merges
// PRIM_SPECS_B into PRIM_SPECS and app.js lists the ids in SCULPT_PETS.
// This file rides the sw.js lazy 3D chain (runtime-cached, not precached).
//
// Appearance source (2026-12-30): Gemini turnarounds 93224 Miso /
// 93227 Rusty / 93228 Tangelo plus js/sculpt-specs.js. They supersede
// the hero artwork: golden cat irises (not Miso blue), arms hanging at
// the sides, low horizontal tails (Rusty's does NOT rise to his head),
// Tangelo cream tail tip, near-absent blush, Rusty dark forearms.
//
// Per-pet face fields (noseColor/noseScale, lid region, irisGlow, blush
// position, whiskers) are read by buildFace/buildEye in sculpt.js, so
// the cats get small pink noses and whiskers and Miso's blue iris gets
// a blue glow instead of Biscuit's amber.

const both = (fn) => [-1, 1].map(fn).flat();

// Shared pear body / feet, parameterised by coat colours via regions:
// upper legs are belly:fur, socks+feet are feet:limb (cream for Tangelo,
// grey for Miso, dark for Rusty — the palette decides, not the geometry).
function bodyPrims({ width = 0.88, chest = 0.68, hairLen = 0.65 } = {}) {
  return [
    { shape: 'ell', c: [0, 1.00, 0.02], r: [width, 0.95, 0.76], joint: 'torso', region: 'belly:fur', hair: [0, -1, -0.1, hairLen], k: 0.24 },
    { shape: 'ell', c: [0, 1.64, -0.02], r: [chest, 0.62, 0.60], joint: 'torso', region: 'belly:fur', hair: [0, -1, -0.05, hairLen], k: 0.24 },
    { shape: 'ell', c: [0, 2.06, 0.02], r: [0.57, 0.44, 0.52], joint: 'torso', region: 'belly:fur', hair: [0, -0.9, 0, hairLen], k: 0.24 },
    ...both((s) => [
      { shape: 'ell', c: [s * 0.48, 0.54, 0.02], r: [0.44, 0.52, 0.48], joint: 'torso', region: 'belly:fur', hair: [s * 0.2, -0.9, 0, hairLen], k: 0.22 },
      { shape: 'ell', c: [s * 0.55, 0.50, 0.28], r: [0.35, 0.43, 0.40], joint: 'torso', region: 'belly:fur', hair: [s * 0.15, -0.9, 0.15, hairLen - 0.05], k: 0.2 },
      // Sock + foot + toe bumps, planted at the front like the heroes.
      { shape: 'ell', c: [s * 0.44, 0.32, 0.16], r: [0.30, 0.30, 0.34], joint: 'torso', region: 'feet:limb', hair: [0, -0.6, 0.3, 0.35], k: 0.2 },
      { shape: 'ell', c: [s * 0.42, 0.19, 0.34], r: [0.35, 0.21, 0.50], joint: 'torso', region: 'feet:limb', hair: [0, -0.4, 0.5, 0.3], k: 0.16 },
      ...[-0.16, 0, 0.16].map((off) => ({
        shape: 'ell', c: [s * 0.42 + off, 0.16, 0.75], r: [0.135, 0.14, 0.16],
        joint: 'torso', region: 'feet:limb', hair: [0, -0.3, 0.6, 0.25], k: 0.1,
      })),
    ]),
  ];
}

// Triangle ear from stacked, z-flattened ellipsoids tapering to a rounded
// tip (a capsule would be round in cross-section and read as a horn).
// Front faces (z > 0.06) are repainted head:inner by sculpt.js, so the
// ear front must reach z≈0.2 for the inner-ear colour to land. Ear joint
// pivots in pet3d are per-pet: cats head-local (±0.56, 1.38), fox
// (±0.54, 1.38) — root y≈3.42, under these ear bases. Tangelo has the
// same cat-style ear joints + tail in pet3d as Miso.
function earPrims(s, { x = 0.58, baseY = 3.38, height = 0.62, width = 0.30, tipRegion = 'head:fur', tipJoint = null } = {}) {
  const joint = s < 0 ? 'earL' : 'earR';
  return [
    { shape: 'ell', c: [s * x, baseY, -0.03], r: [width, 0.30, 0.18], rotZ: s * 0.18, joint, region: 'head:fur', hair: [s * 0.2, 0.5, 0, 0.55], k: 0.16 },
    { shape: 'ell', c: [s * (x + 0.09), baseY + height * 0.52, -0.03], r: [width * 0.80, 0.30, 0.155], rotZ: s * 0.22, joint, region: 'head:fur', hair: [s * 0.25, 0.6, 0, 0.55], k: 0.14 },
    // Tip: rounded (r2/radii well above the cute-rule sharp floor). For
    // Rusty the dark tip rides the head joint, not the ear, so sculpt.js's
    // inner-ear repaint (ear joints, z > 0.06) cannot wash it cream; the
    // generous overlap hides the small ear-twitch differential.
    { shape: 'ell', c: [s * (x + 0.16), baseY + height * 0.92, -0.03], r: [width * 0.52, 0.24, 0.125], rotZ: s * 0.26, joint: tipJoint ?? joint, region: tipRegion, hair: [s * 0.3, 0.7, 0, 0.5], k: 0.12 },
  ];
}

// Marking prims (PO reject fix): vertex colour alone washed the tabby
// stripes out — attributes() mixes nearest/second prim colours, so a
// lone stripe prim sitting ~0.03 proud only reaches ~60% dark, and the
// old fat forehead capsules merged into one dark cap. Two fixes, both
// prim-data only: (1) stripes are thin (r≈0.06) and spaced so coat
// shows between them; (2) face stripes carry an inner TWIN capsule on
// the same axis (r×0.7, fully buried) so the nearest two prims are
// both 'head:dark' and the stripe core saturates solid, feathering
// only at the rim where the skull becomes second-nearest — the same
// trick Dumpling's eye patches use. Limb/body/tail bands sit prouder
// (rim ~0.09 past the limb) so a single prim still reads ~80% dark.
// Short stripe fur everywhere so the shells don't halo the markings.
const stripe = (a, b, r, { joint = 'head', paired = false } = {}) => [
  { shape: 'cap', a, b, r, r2: r * 0.95, joint, region: 'head:dark', hair: [0, -0.6, 0.25, 0.14], k: 0.025 },
  ...(paired
    ? [{ shape: 'cap', a, b, r: r * 0.7, r2: r * 0.66, joint, region: 'head:dark', hair: [0, -0.6, 0.25, 0.14], k: 0.02 }]
    : []),
];

// Forehead: five separated tabby bars for both cats. Tangelo's old
// tabby M (converging diagonals + centre stem) merged into one blotchy,
// asymmetric dark cap where the capsules crowded together, so she gets
// the same symmetric bar layout as Miso, only thinner, shorter (stops
// higher above the eyes) and in a lighter stripe colour (palette), so
// orange coat shows between every bar.
function foreheadStripes(style) {
  const bar = (x, r = 0.064, bottom = 3.25, paired = true) => stripe(
    [x, 3.64 - Math.abs(x) * 0.30, 0.64 - Math.abs(x) * 0.25],
    [x * 1.08, bottom - Math.abs(x) * 0.20, 1.02 - Math.abs(x) * 0.30],
    r, { paired },
  );
  if (style !== 'tangelo') return [-0.40, -0.20, 0, 0.20, 0.40].flatMap((x) => bar(x));
  // Thinner, wider-spaced, shorter and UNPAIRED: the saturated twin
  // core made neighbouring bars merge into a blotch on orange; a
  // single capsule mixes ~60% dark, feathering like real tabby fur.
  return [-0.46, -0.23, 0, 0.23, 0.46].flatMap((x) => bar(x, 0.042, 3.38, false));
}

// Cheek stripes: two horizontal bars per cheek sweeping out and back
// under the eye, following the cheek puff's curve.
function cheekStripes(style) {
  return both((s) => [
    // Above the blush disc (root y≈2.49) so the bars are not buried under it.
    ...stripe([s * 0.58, 2.93, 0.66], [s * 0.96, 3.00, 0.38], 0.052, { paired: true }),
    ...stripe([s * 0.62, 2.73, 0.72], [s * 1.00, 2.75, 0.42], 0.056, { paired: style !== 'tangelo' }),
  ]);
}

// Ring/band around a limb or tail segment: a flattened ellipsoid whose
// rim breaks the surface proud, painting a stripe all the way round.
const band = (c, r, joint, region = 'head:dark', rotZ = 0) => ({
  shape: 'ell', c, r, ...(rotZ ? { rotZ } : {}), joint, region,
  hair: [0, -0.8, 0.1, 0.22], k: 0.025,
});

// Two bands per arm, centred on the arm capsule's axis for each pose.
function armBands(pawsUp) {
  return both((s) => {
    const joint = s < 0 ? 'armL' : 'armR';
    return pawsUp
      ? [band([s * 0.60, 1.43, 0.37], [0.32, 0.09, 0.32], joint, 'head:dark', -s * 0.38),
        band([s * 0.525, 1.27, 0.49], [0.31, 0.085, 0.31], joint, 'head:dark', -s * 0.38)]
      : [band([s * 0.68, 1.43, 0.28], [0.32, 0.085, 0.32], joint),
        band([s * 0.705, 1.19, 0.325], [0.31, 0.08, 0.31], joint)];
  });
}

// Tangelo only (full ginger tabby): thigh bands above the cream socks
// and flank stripes down the torso sides beside the cream belly.
function legAndBodyStripes() {
  return both((s) => [
    band([s * 0.52, 0.68, 0.30], [0.385, 0.078, 0.425], 'torso'),
    band([s * 0.50, 0.50, 0.32], [0.365, 0.072, 0.405], 'torso'),
    ...stripe([s * 0.52, 1.80, 0.30], [s * 0.68, 1.32, 0.40], 0.066, { joint: 'torso' }),
    ...stripe([s * 0.70, 1.22, 0.38], [s * 0.74, 0.82, 0.34], 0.066, { joint: 'torso' }),
  ]);
}

// Four tail rings along the sweep and up the curling tip.
function tailRings() {
  return [
    band([0.45, 0.40, -0.53], [0.082, 0.21, 0.21], 'tail'),
    band([0.95, 0.30, -0.42], [0.082, 0.20, 0.20], 'tail'),
    band([1.25, 0.33, -0.27], [0.08, 0.19, 0.19], 'tail'),
    band([1.45, 0.44, -0.16], [0.08, 0.185, 0.185], 'tail'),
  ];
}

// ------------------------------------------------------------------ cats
// One shared cat base (sculpt-specs: Tangelo/Miso share it), differing in
// palette, eye size, paw pose and tail. Big round head, cheek puffs,
// small pale muzzle, triangle ears, curved tail sweeping to +x (the
// heroes' viewer-right) with the tip curling up.
function catSpec({ palette, iris, irisGlow, eyeR, pawRegion, tailTipRegion, style, mouthScale, irisCap, noseColor, pupilRatio }) {
  const eye = { x: 0.42, y: 0.92, z: 0.64, r: eyeR };
  return {
    bounds: { min: [-1.25, -0.08, -1.05], max: [1.75, 4.26, 1.25] },
    palette,
    face: {
      eye,
      iris, irisGlow, irisCap, pupilRatio, lid: 'head:fur',
      nose: [0, 0.66, 0.94], noseColor, noseScale: [0.58, 0.52, 0.7],
      blush: [0.82, 0.48, 0.58], blushOpacity: 0.18, blushScale: 0.55, whiskers: 4, // no visible blush in turnarounds
      // Mouth forward + scaled up + jaw opens fully: at z 0.94 the
      // lower mouth was buried in the muzzle lobes/chin and talk read
      // under-open next to Biscuit (mouth z 0.98, jawOpen 0.5).
      mouth: [0, 0.44, 0.98], mouthScale,
      jawAt: [0, 0.28, 0.30],
      jawOpen: 0.5,
      armBind: 0.32, // arms hang at sides in both turnarounds
    },
    prims: [
      // Head: round skull, forehead dome, wide cheek puffs, soft jawline.
      { shape: 'ell', c: [0, 2.84, -0.02], r: [1.06, 0.89, 0.87], joint: 'head', region: 'head:fur', hair: [0, -0.55, -0.45, 0.55], k: 0.22 },
      { shape: 'ell', c: [0, 3.16, -0.10], r: [0.82, 0.62, 0.76], joint: 'head', region: 'head:fur', hair: [0, -0.4, -0.6, 0.5], k: 0.22 },
      { shape: 'ell', c: [0, 3.18, 0.50], r: [0.63, 0.36, 0.44], joint: 'head', region: 'head:fur', hair: [0, -0.5, -0.3, 0.45], k: 0.18 },
      ...both((s) => [
        { shape: 'ell', c: [s * 0.62, 2.54, 0.30], r: [0.47, 0.42, 0.44], joint: 'head', region: 'head:fur', hair: [s * 0.35, -0.8, 0.1, 0.65], k: 0.2 },
        // Pale cheek/chin sides melting into the muzzle (hero bib).
        { shape: 'ell', c: [s * 0.42, 2.34, 0.42], r: [0.38, 0.30, 0.36], joint: 'head', region: 'head:belly', hair: [s * 0.2, -0.8, 0.2, 0.45], k: 0.18 },
      ]),
      { shape: 'ell', c: [0, 2.32, 0.18], r: [0.60, 0.36, 0.55], joint: 'head', region: 'head:fur', hair: [0, -0.9, 0.05, 0.6], k: 0.22 },
      ...foreheadStripes(style),
      ...cheekStripes(style),
      // Muzzle: pale, short-furred, two lobes; chin rides the jaw joint.
      { shape: 'ell', c: [0, 2.50, 0.68], r: [0.38, 0.27, 0.33], joint: 'head', region: 'head:belly', hair: [0, -0.3, 0.4, 0.1], k: 0.14 },
      ...both((s) => [
        { shape: 'ell', c: [s * 0.19, 2.46, 0.82], r: [0.20, 0.18, 0.20], joint: 'head', region: 'head:belly', hair: [s * 0.2, -0.3, 0.4, 0.08], k: 0.12 },
      ]),
      { shape: 'ell', c: [0, 2.27, 0.56], r: [0.33, 0.21, 0.30], joint: 'jaw', region: 'head:belly', hair: [0, -0.7, 0.3, 0.25], k: 0.16 },
      // Triangle ears, pink inner (head:inner via the z-repaint).
      ...both((s) => earPrims(s, { x: 0.59, baseY: 3.42, height: 0.54, width: 0.34 })),
      ...bodyPrims({ width: 0.92, chest: 0.70 }),
      // Tangelo is striped head-to-tail; Miso's markings stop at
      // forehead/cheeks/arms/tail (silver tabby, plainer body).
      ...(style === 'tangelo' ? legAndBodyStripes() : []),
      // Arms hang at the belly sides in both turnarounds: Tangelo's
      // cream sock paws (feet:limb, matching her feet), Miso's grey
      // paws (belly:limb; pink pads in the turnaround are not built).
      ...both((s) => {
        const joint = s < 0 ? 'armL' : 'armR';
        const paw = [s * 0.76, 0.88, 0.40];
        return [
          { shape: 'ell', c: [s * 0.66, 1.66, 0.14], r: [0.29, 0.31, 0.29], joint, region: 'belly:limb', hair: [s * 0.2, -0.9, 0.1, 0.55], k: 0.2 },
          { shape: 'cap', a: [s * 0.66, 1.60, 0.24], b: [paw[0], paw[1] + 0.18, paw[2] - 0.08], r: 0.24, r2: 0.225, joint, region: 'belly:limb', hair: [s * 0.1, -1, 0.15, 0.55], k: 0.18 },
          { shape: 'ell', c: paw, r: [0.24, 0.27, 0.25], joint, region: pawRegion, hair: [s * 0.1, -0.9, 0.25, 0.45], k: 0.16 },
        ];
      }),
      ...armBands(false),
      // Tail: sweeps behind to +x along the floor, tip curling up, with
      // tabby rings (head:dark bands) and a coloured tip.
      // Low horizontal sweep behind, tip near ankle height (turnarounds).
      { shape: 'cap', a: [0, 0.55, -0.55], b: [0.75, 0.30, -0.50], r: 0.175, r2: 0.16, joint: 'tail', region: 'tail:fur', hair: [0.3, 0.2, -0.4, 0.75], k: 0.16 },
      { shape: 'cap', a: [0.75, 0.30, -0.50], b: [1.30, 0.32, -0.25], r: 0.16, r2: 0.15, joint: 'tail', region: 'tail:fur', hair: [0.4, 0.25, -0.2, 0.8], k: 0.14 },
      { shape: 'cap', a: [1.30, 0.32, -0.25], b: [1.52, 0.48, -0.12], r: 0.15, r2: 0.135, joint: 'tail', region: 'tail:fur', hair: [0.35, 0.4, 0, 0.85], k: 0.12 },
      ...tailRings(),
      { shape: 'ell', c: [1.55, 0.52, -0.10], r: [0.16, 0.17, 0.16], joint: 'tail', region: tailTipRegion, hair: [0.3, 0.45, 0, 0.7], k: 0.10 },
      // Eye sockets carved so the glossy balls seat into the skull,
      // sized to the (reduced) eye so no gap ring opens around it.
      ...both((s) => [
        { shape: 'sub', c: [s * 0.45, 2.96, 0.84], r: [eyeR * 1.24, eyeR * 1.28, 0.30], k: 0.06 },
      ]),
    ],
  };
}

const TANGELO = catSpec({
  style: 'tangelo',
  // Full ginger tabby: stripe colour near the design spec's #b84f08
  // (the deepened #9c3f04 read as a dark blotch on the forehead);
  // cream muzzle/bib/socks, pink inner ear + nose, amber iris.
  palette: {
    'head:fur': '#f09a3e', 'head:dark': '#cf6d14', 'head:inner': '#f6a9b4',
    'head:belly': '#fdf0da', 'belly:fur': '#f09a3e', 'belly:belly': '#fdf0da',
    'belly:limb': '#f09a3e', 'feet:limb': '#fdf0da',
    'tail:fur': '#f09a3e', 'tail:belly': '#fdf0da', // cream tail tip (turnaround)
  },
  iris: '#a87414', irisGlow: '#f2c96a', noseColor: '#ec7d8d', pupilRatio: 0.68,
  eyeR: 0.255, // biggest eyes of the cast, but no longer oversized (PO)
  mouthScale: 1.14, // her mouth read small next to the cast (PO)
  irisCap: 0.98, // large dark round eye: pupil+iris fill the disc
  pawRegion: 'feet:limb',
  tailTipRegion: 'tail:belly',
});

const MISO = catSpec({
  style: 'miso',
  // Warm grey tabby + GOLDEN iris (turnaround 93224, superseding the
  // hero's silver/blue). Soft warm-grey stripes, cream muzzle/belly/
  // feet, grey paws, dark ringed tail tip.
  palette: {
    'head:fur': '#b3aca4', 'head:dark': '#857c72', 'head:inner': '#f0a3ad',
    'head:belly': '#f4eee5', 'belly:fur': '#b3aca4', 'belly:belly': '#f4eee5',
    'belly:limb': '#b3aca4', 'feet:limb': '#e9e1d4',
    'tail:fur': '#b3aca4', 'tail:belly': '#857c72', // dark tail tip
  },
  iris: '#9a6b14', irisGlow: '#e8c26a', noseColor: '#e87a8a', pupilRatio: 0.68, irisCap: 0.97,
  eyeR: 0.248,
  mouthScale: 1.14, // talk mouth under-open (PO)
  pawRegion: 'belly:limb',
  tailTipRegion: 'tail:belly',
});

// ------------------------------------------------------------------- fox
// Rusty: taller triangle ears with dark tips and cream inners, wide cream
// cheek ruff, cream chest-to-belly bib, dark forearms/paws/feet, and the
// huge bushy tail sweeping LOW behind his +x side at hip height with a
// big cream tip — the turnaround silhouette, visible from the front.
const RUSTY = {
  // Tall, WIDE cream bib (PO reject: the old rx 0.46 bib read as a
  // narrow stripe); strength 1 so the core is solid cream.
  bellyPatch: { rx: 0.62, cy: 1.30, ry: 1.00, strength: 1.0 },
  bounds: { min: [-1.48, -0.08, -1.10], max: [2.18, 4.42, 1.25] }, // +x: low tail sweep
  palette: {
    'head:fur': '#dd7434', 'head:dark': '#4a2e22', 'head:inner': '#f7e3c8',
    'head:belly': '#fdf3e3', 'belly:fur': '#dd7434', 'belly:belly': '#fdf3e3',
    'belly:limb': '#dd7434', 'feet:limb': '#4a2e22',
    'tail:fur': '#dd7434', 'tail:belly': '#f7e3c8', // cream tail tip = inner-ear cream
  },
  face: {
    // Eyes (PO: glassy/staring, heavy brow): a touch smaller, lower
    // and wider apart, bigger pupil in the pale amber iris, dimmer
    // glow, less wet gloss, smaller glints, thinner lash rim and a
    // lid that retracts further at rest.
    eye: { x: 0.40, y: 0.90, z: 0.64, r: 0.24 },
    iris: '#a66a12', irisGlow: '#d99a2e', lid: 'head:fur',
    pupilRatio: 0.65, glowStrength: 0.35, eyeGloss: 0.3, glintScale: 0.75,
    lidRim: 0.045, lidOpen: -0.06, lidLine: '#7a4a30', irisCap: 0.94,
    nose: [0, 0.68, 0.95], noseColor: '#33221c', noseScale: [0.78, 0.72, 0.85],
    // Blush (PO: clownish): soft and small on the cream ruff, riding
    // further out/down the cheek.
    blush: [0.86, 0.44, 0.58], blushOpacity: 0.18, blushScale: 0.6, whiskers: 0, // no blush/whiskers in turnaround
    mouth: [0, 0.42, 0.97], mouthScale: 1.16,
    jawAt: [0, 0.30, 0.30],
    jawOpen: 0.5,
    armBind: 0.30, // arms hang at sides (turnaround)
  },
  prims: [
    // Head: slightly narrower than the cats', forehead dome, jawline.
    { shape: 'ell', c: [0, 2.86, -0.02], r: [1.03, 0.88, 0.87], joint: 'head', region: 'head:fur', hair: [0, -0.55, -0.45, 0.6], k: 0.22 },
    { shape: 'ell', c: [0, 3.18, -0.10], r: [0.80, 0.62, 0.76], joint: 'head', region: 'head:fur', hair: [0, -0.4, -0.6, 0.55], k: 0.22 },
    // Forehead dome pulled up/back and flattened: at z 0.50 it hung
    // over the eyes as a heavy brow ridge (PO).
    { shape: 'ell', c: [0, 3.26, 0.42], r: [0.60, 0.32, 0.38], joint: 'head', region: 'head:fur', hair: [0, -0.5, -0.3, 0.5], k: 0.18 },
    // Cream cheek ruff (PO reject: widen the head): the ruff is now
    // clearly the widest part of the head — broad cream cheeks, a long
    // upper ruff point reaching x≈±1.27 and a shorter lower tier, so
    // the silhouette steps out twice instead of one soft cheek.
    ...both((s) => [
      { shape: 'ell', c: [s * 0.62, 2.56, 0.28], r: [0.48, 0.42, 0.43], joint: 'head', region: 'head:fur', hair: [s * 0.35, -0.8, 0.1, 0.7], k: 0.2 },
      { shape: 'ell', c: [s * 0.66, 2.42, 0.40], r: [0.52, 0.38, 0.41], joint: 'head', region: 'head:belly', hair: [s * 0.3, -0.85, 0.15, 0.75], k: 0.16 },
      { shape: 'cap', a: [s * 0.72, 2.62, 0.18], b: [s * 1.16, 2.36, 0.10], r: 0.26, r2: 0.11, joint: 'head', region: 'head:belly', hair: [s * 0.6, -0.6, 0, 0.85], k: 0.12 },
      { shape: 'cap', a: [s * 0.66, 2.34, 0.22], b: [s * 1.04, 2.16, 0.14], r: 0.22, r2: 0.095, joint: 'head', region: 'head:belly', hair: [s * 0.55, -0.7, 0, 0.8], k: 0.12 },
    ]),
    { shape: 'ell', c: [0, 2.34, 0.18], r: [0.60, 0.36, 0.55], joint: 'head', region: 'head:fur', hair: [0, -0.9, 0.05, 0.65], k: 0.22 },
    // Muzzle: cream, a touch longer than the cats' (protrusion still
    // plush-flat), two lobes; chin rides the jaw joint.
    { shape: 'ell', c: [0, 2.54, 0.70], r: [0.38, 0.27, 0.34], joint: 'head', region: 'head:belly', hair: [0, -0.3, 0.4, 0.1], k: 0.14 },
    ...both((s) => [
      { shape: 'ell', c: [s * 0.19, 2.50, 0.84], r: [0.20, 0.18, 0.20], joint: 'head', region: 'head:belly', hair: [s * 0.2, -0.3, 0.4, 0.08], k: 0.12 },
    ]),
    { shape: 'ell', c: [0, 2.30, 0.58], r: [0.33, 0.21, 0.30], joint: 'jaw', region: 'head:belly', hair: [0, -0.7, 0.3, 0.25], k: 0.16 },
    // Tapered muzzle tip (turnaround fox muzzle narrows to the nose).
    { shape: 'ell', c: [0, 2.52, 0.88], r: [0.26, 0.20, 0.22], joint: 'head', region: 'head:belly', hair: [0, -0.3, 0.4, 0.06], k: 0.10 },
    // Small between-ears tuft.
    { shape: 'cap', a: [0, 3.66, 0.05], b: [0.08, 3.86, 0.12], r: 0.07, r2: 0.03, joint: 'head', region: 'head:fur', hair: [0.2, 0.6, 0.1, 0.7], k: 0.1 },
    // Tall triangle ears, dark tips, cream inners (head:inner repaint).
    ...both((s) => earPrims(s, {
      x: 0.56, baseY: 3.42, height: 0.80, width: 0.32,
      tipRegion: 'head:dark', tipJoint: 'head',
    })),
    ...bodyPrims({ width: 0.88, chest: 0.68, hairLen: 0.75 }),
    // Arms hang at the sides (turnaround): orange upper arm, dark
    // forearm + paw from the elbow down (feet:limb = socks).
    ...both((s) => {
      const joint = s < 0 ? 'armL' : 'armR';
      return [
        { shape: 'ell', c: [s * 0.62, 1.66, 0.14], r: [0.28, 0.31, 0.29], joint, region: 'belly:limb', hair: [s * 0.2, -0.9, 0.1, 0.65], k: 0.2 },
        { shape: 'cap', a: [s * 0.63, 1.58, 0.22], b: [s * 0.72, 1.28, 0.30], r: 0.235, r2: 0.225, joint, region: 'belly:limb', hair: [s * 0.15, -1, 0.1, 0.65], k: 0.18 },
        { shape: 'cap', a: [s * 0.72, 1.28, 0.30], b: [s * 0.80, 1.02, 0.36], r: 0.225, r2: 0.215, joint, region: 'feet:limb', hair: [s * 0.15, -1, 0.15, 0.55], k: 0.14 },
        { shape: 'ell', c: [s * 0.82, 0.94, 0.38], r: [0.23, 0.26, 0.24], joint, region: 'feet:limb', hair: [s * 0.15, -0.9, 0.2, 0.5], k: 0.16 },
      ];
    }),
    // Bushy tail sweeping LOW behind to +x at hip height (turnaround;
    // the old column rising to head height was the hero pose), pushed
    // out/forwards so it clears the torso from the front, with a big
    // cream tip (twin prim inside, so the cream saturates instead of
    // washing orange). Longest fur on the pet.
    { shape: 'cap', a: [0.05, 0.60, -0.55], b: [0.95, 0.42, -0.45], r: 0.28, r2: 0.36, joint: 'tail', region: 'tail:fur', hair: [0.4, 0.15, -0.4, 1.0], k: 0.2 },
    { shape: 'cap', a: [0.95, 0.42, -0.45], b: [1.55, 0.48, -0.25], r: 0.36, r2: 0.34, joint: 'tail', region: 'tail:fur', hair: [0.5, 0.2, -0.3, 1.05], k: 0.2 },
    { shape: 'ell', c: [1.78, 0.52, -0.18], r: [0.34, 0.30, 0.30], joint: 'tail', region: 'tail:belly', hair: [0.5, 0.3, -0.1, 1.0], k: 0.16 },
    { shape: 'ell', c: [1.78, 0.52, -0.18], r: [0.30, 0.26, 0.26], joint: 'tail', region: 'tail:belly', hair: [0.5, 0.3, -0.1, 1.0], k: 0.14 },
    // Eye sockets, following the lowered/smaller eyes.
    ...both((s) => [
      { shape: 'sub', c: [s * 0.43, 2.94, 0.84], r: [0.29, 0.30, 0.30], k: 0.06 },
    ]),
  ],
};

export const PRIM_SPECS_B = { tangelo: TANGELO, cat: MISO, fox: RUSTY };
