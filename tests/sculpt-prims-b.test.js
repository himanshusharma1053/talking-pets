// Batch-B prim specs (js/sculpt-prims-b.js): Tangelo, Miso, Rusty in the
// exact format of the dog spec in js/sculpt.js. These tests validate the
// data standalone (no sculpt.js import — integration merges the specs
// there); geometry/render QA is via tools/sculpt-render.mjs after merge.
//
// Integrated: sculpt.js merges PRIM_SPECS_B into PRIM_SPECS, app.js
// lists 'tangelo'/'cat'/'fox' in SCULPT_PETS, this file rides the sw.js
// lazy-3D chain, tangelo has cat-style ear joints + tail in pet3d.js,
// applySculpt seeds missing paintable regions from the spec palette,
// and palettes follow the Gemini turnarounds (golden cat irises).

import test from 'node:test';
import assert from 'node:assert/strict';
import { PRIM_SPECS_B } from '../js/sculpt-prims-b.js';
import { SCULPT_SPECS, SCULPT_BUDGET } from '../js/sculpt-specs.js';

const REGIONS = ['head:fur', 'head:dark', 'head:inner', 'head:belly',
  'belly:fur', 'belly:belly', 'belly:limb', 'feet:limb', 'tail:fur', 'tail:belly'];
const JOINTS = ['torso', 'head', 'jaw', 'armL', 'armR', 'tail', 'earL', 'earR'];
const HEX = /^#[0-9a-f]{6}$/i;

test('prims-b: exactly tangelo/cat/fox, each in dog-spec format', () => {
  assert.deepEqual(Object.keys(PRIM_SPECS_B).sort(), ['cat', 'fox', 'tangelo']);
  for (const [id, spec] of Object.entries(PRIM_SPECS_B)) {
    assert.deepEqual(Object.keys(spec).sort(),
      id === 'fox' ? ['bellyPatch', 'bounds', 'face', 'palette', 'prims'] : ['bounds', 'face', 'palette', 'prims'], id);
    assert.deepEqual(Object.keys(spec.palette).sort(), [...REGIONS].sort(), `${id} palette regions`);
    for (const hex of Object.values(spec.palette)) assert.match(hex, HEX, id);
    for (const key of ['armBind', 'blush', 'blushOpacity', 'eye', 'iris', 'irisGlow',
      'jawAt', 'jawOpen', 'lid', 'mouth', 'nose', 'noseColor', 'noseScale', 'whiskers']) {
      assert.ok(key in spec.face, `${id} face.${key}`);
    }
    assert.deepEqual(Object.keys(spec.face.eye).sort(), ['r', 'x', 'y', 'z'], id);
    assert.match(spec.face.iris, HEX, id);
    // Iris follows the turnaround design spec (Miso golden, not hero blue).
    assert.equal(spec.face.iris, SCULPT_SPECS[id].palette.iris, `${id} iris vs design spec`);
    assert.ok(spec.prims.length >= 40 && spec.prims.length <= 80, `${id} prim count ${spec.prims.length}`);
  }
});

test('prims-b: every prim is buildable by sculpt.js prepare()/field()', () => {
  for (const [id, spec] of Object.entries(PRIM_SPECS_B)) {
    let subs = 0;
    for (const prim of spec.prims) {
      assert.ok(['ell', 'cap', 'sub'].includes(prim.shape), `${id} shape ${prim.shape}`);
      assert.ok(prim.k > 0 && prim.k <= 0.25, `${id} blend k ${prim.k}`);
      if (prim.shape === 'cap') {
        assert.equal(prim.a.length, 3); assert.equal(prim.b.length, 3);
        assert.ok(prim.r >= 0.03 && prim.r2 >= 0.025, `${id} capsule radii (no sharp tips)`);
      } else {
        assert.equal(prim.c.length, 3); assert.equal(prim.r.length, 3);
        assert.ok(prim.r.every((r) => r >= 0.03), `${id} ellipsoid radii`);
      }
      if (prim.shape === 'sub') { subs++; continue; } // sockets: no joint/region/hair
      assert.ok(JOINTS.includes(prim.joint), `${id} joint ${prim.joint}`);
      assert.ok(REGIONS.includes(prim.region), `${id} region ${prim.region}`);
      assert.equal(prim.hair.length, 4, `${id} hair`);
      assert.ok(prim.hair[3] >= 0 && prim.hair[3] <= 1.1, `${id} hair length`);
    }
    assert.equal(subs, 2, `${id} eye sockets`);
    // Every joint and paint region is actually used, so no dead palette.
    const joints = new Set(spec.prims.map((p) => p.joint));
    for (const joint of JOINTS) assert.ok(joints.has(joint), `${id} uses joint ${joint}`);
    const regions = new Set(spec.prims.map((p) => p.region));
    for (const region of REGIONS.filter((r) => r !== 'head:inner' && r !== 'belly:belly')) {
      assert.ok(regions.has(region), `${id} uses region ${region}`);
    }
    // head:inner / belly:belly are painted by sculpt.js attribute
    // repaints (ear fronts / belly patch), not by prim regions — but the
    // palette entries must still exist (checked above).
  }
});

