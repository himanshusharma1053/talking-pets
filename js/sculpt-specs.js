// Canonical sculpt design specs + the one canonical sculpt budget.
//
// This file is the single source for (a) the five non-Biscuit pets'
// design specs (SCULPT_SPECS below: proportions, palette, markings —
// what each pet should look like) and (b) SCULPT_BUDGET, which js/sculpt.js
// imports and enforces for Biscuit and every future sculpt. There is no
// second budget or second SCULPT_SPECS: js/sculpt.js holds PRIM_SPECS,
// the buildable signed-distance primitive specs, keyed by the same ids.
//
// A design spec here is NOT buildable on its own, and adding an id to
// app.js SCULPT_PETS is NOT enough either: a pet opens as a sculpt only
// once it has a prim spec in js/sculpt.js PRIM_SPECS (plus its id in
// SCULPT_PETS). All six pets now have prim specs and ship as sculpts;
// no hero picture ships (build-web excludes the gated artwork).
//
// Pure data + pure helpers. No imports (in particular, nothing from
// sculpt.js / pet3d.js / app.js) so any builder, test or tool can consume
// this file standalone.
//
// Coordinate / unit contract (builder must honour, PO gates assume it):
//   - 1.0 = standing height, feet (y=0) to crown, EXCLUDING ears and tail.
//   - x: pet's left is +x when facing camera (+z toward camera).
//   - All sizes/positions below are fractions of that height unless the
//     field name ends in Deg. `cy` = centre height, `w/h/d` = full extents.
//   - Colours are sRGB hex. Palette keys mirror js/pets.js `colors` plus
//     `accent` (blush/marking colour) so existing paint/outfit code maps 1:1.
//
// Source of truth for appearance (2026-12-30): the Gemini turnarounds
// 93223 Biscuit / 93224 Miso / 93225 Clover / 93226 Dumpling / 93227
// Rusty / 93228 Tangelo (front/side/back). They supersede the hero
// idle artwork where they differ — notably golden/hazel cat eyes (not
// Miso blue), Clover brown eyes (not blue), Dumpling's black tail,
// Rusty's low horizontal tail, arms hanging at the sides (not paws
// together on the belly) and near-absent blush on Miso/Rusty/Tangelo.
// js/pets.js palettes are synced to these turnarounds (pinned in tests).
// Biscuit is quadruped in his turnaround and his buildable prim spec in
// js/sculpt.js has been rebuilt quadruped to match — see
// BISCUIT_TURNAROUND below for the target it was rebuilt to.

// ---------------------------------------------------------------- budgets

export const SCULPT_BUDGET = Object.freeze({
  // Per pet, on screen alone, counted the way the GPU draws it: every fur
  // shell redraws the whole skin, so drawn triangles = skin triangles x
  // (shells + 1). The old "<=45k triangles, <=3 shells" claim counted the
  // skin once and was never true of the shipped Biscuit (38k skin x 9
  // layers = ~342k drawn at the old default). These numbers are the
  // realistic envelope shellPlan() in js/sculpt.js is tested against:
  // low 27k x 3 = ~81k, default 38k x 5 = ~190k, high 38k x 7 = ~266k.
  maxSkinTriangles: 45000, // one skin layer, before shells
  maxDrawnTriangles: 270000, // skin x (shells + 1), all layers drawn
  maxDrawCalls: 60,
  maxMaterials: 32, // skin+shells, layered eyes, face parts (Biscuit: ~25)
  maxTextures: 1, // one shared canvas iris texture; no image/model files
  lowFurShells: 2, // weak device tier
  defaultFurShells: 4, // unknown/default tier — start conservative
  maxFurShells: 6, // high tier only; thin() walks down from here
  targetFpsMidAndroid: 30,
});

// Shared articulation limits (degrees). A spec may tighten, never loosen,
// these via `joints` overrides — the test suite enforces that.
export const JOINT_LIMITS = Object.freeze({
  head:   { pitch: [-18, 22], yaw: [-32, 32], roll: [-16, 16] },
  ear:    { pitch: [-20, 25], roll: [-28, 28] },      // per ear, mirrored
  arm:    { pitch: [-150, 40], roll: [-70, 25] },     // shoulder; wave/feed
  leg:    { pitch: [-45, 30], roll: [-25, 25] },      // hip; hop/kick
  tail:   { pitch: [-25, 35], yaw: [-40, 40] },       // base; tip lags base
  jaw:    { pitch: [0, 32] },                          // 0 closed .. sing open
  eyelid: { close: [0, 1] },                           // 0 open .. 1 blink/sleep
  pupil:  { x: [-1, 1], y: [-1, 1] },                  // look-at, normalised
});

