// Sculpt routing (Team B): all six sculpt pets open in the 3D sculpt
// view, the other three as plain 3D, with the emoji-free neutral
// placeholder while loading and as the fallback. The Muse-generated
// pictures/thumbnails are disconnected (rights gate). The flag, the
// swap, the fallback and the pet3d sculpt hooks
// are pinned here; the sculpt itself (js/sculpt.js) is Team A's, so its
// interface is checked, not its geometry.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as THREE from '../vendor/three.module.js';
import { resolveSculpt, mergeSculptModel, SCULPT_REQUIRED_JOINTS, qualityWindowAverage } from '../js/pet3d.js';
import { PETS, findPet } from '../js/pets.js';

const app = readFileSync(new URL('../js/app.js', import.meta.url), 'utf8');
const pet3d = readFileSync(new URL('../js/pet3d.js', import.meta.url), 'utf8');

test('routing: SCULPT_PETS routes all six sculpt pets to sculpt', () => {
  assert.match(app, /const SCULPT_PETS = new Set\(\['dog', 'cat', 'bunny', 'panda', 'fox', 'tangelo'\]\);/);
  for (const name of ['Miso', 'Clover', 'Dumpling', 'Rusty', 'Tangelo']) {
    assert.ok(app.includes(name), `flag comment names ${name} for the switch-over`);
  }
  assert.match(app, /const isSculptPet = /);
  assert.match(app, /const petViewKind = \(petToCheck\) => \(isSculptPet\(petToCheck\) \? 'sculpt-3d' : '3d'\);/);
  assert.equal(findPet('dog').name, 'Biscuit');
});

test('routing: picker paints neutral placeholders, then sculpt-canvas thumbnails', () => {
  assert.match(app, /data-pet="\$\{p\.id\}" data-view="\$\{petViewKind\(p\)\}"/);
  // First paint: emoji-free neutral silhouette in the pet's fur colour,
  // no shipped artwork and no WebGL.
  assert.match(app, /class="pet-thumb pet-thumb-placeholder" aria-hidden="true"><span class="pet-silhouette"><\/span>/);
  assert.doesNotMatch(app, /hero-art|hero-pet|assets\/pets|petThumb|createHeroPetView/);
  // Idle time: each card's thumbnail renders from that pet's own
  // sculpt/3D canvas, one pet per slice, paused while the stage is open.
  assert.match(app, /function generatePickerThumbs\(\)/);
  assert.match(app, /pet3d\.renderThumbnails\(\[p\], 240, 300, \{ sculpt: sculptMod \}\)/);
  assert.match(app, /while \(picker\.hidden\)/);
  assert.match(app, /img\.className = 'pet-thumb';/);
  assert.match(app, /placeholder\.replaceWith\(img\)/);
  assert.match(app, /keeping the neutral placeholders/);
  // three.js and the sculpt stay out of the static graph.
  assert.doesNotMatch(app, /^import[^;]*pet3d/m);
  assert.doesNotMatch(app, /^import[^;]*sculpt/m);
  assert.match(app, /import\('\.\/pet3d\.js'\)/);
  assert.match(app, /import\('\.\/sculpt\.js'\)/);
});