test('prims-b: bounds contain every prim, feet planted, ears inside grid', () => {
  for (const [id, spec] of Object.entries(PRIM_SPECS_B)) {
    const { min, max } = spec.bounds;
    assert.ok(min[1] <= -0.05 && max[1] >= 4.1, `${id} y bounds`);
    for (const prim of spec.prims) {
      // Per-axis extent (rotZ mixes x/y, so those take the larger radius).
      const points = prim.shape === 'cap'
        ? [[prim.a, [prim.r, prim.r, prim.r]], [prim.b, [prim.r2, prim.r2, prim.r2]]]
        : [[prim.c, prim.rotZ
          ? [Math.max(prim.r[0], prim.r[1]), Math.max(prim.r[0], prim.r[1]), prim.r[2]]
          : prim.r]];
      for (const [point, radii] of points) {
        for (let axis = 0; axis < 3; axis++) {
          const radius = radii[axis];
          assert.ok(point[axis] - radius >= min[axis] - 0.01,
            `${id} prim below bounds axis ${axis}: ${point} r${radius}`);
          assert.ok(point[axis] + radius <= max[axis] + 0.01,
            `${id} prim above bounds axis ${axis}: ${point} r${radius}`);
        }
      }
    }
    // Tail sweeps to +x like the heroes; the -x side stays head-width.
    assert.ok(max[0] > Math.abs(min[0]) + 0.3, `${id} tail-side bounds`);
  }
});

test('prims-b: cute proportions — big eyes, flat muzzle, symmetric ears', () => {
  for (const [id, spec] of Object.entries(PRIM_SPECS_B)) {
    const { eye } = spec.face;
    // Eye diameter vs head width (widest head prim extent), cute fence
    // from sculpt-specs CUTE_RULES (0.16–0.30), head-local eye scaled 1.03.
    const headHalf = Math.max(...spec.prims
      .filter((p) => p.joint === 'head' && p.shape === 'ell')
      .map((p) => Math.abs(p.c[0]) + p.r[0]));
    const ratio = (eye.r * 2 * 1.03) / (headHalf * 2);
    assert.ok(ratio >= 0.16 && ratio <= 0.30, `${id} eye/head ${ratio.toFixed(2)}`);
    assert.ok(eye.x > eye.r, `${id} eyes do not merge at the centre`);
    // Muzzle stays plush-flat: nose front within 0.35 of the eye plane.
    assert.ok(spec.face.nose[2] - eye.z <= 0.35, `${id} muzzle protrusion`);
    assert.ok(spec.face.mouth[1] < spec.face.nose[1], `${id} mouth below nose`);
    assert.ok(spec.face.jawOpen > 0 && spec.face.jawOpen <= 0.5, `${id} jawOpen`);
    const earL = spec.prims.filter((p) => p.joint === 'earL');
    const earR = spec.prims.filter((p) => p.joint === 'earR');
    assert.equal(earL.length, earR.length, `${id} ear symmetry`);
    // Stacked triangle ears; Rusty's dark tip rides the head joint (so
    // the inner-ear repaint cannot wash it cream), hence 2 ear prims.
    assert.ok(earL.length >= 2, `${id} stacked triangle ears`);
    assert.ok(Math.max(...earL.map((p) => p.c[1])) > 3.7, `${id} ears reach up`);
  }
  // Tangelo has the biggest eyes of the cast (design spec).
  assert.ok(PRIM_SPECS_B.tangelo.face.eye.r > PRIM_SPECS_B.cat.face.eye.r);
  assert.ok(PRIM_SPECS_B.cat.face.eye.r > PRIM_SPECS_B.fox.face.eye.r);
});