// "Cute, not scary" numeric guardrails (PO rubric in docs/SCULPT_PETS.md).
// Earlier code-built characters were judged horrible/scary by the owner;
// these bounds are the regression fence against that failure mode.
export const CUTE_RULES = Object.freeze({
  minHeadHeightFrac: 0.34,   // big head, baby proportions
  maxHeadHeightFrac: 0.50,
  minEyeToHeadWidth: 0.16,   // each eye diameter / head width
  maxEyeToHeadWidth: 0.30,   // bigger reads uncanny, not cuter
  maxMuzzleProtrusion: 0.10, // flat plush muzzle, never a snout cone
  minEarTipRadius: 0.012,    // rounded tips only; no sharp points anywhere
  minLimbRadius: 0.035,      // stubby plush limbs, never sticks
  maxTeeth: 0,               // no teeth/fangs/claws visible, ever
  requireHighlightsPerEye: 2, // big catchlight + small one; dead eyes = scary
  requireBlush: true,        // soft cheek blush on every pet (hero look)
});

// Paint regions use the existing `zone:kind` convention (pet3d.js /
// hero-pet.js paint()). Eyes, nose and inner ear are never paintable.
export const PAINT_REGIONS = Object.freeze([
  'head:fur', 'ears:fur', 'belly:fur', 'arms:fur', 'legs:fur', 'tail:fur',
]);

const deepFreeze = (v) => {
  if (v && typeof v === 'object') { Object.values(v).forEach(deepFreeze); Object.freeze(v); }
  return v;
};

// ------------------------------------------------------------------- specs
// Field guide (every pet carries every field; tests enforce completeness):
//   turnaround    Gemini reference + aspect (w/h)
//   palette       pets.js colour keys + accent; `paletteSource` says why
//   proportions   head/body/limb extents in height fractions
//   ears          shape: 'triangle' | 'long-oval' | 'round'
//   face          eyes (size/colour/placement), nose, mouth, blush, whiskers
//   markings      painted-on patterns: type + zone + palette key + coverage
//   fur           length class, roughness/sheen for the material, clump notes
//   tail          shape: 'curved' | 'bushy' | 'side-puff' (puff peeking at the +x hip, visible/pokeable from front)
//   joints        per-pet tightening of JOINT_LIMITS + signature motion
//   paintRegions  subset of PAINT_REGIONS actually present on this pet
//   outfitAnchors head/eyes/neck slots (existing outfit system), normalised
//   perf          this pet's share of SCULPT_BUDGET (must fit inside it)