test('routing: sculpt load is defensive — dynamic import, loadSculpts, catch to placeholder', () => {
  assert.match(app, /async function loadSculptFor\(petToLoad, pet3d\)/);
  assert.match(app, /await mod\.loadSculpts\(\[petToLoad\.id\]\)/);
  assert.match(app, /typeof mod\.applySculpt === 'function'/);
  assert.match(app, /mod\.hasSculpt\(petToLoad\.id\)/);
  assert.match(app, /throw new Error\(`no sculpt available for/);
  // Warm on touch-down: three.js and the sculpt module,
  // but generation itself is deferred to idle time (one synchronous
  // ~250-500ms block must not jank the choose beat), and warm failures
  // warn once instead of being silently swallowed.
  const warm = app.slice(app.indexOf('function warmPet'), app.indexOf("$('pet-grid').addEventListener('pointerdown'"));
  assert.match(warm, /isSculptPet\(p\)/);
  assert.match(warm, /loadPet3d\(\)/);
  assert.match(warm, /loadSculptModule\(\)/);
  assert.doesNotMatch(warm, /hero-art|hero-pet|loadHero/);
  assert.match(warm, /requestIdleCallback\(generate/);
  assert.match(warm, /warnOnce/);
  assert.doesNotMatch(warm, /\.catch\(\(\) => \{\}\)/);
  // Adding an id alone is insufficient until a prim spec exists.
  assert.match(app, /Adding an id here alone is NOT sufficient/);
  assert.match(app, /PRIM_SPECS/);
});

test('routing: neutral placeholder first, swap to sculpt/3D, placeholder restored on failure', () => {
  assert.match(app, /function showPlaceholder\(petToShow\)/);
  assert.match(app, /view = placeholderView\(petToShow\);/);
  assert.match(app, /stage\.dataset\.view = 'placeholder';/);
  assert.match(app, /class="pet-placeholder" aria-hidden="true"/);
  const choose = app.slice(app.indexOf('function choosePet'), app.indexOf('// ---------- Audio'));
  assert.match(choose, /showPlaceholder\(pet\);/);
  assert.match(choose, /upgradeTo3d\(token, pet\);/);
  const upgrade = app.slice(app.indexOf('async function upgradeTo3d'), app.indexOf('// ---------- My day'));
  // Token guard: a late sculpt load never resurrects a changed pet.
  assert.match(upgrade, /if \(token !== viewToken\) return;/);
  // Placeholder disposed before createPetView so no stale placeholder
  // node can outlive the swap or wipe the new canvas.
  assert.ok(upgrade.indexOf('oldView?.dispose()') < upgrade.indexOf('createPetView(holder'),
    'dispose placeholder before creating the 3D view');
  assert.match(upgrade, /createPetView\(holder, petAtPick, sculpt \? \{ sculpt \} : \{\}\)/);
  // Failure inside createPetView restores the placeholder; failure
  // anywhere reports once and keeps a working pet (no silent catch).
  assert.match(upgrade, /catch \(error\) \{[\s\S]*?showPlaceholder\(petAtPick\);/);
  assert.match(upgrade, /console\.warn\([\s\S]*?keeping the neutral placeholder pet/);
  assert.match(upgrade, /stage\.dataset\.view = real\.viewKind/);
});

test('routing: swap hands over outfit, paint, game, look, reduced motion and pose', () => {
  const upgrade = app.slice(app.indexOf('async function upgradeTo3d'), app.indexOf('// ---------- My day'));
  for (const handover of [
    /view\.setOutfit\(outfit\)/,
    /view\.setPaint\(paint\)/,
    /view\.setTicker\(tick\)/,
    /applyA11y\(\); \/\/ reduced motion/,
    /view\.setLook\(currentLook\.x, currentLook\.y\)/,
    /view\.setGame\(\{ \.\.\.game\.state, fx \}\)/,
    /restorePose\(view\)/,
  ]) assert.match(upgrade, handover);
  // Pose handover: bedtime/song own the pose; actions resume mid-beat.
  const restore = app.slice(app.indexOf('function restorePose'), app.indexOf('// Load three.js'));
  assert.match(restore, /featureState\?\.bedtime[\s\S]*?'sleeping'/);
  assert.match(restore, /featureState\?\.singing[\s\S]*?'acting', 'dance'/);
  assert.match(restore, /setState\(state, detail, \{ t: elapsed \}\)/);
  assert.match(app, /stateStartedAt = performance\.now\(\);/);
  assert.match(pet3d, /setState\(state, detail = null, options = \{\}\)/);
  assert.match(pet3d, /t: Math\.max\(0, Number\(options\?\.t\) \|\| 0\)/);
});

test('routing: talk/poke/dance/feed/sleep/look/games/outfits all reach the sculpt view', () => {
  // App side: one view interface for every route.
  assert.match(app, /view\?\.setMouth\(level\)/); // talk lip-sync
  assert.match(app, /view\.pick\(e\.clientX, e\.clientY\)/); // poke zones
  assert.match(app, /holder\.addEventListener\('pointermove'/); // look at finger
  assert.match(app, /lookAt\(\(\(e\.clientX - rect\.left\)/);
  assert.match(app, /view\.setOutfit\(outfit\)/); // outfits
  assert.match(app, /view\.setGame\(/); // games
  // pet3d side: pose cases for the actions, driven by the same joints
  // the sculpt skin binds to, plus the sculpt handle following springs.
  for (const poseCase of ["case 'talking'", "case 'sleeping'", "case 'dance'", "case 'feed'", "case 'milk'"]) {
    assert.ok(pet3d.includes(poseCase), `pose has ${poseCase}`);
  }
  assert.match(pet3d, /m\.sculptHandle\.update\(S\)/);
  assert.match(pet3d, /model\.sculptHandle\?\.feel\?\.\(raycaster\)/); // poke/paint taps feel proxy shapes
  assert.match(pet3d, /model\.sculptHandle\.regionAt\(raycaster\)/); // paint regions on the skin
  assert.match(pet3d, /model\.sculptHandle\?\.thin\?\.\(\)/); // adaptive quality thins fur
  assert.match(pet3d, /model\.sculptHandle\?\.dispose\?\.\(\)/);
  assert.match(pet3d, /viewKind: model\.sculpted \? 'sculpt-3d' : '3d'/);
});

test('routing: reduced motion stays alive but calm on every route', () => {
  // pet3d: decorative amplitude scaled, breathing/blinking/look remain.
  assert.match(pet3d, /const motion = v\.reducedMotion \? 0\.22 : 1;/);
  assert.match(pet3d, /T\.eyes = 1 - \(1 - CLOSED\) \* blink;/); // blinking unscaled
  assert.match(pet3d, /T\.headRy = look\.x \* 0\.42/); // look-at-finger unscaled
  // New pure poses are wired in, reduced motion passed through (calmer, not frozen).
  for (const poseFn of ['idlePose', 'pokePose', 'dancePose', 'trampolinePose', 'talkPose', 'lagPose']) {
    assert.ok(pet3d.includes(`${poseFn}(`), `pet3d wires ${poseFn}`);
  }
  assert.match(pet3d, /dancePose\(t, \{ reducedMotion: v\.reducedMotion \}/);
  assert.match(pet3d, /trampolinePose\(t, \{ reducedMotion: v\.reducedMotion \}/);
  assert.match(pet3d, /setReducedMotion\(reduced\)/);
  // App: idle wiggle shrinks, confetti already suppressed, swap reapplies a11y.
  assert.match(app, /const sway = reducedMotion\(\) \? 0\.3 : 0\.75;/);
  assert.match(app, /attempt\(\(\) => view\?\.setReducedMotion\(a11y\.reducedMotion \? true : null\)\)/);
});

test('resolveSculpt: every promised container shape, and honest nulls', () => {
  const parts = { root: new THREE.Group() };
  const builder = () => parts;
  assert.equal(resolveSculpt({ dog: parts }, 'dog'), parts);
  assert.equal(resolveSculpt(new Map([['dog', builder]]), 'dog'), builder);
  assert.equal(resolveSculpt([{ id: 'dog', sculpt: parts }], 'dog'), parts);
  assert.equal(resolveSculpt({ sculpts: { dog: parts } }, 'dog'), parts);
  assert.equal(resolveSculpt(parts, 'dog'), parts);
  assert.equal(resolveSculpt(builder, 'dog'), builder);
  assert.equal(resolveSculpt({ getSculpt: (id) => (id === 'dog' ? parts : null) }, 'dog'), parts);
  const mod = { applySculpt() {}, buildSculpt() {}, loadSculpts() {} };
  assert.equal(resolveSculpt(mod, 'dog'), mod, 'sculpt.js module wins over its buildSculpt export');
  assert.equal(resolveSculpt({ dog: parts }, 'cat'), null);
  assert.equal(resolveSculpt(null, 'dog'), null);
  assert.equal(resolveSculpt({}, 'dog'), null);
  assert.equal(resolveSculpt(undefined, 'dog'), null);
});

test('sculpt.js interface: loadSculpts + applySculpt + hasSculpt for all six', async () => {
  const mod = await import('../js/sculpt.js');
  assert.equal(typeof mod.loadSculpts, 'function');
  assert.equal(typeof mod.applySculpt, 'function');
  assert.equal(typeof mod.hasSculpt, 'function');
  for (const id of ['dog', 'cat', 'bunny', 'panda', 'fox', 'tangelo']) {
    assert.equal(mod.hasSculpt(id), true, `${id} has a sculpt to route to`);
  }
  assert.equal(resolveSculpt(mod, 'dog'), mod);
});

// A pet3d-shaped built-in model, minimal but complete enough for the
// merge to borrow wardrobe/bath/meal/gloves/props from.
function fakeBase() {
  const group = (parent, pos = [0, 0, 0], zone) => {
    const g = new THREE.Group();
    g.position.set(...pos);
    if (zone) g.userData.zone = zone;
    parent?.add(g);
    return g;
  };
  const root = group(null);
  const torso = group(root, [0, 0, 0], 'belly');
  const head = group(root, [0, 2, 0], 'head');
  const armL = group(torso, [-0.74, 1.72, 0]);
  const armR = group(torso, [0.74, 1.72, 0]);
  const tail = group(root, [0, 0.75, -0.65], 'tail');
  const wardrobe = {
    head: { partyhat: group(head, [0, 1.58, 0]) },
    eyes: { shades: group(head, [0, 0.98, 0.9]) },
    neck: { bow: group(root, [0, 1.93, 0.56]) },
  };
  const bathZone = (parent) => ({
    dirt: [group(parent)], foam: [group(parent)], drops: [group(parent)],
  });
  const bath = { head: bathZone(head), belly: bathZone(torso) };
  const meal = group(armR, [0, -1.02, 0.08]);
  const glass = group(armR, [0, -1, 0.08]);
  const milk = group(glass);
  const cream = group(head, [0, 0.8, 0.8]);
  const moustache = group(head);
  const crumbs = [group(root)];
  const gloves = [group(armL), group(armR)];
  const stars = [group(root)];
  const props = group(null);
  const mouth = group(head, [0, 0.4, 0.97]);
  const tongue = group(mouth);
  const teeth = [group(mouth)];
  const smile = group(head);
  const washing = Object.values(bath).flatMap((p) => [...p.dirt, ...p.foam, ...p.drops]);
  return {
    root, props, head, torso, armL, armR, tail,
    eyes: [], pupils: [], lids: [], brows: [], cheeks: [], whiskers: [], ears: [],
    bellyPatch: group(torso), chestPatch: group(torso),
    mouth, smile, tongue, teeth, noseMesh: null,
    cream, wardrobe, bath, bathEntries: Object.entries(bath),
    P: { stars, gloves }, paintable: {}, meal, crumbs, glass, milk, moustache,
    hideable: [...props.children, ...stars, ...gloves, ...crumbs, ...washing, cream, meal, glass, moustache],
  };
}

function fakeSculptParts() {
  const root = new THREE.Group();
  const torso = new THREE.Group();
  torso.scale.set(1.2, 1.1, 1.2); // sculpt proportions pose() must preserve
  const head = new THREE.Group();
  head.position.set(0, 2.1, 0); // not the plush 2.0: rest must be captured
  const armL = new THREE.Group(); armL.position.set(-0.7, 1.7, 0);
  const armR = new THREE.Group(); armR.position.set(0.7, 1.7, 0);
  const tail = new THREE.Group(); tail.position.set(0, 0.8, -0.6);
  root.add(torso, head, tail);
  torso.add(armL, armR);
  const bodyMesh = new THREE.Mesh(
    new THREE.SphereGeometry(0.8),
    new THREE.MeshStandardMaterial({ color: '#eacb98' }),
  );
  torso.add(bodyMesh);
  const headMesh = new THREE.Mesh(
    new THREE.SphereGeometry(0.9),
    new THREE.MeshStandardMaterial({ color: '#eccf9e' }),
  );
  head.add(headMesh);
  return { root, head, torso, armL, armR, tail, bodyMesh, headMesh };
}

test('mergeSculptModel: sculpt body, borrowed wardrobe/bath/meal/gloves, zones, rests', () => {
  const base = fakeBase();
  const parts = fakeSculptParts();
  const m = mergeSculptModel(base, parts, findPet('dog'));
  assert.equal(m.sculpted, true);
  assert.equal(m.root, parts.root);
  assert.equal(m.head, parts.head);
  // Poke zones tagged even though the sculpt forgot them.
  assert.equal(m.head.userData.zone, 'head');
  assert.equal(m.torso.userData.zone, 'belly');
  assert.equal(m.tail.userData.zone, 'tail');
  // Borrowed systems reparented onto sculpt joints.
  assert.equal(m.wardrobe.head.partyhat.parent, m.head);
  assert.equal(m.wardrobe.eyes.shades.parent, m.head);
  assert.equal(m.wardrobe.neck.bow.parent, m.root);
  assert.equal(m.bath.head.dirt[0].parent, m.head);
  assert.equal(m.bath.belly.dirt[0].parent, m.torso);
  assert.equal(m.meal.parent, m.armR);
  assert.equal(m.glass.parent, m.armR);
  assert.equal(m.cream.parent, m.head);
  assert.equal(m.P.gloves[0].parent, m.armL);
  assert.equal(m.P.gloves[1].parent, m.armR);
  assert.equal(m.props, base.props, 'game props borrowed whole');
  // No face joints exposed: built-in mouth/smile borrowed so talk shows.
  assert.equal(m.mouth, base.mouth);
  assert.equal(m.mouth.parent, m.head);
  assert.equal(m.smile.parent, m.head);
  // Rest transforms captured, not flattened to plush proportions.
  assert.equal(m.headRestY, 2.1);
  assert.equal(m.torsoRestScale.x, 1.2);
  // Lone breathing patches dropped as a pair (pose() needs both or none).
  assert.equal(m.bellyPatch, null);
  assert.equal(m.chestPatch, null);
});

test('mergeSculptModel: derived paint regions tint and restore exactly', () => {
  const parts = fakeSculptParts();
  const m = mergeSculptModel(fakeBase(), parts, findPet('dog'));
  assert.ok(m.paintable['head:fur'], 'head paint region derived');
  assert.ok(m.paintable['belly:fur'], 'belly paint region derived');
  assert.equal(parts.headMesh.userData.paint, 'head:fur');
  const original = parts.headMesh.material;
  m.paintable['head:fur'].apply('#ff0000');
  assert.equal(`#${parts.headMesh.material.color.getHexString()}`, '#ff0000');
  assert.notEqual(parts.headMesh.material, original, 'tint is a clone, original kept');
  m.paintable['head:fur'].restore();
  assert.equal(parts.headMesh.material, original, 'restore puts the exact material back');
  assert.equal(`#${parts.headMesh.material.color.getHexString()}`, '#eccf9e');
});

test('mergeSculptModel: builders accepted, missing joints throw for placeholder fallback', () => {
  const dog = findPet('dog');
  const viaBuilder = mergeSculptModel(fakeBase(), (pet, THREE_) => {
    assert.equal(pet.id, 'dog');
    assert.equal(THREE_, THREE);
    return fakeSculptParts();
  }, dog);
  assert.equal(viaBuilder.sculpted, true);
  // Builder invoked exactly once, documented (pet, THREE) order only:
  // no swapped-argument retry running builder side effects twice.
  let calls = 0;
  assert.throws(() => mergeSculptModel(fakeBase(), () => {
    calls += 1;
    throw new Error('builder boom');
  }, dog), /builder boom/);
  assert.equal(calls, 1, 'builder invoked once even when it throws');
  assert.deepEqual(SCULPT_REQUIRED_JOINTS, ['root', 'head', 'torso', 'armL', 'armR', 'tail']);
  const incomplete = fakeSculptParts();
  delete incomplete.tail;
  assert.throws(() => mergeSculptModel(fakeBase(), incomplete, dog), /missing joints: tail/);
  assert.throws(() => mergeSculptModel(fakeBase(), () => null, dog), /sculpt builder/);
  // pet3d turns a declined/missing sculpt into a throw app.js catches.
  assert.match(pet3d, /throw new Error\(`no sculpt available for \$\{pet\.id\}`\)/);
  assert.match(pet3d, /throw new Error\(`sculpt declined for \$\{pet\.id\}`\)/);
  assert.match(pet3d, /const handle = sculpt\.applySculpt\(pet, model, options\.sculptOptions \?\? \{\}\)/);
  // createPetView cleans up renderer/resources when construction throws,
  // and fur thinning is independent of the DPR floor.
  assert.match(pet3d, /for \(const dispose of disposers\.reverse\(\)\)/);
  assert.match(pet3d, /renderer\.forceContextLoss\(\)/);
  assert.match(pet3d, /else if \(average > 21\) \{[\s\S]*?sculptHandle\?\.thin/);
  // No silent catches in the sculpt path.
  assert.doesNotMatch(pet3d, /catch \{\s*\/\/ A getter/);
});

test('routing: adaptive quality triggers below ~4fps, not just above it', () => {
  // QA fail regression: the frame loop reset its sampling window on
  // every gap >250ms, so a device rendering under ~4fps never completed
  // a window and thin()/DPR step-down never fired. Repeated long gaps
  // must complete slow windows; one lone gap (hidden tab returning)
  // must not.
  const drive = (gaps) => {
    const state = { last: 0, since: 0, frames: 0, longGaps: 0 };
    let now = 0;
    return gaps.map((gap) => qualityWindowAverage(state, now += gap));
  };
  // 300ms frames (~3.3fps): a slow average every second frame, forever.
  assert.deepEqual(drive([300, 300, 300, 300]), [null, 300, null, 300]);
  // 1fps and slower still trigger (no lower dead zone).
  assert.deepEqual(drive([1000, 1000, 1000, 1000]), [null, 1000, null, 1000]);
  assert.deepEqual(drive([2500, 2500]), [null, 2500]);
  // One 5s hidden-tab gap, then healthy 16ms frames: no slow window,
  // and the next completed window reports the healthy average.
  const afterTab = drive([5000, ...Array(70).fill(16)]);
  assert.ok(afterTab.every((avg) => avg === null || avg < 21),
    `tab return must not step quality down (${afterTab.filter(Boolean)})`);
  assert.ok(afterTab.some((avg) => avg !== null), 'healthy window still completes');
  // Ordinary slow-but-sampling rates keep working through the window.
  const hundredMs = drive(Array(12).fill(100));
  assert.ok(hundredMs.some((avg) => avg !== null && avg > 90 && avg < 110),
    `100ms frames average out (${hundredMs.filter(Boolean)})`);
  const fast = drive(Array(70).fill(16));
  assert.ok(fast.some((avg) => avg !== null && avg > 13 && avg < 21),
    `16ms frames average out (${fast.filter(Boolean)})`);
  // The frame loop actually routes through the sampler (thin/DPR/shadow
  // branches below it are unchanged and pinned above).
  assert.match(pet3d, /const average = qualityWindowAverage\(qualityWindow, now\);/);
  assert.doesNotMatch(pet3d, /if \(gap > 250\) \{ \/\/ tab hidden/);
});
