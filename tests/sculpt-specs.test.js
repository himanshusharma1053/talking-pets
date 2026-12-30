import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import {
  SCULPT_SPECS, SCULPT_ROLLOUT, SCULPT_BUDGET, JOINT_LIMITS, CUTE_RULES, BISCUIT_TURNAROUND,
  PAINT_REGIONS, getSculptSpec, validateSculptSpec,
} from '../js/sculpt-specs.js';
import { PETS } from '../js/pets.js';

const IDS = ['cat', 'bunny', 'panda', 'fox', 'tangelo'];
const specs = IDS.map((id) => SCULPT_SPECS[id]);

test('specs cover exactly the five non-Biscuit hero pets, matching pets.js', () => {
  assert.deepEqual(Object.keys(SCULPT_SPECS).sort(), [...IDS].sort());
  for (const spec of specs) {
    const pet = PETS.find((p) => p.id === spec.id);
    assert.ok(pet, `${spec.id} exists in pets.js`);
    assert.equal(spec.name, pet.name);
    assert.equal(spec.kind, pet.kind);
    assert.equal(getSculptSpec(spec.id), spec);
  }
  assert.equal(getSculptSpec('dog'), null); // Biscuit is another team's spec
  assert.equal(getSculptSpec('dragon'), null);
});

test('every spec is complete and passes the shared validator', () => {
  for (const spec of specs) {
    assert.deepEqual(validateSculptSpec(spec), [], spec.id);
    for (const field of ['turnaround', 'palette', 'proportions', 'ears', 'face', 'markings',
                         'fur', 'tail', 'joints', 'paintRegions', 'outfitAnchors', 'perf']) {
      assert.ok(spec[field], `${spec.id}.${field}`);
    }
    assert.ok(spec.markings.length >= 3, `${spec.id} markings`);
    assert.ok(spec.joints.signature.length > 10, `${spec.id} signature motion`);
    assert.ok(spec.aspect > 0.3 && spec.aspect < 0.9, `${spec.id} aspect`);
  }
});

test('palettes follow the Gemini turnarounds, synced into pets.js', () => {
  // Turnarounds 93223-93228 supersede the old hero colours; pets.js
  // was synced to them on 2026-12-30, so spec and pets.js agree.
  for (const spec of specs) assert.equal(spec.paletteConflict, undefined, spec.id);
  assert.equal(SCULPT_SPECS.cat.palette.iris, '#9a6b14', 'Miso golden iris, not blue');
  assert.equal(SCULPT_SPECS.cat.palette.fur, '#b3aca4', 'Miso warm grey');
  assert.equal(SCULPT_SPECS.bunny.palette.iris, '#6e4525', 'Clover brown iris, not blue');
  assert.equal(SCULPT_SPECS.bunny.palette.fur, '#fbf7f1', 'Clover white');
  assert.equal(SCULPT_SPECS.panda.tail.tipColor, 'dark', 'Dumpling tail is black');
  assert.equal(SCULPT_SPECS.fox.palette.fur, '#dd7434', 'Rusty rust-orange, not neon');
  assert.equal(SCULPT_SPECS.tangelo.palette.iris, '#a87414', 'Tangelo golden iris');
  assert.equal(SCULPT_SPECS.tangelo.tail.tipColor, 'belly', 'Tangelo cream tail tip');
  // pets.js carries the same turnaround palette (incl. iris + accent)
  // for all six hero pets, Biscuit included.
  for (const spec of [...specs, BISCUIT_TURNAROUND]) {
    const pet = PETS.find((p) => p.id === spec.id);
    assert.deepEqual(pet.colors, spec.palette, `${spec.id} pets.js palette synced`);
  }
  for (const spec of specs) assert.equal(spec.turnaround.stance, 'upright', spec.id);
});

test('Biscuit turnaround target is quadruped and built in sculpt.js', () => {
  assert.equal(getSculptSpec('dog'), null, 'not in the five-pet planned map');
  assert.equal(BISCUIT_TURNAROUND.turnaround.file, '93223');
  assert.equal(BISCUIT_TURNAROUND.turnaround.stance, 'quadruped');
  assert.equal(BISCUIT_TURNAROUND.ears.shape, 'floppy');
  assert.ok(BISCUIT_TURNAROUND.proportions.body.d > 2 * BISCUIT_TURNAROUND.proportions.body.w,
    'horizontal quadruped body');
  assert.match(BISCUIT_TURNAROUND.status, /built — shipped prim in js\/sculpt\.js is the quadruped rebuild/);
  assert.deepEqual(validateSculptSpec(BISCUIT_TURNAROUND), []);
});

