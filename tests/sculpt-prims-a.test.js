// Dumpling (panda) + Clover (bunny) prim specs (js/sculpt-prims-a.js).
//
// Wired into sculpt.js (PRIM_SPECS_A merged into PRIM_SPECS). The build
// test below still injects them into the exported PRIM_SPECS object for
// the duration of the test (restoring it after) — now a no-op overwrite
// with the same objects — validating them with the real builder.

import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { PRIM_SPECS, buildSculpt, SCULPT_BUDGET } from '../js/sculpt.js';
import { PRIM_SPECS_A } from '../js/sculpt-prims-a.js';
import { SCULPT_SPECS, CUTE_RULES } from '../js/sculpt-specs.js';

// sculpt.js's fixed vocabularies (REGIONS/JOINTS there, not exported).
const REGIONS = ['head:fur', 'head:dark', 'head:inner', 'head:belly',
  'belly:fur', 'belly:belly', 'belly:limb', 'feet:limb', 'tail:fur', 'tail:belly'];
const JOINTS = ['torso', 'head', 'jaw', 'armL', 'armR', 'tail', 'earL', 'earR'];
const HEX = /^#[0-9a-f]{6}$/i;
const finite3 = (v) => Array.isArray(v) && v.length === 3 && v.every(Number.isFinite);

test('prims-a: exactly panda + bunny, in exact dog spec format', () => {
  assert.deepEqual(Object.keys(PRIM_SPECS_A).sort(), ['bunny', 'panda']);
  for (const [id, spec] of Object.entries(PRIM_SPECS_A)) {
    assert.deepEqual(Object.keys(spec).sort(),
      id === 'panda' ? ['bellyPatch', 'bounds', 'face', 'palette', 'prims'] : ['bounds', 'face', 'palette', 'prims'], id);
    assert.ok(finite3(spec.bounds.min) && finite3(spec.bounds.max), `${id} bounds`);
    for (let axis = 0; axis < 3; axis++) {
      assert.ok(spec.bounds.min[axis] < spec.bounds.max[axis], `${id} bounds axis ${axis}`);
    }
    assert.ok(spec.bounds.min[1] < 0 && spec.bounds.max[1] > 3.5, `${id} feet-to-crown span`);
    // Palette covers every paintable region, hex only (dog parity).
    assert.deepEqual(Object.keys(spec.palette).sort(), [...REGIONS].sort(), `${id} palette keys`);
    for (const [region, hex] of Object.entries(spec.palette)) {
      assert.match(hex, HEX, `${id} palette ${region}`);
    }
    // Face carries every field buildFace/buildEye/applySculpt read.
    const { face } = spec;
    for (const key of ['x', 'y', 'z', 'r']) assert.ok(Number.isFinite(face.eye[key]), `${id} eye.${key}`);
    assert.ok(face.eye.r > 0.15 && face.eye.r < 0.35, `${id} eye radius cute, not uncanny`);
    assert.match(face.iris, HEX, `${id} iris`);
    assert.ok(finite3(face.nose) && finite3(face.mouth) && finite3(face.jawAt), `${id} face points`);
    assert.ok(face.jawOpen > 0 && face.jawOpen <= 0.6, `${id} jawOpen`);
    assert.ok(face.armBind >= 0 && face.armBind <= 0.6, `${id} armBind`);
    // Iris agrees with the design spec. Fur/inner deliberately
    // diverge from it after the PR9 review (Clover tan -> near-white,
    // Dumpling grey -> true black); sculpt-specs.js palette is stale
    // for these two until its owner syncs it — pin the review colours
    // here instead of the spec.
    assert.equal(face.iris, SCULPT_SPECS[id].palette.iris, `${id} iris matches design spec`);
  }
});

