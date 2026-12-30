// Stage lighting / backdrop (PO reject: flat frontal washout, pale pets
// dissolving into the wall, floating contact shadow, garden frame round
// an indoor room). pet3d scales actions.js sceneLighting() values; these
// tests pin the contrast direction so the wash cannot creep back.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { STAGE_LIGHTING, palePetAmount, stageFog } from '../js/pet3d.js';
import { sceneLighting } from '../js/actions.js';
import { findPet } from '../js/pets.js';

const pet3d = readFileSync(new URL('../js/pet3d.js', import.meta.url), 'utf8');
const styles = readFileSync(new URL('../styles.css', import.meta.url), 'utf8');

test('stage: ambient terms are cut, key and rim carry the modelling', () => {
  // Every wash term below its base value, every modelling term above.
  assert.ok(STAGE_LIGHTING.fillIntensity < 0.5, 'frontal fill cut hard');
  assert.ok(STAGE_LIGHTING.hemiIntensity < 0.7, 'hemisphere wash cut');
  assert.ok(STAGE_LIGHTING.envIntensity < 0.7, 'white studio env cut');
  assert.ok(STAGE_LIGHTING.materialEnv < 0.75, 'per-material env softened');
  assert.ok(STAGE_LIGHTING.keyIntensity > 1, 'key strengthened');
  assert.ok(STAGE_LIGHTING.rimIntensity > 1.2, 'rim strengthened');
  assert.ok(STAGE_LIGHTING.kickerRatio > 0 && STAGE_LIGHTING.kickerRatio < 1, 'second rim is the weaker one');
  assert.ok(STAGE_LIGHTING.keyWarmth > 0, 'key warmed');
  // Day rig after scaling: directional (key+rim) dominates ambient
  // (fill+hemi+env) by a wide margin — the old rig was near parity.
  const day = sceneLighting('day');
  const directional = day.keyIntensity * STAGE_LIGHTING.keyIntensity
    + day.rimIntensity * STAGE_LIGHTING.rimIntensity;
  const ambient = day.fillIntensity * STAGE_LIGHTING.fillIntensity
    + day.hemiIntensity * STAGE_LIGHTING.hemiIntensity
    + day.envIntensity * STAGE_LIGHTING.envIntensity;
  assert.ok(directional > ambient * 4, `directional ${directional.toFixed(2)} vs ambient ${ambient.toFixed(2)}`);
});

test('stage: pale pets are detected for rim/backdrop boost, dark pets are not', () => {
  const pale = (id) => palePetAmount(findPet(id).colors);
  assert.ok(pale('panda') > 0.8, `Dumpling near-white (${pale('panda')})`);
  assert.ok(pale('unicorn') > 0.8, `Sparkle near-white (${pale('unicorn')})`);
  assert.ok(pale('bunny') > 0.5, `Clover cream (${pale('bunny')})`);
  assert.ok(pale('dog') > pale('cat'), 'Biscuit cream (turnaround) paler than Miso grey');
  assert.ok(pale('dog') > 0.5, `Biscuit cream gets the rim boost (${pale('dog')})`);
  assert.ok(pale('penguin') < 0.15, `Pebble navy gets no boost (${pale('penguin')})`);
  assert.equal(palePetAmount(null), 0);
  assert.equal(palePetAmount({}), 0);
  for (const id of ['cat', 'dog', 'bunny', 'panda', 'fox', 'tangelo', 'monkey', 'penguin', 'unicorn']) {
    assert.ok(pale(id) >= 0 && pale(id) <= 1, `${id} within 0..1`);
  }
});

test('stage: key is side-on, rims flank from behind, fill is a low bounce', () => {
  assert.match(pet3d, /key\.position\.set\(-6\.2, 6\.4, 3\.4\)/, 'key low and window-side, not high/frontal');
  assert.match(pet3d, /rim\.position\.set\(5\.2, 4\.6, -4\.2\)/, 'cool rim side-back');
  assert.match(pet3d, /kicker\.position\.set\(-5\.5, 3\.8, -4\.5\)/, 'warm kicker key-side back');
  assert.match(pet3d, /fill\.position\.set\(4\.2, 1\.4, 5\.5\)/, 'fill low like floor bounce');
  assert.match(pet3d, /key\.shadow\.normalBias = 0\.045/, 'fur shells do not self-shadow into speckle');
  assert.match(pet3d, /mode !== 'night'.*keyWarmth/s, 'night key stays cool');
});

test('stage: contact shadow is anchored under the feet, not centred behind them', () => {
  assert.match(pet3d, /\[2\.1, 1\.7, 0\.58, 0\.025, 0, 0\.3\]/, 'core shifted forward under belly/feet');
  assert.match(pet3d, /\[-0\.42, 0\.48\]|\[1\.05, 0\.85, 0\.5, 0\.032, -0\.42, 0\.48\]/, 'left foot pad');
  assert.match(pet3d, /\[1\.05, 0\.85, 0\.5, 0\.032, 0\.42, 0\.48\]/, 'right foot pad');
  assert.match(pet3d, /patch\.renderOrder = 1/, 'shadow draws above rug/floor');
});

test('stage: backdrop pool separates pale pets indoors, garden deepens outdoors', () => {
  assert.match(pet3d, /room\.halo\.visible = indoorish/, 'halo indoors only');
  assert.match(pet3d, /0\.2 \+ 0\.3 \* \(rig\.pale/, 'halo strength follows paleness');
  assert.match(pet3d, /rimBoost = 1 \+ 0\.55 \* \(rig\.pale/, 'rim boost follows paleness');
  // Fog is per-scene now: near/warm indoors, restored 17–36 with no
  // deepen outdoors (the old single range greyed the garden games).
  assert.deepEqual(stageFog('room', 'day'), { near: 13, far: 30, deepen: 0.32, sky: 0 }, 'indoor depth fog');
  assert.deepEqual(stageFog('park', 'day'), { near: 17, far: 36, deepen: 0, sky: 0.55 }, 'outdoor fog does not grey');
  assert.deepEqual(stageFog('pitch', 'day'), stageFog('park', 'day'), 'football is outdoors too');
});

test('stage: CSS room/park frames match the 3D scenes, grade is directional', () => {
  assert.match(styles, /\[data-scene="room"\][^{]*\{[^}]*linear-gradient\(#e2d3b4/, 'room frame is interior cream/oak');
  assert.match(styles, /\[data-scene="park"\][^{]*\{[^}]*linear-gradient\(#7cab54/, 'park frame stays garden');
  assert.doesNotMatch(styles, /linear-gradient\(rgb\(255 196 110 \/ 0\.10\), transparent 34%/, 'no flat top wash over the pet');
  assert.match(styles, /radial-gradient\(ellipse 55% 42% at 6% 12%, rgb\(255 205 130/, 'window light rakes from the left');
  // Load-bearing scene meeting line untouched.
  assert.match(styles, /\.sky \{ top: -50vh; bottom: 24%; \}/);
  assert.match(styles, /\.ground \{ top: 76%; bottom: -50vh; \}/);
});

test('stage: halo fade is a real alphaMap gradient, not a hard rectangle', () => {
  // alphaMap reads the green channel: white -> transparent-white is
  // constant there and cut the halo off at the plane edge (PO).
  assert.doesNotMatch(pet3d, /addColorStop\(1, 'rgba\(255,255,255,0\)'\)/, 'no constant-green fade');
  assert.match(pet3d, /grad\.addColorStop\(1, '#000000'\)/, 'fade reaches black (alpha 0) at edge');
  assert.match(pet3d, /alphaMap: fadeTex/, 'halo/AO/shaft share the corrected fade');
});