test('cute-not-scary guardrails hold for every pet', () => {
  for (const spec of specs) {
    const { head, arm, leg } = spec.proportions;
    assert.ok(head.h >= CUTE_RULES.minHeadHeightFrac && head.h <= CUTE_RULES.maxHeadHeightFrac, spec.id);
    const ratio = spec.face.eye.diameter / head.w;
    assert.ok(ratio >= CUTE_RULES.minEyeToHeadWidth && ratio <= CUTE_RULES.maxEyeToHeadWidth, spec.id);
    assert.ok(spec.face.eye.highlights >= 2, `${spec.id} catchlights`);
    assert.ok(spec.face.muzzle.protrusion <= CUTE_RULES.maxMuzzleProtrusion, spec.id);
    assert.ok(spec.ears.tipRadius >= CUTE_RULES.minEarTipRadius, `${spec.id} rounded ear tips`);
    assert.ok(arm.radius >= CUTE_RULES.minLimbRadius && leg.radius >= CUTE_RULES.minLimbRadius, spec.id);
    assert.ok(spec.face.blush.opacity > 0 && spec.face.blush.opacity <= 0.5, `${spec.id} soft blush`);
    assert.equal(spec.face.mouth.tongue, false, `${spec.id} no tongue/teeth in mouth spec`);
  }
  assert.equal(CUTE_RULES.maxTeeth, 0);
});

test('species silhouettes stay distinct (ears, tail, eye patches)', () => {
  assert.equal(SCULPT_SPECS.bunny.ears.shape, 'long-oval');
  assert.ok(SCULPT_SPECS.bunny.ears.height > 2 * SCULPT_SPECS.cat.ears.height);
  assert.equal(SCULPT_SPECS.panda.ears.shape, 'round');
  assert.ok(SCULPT_SPECS.panda.markings.some((m) => m.type === 'eye-patches'));
  assert.equal(SCULPT_SPECS.fox.tail.shape, 'bushy');
  assert.ok(SCULPT_SPECS.fox.tail.length > 1.5 * SCULPT_SPECS.tangelo.tail.length);
  assert.ok(SCULPT_SPECS.fox.markings.some((m) => m.type === 'tail-tip'));
  assert.match(SCULPT_SPECS.fox.tail.restPose, /LOW horizontal/);
  assert.equal(SCULPT_SPECS.fox.face.whiskers.countPerSide, 0);
  assert.equal(SCULPT_SPECS.bunny.face.whiskers.countPerSide, 0);
  for (const id of ['cat', 'fox', 'tangelo']) {
    assert.ok(SCULPT_SPECS[id].face.blush.opacity <= 0.15, `${id} near-absent blush`);
    assert.ok(SCULPT_SPECS[id].proportions.arm.restRollDeg >= 26, `${id} arms hang at sides`);
  }
  // The two cats share a base but must not be recolours of each other.
  assert.notEqual(SCULPT_SPECS.cat.palette.fur, SCULPT_SPECS.tangelo.palette.fur);
  assert.notEqual(SCULPT_SPECS.cat.palette.iris, SCULPT_SPECS.tangelo.palette.iris);
  assert.ok(SCULPT_SPECS.tangelo.face.eye.diameter > SCULPT_SPECS.cat.face.eye.diameter);
});

test('joint overrides only tighten shared limits (bunny flop excepted)', () => {
  for (const spec of specs) {
    for (const [joint, axes] of Object.entries(spec.joints.overrides)) {
      for (const [axis, [lo, hi]] of Object.entries(axes)) {
        assert.ok(JOINT_LIMITS[joint]?.[axis], `${spec.id} ${joint}.${axis} is a real joint`);
        assert.ok(lo < hi, `${spec.id} ${joint}.${axis}`);
        if (!(spec.id === 'bunny' && (joint === 'ear' || joint === 'leg'))) {
          const [blo, bhi] = JOINT_LIMITS[joint][axis];
          assert.ok(lo >= blo && hi <= bhi, `${spec.id} ${joint}.${axis} loosens shared limit`);
        }
      }
    }
  }
  // Talk/sing/blink/look must exist for every pet, whatever the species.
  for (const j of ['head', 'ear', 'arm', 'leg', 'tail', 'jaw', 'eyelid', 'pupil']) {
    assert.ok(JOINT_LIMITS[j], `joint ${j}`);
  }
});

