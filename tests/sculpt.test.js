// The sculpted pet's file must hold what js/sculpt.js needs to move, paint and draw it.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, statSync } from 'node:fs';
import { readGlb } from '../js/sculpt.js';

const file = readFileSync('models/biscuit.glb');
const model = readGlb(file.buffer.slice(file.byteOffset, file.byteOffset + file.byteLength));
const count = model.attributes.POSITION.array.length / 3;

test('sculpt: every joint the pet is animated by is there', () => {
  assert.deepEqual(model.joints.map((joint) => joint.name),
    ['root', 'torso', 'head', 'jaw', 'armL', 'armR', 'tail', 'earL', 'earR']);
});

test('sculpt: every point has its full set of data, and triangles use real points', () => {
  for (const [name, { array, size }] of Object.entries(model.attributes)) assert.equal(array.length, count * size, name);
  assert.equal(model.index.length % 3, 0);
  assert.ok(model.index.every((i) => i < count));
  assert.ok(model.attributes.POSITION.array.every(Number.isFinite));
});

test('sculpt: joint weights add up and point at real joints', () => {
  const { JOINTS_0, WEIGHTS_0 } = model.attributes;
  for (let i = 0; i < count; i++) {
    const at = i * 4;
    assert.equal(WEIGHTS_0.array.slice(at, at + 4).reduce((a, b) => a + b), 255);
    for (let n = at; n < at + 4; n++) assert.ok(JOINTS_0.array[n] < model.joints.length);
  }
});

test('sculpt: colours name real regions, all of them in use', () => {
  const { array } = model.attributes._COLOURS;
  const used = new Set();
  for (let i = 0; i < count; i++) used.add(array[i * 4]).add(array[i * 4 + 1]);
  assert.ok([...used].every((region) => region < model.regions.length));
  for (const region of ['head:fur', 'head:dark', 'head:belly', 'belly:fur', 'belly:belly', 'belly:limb', 'feet:limb', 'tail:fur', 'tail:belly', 'mouth', 'nose', 'tongue']) {
    assert.ok(used.has(model.regions.indexOf(region)), region);
  }
});

test('sculpt: the file is small, cached for offline use and copied into the Android app', () => {
  assert.ok(statSync('models/biscuit.glb').size < 1024 * 1024);
  assert.match(readFileSync('sw.js', 'utf8'), /'models\/biscuit\.glb'/);
  assert.match(readFileSync('scripts/build-web.js', 'utf8'), /'models'/);
});

test('sculpt: a file that is not a model is refused', () => {
  assert.throws(() => readGlb(new ArrayBuffer(64)));
});
