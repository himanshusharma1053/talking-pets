// Sculpted pets (js/sculpt.js): runtime-generated seamless skins for all
// six hero pets, primitive model as fallback for the rest. Geometry is
// built in Node here (no DOM/WebGL); the look itself is screenshot-QA'd
// via tools/sculpt-preview.html / tools/sculpt-render.mjs.

import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from '../vendor/three.module.js';
import {
  PRIM_SPECS, PLANNED_SCULPT_SPECS, SCULPT_BUDGET, hasSculpt, sculptMetadata,
  shellPlan, buildSculpt, loadSculpts, applySculpt, sculptCacheSize,
  markingMix, sculptVertexShade, warpSculptPoint, lidPose,
} from '../js/sculpt.js';
import { SCULPT_BUDGET as CANONICAL_BUDGET, BISCUIT_TURNAROUND } from '../js/sculpt-specs.js';
import { findPet } from '../js/pets.js';

const REGIONS = ['head:fur', 'head:dark', 'head:inner', 'head:belly',
  'belly:fur', 'belly:belly', 'belly:limb', 'feet:limb', 'tail:fur', 'tail:belly'];

// A pet3d-shaped fake model: same joint layout buildModel returns.
function fakeModel() {
  const group = (parent, pos = [0, 0, 0]) => {
    const g = new THREE.Group();
    g.position.set(...pos);
    parent.add(g);
    return g;
  };
  const proxy = (parent) => parent.add(new THREE.Mesh(
    new THREE.SphereGeometry(0.5, 8, 6),
    new THREE.MeshStandardMaterial({ color: '#888888' }),
  ));
  const root = new THREE.Group();
  const torso = group(root);
  proxy(torso);
  const head = group(root, [0, 2.0, 0]);
  head.scale.setScalar(1.03);
  proxy(head);
  const armL = group(torso, [-0.74, 1.72, 0.05]);
  const armR = group(torso, [0.74, 1.72, 0.05]);
  proxy(armL); proxy(armR);
  const tail = group(root, [0, 0.75, -0.65]);
  proxy(tail);
  const ears = [-1, 1].map((s) => {
    const ear = group(head, [s * 0.88, 1.05, 0.05]);
    ear.rotation.z = s * 0.22;
    ear.userData.rest = s * 0.22;
    proxy(ear);
    return ear;
  });
  const paintable = {};
  for (const region of REGIONS) {
    paintable[region] = Object.assign(
      new THREE.MeshStandardMaterial({ color: '#ffffff' }),
      { userData: { original: '#ffffff' } },
    );
  }
  const wardrobeItem = group(head, [0, 1.6, 0]);
  return {
    root, head, torso, armL, armR, tail, ears, paintable,
    wardrobe: { head: { partyhat: wardrobeItem }, eyes: {}, neck: {} },
    hideable: [],
  };
}

const springs = (overrides = {}) => ({
  mouth: { x: 0 }, eyes: { x: 1 }, eyeSize: { x: 1 },
  pupilX: { x: 0 }, pupilY: { x: 0 }, ...overrides,
});