test('prims-a: every prim is builder-valid (shapes, joints, regions, radii)', () => {
  for (const [id, spec] of Object.entries(PRIM_SPECS_A)) {
    assert.ok(spec.prims.length >= 30 && spec.prims.length <= 70, `${id} prim count ${spec.prims.length}`);
    let sockets = 0;
    for (const [i, prim] of spec.prims.entries()) {
      const at = `${id} prim ${i} (${prim.shape})`;
      assert.ok(['ell', 'cap', 'sub'].includes(prim.shape), at);
      assert.ok(Number.isFinite(prim.k) && prim.k > 0 && prim.k <= 0.3, `${at} k`);
      if (prim.shape === 'cap') {
        assert.ok(finite3(prim.a) && finite3(prim.b), `${at} endpoints`);
        assert.ok(prim.r > 0 && (prim.r2 ?? prim.r) > 0, `${at} radii`);
        assert.ok(Math.hypot(...prim.b.map((v, axis) => v - prim.a[axis])) > 0.05, `${at} not degenerate`);
      } else {
        assert.ok(finite3(prim.c) && finite3(prim.r), `${at} centre/radii`);
        assert.ok(prim.r.every((v) => v > 0.03), `${at} no sharp/degenerate radii`);
        for (const rot of ['rotZ', 'rotY']) {
          if (prim[rot] !== undefined) assert.ok(Math.abs(prim[rot]) < Math.PI / 2, `${at} ${rot}`);
        }
      }
      if (prim.shape === 'sub') { sockets++; continue; } // sockets carry no joint/region/hair
      assert.ok(JOINTS.includes(prim.joint), `${at} joint ${prim.joint}`);
      assert.ok(REGIONS.includes(prim.region), `${at} region ${prim.region}`);
      assert.ok(Array.isArray(prim.hair) && prim.hair.length === 4
        && prim.hair.every(Number.isFinite), `${at} hair`);
      assert.ok(prim.hair[3] >= 0 && prim.hair[3] <= 1, `${at} hair length`);
    }
    assert.equal(sockets, 2, `${id} two eye sockets`);
    // Every joint moves something (no dead articulation), ears mirrored.
    const joints = new Set(spec.prims.map((p) => p.joint));
    for (const joint of JOINTS) assert.ok(joints.has(joint), `${id} joint ${joint} unused`);
    // Prims stay inside the declared bounds (with blend slack), so the
    // polygoniser grid cannot clip an ear or foot.
    for (const prim of spec.prims) {
      if (prim.shape === 'sub') continue; // carve volumes may poke out
      const centre = prim.shape === 'cap'
        ? prim.a.map((v, axis) => (v + prim.b[axis]) / 2) : prim.c;
      for (let axis = 0; axis < 3; axis++) {
        const reach = prim.shape === 'cap'
          ? Math.abs(prim.b[axis] - prim.a[axis]) / 2 + Math.max(prim.r, prim.r2 ?? prim.r)
          : prim.r[axis] + (prim.rotZ || prim.rotY ? 0.12 : 0); // rot slack across axes
        assert.ok(centre[axis] - reach >= spec.bounds.min[axis] - 0.05
          && centre[axis] + reach <= spec.bounds.max[axis] + 0.05,
        `${id} prim escapes bounds on axis ${axis}`);
      }
    }
  }
});

test('prims-a: signature markings are in the spec (patches, inner ears)', () => {
  const pandaDark = PRIM_SPECS_A.panda.prims.filter((p) => p.region === 'head:dark');
  // Round ears (2 per side) + two overlapping patch prims per side: the
  // overlap is what saturates the patch to solid black (see spec file).
  assert.ok(pandaDark.length >= 8, `panda head:dark prims ${pandaDark.length}`);
  assert.equal(PRIM_SPECS_A.panda.palette['head:dark'], '#101014', 'true black, not grey (PR9)');
  assert.equal(PRIM_SPECS_A.panda.palette['belly:limb'], '#101014', 'black arms/band');
  assert.equal(PRIM_SPECS_A.panda.palette['feet:limb'], '#101014', 'black feet');
  assert.equal(PRIM_SPECS_A.bunny.palette['head:fur'], '#fdf6ea', 'Clover near-white, not tan (PR9)');
  const bunnyInner = PRIM_SPECS_A.bunny.prims.filter((p) => p.region === 'head:inner');
  assert.equal(bunnyInner.length, 2, 'one pink inner-ear pad per ear');
  assert.equal(PRIM_SPECS_A.bunny.palette['head:inner'], '#ff9db5');
  // Bunny ears are the silhouette: taller than the panda, tips rounded.
  assert.ok(PRIM_SPECS_A.bunny.bounds.max[1] > PRIM_SPECS_A.panda.bounds.max[1] + 0.7);
  const earTips = PRIM_SPECS_A.bunny.prims.filter((p) => p.joint?.startsWith('ear'));
  assert.ok(earTips.every((p) => Math.min(...p.r) >= CUTE_RULES.minEarTipRadius * 4),
    'bunny ear prims stay plush, never sharp');
});