export const SCULPT_SPECS = deepFreeze({
  cat: {
    id: 'cat', name: 'Miso', kind: 'Cat',
    aspect: 571 / 900, turnaround: { file: '93224', stance: 'upright' },
    // Turnaround: warm grey tabby, cream muzzle/belly, GOLDEN-hazel
    // iris ring around a big black pupil (not the hero's blue).
    paletteSource: 'turnaround 93224 (warm grey, golden iris); pets.js still grey/blue',
    palette: { fur: '#b3aca4', dark: '#857c72', belly: '#f4eee5', limb: '#b3aca4',
               inner: '#f0a3ad', nose: '#e87a8a', iris: '#9a6b14', accent: '#e8b4ac' },
    proportions: {
      head: { w: 0.52, h: 0.42, d: 0.44, cy: 0.79 },
      body: { w: 0.44, h: 0.52, d: 0.40, cy: 0.33 },
      bellyPatch: { w: 0.34, h: 0.42, cy: 0.30 },
      arm: { length: 0.26, radius: 0.055, shoulderX: 0.20, shoulderY: 0.50, restRollDeg: 32 }, // arms hang out at sides
      leg: { length: 0.16, radius: 0.065, hipX: 0.13, hipY: 0.16, footW: 0.15, footD: 0.19 },
      cheek: { w: 0.16, cy: 0.70 },
    },
    ears: { shape: 'triangle', height: 0.16, width: 0.15, x: 0.19, baseY: 0.95,
            tiltDeg: 14, tipRadius: 0.025, innerScale: 0.62, innerColor: 'inner' },
    face: {
      eye: { diameter: 0.12, spacingX: 0.115, cy: 0.80, irisRatio: 0.95, pupilRatio: 0.68,
             highlights: 2, lidColor: 'fur', upperLash: 0.35 },
      nose: { shape: 'rounded-triangle', w: 0.045, h: 0.032, cy: 0.735 },
      mouth: { shape: 'omega', w: 0.07, cy: 0.705, openShape: 'small-oval', tongue: false },
      muzzle: { w: 0.20, h: 0.11, cy: 0.71, protrusion: 0.05, color: 'belly' },
      blush: { w: 0.09, x: 0.19, cy: 0.72, opacity: 0.12 }, // turnaround: no visible blush; kept faint per CUTE_RULES
      whiskers: { countPerSide: 4, length: 0.18, color: '#ffffff', opacity: 0.7 },
      brow: 'none',
    },
    markings: [
      { type: 'tabby-stripes', zone: 'forehead', color: 'dark', count: 5, coverage: 0.5, softness: 0.7 },
      { type: 'tabby-stripes', zone: 'arms', color: 'dark', count: 2, coverage: 0.4, softness: 0.7 },
      { type: 'tabby-stripes', zone: 'legs', color: 'dark', count: 2, coverage: 0.35, softness: 0.7 },
      { type: 'rings', zone: 'tail', color: 'dark', count: 4, coverage: 0.45, softness: 0.6 },
      { type: 'patch', zone: 'muzzle-chin-belly', color: 'belly', coverage: 1, softness: 0.5 },
    ],
    fur: { length: 'medium-plush', roughness: 0.92, sheen: 0.35, clumps: 'cheek-ruff + chest bib, soft silhouette noise, no strand geometry' },
    tail: { shape: 'curved', length: 0.42, radius: 0.05, baseY: 0.16, restPose: 'low sweep behind to pet-left (+x), ringed, dark tip near ankle height (not curled up)', tipColor: 'dark' },
    joints: { signature: 'ear twitch + slow tail sway; head tilt is the idle tell',
              overrides: { ear: { roll: [-22, 22] } } },
    paintRegions: PAINT_REGIONS,
    outfitAnchors: { head: { x: 0, y: 0.98, scale: 0.30 }, eyes: { x: 0, y: 0.80, scale: 0.34 }, neck: { x: 0, y: 0.56, scale: 0.30 } },
    perf: { triangles: 38000, drawCalls: 48, materials: 11 },
  },

  bunny: {
    id: 'bunny', name: 'Clover', kind: 'Bunny',
    aspect: 382 / 900, turnaround: { file: '93225', stance: 'upright' },
    paletteSource: 'turnaround 93225 (white fur, pink inner, BROWN iris); pets.js still blue iris',
    palette: { fur: '#fbf7f1', dark: '#eadfce', belly: '#ffffff', limb: '#fbf7f1',
               inner: '#f4b6c0', nose: '#f28ba0', iris: '#6e4525', accent: '#f6b8c1' },
    proportions: {
      head: { w: 0.48, h: 0.38, d: 0.42, cy: 0.73 }, // crown excl. ears; ears carry the silhouette
      body: { w: 0.42, h: 0.52, d: 0.38, cy: 0.32 },
      bellyPatch: { w: 0.28, h: 0.38, cy: 0.30 },
      arm: { length: 0.24, radius: 0.05, shoulderX: 0.18, shoulderY: 0.48, restRollDeg: 24 }, // arms hang at sides
      leg: { length: 0.17, radius: 0.06, hipX: 0.12, hipY: 0.16, footW: 0.14, footD: 0.24 }, // long bunny feet
      cheek: { w: 0.15, cy: 0.64 },
    },
    ears: { shape: 'long-oval', height: 0.40, width: 0.12, x: 0.13, baseY: 0.86,
            tiltDeg: 9, tipRadius: 0.055, innerScale: 0.72, innerColor: 'inner' },
    face: {
      eye: { diameter: 0.11, spacingX: 0.105, cy: 0.73, irisRatio: 0.92, pupilRatio: 0.62,
             highlights: 2, lidColor: 'fur', upperLash: 0.3 },
      nose: { shape: 'tiny-rounded-triangle', w: 0.035, h: 0.026, cy: 0.665 },
      mouth: { shape: 'omega', w: 0.06, cy: 0.635, openShape: 'small-oval', tongue: false, teeth: 'turnaround shows two buck teeth; not built (CUTE_RULES.maxTeeth=0)' },
      muzzle: { w: 0.16, h: 0.09, cy: 0.64, protrusion: 0.04, color: 'belly' },
      blush: { w: 0.11, x: 0.17, cy: 0.655, opacity: 0.4 }, // distinct pink cheeks in turnaround
      whiskers: { countPerSide: 0, length: 0, color: '#ffffff', opacity: 0 },
      brow: 'none',
    },
    markings: [
      { type: 'patch', zone: 'inner-ear', color: 'inner', coverage: 1, softness: 0.4 },
      { type: 'patch', zone: 'belly', color: 'belly', coverage: 1, softness: 0.6 },
      { type: 'toe-lines', zone: 'feet', color: 'dark', count: 2, coverage: 0.3, softness: 0.8 },
    ],
    fur: { length: 'long-plush', roughness: 0.95, sheen: 0.45, clumps: 'very soft silhouette; cheek fluff wider than skull, no hard edges anywhere' },
    tail: { shape: 'side-puff', length: 0.14, radius: 0.075, baseY: 0.18, restPose: 'round white puff centred behind in turnaround; side-puff offset retained so it stays visible/pokeable from front', tipColor: 'belly' },
    joints: { signature: 'independent ear flop/lag on hops; nose twitch; both ears droop when sleepy',
              overrides: { ear: { pitch: [-30, 35], roll: [-35, 35] }, leg: { pitch: [-55, 35] } } },
    paintRegions: PAINT_REGIONS,
    outfitAnchors: { head: { x: 0, y: 0.88, scale: 0.26 }, eyes: { x: 0, y: 0.73, scale: 0.30 }, neck: { x: 0, y: 0.52, scale: 0.26 } },
    perf: { triangles: 34000, drawCalls: 42, materials: 9 },
  },

  panda: {
    id: 'panda', name: 'Dumpling', kind: 'Panda',
    aspect: 563 / 900, turnaround: { file: '93226', stance: 'upright' },
    paletteSource: 'turnaround 93226 (warm white, soft black limbs/ears/patches/tail, amber-brown iris)',
    palette: { fur: '#f7f3ec', dark: '#1c1a1a', belly: '#f7f3ec', limb: '#1c1a1a',
               inner: '#1c1a1a', nose: '#201d1d', iris: '#7c4a1e', accent: '#f2b8bc' },
    proportions: {
      head: { w: 0.60, h: 0.44, d: 0.48, cy: 0.78 }, // widest head of the cast
      body: { w: 0.54, h: 0.50, d: 0.46, cy: 0.32 },
      bellyPatch: { w: 0.40, h: 0.36, cy: 0.27 },
      arm: { length: 0.28, radius: 0.08, shoulderX: 0.24, shoulderY: 0.50, restRollDeg: 28 }, // black arms hang at sides
      leg: { length: 0.15, radius: 0.075, hipX: 0.15, hipY: 0.15, footW: 0.17, footD: 0.20 },
      cheek: { w: 0.18, cy: 0.68 },
    },
    ears: { shape: 'round', height: 0.13, width: 0.13, x: 0.24, baseY: 0.94,
            tiltDeg: 24, tipRadius: 0.065, innerScale: 0, innerColor: 'dark' },
    face: {
      eye: { diameter: 0.105, spacingX: 0.125, cy: 0.79, irisRatio: 0.9, pupilRatio: 0.62,
             highlights: 2, lidColor: 'dark', upperLash: 0.2 },
      nose: { shape: 'wide-oval', w: 0.06, h: 0.04, cy: 0.715 },
      mouth: { shape: 'omega', w: 0.07, cy: 0.68, openShape: 'small-oval', tongue: false },
      muzzle: { w: 0.18, h: 0.10, cy: 0.69, protrusion: 0.04, color: 'fur' },
      blush: { w: 0.10, x: 0.21, cy: 0.70, opacity: 0.3 }, // faint pink cheeks in turnaround
      whiskers: { countPerSide: 0, length: 0, color: '#ffffff', opacity: 0 },
      brow: 'none',
    },
    markings: [
      { type: 'eye-patches', zone: 'eyes', color: 'dark', coverage: 1, softness: 0.35,
        note: 'tilted ovals, inner edge lower; eye sits in upper-inner third — get this wrong and it reads scary' },
      { type: 'patch', zone: 'ears-arms-legs-shoulder-band', color: 'dark', coverage: 1, softness: 0.3 },
      { type: 'patch', zone: 'belly', color: 'belly', coverage: 1, softness: 0.4 },
      { type: 'patch', zone: 'tail', color: 'dark', coverage: 1, softness: 0.3 }, // turnaround tail is BLACK, not white
    ],
    fur: { length: 'medium-plush', roughness: 0.93, sheen: 0.3, clumps: 'dense round silhouette; black/white boundary must stay crisp, not muddy grey' },
    tail: { shape: 'side-puff', length: 0.12, radius: 0.07, baseY: 0.18, restPose: 'round BLACK puff centred behind in turnaround; side-puff offset retained so it stays visible/pokeable from front', tipColor: 'dark' },
    joints: { signature: 'slow sway + belly pat; ears barely move (round, stiff); sleepy head nod',
              overrides: { ear: { pitch: [-10, 12], roll: [-12, 12] }, head: { roll: [-12, 12] } } },
    paintRegions: PAINT_REGIONS,
    outfitAnchors: { head: { x: 0, y: 0.99, scale: 0.32 }, eyes: { x: 0, y: 0.79, scale: 0.38 }, neck: { x: 0, y: 0.55, scale: 0.34 } },
    perf: { triangles: 32000, drawCalls: 40, materials: 8 },
  },

  fox: {
    id: 'fox', name: 'Rusty', kind: 'Fox',
    aspect: 598 / 900, turnaround: { file: '93227', stance: 'upright' },
    paletteSource: 'turnaround 93227 (rust-orange, cream bib/ruff/tail-tip, dark-brown socks/ear-tips, amber iris)',
    palette: { fur: '#dd7434', dark: '#4a2e22', belly: '#fdf3e3', limb: '#4a2e22',
               inner: '#f7e3c8', nose: '#33221c', iris: '#a66a12', accent: '#e8a58c' },
    proportions: {
      head: { w: 0.52, h: 0.40, d: 0.42, cy: 0.79 },
      body: { w: 0.40, h: 0.52, d: 0.36, cy: 0.33 }, // slimmer torso than the cats
      bellyPatch: { w: 0.28, h: 0.44, cy: 0.32 }, // tall cream chest-to-belly bib
      arm: { length: 0.26, radius: 0.052, shoulderX: 0.18, shoulderY: 0.50, restRollDeg: 26 }, // arms hang at sides, dark forearms
      leg: { length: 0.17, radius: 0.058, hipX: 0.12, hipY: 0.17, footW: 0.14, footD: 0.19 },
      cheek: { w: 0.20, cy: 0.70 }, // widest cheek ruff of the cast
    },
    ears: { shape: 'triangle', height: 0.20, width: 0.16, x: 0.18, baseY: 0.94,
            tiltDeg: 12, tipRadius: 0.02, innerScale: 0.6, innerColor: 'inner' },
    face: {
      eye: { diameter: 0.115, spacingX: 0.11, cy: 0.80, irisRatio: 0.92, pupilRatio: 0.65,
             highlights: 2, lidColor: 'fur', upperLash: 0.4 },
      nose: { shape: 'rounded-triangle', w: 0.05, h: 0.038, cy: 0.73 },
      mouth: { shape: 'omega', w: 0.07, cy: 0.70, openShape: 'small-oval', tongue: false },
      muzzle: { w: 0.17, h: 0.11, cy: 0.705, protrusion: 0.08, color: 'belly' }, // tapered fox muzzle, still plush-short
      blush: { w: 0.10, x: 0.18, cy: 0.72, opacity: 0.12 }, // no visible blush in turnaround
      whiskers: { countPerSide: 0, length: 0, color: '#ffffff', opacity: 0 },
      brow: 'soft-dark', // turnaround shows soft dark brows
    },
    markings: [
      { type: 'patch', zone: 'cheeks-muzzle-chest-belly', color: 'belly', coverage: 1, softness: 0.45 },
      { type: 'socks', zone: 'lower-arms-paws-and-legs', color: 'dark', coverage: 1, softness: 0.3 }, // dark from forearm/shin down
      { type: 'ear-tips', zone: 'ears', color: 'dark', coverage: 0.35, softness: 0.4 },
      { type: 'tail-tip', zone: 'tail', color: 'belly', coverage: 0.32, softness: 0.35 },
    ],
    fur: { length: 'long-plush', roughness: 0.9, sheen: 0.4, clumps: 'cheek ruff points softened to scallops; tail is the fluffiest object in the scene' },
    tail: { shape: 'bushy', length: 0.64, radius: 0.13, baseY: 0.20,
            restPose: 'LOW horizontal sweep behind to pet-left (+x) at hip height, big cream tip — turnaround silhouette (not rising to head height)', tipColor: 'belly' },
    joints: { signature: 'big tail sway with tip lag; ear swivels toward sounds; cheek bounce on hops',
              overrides: { tail: { yaw: [-30, 30] } } },
    paintRegions: PAINT_REGIONS,
    outfitAnchors: { head: { x: 0, y: 0.98, scale: 0.30 }, eyes: { x: 0, y: 0.80, scale: 0.33 }, neck: { x: 0, y: 0.57, scale: 0.28 } },
    perf: { triangles: 42000, drawCalls: 52, materials: 12 }, // tail + ruff cost the most
  },

  tangelo: {
    id: 'tangelo', name: 'Tangelo', kind: 'Kitten',
    aspect: 654 / 900, turnaround: { file: '93228', stance: 'upright' },
    paletteSource: 'turnaround 93228 (golden-orange tabby, cream belly/paws/tail-tip, golden iris)',
    palette: { fur: '#f09a3e', dark: '#cf6d14', belly: '#fdf0da', limb: '#f09a3e',
               inner: '#f6a9b4', nose: '#ec7d8d', iris: '#a87414', accent: '#f0b49a' },
    proportions: {
      head: { w: 0.54, h: 0.43, d: 0.45, cy: 0.785 },
      body: { w: 0.48, h: 0.52, d: 0.41, cy: 0.33 },
      bellyPatch: { w: 0.34, h: 0.42, cy: 0.30 },
      arm: { length: 0.26, radius: 0.057, shoulderX: 0.21, shoulderY: 0.50, restRollDeg: 28 }, // arms hang at sides
      leg: { length: 0.16, radius: 0.067, hipX: 0.14, hipY: 0.16, footW: 0.16, footD: 0.20 },
      cheek: { w: 0.17, cy: 0.70 },
    },
    ears: { shape: 'triangle', height: 0.15, width: 0.15, x: 0.20, baseY: 0.95,
            tiltDeg: 16, tipRadius: 0.025, innerScale: 0.64, innerColor: 'inner' },
    face: {
      eye: { diameter: 0.125, spacingX: 0.12, cy: 0.80, irisRatio: 0.95, pupilRatio: 0.68,
             highlights: 2, lidColor: 'fur', upperLash: 0.35 },
      nose: { shape: 'rounded-triangle', w: 0.045, h: 0.032, cy: 0.73 },
      mouth: { shape: 'omega', w: 0.07, cy: 0.70, openShape: 'small-oval', tongue: false },
      muzzle: { w: 0.20, h: 0.11, cy: 0.705, protrusion: 0.05, color: 'belly' },
      blush: { w: 0.09, x: 0.20, cy: 0.715, opacity: 0.12 }, // no visible blush in turnaround
      whiskers: { countPerSide: 4, length: 0.17, color: '#ffffff', opacity: 0.75 },
      brow: 'none',
    },
    markings: [
      { type: 'tabby-stripes', zone: 'forehead', color: 'dark', count: 5, coverage: 0.55, softness: 0.65 },
      { type: 'tabby-stripes', zone: 'arms-and-legs', color: 'dark', count: 3, coverage: 0.45, softness: 0.65 },
      { type: 'rings', zone: 'tail', color: 'dark', count: 4, coverage: 0.5, softness: 0.55 },
      { type: 'socks', zone: 'paws-and-feet', color: 'belly', coverage: 1, softness: 0.4 },
      { type: 'patch', zone: 'muzzle-chin-belly', color: 'belly', coverage: 1, softness: 0.5 },
      { type: 'tail-tip', zone: 'tail', color: 'belly', coverage: 0.25, softness: 0.4 }, // cream/white tail tip in turnaround
    ],
    fur: { length: 'medium-plush', roughness: 0.91, sheen: 0.35, clumps: 'cheek ruff + chest bib like Miso (shared cat base), warmer light response' },
    tail: { shape: 'curved', length: 0.40, radius: 0.052, baseY: 0.16, restPose: 'low sweep behind to pet-left (+x), ringed, cream tip near ankle height', tipColor: 'belly' },
    joints: { signature: 'ear twitch + tail-tip flicks; biggest eyes of the cast — blink must fully cover',
              overrides: { ear: { roll: [-24, 24] } } },
    paintRegions: PAINT_REGIONS,
    outfitAnchors: { head: { x: 0, y: 0.98, scale: 0.31 }, eyes: { x: 0, y: 0.80, scale: 0.36 }, neck: { x: 0, y: 0.56, scale: 0.31 } },
    perf: { triangles: 38000, drawCalls: 48, materials: 11 },
  },
});