test('paint regions and outfit anchors fit the existing systems', () => {
  for (const spec of specs) {
    assert.deepEqual([...spec.paintRegions].sort(), [...PAINT_REGIONS].sort(), spec.id);
    for (const region of spec.paintRegions) assert.match(region, /^(head|ears|belly|arms|legs|tail):fur$/);
    const a = spec.outfitAnchors;
    assert.ok(a.head.y > a.eyes.y && a.eyes.y > a.neck.y, `${spec.id} anchor order head>eyes>neck`);
    assert.ok(Math.abs(a.eyes.y - spec.face.eye.cy) < 0.02, `${spec.id} glasses sit on the eyes`);
  }
});

test('perf budgets fit the shared cap, fox is the most expensive', () => {
  for (const spec of specs) {
    // perf.triangles is skin only; drawn = skin x (default shells + 1).
    assert.ok(spec.perf.triangles <= SCULPT_BUDGET.maxSkinTriangles, spec.id);
    const drawn = spec.perf.triangles * (SCULPT_BUDGET.defaultFurShells + 1);
    assert.ok(drawn <= SCULPT_BUDGET.maxDrawnTriangles, `${spec.id} drawn ${drawn}`);
    assert.ok(spec.perf.drawCalls <= SCULPT_BUDGET.maxDrawCalls, spec.id);
    assert.ok(spec.perf.materials <= SCULPT_BUDGET.maxMaterials, spec.id);
  }
  assert.equal(SCULPT_BUDGET.maxTextures, 1); // shared canvas iris only
  assert.ok(SCULPT_BUDGET.lowFurShells < SCULPT_BUDGET.defaultFurShells);
  assert.ok(SCULPT_BUDGET.defaultFurShells < SCULPT_BUDGET.maxFurShells);
  const priciest = specs.reduce((a, b) => (a.perf.triangles > b.perf.triangles ? a : b));
  assert.equal(priciest.id, 'fox');
});

test('rollout order covers all five exactly once, panda first, fox last', () => {
  assert.deepEqual([...SCULPT_ROLLOUT].sort(), [...IDS].sort());
  assert.equal(SCULPT_ROLLOUT[0], 'panda');
  assert.equal(SCULPT_ROLLOUT.at(-1), 'fox');
  assert.ok(SCULPT_ROLLOUT.indexOf('tangelo') < SCULPT_ROLLOUT.indexOf('cat'),
    'cat base proven on Tangelo before Miso palette decision is needed');
});

test('specs are frozen pure data with no imports from builder/app code', () => {
  const src = readFileSync('js/sculpt-specs.js', 'utf8');
  assert.ok(!/^\s*import\s/m.test(src), 'sculpt-specs.js must not import anything');
  assert.ok(Object.isFrozen(SCULPT_SPECS) && Object.isFrozen(SCULPT_SPECS.fox.face.eye));
  assert.throws(() => { SCULPT_SPECS.fox.palette.fur = '#000000'; }, TypeError);
});

test('validator catches a scary/over-budget spec edit', () => {
  const bad = structuredClone(SCULPT_SPECS.fox);
  bad.face.eye.diameter = 0.02;            // tiny dead eyes
  bad.face.eye.highlights = 0;
  bad.ears.tipRadius = 0.001;              // sharp points
  bad.perf.triangles = 999999;
  bad.joints.overrides = { head: { yaw: [-90, 90] } };
  const problems = validateSculptSpec(bad).join('\n');
  assert.match(problems, /eye\/head ratio/);
  assert.match(problems, /highlights/);
  assert.match(problems, /ear tips/);
  assert.match(problems, /skin triangle budget/);
  assert.match(problems, /drawn triangle budget/);
  assert.match(problems, /loosens shared limit/);
  assert.deepEqual(validateSculptSpec(null), ['spec missing']);
});