// Build both specs with the real sculpt builder via temporary injection.
function buildInjected(id) {
  const had = Object.hasOwn(PRIM_SPECS, id);
  const previous = PRIM_SPECS[id];
  PRIM_SPECS[id] = PRIM_SPECS_A[id];
  try {
    return buildSculpt(id, { cell: 0.08 });
  } finally {
    if (had) PRIM_SPECS[id] = previous; else delete PRIM_SPECS[id];
  }
}

test('prims-a: real builder polygonises both inside budget, symmetric, grounded', () => {
  for (const id of ['panda', 'bunny']) {
    const sculpt = buildInjected(id);
    assert.ok(sculpt, `${id} built`);
    const { stats, geometry } = sculpt;
    assert.ok(stats.vertices > 10_000, `${id} vertices ${stats.vertices}`);
    assert.ok(stats.triangles <= SCULPT_BUDGET.maxSkinTriangles,
      `${id} skin ${stats.triangles} over budget`);
    assert.ok(stats.triangles * (SCULPT_BUDGET.defaultFurShells + 1)
      <= SCULPT_BUDGET.maxDrawnTriangles, `${id} drawn over budget`);
    const b = stats.bounds;
    assert.ok(b.min.y > -0.12 && b.min.y < 0.02, `${id} feet planted ${b.min.y}`);
    // Panda ears still set both x extremes (symmetric); Clover's side
    // tail puff is her widest point, so +x deliberately wins.
    if (id === 'panda') assert.ok(Math.abs(b.min.x + b.max.x) < 0.05, `${id} symmetric`);
    else assert.ok(b.max.x > Math.abs(b.min.x) + 0.08, `${id} tail-side bounds ${b.min.x}..${b.max.x}`);
    assert.ok(b.max.z > 0.9 && b.max.z < 1.2, `${id} muzzle depth ${b.max.z}`);
    if (id === 'panda') assert.ok(b.max.y > 3.9 && b.max.y < 4.2, `panda crown/ears ${b.max.y}`);
    if (id === 'bunny') assert.ok(b.max.y > 4.8 && b.max.y < 5.1, `bunny ear tips ${b.max.y}`);
    // Attributes sane: unit normals, weights sum to 1, all regions used.
    const { position, normal, colours, skinWeight } = geometry.attributes;
    const seen = new Set();
    for (let v = 0; v < position.count; v += 7) {
      const nl = Math.hypot(normal.getX(v), normal.getY(v), normal.getZ(v));
      assert.ok(Math.abs(nl - 1) < 0.05, `${id} normal ${v}`);
      let sum = 0;
      for (let slot = 0; slot < 4; slot++) sum += skinWeight.getComponent(v, slot);
      assert.ok(Math.abs(sum - 1) < 0.01, `${id} weights ${v}: ${sum}`);
    }
    for (let v = 0; v < position.count; v++) {
      seen.add(sculpt.regions[colours.getX(v)]);
      seen.add(sculpt.regions[colours.getY(v)]);
    }
    for (const region of REGIONS) assert.ok(seen.has(region), `${id} region ${region} unused`);
  }
  // Injection restored: sculpt.js state is exactly as we found it
  // (pre-integration both ids are absent again).
  if (!Object.hasOwn(PRIM_SPECS, 'panda')) assert.equal(buildSculpt('panda'), null);
});

test('prims-a: markings land on the built skin (patch black, inner ear pink)', () => {
  const dominantShare = (id, region, inZone) => {
    const sculpt = buildInjected(id);
    const { position, colours } = sculpt.geometry.attributes;
    let total = 0, hit = 0;
    for (let v = 0; v < position.count; v++) {
      const x = position.getX(v), y = position.getY(v), z = position.getZ(v);
      if (!inZone(x, y, z)) continue;
      total++;
      const dominant = sculpt.regions[colours.getZ(v) > 127 ? colours.getY(v) : colours.getX(v)];
      if (dominant === region) hit++;
    }
    assert.ok(total > 100, `${id} zone has vertices (${total})`);
    return hit / total;
  };
  // Panda eye-patch core (outer eye area, front of skull): solid dark.
  assert.ok(dominantShare('panda', 'head:dark',
    (x, y, z) => Math.abs(x) > 0.6 && Math.abs(x) < 0.9 && y > 2.8 && y < 3.25 && z > 0.5) > 0.85,
  'panda patch saturates dark, not grey');
  // Panda belly front white, paws black. The paw zone is the paw
  // front only: since the PR9 separate-arm fix the complete torso
  // surface also exists behind the paw (that is the point — no belly
  // hole when the arm raises), so a deep zone would count belly too.
  assert.ok(dominantShare('panda', 'belly:belly',
    (x, y, z) => Math.abs(x) < 0.3 && y > 0.7 && y < 1.5 && z > 0.55) > 0.9, 'panda belly white');
  assert.ok(dominantShare('panda', 'belly:limb',
    (x, y, z) => Math.abs(x) > 0.5 && Math.abs(x) < 0.75 && y > 0.75 && y < 1.15 && z > 0.72) > 0.78,
  'panda paws black');
  // Bunny inner-ear front pink, feet pale.
  assert.ok(dominantShare('bunny', 'head:inner',
    (x, y, z) => Math.abs(x) > 0.35 && Math.abs(x) < 0.68 && y > 3.85 && y < 4.65 && z > 0.08) > 0.75,
  'bunny inner ear pink');
  assert.ok(dominantShare('bunny', 'feet:limb',
    (x, y, z) => y < 0.35 && z > 0.55) > 0.9, 'bunny feet pale');
});