// Biscuit turnaround target (93223): QUADRUPED cream puppy — horizontal
// body on four short legs, floppy gold ears, short cream muzzle, tail
// curving UP behind. This is deliberately NOT in SCULPT_SPECS (that map
// is the five upright planned pets; rollout/metadata assume it) and it
// does not rebuild him: his prim spec + joints live in js/sculpt.js /
// pet3d.js, outside this file. That prim has been rebuilt quadruped
// (2026-12-30) to match this turnaround. Proportions use the same
// height unit (feet to crown).
export const BISCUIT_TURNAROUND = deepFreeze({
  id: 'dog', name: 'Biscuit', kind: 'Puppy',
  turnaround: { file: '93223', stance: 'quadruped' },
  paletteSource: 'turnaround 93223 (cream coat, deeper gold floppy ears, brown iris)',
  palette: { fur: '#f2ddba', dark: '#e3b978', belly: '#f8ecd4', limb: '#f2ddba',
             inner: '#e8c48c', nose: '#4a3226', iris: '#5a3418', accent: '#eec39a' },
  proportions: {
    head: { w: 0.52, h: 0.48, d: 0.46, cy: 0.76 },
    body: { w: 0.42, h: 0.40, d: 0.92, cy: 0.48 }, // d = horizontal body length
    bellyPatch: { w: 0.30, h: 0.34, cy: 0.42 },
    arm: { length: 0.38, radius: 0.06, shoulderX: 0.15, shoulderY: 0.42, restRollDeg: 0 }, // front legs, vertical
    leg: { length: 0.38, radius: 0.065, hipX: 0.16, hipY: 0.42, footW: 0.15, footD: 0.18 }, // hind legs
    cheek: { w: 0.17, cy: 0.66 },
  },
  ears: { shape: 'floppy', height: 0.34, width: 0.20, x: 0.24, baseY: 0.92,
          tiltDeg: 38, tipRadius: 0.07, innerScale: 0.7, innerColor: 'inner' },
  face: {
    eye: { diameter: 0.12, spacingX: 0.115, cy: 0.78, irisRatio: 0.94, pupilRatio: 0.66,
           highlights: 2, lidColor: 'fur', upperLash: 0.3 },
    nose: { shape: 'rounded-oval', w: 0.055, h: 0.042, cy: 0.68 },
    mouth: { shape: 'open-smile', w: 0.09, cy: 0.62, openShape: 'small-oval', tongue: true },
    muzzle: { w: 0.22, h: 0.12, cy: 0.65, protrusion: 0.06, color: 'belly' },
    blush: { w: 0.08, x: 0.19, cy: 0.66, opacity: 0.12 },
    whiskers: { countPerSide: 0, length: 0, color: '#ffffff', opacity: 0 },
    brow: 'faint-gold',
  },
  markings: [
    { type: 'patch', zone: 'ears', color: 'dark', coverage: 1, softness: 0.5 },
    { type: 'patch', zone: 'muzzle-chest-belly', color: 'belly', coverage: 1, softness: 0.5 },
    { type: 'tail-tip', zone: 'tail', color: 'belly', coverage: 0.3, softness: 0.5 },
  ],
  fur: { length: 'medium-plush', roughness: 0.92, sheen: 0.4, clumps: 'soft cream coat, longer gold ear fur, no markings' },
  tail: { shape: 'curved-up', length: 0.28, radius: 0.05, baseY: 0.58, restPose: 'short tail curving up behind the hindquarters, pale tip', tipColor: 'belly' },
  joints: { signature: 'quadruped stance; ear flop + tail wag; head tilt',
            overrides: { ear: { roll: [-22, 22] } } },
  paintRegions: PAINT_REGIONS,
  outfitAnchors: { head: { x: 0, y: 0.98, scale: 0.30 }, eyes: { x: 0, y: 0.78, scale: 0.34 }, neck: { x: 0, y: 0.58, scale: 0.28 } },
  perf: { triangles: 38000, drawCalls: 48, materials: 11 },
  status: 'built — shipped prim in js/sculpt.js is the quadruped rebuild matching this turnaround',
});

