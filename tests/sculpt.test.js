// The six picture-sheet pets (js/sculpt.js + models/<id>/). Runs on the
// shipped files in Node, without WebGL; the look itself is checked by eye
// with tools/pets3d/preview.html.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, statSync } from 'node:fs';
import * as THREE from '../vendor/three.module.js';
import {
  SCULPT_IDS, SCULPT_BUDGET, PAINT_REGIONS, hasSculpt, shellPlan, unpack, loadSculpts, sculptLoaded, applySculpt, lidPose, armAngle,
} from '../js/sculpt.js';
import { findPet } from '../js/pets.js';

const file = (id, name) => new URL(`../models/${id}/${name}`, import.meta.url);
globalThis.fetch = async (url) => {
  const data = readFileSync(new URL(url));
  return { ok: true, json: async () => JSON.parse(data), arrayBuffer: async () => data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength) };
};
THREE.TextureLoader.prototype.loadAsync = async () => new THREE.Texture();
await loadSculpts();

const v = (x) => ({ x });
const springs = (values = {}) => Object.fromEntries(Object.entries({ mouth: 0, eyes: 1, eyeSize: 1, pupilX: 0, pupilY: 0, ...values }).map(([k, x]) => [k, v(x)]));

// The joints pet3d.js gives every pet, with a simple shape on each.
function fakeModel() {
  const group = (parent, pos = [0, 0, 0]) => {
    const g = new THREE.Group();
    g.position.set(...pos);
    parent?.add(g);
    return g;
  };
  const shape = (parent) => {
    const mesh = new THREE.Mesh(new THREE.SphereGeometry(0.3, 6, 4), new THREE.MeshStandardMaterial());
    parent.add(mesh);
    return mesh;
  };
  const root = group(null);
  const torso = group(root);
  const head = group(root, [0, 2, 0]);
  head.scale.setScalar(1.03);
  const armL = group(torso, [-0.74, 1.72, 0.05]);
  const armR = group(torso, [0.74, 1.72, 0.05]);
  const tail = group(root, [0, 0.75, -0.65]);
  const ears = [-1, 1].map((s) => group(head, [s * 0.5, 1.4, 0]));
  const proxies = [torso, head, armL, armR, tail, ...ears].map(shape);
  const hat = group(head, [0, 1.6, 0]);
  const hatShape = shape(hat);
  const gloves = [shape(armL), shape(armR)];
  const paintable = { 'head:fur': Object.assign(new THREE.MeshStandardMaterial({ color: '#abcdef' }), { userData: { original: '#abcdef' } }) };
  return {
    root, torso, head, armL, armR, tail, ears, paintable, proxies, hat, hatShape,
    wardrobe: { head: { crown: hat }, eyes: {}, neck: {} }, P: { gloves }, hideable: [...gloves],
  };
}
const pose = (model, arm = 0.35, lift = 0) => {
  model.armL.rotation.set(lift, 0, -arm);
  model.armR.rotation.set(lift, 0, arm);
};

test('the six sheet pets have bodies, the other three do not', () => {
  assert.deepEqual([...SCULPT_IDS].sort(), ['bunny', 'cat', 'dog', 'fox', 'panda', 'tangelo']);
  for (const id of SCULPT_IDS) assert.ok(hasSculpt(id) && sculptLoaded(id), id);
  for (const id of ['monkey', 'penguin', 'unicorn']) {
    assert.equal(hasSculpt(id), false);
    assert.equal(applySculpt(findPet(id), fakeModel()), false);
  }
  assert.equal(applySculpt(null, fakeModel()), false);
  assert.equal(applySculpt(findPet('dog'), null), false);
});