test('prims-a: bunny/panda tail puff peeks out the +x hip, pokeable from front', () => {
  // QA fail regression: centred behind the body, the puff was invisible
  // and the torso/hip pick proxies occluded its tail zone entirely —
  // a front zone scan found zero tail points. The puff (sculpt prims
  // and the pet3d proxy blob pick() feels) must sit beside the hip.
  const pet3d = readFileSync(new URL('../js/pet3d.js', import.meta.url), 'utf8');
  for (const id of ['bunny', 'panda']) {
    const tailPrims = PRIM_SPECS_A[id].prims.filter((p) => p.joint === 'tail');
    const puff = tailPrims.find((p) => p.shape === 'ell' && p.region === 'tail:belly');
    assert.ok(puff, `${id} tail puff prim`);
    assert.ok(puff.c[0] >= 0.88, `${id} puff centre beside hip (${puff.c[0]})`);
    assert.ok(puff.c[0] + puff.r[0] >= 1.13, `${id} puff crescent past flank (${puff.c[0] + puff.r[0]})`);
    assert.ok(puff.c[1] > 0.6 && puff.c[1] < 1.0, `${id} puff at hip height`);
    // Built skin really carries tail-region surface out there.
    const sculpt = buildInjected(id);
    const { position, colours } = sculpt.geometry.attributes;
    let exposed = 0;
    for (let v = 0; v < position.count; v++) {
      const dominant = sculpt.regions[colours.getZ(v) > 127 ? colours.getY(v) : colours.getX(v)];
      if (dominant.startsWith('tail:') && position.getX(v) > 0.98
        && position.getY(v) > 0.55 && position.getY(v) < 1.1) exposed++;
    }
    assert.ok(exposed > 20, `${id} exposed tail skin vertices (${exposed})`);
    // The hidden proxy blob pick() raycasts mirrors the puff spot
    // (tail group sits at x=0, so blob-local x is world x).
    const proxy = pet3d.match(new RegExp(
      `pet\\.id === '${id}'\\) \\{ blob\\(tail, M\\.belly, [\\d.]+, \\[([\\d.]+),`));
    assert.ok(proxy, `${id} proxy tail blob in pet3d`);
    assert.ok(Number(proxy[1]) >= 0.88, `${id} proxy beside hip (${proxy[1]})`);
    assert.equal(SCULPT_SPECS[id].tail.shape, 'side-puff', `${id} design spec agrees`);
  }
});

test('prims-a: Dumpling closed eyes read on the black patch (PO sleep)', () => {
  const face = PRIM_SPECS_A.panda.face;
  assert.equal(face.lid, 'head:dark', 'lids still vanish into the patch awake');
  // The sleep read is the lash rim: it must be pale against the true-
  // black patch (the sculpt default #54382a was invisible there) and
  // thick enough to see at phone size.
  const lum = (hex) => {
    const n = parseInt(hex.slice(1), 16);
    return (0.2126 * (n >> 16) + 0.7152 * ((n >> 8) & 255) + 0.0722 * (n & 255)) / 255;
  };
  assert.ok(face.lidLine && lum(face.lidLine) > 0.75, `lidLine ${face.lidLine} pale on black`);
  assert.ok(face.lidRim >= 0.075, `lidRim ${face.lidRim} thick enough to read closed`);
});