// Rollout order (PO rationale in docs/SCULPT_PETS.md): simplest markings
// first, shared cat base reused, hardest silhouette (fox tail) last.
export const SCULPT_ROLLOUT = Object.freeze(['panda', 'bunny', 'tangelo', 'cat', 'fox']);

export const getSculptSpec = (id) => SCULPT_SPECS[id] ?? null;

// Pure validator: returns a list of problems ([] = buildable). Builders and
// tests share this so a spec edit cannot silently break the cute/perf fence.
export function validateSculptSpec(spec) {
  const problems = [];
  if (!spec || typeof spec !== 'object') return ['spec missing'];
  const p = spec.proportions ?? {}, f = spec.face ?? {};
  const hex = /^#[0-9a-f]{6}$/i;
  for (const k of ['fur', 'dark', 'belly', 'limb', 'inner', 'nose', 'iris', 'accent']) {
    if (!hex.test(spec.palette?.[k] ?? '')) problems.push(`${spec.id} palette.${k} not a hex colour`);
  }
  if (!(p.head?.h >= CUTE_RULES.minHeadHeightFrac && p.head.h <= CUTE_RULES.maxHeadHeightFrac)) {
    problems.push(`${spec.id} head height outside cute range`);
  }
  const eyeRatio = (f.eye?.diameter ?? 0) / (p.head?.w || 1);
  if (!(eyeRatio >= CUTE_RULES.minEyeToHeadWidth && eyeRatio <= CUTE_RULES.maxEyeToHeadWidth)) {
    problems.push(`${spec.id} eye/head ratio ${eyeRatio.toFixed(2)} outside cute range`);
  }
  if ((f.eye?.highlights ?? 0) < CUTE_RULES.requireHighlightsPerEye) problems.push(`${spec.id} eyes need 2 highlights`);
  if ((f.muzzle?.protrusion ?? 1) > CUTE_RULES.maxMuzzleProtrusion) problems.push(`${spec.id} muzzle too snout-like`);
  if ((spec.ears?.tipRadius ?? 0) < CUTE_RULES.minEarTipRadius) problems.push(`${spec.id} ear tips too sharp`);
  if ((p.arm?.radius ?? 0) < CUTE_RULES.minLimbRadius || (p.leg?.radius ?? 0) < CUTE_RULES.minLimbRadius) {
    problems.push(`${spec.id} limbs too thin`);
  }
  if (CUTE_RULES.requireBlush && !(f.blush?.opacity > 0)) problems.push(`${spec.id} missing blush`);
  for (const [joint, axes] of Object.entries(spec.joints?.overrides ?? {})) {
    for (const [axis, [lo, hi]] of Object.entries(axes)) {
      const base = JOINT_LIMITS[joint]?.[axis];
      // Bunny ears/legs are the one sanctioned loosening (flop/hop are the
      // character); everything else may only tighten the shared limits.
      const sanctioned = spec.id === 'bunny' && (joint === 'ear' || joint === 'leg');
      if (!base) problems.push(`${spec.id} unknown joint ${joint}.${axis}`);
      else if (!sanctioned && (lo < base[0] || hi > base[1])) problems.push(`${spec.id} ${joint}.${axis} loosens shared limit`);
      if (!(lo < hi)) problems.push(`${spec.id} ${joint}.${axis} range inverted`);
    }
  }
  for (const r of spec.paintRegions ?? []) {
    if (!PAINT_REGIONS.includes(r)) problems.push(`${spec.id} unknown paint region ${r}`);
  }
  for (const slot of ['head', 'eyes', 'neck']) {
    const a = spec.outfitAnchors?.[slot];
    if (!a || Math.abs(a.x) > 0.5 || a.y < 0 || a.y > 1.2 || !(a.scale > 0)) {
      problems.push(`${spec.id} outfit anchor ${slot} out of bounds`);
    }
  }
  // perf.triangles is the SKIN triangle estimate; drawn cost multiplies
  // it by (shells + 1) because every fur shell redraws the skin.
  if ((spec.perf?.triangles ?? Infinity) > SCULPT_BUDGET.maxSkinTriangles) problems.push(`${spec.id} over skin triangle budget`);
  const drawn = (spec.perf?.triangles ?? Infinity) * (SCULPT_BUDGET.defaultFurShells + 1);
  if (drawn > SCULPT_BUDGET.maxDrawnTriangles) problems.push(`${spec.id} over drawn triangle budget (${drawn} at default shells)`);
  if ((spec.perf?.shells ?? SCULPT_BUDGET.defaultFurShells) > SCULPT_BUDGET.maxFurShells) problems.push(`${spec.id} over fur shell budget`);
  if ((spec.perf?.drawCalls ?? Infinity) > SCULPT_BUDGET.maxDrawCalls) problems.push(`${spec.id} over draw-call budget`);
  if ((spec.perf?.materials ?? Infinity) > SCULPT_BUDGET.maxMaterials) problems.push(`${spec.id} over material budget`);
  return problems;
}