for (const id of SCULPT_IDS) {
  const meta = JSON.parse(readFileSync(file(id, 'pet.json')));
  const bin = readFileSync(file(id, 'pet.bin'));
  const geometry = unpack(meta, bin.buffer.slice(bin.byteOffset, bin.byteOffset + bin.byteLength));
  const { position, skinWeight, skinIndex, coat } = geometry.attributes;

  test(`${id}: download stays under 1MB and triangles inside the budget`, () => {
    const names = ['pet.json', 'pet.bin', 'coat.webp', 'lid.webp', ...(meta.lo ? ['mouth.webp'] : [])];
    const bytes = names.reduce((sum, name) => sum + statSync(file(id, name)).size, 0);
    assert.ok(bytes < 1_000_000, `${bytes} bytes`);
    assert.ok(meta.index / 3 <= SCULPT_BUDGET.maxSkinTriangles);
  });

  test(`${id}: the body is a closed skin facing outwards, standing on the floor`, () => {
    const key = (i) => [0, 1, 2].map((k) => Math.round(position.array[i * 3 + k] * 2e4)).join();
    const names = new Map();
    const welded = Array.from({ length: position.count }, (_, i) => names.get(key(i)) ?? (names.set(key(i), i), i));
    const edges = new Map();
    let volume = 0;
    const p = (i) => new THREE.Vector3().fromBufferAttribute(position, i);
    const index = geometry.index.array;
    for (let f = 0; f < index.length; f += 3) {
      const [a, b, c] = [index[f], index[f + 1], index[f + 2]];
      volume += p(a).dot(p(b).cross(p(c))) / 6;
      for (const [s, t] of [[a, b], [b, c], [c, a]]) {
        const edge = `${welded[s]}>${welded[t]}`;
        edges.set(edge, (edges.get(edge) ?? 0) + 1);
      }
    }
    let open = 0;
    for (const [edge, count] of edges) if (edges.get(edge.split('>').reverse().join('>')) !== count) open += 1;
    assert.equal(open, 0, 'no holes');
    assert.ok(volume > 1, `outward facing (${volume})`);
    assert.ok(Math.abs(meta.min[1]) < 0.02, 'feet on the floor');
    assert.ok(meta.top > 3.5 && meta.top < 5.2, `height ${meta.top}`);
  });

  test(`${id}: weights add up, and every paint region is there`, () => {
    const seen = new Set();
    for (let i = 0; i < position.count; i++) {
      const sum = [0, 1, 2, 3].reduce((total, k) => total + skinWeight.array[i * 4 + k], 0);
      if (sum !== 255) assert.fail(`vertex ${i} weighs ${sum}`);
      if (Math.max(...skinIndex.array.subarray(i * 4, i * 4 + 4)) > 6) assert.fail(`vertex ${i} joint`);
      seen.add(coat.getY(i));
    }
    PAINT_REGIONS.forEach((region, i) => assert.ok(seen.has(i), region));
  });

  test(`${id}: dressing hides the simple shapes, fits the hat, and undoes itself exactly`, () => {
    const model = fakeModel();
    const all = [];
    model.root.traverse((item) => all.push(item));
    const snap = () => JSON.stringify(all.map((item) => [item.position.toArray(), item.rotation.toArray(), item.scale.toArray(), item.layers.mask, item.children.length]));
    const before = snap();
    const paint = { ...model.paintable };
    const handle = applySculpt(findPet(id), model, { shells: 2 });
    assert.ok(handle);
    for (const proxy of model.proxies) assert.equal(proxy.layers.mask, 2, 'hidden, still there to feel taps');
    assert.equal(model.hatShape.layers.mask, 1, 'clothes stay visible');
    model.root.updateMatrixWorld(true);
    const hatY = model.hat.getWorldPosition(new THREE.Vector3()).y;
    assert.ok(Math.abs(hatY - meta.crown) < 0.25, `crown sits on the head (${hatY} vs ${meta.crown})`);
    // Each glove is on its paw however the arm is held.
    for (const [glove, side] of [[model.P.gloves[0], -1], [model.P.gloves[1], 1]]) {
      const paw = new THREE.Vector3(side * meta.joints.paw[0], meta.joints.paw[1], meta.joints.paw[2]);
      let nearest = 0;
      for (let i = 1; i < position.count; i++) {
        if (paw.distanceToSquared(new THREE.Vector3().fromBufferAttribute(position, i))
          < paw.distanceToSquared(new THREE.Vector3().fromBufferAttribute(position, nearest))) nearest = i;
      }
      const skin = model.root.children.find((item) => item.isSkinnedMesh);
      for (const [arm, lift] of [[0.35, 0], [2.4, 0], [0.45, -1], [0.8, -1.8]]) {
        pose(model, arm, lift);
        handle.update(springs());
        model.root.updateMatrixWorld(true);
        const at = skin.getVertexPosition(nearest, new THREE.Vector3()).applyMatrix4(skin.matrixWorld);
        const gap = at.distanceTo(glove.getWorldPosition(new THREE.Vector3()));
        assert.ok(gap < 0.33, `glove ${side} at ${arm}/${lift} is ${gap.toFixed(2)} from the paw`);
      }
    }
    handle.dispose();
    assert.equal(snap(), before, 'model restored');
    assert.deepEqual(model.paintable, paint);
  });
}