test('sculpt: all six hero pets are sculpted; the rest keep the fallback', () => {
  assert.deepEqual(Object.keys(PRIM_SPECS).sort(),
    ['bunny', 'cat', 'dog', 'fox', 'panda', 'tangelo']);
  // One canonical budget/spec split: sculpt.js imports the budget and the
  // planned design specs from sculpt-specs.js instead of duplicating them.
  assert.equal(SCULPT_BUDGET, CANONICAL_BUDGET);
  assert.deepEqual(Object.keys(PLANNED_SCULPT_SPECS).sort(),
    ['bunny', 'cat', 'fox', 'panda', 'tangelo']);
  assert.equal(sculptMetadata('dog').buildable, true);
  assert.equal(sculptMetadata('cat').buildable, true, 'Miso prim spec merged');
  assert.equal(sculptMetadata('cat').planned.id, 'cat');
  for (const id of ['dog', 'cat', 'bunny', 'panda', 'fox', 'tangelo']) {
    assert.equal(hasSculpt(id), true, id);
    // Per-pet face fields the face builder reads (no dog-style defaults).
    const { face } = PRIM_SPECS[id];
    assert.match(face.noseColor, /^#[0-9a-f]{6}$/i, `${id} noseColor`);
    assert.equal(face.noseScale.length, 3, `${id} noseScale`);
    assert.ok(REGIONS.includes(face.lid), `${id} lid region ${face.lid}`);
    assert.match(face.irisGlow, /^#[0-9a-f]{6}$/i, `${id} irisGlow`);
    assert.equal(face.blush.length, 3, `${id} blush position`);
    assert.ok(Number.isInteger(face.whiskers), `${id} whiskers`);
  }
  // Whiskers on cats only (turnarounds: none on Rusty/Clover); panda dark lids.
  assert.ok(PRIM_SPECS.cat.face.whiskers > 0 && PRIM_SPECS.tangelo.face.whiskers > 0);
  assert.equal(PRIM_SPECS.fox.face.whiskers, 0);
  assert.equal(PRIM_SPECS.bunny.face.whiskers, 0);
  assert.equal(PRIM_SPECS.dog.face.whiskers, 0);
  assert.equal(PRIM_SPECS.panda.face.whiskers, 0);
  assert.equal(PRIM_SPECS.panda.face.lid, 'head:dark');
  // pets.js palettes are synced to the turnarounds (2026-12-30):
  // Miso warm grey with golden iris in both places.
  assert.equal(findPet('cat').colors.fur, '#b3aca4', 'pets.js Miso warm grey (synced)');
  assert.equal(findPet('cat').colors.iris, '#9a6b14', 'pets.js Miso golden iris (synced)');
  assert.equal(PRIM_SPECS.cat.face.iris, '#9a6b14', 'sculpt Miso golden eyes');
  for (const id of ['monkey', 'penguin', 'unicorn']) {
    assert.equal(hasSculpt(id), false, id);
    assert.equal(buildSculpt(id), null, id);
    assert.equal(applySculpt(findPet(id), fakeModel()), false, id);
  }
  assert.equal(applySculpt(null, fakeModel()), false);
  assert.equal(applySculpt(findPet('dog'), null), false);
});

test('sculpt: shell plan is conservative and inside the drawn-triangle budget', () => {
  assert.deepEqual(shellPlan({ cores: 4 }), { shells: 2, cell: 0.095 });
  assert.deepEqual(shellPlan({ cores: 8, memory: 2 }), { shells: 2, cell: 0.095 });
  assert.deepEqual(shellPlan({ cores: 8, dpr: 2 }), { shells: 6, cell: 0.087 });
  assert.deepEqual(shellPlan({}), { shells: 4, cell: 0.087 });
  // Budget counted as drawn: every shell redraws the skin, so drawn =
  // skin x (shells + 1). Every tier must fit the canonical budget.
  for (const plan of [shellPlan({ cores: 4 }), shellPlan({}), shellPlan({ cores: 8, dpr: 2 })]) {
    const skin = buildSculpt('dog', { cell: plan.cell }).stats.triangles;
    assert.ok(skin <= SCULPT_BUDGET.maxSkinTriangles, `skin ${skin} at cell ${plan.cell}`);
    assert.ok(plan.shells <= SCULPT_BUDGET.maxFurShells, `shells ${plan.shells}`);
    // Biscuit's larger quadruped skin caps at 5 shells (spec.maxShells),
    // so the high tier draws skin x 6, not skin x 7.
    const shells = Math.min(plan.shells, PRIM_SPECS.dog.maxShells ?? plan.shells);
    const drawn = skin * (shells + 1);
    assert.ok(drawn <= SCULPT_BUDGET.maxDrawnTriangles,
      `drawn ${drawn} (skin ${skin} x ${shells + 1} layers) over budget`);
  }
});

test('sculpt: generated geometry is a closed, hero-proportioned skin', () => {
  const sculpt = buildSculpt('dog', { cell: 0.08 });
  const { geometry, stats } = sculpt;
  assert.ok(stats.vertices > 10_000 && stats.triangles > 20_000);
  const bounds = stats.bounds;
  // Feet planted, crown near the primitive pet's, ears the widest part.
  assert.ok(bounds.min.y > -0.12 && bounds.min.y < 0.02, `feet ${bounds.min.y}`);
  assert.ok(bounds.max.y > 3.7 && bounds.max.y < 4.0, `crown ${bounds.max.y}`);
  assert.ok(bounds.max.x > 1.25 && bounds.max.x < 1.45, `ear span ${bounds.max.x}`);
  assert.ok(Math.abs(bounds.min.x + bounds.max.x) < 0.05, 'symmetric');
  assert.ok(bounds.max.z > 0.95 && bounds.max.z < 1.2, `muzzle ${bounds.max.z}`);
  // Indexed, shared vertices (smooth shading/skinning), valid indices.
  const index = geometry.index.array;
  assert.equal(index.length, stats.triangles * 3);
  for (let i = 0; i < index.length; i += 997) assert.ok(index[i] < stats.vertices);
  // Deterministic: same spec + cell, same skin (cached object).
  assert.equal(buildSculpt('dog', { cell: 0.08 }), sculpt);
});

test('Biscuit: quadruped cream puppy matching the turnaround', () => {
  const spec = PRIM_SPECS.dog;
  // Palette/iris from BISCUIT_TURNAROUND (cream, gold ears, brown iris).
  assert.equal(spec.palette['head:fur'], BISCUIT_TURNAROUND.palette.fur);
  assert.equal(spec.palette['head:dark'], BISCUIT_TURNAROUND.palette.dark, 'gold floppy ears');
  assert.equal(spec.palette['head:inner'], BISCUIT_TURNAROUND.palette.inner);
  assert.equal(spec.palette['head:belly'], BISCUIT_TURNAROUND.palette.belly);
  assert.equal(spec.face.iris, BISCUIT_TURNAROUND.palette.iris);
  assert.equal(spec.face.noseColor, BISCUIT_TURNAROUND.palette.nose);
  assert.deepEqual(findPet('dog').colors, BISCUIT_TURNAROUND.palette, 'pets.js synced');
  // Front legs are the arm joints, sculpted vertical (bind = idle);
  // hind legs ride the torso; tail curves up behind the rump.
  assert.equal(spec.face.armBind, 0.35, 'bind equals the idle arm angle');
  const armPrims = spec.prims.filter((p) => p.joint === 'armL' || p.joint === 'armR');
  assert.ok(armPrims.length >= 8, 'two chunky front legs with paws/toes');
  const hindPrims = spec.prims.filter((p) => p.joint === 'torso' && p.region === 'feet:limb');
  assert.equal(hindPrims.length, 2, 'two hind paws on the torso joint');
  const tailPrims = spec.prims.filter((p) => p.joint === 'tail');
  assert.ok(tailPrims.some((p) => (p.c?.[1] ?? p.b?.[1]) > 3 && (p.c?.[2] ?? p.b?.[2]) < -2),
    'tail tip up behind the hindquarters');
  // Geometry: horizontal body (depth >> upright depth), four paws
  // planted on the floor — front pair forward, hind pair back/wider.
  const { geometry, stats } = buildSculpt('dog', { cell: 0.087 });
  assert.ok(stats.bounds.min.z < -2.4, `rump/tail depth ${stats.bounds.min.z}`);
  assert.ok(stats.bounds.max.z > 0.95 && stats.bounds.max.z < 1.2, 'muzzle forward');
  assert.ok(stats.triangles <= SCULPT_BUDGET.maxSkinTriangles, 'skin inside budget');
  const { position } = geometry.attributes;
  const pawAt = (xSign, zLo, zHi) => {
    for (let v = 0; v < position.count; v++) {
      const x = position.getX(v), y = position.getY(v), z = position.getZ(v);
      if (y < 0.12 && Math.sign(x) === xSign && Math.abs(x) > 0.3 && z > zLo && z < zHi) return true;
    }
    return false;
  };
  for (const side of [-1, 1]) {
    assert.ok(pawAt(side, 0.3, 1.1), `front paw planted, side ${side}`);
    assert.ok(pawAt(side, -1.9, -0.8), `hind paw planted, side ${side}`);
  }
  // No upright belly column: at chest height the body runs back, so
  // skin exists far behind the head at back height.
  let backSkin = false;
  for (let v = 0; v < position.count; v++) {
    if (position.getZ(v) < -1.8 && position.getY(v) > 1.8 && position.getY(v) < 2.6) backSkin = true;
  }
  assert.ok(backSkin, 'horizontal back behind the head');
});

test('sculpt: attributes carry paint regions, fur and normalised weights', () => {
  const { geometry, regions, joints } = buildSculpt('dog', { cell: 0.08 });
  const { position, normal, colours, hair, skinIndex, skinWeight } = geometry.attributes;
  const seenRegions = new Set();
  let muzzleHair = Infinity;
  let earHair = 0;
  for (let v = 0; v < position.count; v++) {
    const x = position.getX(v), y = position.getY(v), z = position.getZ(v);
    const nl = Math.hypot(normal.getX(v), normal.getY(v), normal.getZ(v));
    assert.ok(Math.abs(nl - 1) < 0.05, `normal ${v}`);
    for (const regionIndex of [colours.getX(v), colours.getY(v)]) {
      assert.ok(regionIndex >= 0 && regionIndex < regions.length, `region ${v}`);
      seenRegions.add(regions[regionIndex]);
    }
    assert.ok(colours.getZ(v) >= 0 && colours.getZ(v) <= 255);
    assert.ok(colours.getW(v) >= 0.31 * 255 && colours.getW(v) <= 255, `shade ${v}`);
    let weightSum = 0;
    for (let slot = 0; slot < 4; slot++) {
      assert.ok(skinIndex.getComponent(v, slot) < joints.length, `joint ${v}`);
      weightSum += skinWeight.getComponent(v, slot);
    }
    assert.ok(Math.abs(weightSum - 1) < 0.01, `weights ${v}: ${weightSum}`);
    if (Math.abs(x) < 0.2 && y > 2.4 && y < 2.7 && z > 0.9) muzzleHair = Math.min(muzzleHair, hair.getW(v));
    if (Math.abs(x) > 1.2 && y > 2.4 && y < 3.0) earHair = Math.max(earHair, hair.getW(v));
  }
  // Every paintable region is actually used by the coat.
  for (const region of REGIONS) assert.ok(seenRegions.has(region), region);
  // Short muzzle fur; ears carry the longest coat, but capped: at
  // 0.8+ the shell halo read as speckle in screenshot QA.
  assert.ok(muzzleHair < 0.2, `muzzle hair ${muzzleHair}`);
  assert.ok(earHair > 0.55 && earHair < 0.75, `ear hair ${earHair}`);
});

test('sculpt: loadSculpts pre-generates and never throws', async () => {
  await loadSculpts(['dog', 'cat', 'nonsense']);
  assert.ok(buildSculpt('dog').stats.triangles > 0);
});

test('sculpt: applySculpt dresses the model, hides proxies, keeps wardrobe', () => {
  const model = fakeModel();
  const sculpt = applySculpt(findPet('dog'), model, { shells: 4, cell: 0.08 });
  assert.ok(sculpt, 'handle returned');
  assert.equal(sculpt.shells, 4);
  const skins = model.root.children.filter((c) => c.isSkinnedMesh);
  assert.equal(skins.length, 7, 'skin + 6 shell layers created (budget max)');
  assert.equal(skins.filter((s) => s.visible).length, 5, 'skin + 4 shells shown');
  assert.ok(skins.at(-1).visible, 'outermost shell survives thinning');
  // Primitive shapes moved to the proxy layer; wardrobe stays visible.
  const proxyMeshes = [];
  model.root.traverse((item) => { if (item.isMesh && item.layers.mask === 2) proxyMeshes.push(item); });
  assert.ok(proxyMeshes.length >= 6, 'proxy shapes hidden but present for taps');
  assert.equal(model.wardrobe.head.partyhat.layers.mask, 1, 'wardrobe untouched');
  // Turnaround palette landed in the paintable colours and reset originals.
  assert.equal(model.paintable['head:fur'].userData.original, '#f2ddba');
  assert.equal(`#${model.paintable['head:dark'].color.getHexString()}`, '#e3b978');
  // Bind pose = idle angle exactly: Biscuit's front legs stand vertical.
  assert.ok(Math.abs(model.armL.rotation.z + 0.35) < 1e-9);
  assert.ok(Math.abs(model.armR.rotation.z - 0.35) < 1e-9);
  // Fur tufts dressed (cheek/jaw/chest/sprout), removed on dispose.
  const tufts = [];
  model.root.traverse((item) => { if (item.name === 'fur-tuft') tufts.push(item); });
  assert.ok(tufts.length >= 5, `tufts ${tufts.length}`);
  sculpt.dispose();
  const restored = [];
  model.root.traverse((item) => { if (item.isMesh && item.layers.mask === 2) restored.push(item); });
  const tuftsAfter = [];
  model.root.traverse((item) => { if (item.name === 'fur-tuft') tuftsAfter.push(item); });
  assert.equal(tuftsAfter.length, 0, 'dispose removes fur tufts');
  assert.equal(restored.length, 0, 'dispose restores the primitive model');
  assert.equal(model.root.children.filter((c) => c.isSkinnedMesh).length, 0);
  // Dispose also restores paintable colours/originals and joint rotations.
  assert.equal(`#${model.paintable['head:fur'].color.getHexString()}`, '#ffffff');
  assert.equal(model.paintable['head:fur'].userData.original, '#ffffff');
  assert.equal(model.armL.rotation.z, 0);
  assert.equal(model.armR.rotation.z, 0);
  sculpt.dispose(); // idempotent
});

test('sculpt: applySculpt rolls back transactionally when dressing throws', () => {
  const model = fakeModel();
  model.armL.rotation.z = 0.11;
  const headChildren = model.head.children.length;
  // Fault injection: a corrupt head:dark paintable (no colour to set),
  // so applying the palette throws after proxies are hidden. (A merely
  // missing region is seeded from the palette now — see the seeding test.)
  model.paintable['head:dark'] = { userData: { original: '#ffffff' } };
  const result = applySculpt(findPet('dog'), model, { shells: 4, cell: 0.08 });
  assert.equal(result, false, 'failed dressing declines instead of half-applying');
  assert.equal(model.root.children.filter((c) => c.isSkinnedMesh).length, 0, 'skins removed');
  assert.equal(model.head.children.length, headChildren, 'jaw/eyes/face removed');
  const proxied = [];
  model.root.traverse((item) => { if (item.isMesh && item.layers.mask === 2) proxied.push(item); });
  assert.equal(proxied.length, 0, 'proxy layers restored');
  assert.equal(`#${model.paintable['head:fur'].color.getHexString()}`, '#ffffff', 'colours restored');
  assert.equal(model.paintable['head:fur'].userData.original, '#ffffff', 'originals restored');
  assert.equal(model.armL.rotation.z, 0.11, 'rotations restored');
});

test('sculpt: geometry cache is bounded', () => {
  for (const cell of [0.09, 0.085, 0.075]) buildSculpt('dog', { cell });
  assert.ok(sculptCacheSize() <= 4, `cache holds ${sculptCacheSize()} geometries`);
});

test('sculpt: update drives jaw, mouth, lids and pupils from pose springs', () => {
  const model = fakeModel();
  const sculpt = applySculpt(findPet('dog'), model, { shells: 4, cell: 0.095 });
  sculpt.update(springs());
  sculpt.update(springs({ mouth: { x: 1 }, eyes: { x: 0.05 } })); // talk + blink
  sculpt.update(springs({ mouth: { x: 2 }, eyes: { x: 5 }, eyeSize: { x: 1.4 } })); // clamped
  sculpt.update(springs({ pupilX: { x: 0.05 }, pupilY: { x: -0.03 } }));
  sculpt.dispose();
});

test('sculpt: thin walks the shell ladder down to skin only', () => {
  const model = fakeModel();
  const sculpt = applySculpt(findPet('dog'), model, { shells: 99, cell: 0.095 });
  assert.equal(sculpt.shells, 5, 'shells clamp to Biscuit\'s quadruped cap (budget maximum is 6)');
  const ladder = [sculpt.shells];
  while (sculpt.thin()) ladder.push(sculpt.shells);
  assert.deepEqual(ladder, [5, 4, 2, 0]);
  assert.equal(sculpt.thin(), false, 'no thinner than skin');
  const skins = model.root.children.filter((c) => c.isSkinnedMesh);
  assert.deepEqual(skins.map((s) => s.visible), [true, ...Array(6).fill(false)]);
  sculpt.setShells(99);
  assert.equal(sculpt.shells, 5, 'setShells clamps to the quadruped cap');
  sculpt.dispose();
});

test('sculpt: regionAt paints the coat; feel enables proxy taps', () => {
  const model = fakeModel();
  const sculpt = applySculpt(findPet('dog'), model, { shells: 2, cell: 0.08 });
  model.root.updateMatrixWorld(true);
  const raycaster = new THREE.Raycaster(
    new THREE.Vector3(0, 1.1, 8), new THREE.Vector3(0, 0, -1),
  );
  const region = sculpt.regionAt(raycaster);
  assert.ok(REGIONS.includes(region), `belly ray paints ${region}`);
  const miss = new THREE.Raycaster(
    new THREE.Vector3(9, 9, 8), new THREE.Vector3(0, 0, -1),
  );
  assert.equal(sculpt.regionAt(miss), null);
  sculpt.feel(raycaster);
  assert.ok(raycaster.layers.mask & 2, 'proxy layer enabled for tap raycasts');
  sculpt.dispose();
});

test('sculpt: missing paintable regions are seeded from the spec palette', () => {
  // Primitive models lack some sculpt regions (panda tail:fur, fox
  // head:inner, cat tail:belly...). Seeding keeps coat colour, painting
  // and reset working; dispose removes the seeded entries exactly.
  const model = fakeModel();
  delete model.paintable['tail:belly'];
  delete model.paintable['head:inner'];
  const sculpt = applySculpt(findPet('cat'), model, { shells: 2, cell: 0.095 });
  assert.ok(sculpt, 'Miso dresses despite missing regions');
  assert.equal(model.paintable['tail:belly'].userData.original,
    PRIM_SPECS.cat.palette['tail:belly']);
  assert.equal(`#${model.paintable['head:inner'].color.getHexString()}`,
    PRIM_SPECS.cat.palette['head:inner']);
  model.paintable['tail:belly'].color.set('#123456'); // painting a seeded region
  sculpt.dispose();
  assert.equal(model.paintable['tail:belly'], undefined, 'seeded region removed');
  assert.equal(model.paintable['head:inner'], undefined, 'seeded region removed');
  assert.equal(`#${model.paintable['head:fur'].color.getHexString()}`, '#ffffff',
    'pre-existing regions restored');
});

test('sculpt: marking feather is a soft smoothstep, not a hard ramp', () => {
  assert.equal(markingMix(0), 0.5);
  // Narrow feather (PR9: the wider band greyed Dumpling's black):
  // mostly saturated by 0.1, still a smoothstep, never a hard step.
  assert.ok(markingMix(0.1) > 0.85 && markingMix(0.1) < 0.97,
    `feathered at 0.1: ${markingMix(0.1)}`);
  assert.ok(markingMix(0.03) > 0.55 && markingMix(0.03) < 0.8,
    `mid-feather at 0.03: ${markingMix(0.03)}`);
  assert.ok(markingMix(-0.1) > 0.03 && markingMix(-0.1) < 0.2, 'symmetric narrow feather');
  assert.equal(markingMix(1), 1);
  assert.equal(markingMix(-1), 0);
  let prev = -1;
  for (let gap = -0.3; gap <= 0.3; gap += 0.05) {
    assert.ok(markingMix(gap) >= prev, 'monotonic');
    prev = markingMix(gap);
  }
});

test('sculpt: vertex shade occludes creases, leaves open coat bright', () => {
  // Open half-space: field is distance above the plane z=0.
  const open = sculptVertexShade((x, y, z) => z, 0, 0, 0, 0, 0, 1);
  assert.ok(open > 0.85, `open shade ${open}`);
  // A wall crowding the normal at z=0.12 (armpit/under-chin analogue).
  const crease = sculptVertexShade(
    (x, y, z) => Math.min(z, 0.12 - z), 0, 0, 0, 0, 0, 1,
  );
  assert.ok(crease < open - 0.15, `crease ${crease} vs open ${open}`);
  assert.ok(crease >= 0.3 && open <= 1.02, 'shade stays in range');
  // Real geometry: creases exist, most of the coat stays bright, and
  // no pet is systematically muddier than another (warp-safe AO).
  for (const id of ['dog', 'cat', 'bunny', 'panda', 'fox', 'tangelo']) {
    const { colours } = buildSculpt(id, { cell: 0.083 }).geometry.attributes;
    let sum = 0;
    let creaseCount = 0;
    for (let v = 0; v < colours.count; v++) {
      const shade = colours.getW(v) / 255;
      sum += shade;
      if (shade < 0.55) creaseCount++;
    }
    const mean = sum / colours.count;
    assert.ok(mean > 0.68 && mean < 0.82, `${id} mean shade ${mean}`);
    assert.ok(creaseCount / colours.count > 0.03, `${id} creases ${creaseCount}`);
  }
});

test('sculpt: body warp breaks the shared template per species', () => {
  const waist = (id) => warpSculptPoint(id, 0.8, 1.05, 0)[0];
  assert.ok(waist('bunny') < waist('cat'), 'Clover slimmer than Miso');
  assert.ok(waist('cat') < waist('dog'), 'Miso slimmer than Biscuit');
  assert.ok(waist('dog') < waist('panda'), 'Dumpling roundest');
  assert.ok(waist('fox') < waist('dog'), 'Rusty tapered waist');
  // Feet planted, crown/face heights untouched.
  for (const id of ['dog', 'cat', 'bunny', 'panda', 'fox', 'tangelo']) {
    assert.equal(warpSculptPoint(id, 0.5, 0, 0.3)[1], 0, `${id} feet`);
    assert.equal(warpSculptPoint(id, 0.4, 2.96, 0.7)[1], 2.96, `${id} eye line`);
  }
  // Rusty's cheek ruff widens, Clover's cheeks narrow.
  assert.ok(warpSculptPoint('fox', 1.0, 2.45, 0.2)[0] > 1.03);
  assert.ok(warpSculptPoint('bunny', 1.0, 2.45, 0.2)[0] < 0.99);
  assert.deepEqual(warpSculptPoint('monkey', 1, 2, 3), [1, 2, 3]);
});

test('sculpt: eyes vary by species, not one recoloured template', () => {
  const eyeScale = (id) => {
    const model = fakeModel();
    const sculpt = applySculpt(findPet(id), model, { shells: 2, cell: 0.095 });
    const eye = model.head.children.find((c) => c.userData.baseScale);
    const scale = eye?.userData.baseScale;
    sculpt.dispose();
    return scale;
  };
  const fox = eyeScale('fox');
  const bunny = eyeScale('bunny');
  const dog = eyeScale('dog');
  assert.ok(fox[0] > fox[1], `Rusty almond ${fox}`);
  assert.ok(bunny[1] > bunny[0], `Clover tall oval ${bunny}`);
  assert.deepEqual(dog, [1, 1], 'Biscuit round');
});

test('PR9: arms are separate rigid surfaces — raised arms cannot web the belly', () => {
  // Regression: the fused smooth-min skin gave belly vertices partial
  // arm weight, so a fully raised arm dragged a bat-wing sheet of
  // belly up with it on all six pets. Now body/armL/armR are separate
  // closed surfaces in one geometry; arm vertices are 100% arm joint,
  // body vertices carry no arm weight, and no triangle spans the seam.
  for (const id of ['dog', 'cat', 'tangelo', 'bunny', 'panda', 'fox']) {
    const sculpt = buildSculpt(id, { cell: 0.095 });
    assert.deepEqual(sculpt.parts.map((p) => p.name), ['body', 'armL', 'armR'], id);
    assert.ok(sculpt.parts[1].triangles > 500 && sculpt.parts[2].triangles > 500,
      `${id} closed arm surfaces`);
    const { position, skinIndex, skinWeight } = sculpt.geometry.attributes;
    const armJoint = { armL: sculpt.joints.indexOf('armL'), armR: sculpt.joints.indexOf('armR') };
    let armVerts = 0;
    for (let v = 0; v < position.count; v++) {
      for (let slot = 0; slot < 4; slot++) {
        const joint = skinIndex.getComponent(v, slot);
        const weight = skinWeight.getComponent(v, slot);
        if (joint === armJoint.armL || joint === armJoint.armR) {
          assert.ok(weight === 0 || weight === 1,
            `${id} vertex ${v} partial arm weight ${weight} (bat-wing source)`);
          if (weight === 1) armVerts++;
        }
      }
    }
    assert.ok(armVerts > 400, `${id} rigid arm vertices ${armVerts}`);
    // Simulate fully raised arms (cheer: +/-2.6 rad pose, ~2.4 rad
    // from bind) with real skinning maths and measure worst edge
    // stretch. A webbed skin stretches edges several-fold; separate
    // rigid arms stretch nothing.
    const pivots = { [armJoint.armL]: [-0.74, 1.72, 0.05], [armJoint.armR]: [0.74, 1.72, 0.05] };
    const deltas = { [armJoint.armL]: -2.4, [armJoint.armR]: 2.4 };
    const posed = new Float32Array(position.count * 3);
    for (let v = 0; v < position.count; v++) {
      const p = [position.getX(v), position.getY(v), position.getZ(v)];
      const out = [0, 0, 0];
      for (let slot = 0; slot < 4; slot++) {
        const joint = skinIndex.getComponent(v, slot);
        const weight = skinWeight.getComponent(v, slot);
        if (!weight) continue;
        let q = p;
        if (pivots[joint]) {
          const [px, py] = pivots[joint];
          const cos = Math.cos(deltas[joint]);
          const sin = Math.sin(deltas[joint]);
          q = [px + (p[0] - px) * cos - (p[1] - py) * sin,
            py + (p[0] - px) * sin + (p[1] - py) * cos, p[2]];
        }
        for (let axis = 0; axis < 3; axis++) out[axis] += weight * q[axis];
      }
      posed.set(out, v * 3);
    }
    const index = sculpt.geometry.index.array;
    const edge = (arr, a, b) => Math.hypot(
      arr[a * 3] - arr[b * 3], arr[a * 3 + 1] - arr[b * 3 + 1], arr[a * 3 + 2] - arr[b * 3 + 2]);
    let worst = 0;
    for (let i = 0; i < index.length; i += 3) {
      for (const [a, b] of [[0, 1], [1, 2], [2, 0]]) {
        const rest = edge(position.array, index[i + a], index[i + b]);
        if (rest > 1e-6) worst = Math.max(worst, edge(posed, index[i + a], index[i + b]) / rest);
      }
    }
    assert.ok(worst < 1.05, `${id} worst edge stretch fully raised: ${worst.toFixed(3)}`);
    // Paws really do end up raised, belly front stays put.
    let pawTop = -Infinity;
    for (let v = 0; v < position.count; v++) {
      const joint = skinIndex.getComponent(v, 0);
      if ((joint === armJoint.armL || joint === armJoint.armR)
        && skinWeight.getComponent(v, 0) === 1) {
        pawTop = Math.max(pawTop, posed[v * 3 + 1]);
      }
    }
    assert.ok(pawTop > 2.1, `${id} raised paw height ${pawTop.toFixed(2)}`);
  }
});

test('PR9: resting eyes fully open, closed lids flat, eyes round; no jaw spikes', () => {
  // Resting neutral encodes to ~0.9; it must saturate open, not sleepy.
  assert.ok(lidPose(0.9).upper < -1.1, `resting upper lid ${lidPose(0.9).upper}`);
  assert.equal(lidPose(0.9).t, 1);
  assert.ok(lidPose(1).upper < -1.1, 'fully open');
  // Sleepy mood (~0.5) still half-closes; blink/sleep (~0.05) closes.
  assert.ok(lidPose(0.5).t > 0.3 && lidPose(0.5).t < 0.75, `sleepy t ${lidPose(0.5).t}`);
  // Closed lids must quarter-turn over the ball's front (+Z): the old
  // 0.38/0.18 values only tilted the domes and eyes stayed wide open
  // in blink/sleep (PR9 QA, sculpt-render --eyes 0.05).
  assert.ok(lidPose(0.05).upper > 1.3, 'closed upper lid covers the ball');
  assert.ok(lidPose(0.05).lower < -1.3, 'closed lower lid covers the ball');
  assert.ok(Math.abs(lidPose(1).upper - -1.18) < 0.01, 'open upper unchanged');
  assert.ok(Math.abs(lidPose(1).lower - 0.85) < 0.01, 'open lower unchanged');
  for (const id of ['dog', 'cat', 'tangelo', 'bunny', 'panda', 'fox']) {
    const model = fakeModel();
    const sculpt = applySculpt(findPet(id), model, { shells: 2, cell: 0.095 });
    const eye = model.head.children.find((c) => c.userData.baseScale);
    const [sx, sy] = eye.userData.baseScale;
    assert.ok(Math.max(sx, sy) / Math.min(sx, sy) < 1.12, `${id} eye round ${sx}x${sy}`);
    const tufts = [];
    model.root.traverse((item) => { if (item.name === 'fur-tuft') tufts.push(item); });
    // Dumpling/Rusty/Clover: no jaw (or chest) spike tufts at all —
    // cheek tufts only for Dumpling/Clover, +chest/sprout for Rusty.
    if (id === 'panda' || id === 'bunny') assert.equal(tufts.length, 2, `${id} cheek tufts only`);
    if (id === 'fox') assert.equal(tufts.length, 4, 'fox cheek+chest+sprout, no jaw');
    sculpt.dispose();
  }
  // Review colours in the shipped palettes.
  const luminance = (hex) => {
    const n = parseInt(hex.slice(1), 16);
    return (0.299 * (n >> 16) + 0.587 * ((n >> 8) & 255) + 0.114 * (n & 255)) / 255;
  };
  assert.ok(luminance(PRIM_SPECS.bunny.palette['head:fur']) > 0.94, 'Clover near-white');
  assert.ok(luminance(PRIM_SPECS.bunny.palette['belly:fur']) > 0.92, 'Clover body near-white');
  assert.ok(luminance(PRIM_SPECS.panda.palette['head:dark']) < 0.1, 'Dumpling black not grey');
  assert.ok(luminance(PRIM_SPECS.panda.palette['belly:limb']) < 0.1, 'Dumpling arms black');
  assert.ok(luminance(findPet('bunny').colors.fur) > 0.94, 'Clover pets.js near-white');
  assert.ok(luminance(findPet('panda').colors.dark) < 0.12, 'Dumpling pets.js black');
});