test('prims-b: hero markings land in the right regions', () => {
  const { tangelo, cat, fox } = PRIM_SPECS_B;
  // Tangelo: orange tabby, cream socks on paws AND feet, pink inner ear.
  assert.equal(tangelo.palette['head:fur'], '#f09a3e');
  assert.equal(tangelo.palette['tail:belly'], tangelo.palette['head:belly'], 'tangelo cream tail tip');
  assert.equal(tangelo.palette['feet:limb'], tangelo.palette['head:belly']);
  assert.ok(tangelo.prims.some((p) => p.region === 'feet:limb' && p.joint === 'armL'),
    'tangelo cream sock paw');
  assert.ok(tangelo.prims.filter((p) => p.region === 'head:dark').length >= 7,
    'tangelo tabby stripes/bands');
  // Miso: warm grey tabby + GOLDEN eyes per turnaround 93224.
  assert.equal(SCULPT_SPECS.cat.paletteConflict, undefined, 'miso conflict resolved');
  assert.equal(cat.palette['head:fur'], SCULPT_SPECS.cat.palette.fur);
  assert.equal(cat.face.iris, '#9a6b14');
  assert.ok(cat.face.blushOpacity <= 0.25 && tangelo.face.blushOpacity <= 0.25, 'cats near-absent blush');
  // Both cats' paws hang at the sides, not raised/on the belly.
  for (const spec of [cat, tangelo]) {
    const paws = spec.prims.filter((p) => (p.joint === 'armL' || p.joint === 'armR') && p.shape === 'ell');
    assert.ok(Math.max(...paws.map((p) => Math.abs(p.c[0]))) > 0.7, 'cat paws at sides');
  }
  assert.ok(cat.prims.some((p) => p.region === 'tail:belly' && p.joint === 'tail'),
    'miso dark tail tip');
  assert.equal(cat.palette['tail:belly'], cat.palette['head:dark']);
  // Rusty: dark ear tips/socks, cream inner ear + tail tip, bushy tail.
  assert.equal(fox.palette['head:dark'], fox.palette['feet:limb']);
  assert.equal(fox.palette['head:inner'], fox.palette['tail:belly']);
  assert.ok(fox.prims.some((p) => p.region === 'head:dark' && p.c?.[1] > 3.8),
    'rusty dark ear tip');
  const tailTop = Math.max(...fox.prims.filter((p) => p.joint === 'tail')
    .map((p) => (p.c ? p.c[1] + p.r[1] : Math.max(p.a[1], p.b[1]) + p.r)));
  assert.ok(tailTop < 1.2, `rusty tail sweeps low at hip height (${tailTop.toFixed(2)})`);
  assert.equal(fox.face.whiskers, 0, 'rusty no whiskers (turnaround)');
  assert.ok(fox.prims.some((p) => p.shape === 'cap' && p.region === 'feet:limb'
    && p.joint === 'armL'), 'rusty dark forearm');
  const tailCaps = fox.prims.filter((p) => p.joint === 'tail' && p.shape === 'cap');
  const tailThick = Math.max(...tailCaps.map((p) => p.r2));
  assert.ok(tailThick >= 0.34, 'rusty tail is bushy');
  assert.ok(tailCaps.at(-1).r2 < tailThick, 'rusty tail tapers to the tip');
  // Skin-triangle budget is a render-time property (cell 0.08); the
  // design perf estimates must stay inside the canonical budget.
  for (const id of ['tangelo', 'cat', 'fox']) {
    assert.ok(SCULPT_SPECS[id].perf.triangles <= SCULPT_BUDGET.maxSkinTriangles, id);
  }
});

test('prims-b PO: Rusty soft eyes/blush, Tangelo stripes/eyes, talk mouths open', () => {
  const { tangelo, cat, fox } = PRIM_SPECS_B;
  // Rusty: no glassy stare / heavy brow / clown blush.
  assert.ok(fox.face.eye.r <= 0.245 && fox.face.eye.y <= 0.91, 'rusty eyes smaller/lower');
  assert.ok(fox.face.pupilRatio >= 0.55, 'rusty pupil fills pale amber iris');
  assert.ok(fox.face.eyeGloss < 0.6 && fox.face.glowStrength < 0.7, 'rusty eye gloss/glow softened');
  assert.ok(fox.face.lidRim < 0.06 && fox.face.lidOpen < 0, 'rusty lid rim thin, lid retracts');
  assert.ok(fox.face.blushOpacity < 0.5 && fox.face.blushScale < 0.85, 'rusty blush soft/small');
  // Tangelo: eyes no longer oversized; forehead bars thin, symmetric,
  // separated (no converging M to merge into a blotch).
  assert.ok(tangelo.face.eye.r <= 0.26, 'tangelo eyes reduced');
  const forehead = tangelo.prims.filter((p) => p.shape === 'cap' && p.region === 'head:dark'
    && p.a[1] > 3.4 && p.b[1] > 3.1 && p.b[2] > 0.8);
  const xs = [...new Set(forehead.map((p) => p.a[0]))].sort((a, b) => a - b);
  assert.deepEqual(xs, [-0.46, -0.23, 0, 0.23, 0.46], 'tangelo forehead bars symmetric');
  assert.ok(forehead.every((p) => p.r <= 0.043), 'tangelo forehead bars thin');
  // Talk mouths: scaled up, forward of the muzzle, jaw opens fully.
  for (const [id, spec] of Object.entries(PRIM_SPECS_B)) {
    assert.ok(spec.face.mouthScale >= 1.14, `${id} mouthScale`);
    assert.ok(spec.face.mouth[2] >= 0.97, `${id} mouth forward of muzzle`);
    assert.equal(spec.face.jawOpen, 0.5, `${id} jawOpen full`);
  }
  assert.ok(tangelo.face.mouthScale >= cat.face.mouthScale, 'tangelo mouth biggest boost');
});