test('closed eyes are really closed, open eyes are open', () => {
  const shut = lidPose(0);
  assert.equal(shut.t, 0);
  assert.equal(shut.upper, shut.lower, 'lids meet');
  assert.equal(lidPose(0.06).t, 0, 'the app closes eyes to 0.06, not 0');
  assert.ok(lidPose(1).upper < -1 && lidPose(1).lower > 1);
  const model = fakeModel();
  const handle = applySculpt(findPet('cat'), model, { shells: 0 });
  const eyeParts = () => {
    let shown = 0;
    model.head.traverseVisible((item) => { if (item.isMesh && item.material.isMeshPhongMaterial) shown += 1; });
    return shown;
  };
  pose(model); handle.update(springs());
  assert.equal(eyeParts(), 4, 'two eyeballs with an iris each');
  pose(model); handle.update(springs({ eyes: 0.06 }));
  assert.equal(eyeParts(), 0, 'no eyeball behind shut lids');
});

test('arms clear the tummy when down, and come in to the mouth when lifted', () => {
  assert.ok(armAngle(-0.14) > 0.4, 'never through the tummy');
  assert.ok(armAngle(2.4) > 2.2, 'arms up stays up');
  for (let a = -0.5; a < 2.9; a += 0.1) assert.ok(armAngle(a + 0.1) > armAngle(a), 'smooth and rising');
  assert.ok(armAngle(-0.3, -2) < 0, 'food reaches the mouth');
});

test('fur layers fit the drawing budget and thin out step by step', () => {
  for (const device of [{}, { cores: 4 }, { cores: 8, dpr: 3 }, { memory: 2 }]) {
    const { shells } = shellPlan(device);
    assert.ok((shells + 1) * SCULPT_BUDGET.maxSkinTriangles <= SCULPT_BUDGET.maxDrawnTriangles);
  }
  assert.ok(shellPlan({ cores: 4 }).shells < shellPlan({}).shells);
  const handle = applySculpt(findPet('fox'), fakeModel(), { shells: 7 });
  const steps = [];
  while (handle.thin()) steps.push(handle.shells);
  assert.deepEqual(steps, [5, 3, 1, 0]);
});

test('painting and taps find the part under the finger, as posed', () => {
  const model = fakeModel();
  const handle = applySculpt(findPet('tangelo'), model, { shells: 0 });
  pose(model); handle.update(springs());
  const touch = (x, y) => handle.touch(new THREE.Raycaster(new THREE.Vector3(x, y, 10), new THREE.Vector3(0, 0, -1)));
  model.root.updateMatrixWorld(true);
  const paw = model.P.gloves[1].getWorldPosition(new THREE.Vector3()).toArray(); // gloves sit on the paws
  assert.equal(touch(0, 3.6).region, 'head:fur');
  assert.equal(touch(0, 1.2).region, 'belly:fur');
  assert.equal(touch(0.4, 0.12).region, 'feet:limb');
  assert.equal(touch(paw[0], paw[1]).region, 'belly:limb');
  assert.equal(touch(5, 5), null);
  assert.ok(touch(0, 1.2).distance < 10);
  pose(model, 2.4); handle.update(springs());
  assert.equal(touch(paw[0] + 0.12, paw[1]), null, 'the paw has moved up');
});

test('a pet that fails to dress leaves the simple model as it was', (t) => {
  t.mock.method(console, 'warn', () => {});
  const model = fakeModel();
  const children = model.root.children.length;
  Object.defineProperty(model.wardrobe, 'eyes', { get() { throw new Error('boom'); }, enumerable: false });
  assert.equal(applySculpt(findPet('dog'), model), false);
  assert.equal(model.root.children.length, children);
  for (const proxy of model.proxies) assert.equal(proxy.layers.mask, 1);
});
