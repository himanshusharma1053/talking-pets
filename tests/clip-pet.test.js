import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import {
  clipFor, clipPose, clipZone, clipsPlayable, foodAt, hasClips, headAngle, liftAt, headPoint, loadClips, mouthStep, paintTints,
} from '../js/clip-pet.js';
import { ACTIONS, CUES, REACTIONS } from '../js/actions.js';

test('every state, action and reaction has a clip that exists', async () => {
  const { clips } = await loadClips('tangelo');
  const used = new Set(['idle', 'talking', 'listening', 'playing', 'sleeping'].map((s) => clipFor(s)));
  for (const detail of Object.keys(ACTIONS)) used.add(clipFor('acting', detail));
  for (const detail of Object.keys(REACTIONS)) used.add(clipFor('reacting', detail));
  assert.deepEqual([...used].sort(), Object.keys(clips).sort(), 'no missing clip, no unused clip');
  assert.equal(clipFor('sleeping'), 'sleep');
  assert.equal(clipFor('acting', 'feed'), 'eat');
  assert.equal(clipFor('reacting', 'belly'), 'giggle');
});

test('clip files ship, stay small, and have a head position for every frame', async () => {
  const data = await loadClips('tangelo');
  let total = 0;
  for (const [name, clip] of Object.entries(data.clips)) {
    const bytes = readFileSync(clip.src);
    assert.equal(bytes.readUInt32BE(0), 0x1a45dfa3, `${name} is a WebM file`);
    total += statSync(clip.src).size;
    assert.ok(clip.pose.length > 24, name);
    for (const m of clip.pose) {
      assert.equal(m.length, 6);
      assert.ok(m.every(Number.isFinite));
      const [x, y] = headPoint(m, data.head.x, -60); // between the eyes
      assert.ok(x > 250 && x < 550 && y > 150 && y < 420, `${name}: head stays on the pet (${x}, ${y})`);
      assert.ok(Math.abs(headAngle(m)) < 30, name);
    }
    // No jump in the head's path, including where a looping clip starts again.
    const path = clip.pose.map((m) => headPoint(m, 130, -256));
    if (clip.loop) path.push(path[0]);
    for (let i = 1; i < path.length; i++) {
      assert.ok(Math.hypot(path[i][0] - path[i - 1][0], path[i][1] - path[i - 1][1]) < 45, `${name} frame ${i}`);
    }
  }
  assert.ok(total < 6_000_000, `Tangelo's clips are ${total} bytes`);
});

test('clips are saved for offline use, and only listed files ship', () => {
  const worker = readFileSync('sw.js', 'utf8');
  for (const file of readdirSync('js/clips')) assert.ok(worker.includes(`'js/clips/${file}'`), file);
});

test('actions last long enough on screen: a one-off clip ends near its action', async () => {
  const { clips, fps } = await loadClips('tangelo');
  const seconds = (c) => c.pose.length / fps / c.rate;
  assert.ok(Math.abs(seconds(clips.eat) - ACTIONS.feed.ms / 1000) < 0.4);
  assert.ok(seconds(clips.surprise) > REACTIONS.head.ms / 1000);
  assert.ok(seconds(clips.giggle) > REACTIONS.belly.ms / 1000);
});

test('mouth: silence uses the clip, louder opens wider, never past the last picture', () => {
  assert.equal(mouthStep(0), 0);
  assert.equal(mouthStep(NaN), 0);
  let before = 0;
  for (let v = 0; v <= 1; v += 0.05) { const s = mouthStep(v); assert.ok(s >= before && s <= 4); before = s; }
  assert.equal(mouthStep(1), 4);
});

test('feet stay planted while the clip does the moving; dancing still hops', () => {
  for (const state of ['idle', 'talking', 'listening', 'sleeping']) {
    assert.deepEqual(clipPose({ state, t: 0.4, time: 1.3 }), { x: 0, y: 0, rot: 0, sx: 1, sy: 1 }, state);
  }
  const lowest = Math.min(...[0.1, 0.2, 0.3].map((t) => clipPose({ state: 'acting', detail: 'dance', t, time: t }).y));
  assert.ok(lowest < -15);
});

test('the surprised clip jumps by itself and lands before a poke is over', async () => {
  for (const [state, detail] of [['reacting', 'head'], ['reacting', 'tail'], ['reacting', 'dizzy'], ['acting', 'toot'], ['acting', 'pie']]) {
    assert.equal(clipPose({ state, detail, t: 0.15, time: 0.15 }).y, 0, detail);
  }
  const { clips, fps } = await loadClips('tangelo');
  const { lift, pose, rate } = clips.surprise;
  assert.equal(lift.length, pose.length);
  const feet = lift.map((l) => l[1]);
  assert.ok(Math.min(...feet) < -90, 'the feet leave the ground');
  const landed = feet.findLastIndex((y) => y < -5) + 1;
  assert.ok(landed / fps / rate < REACTIONS.tail.ms / 1000);
  assert.deepEqual(liftAt(clips.idle, 3), [0, 0]);
});

test('taps land on the part under the finger', () => {
  assert.equal(clipZone(0.5, 0.25), 'head');
  assert.equal(clipZone(0.5, 0.65), 'belly');
  assert.equal(clipZone(0.4, 0.93), 'feet');
  assert.equal(clipZone(0.83, 0.72), 'tail');
  assert.equal(clipZone(0.02, 0.5), null);
});

test('paint: saved colours reach their part; old or broken saves are ignored', () => {
  const tints = paintTints({ 'head:fur': '#ff0000', 'belly:fur': '#0000ff', 'tail:fur': '#00ff00', 'feet:fur': 'nonsense', 'toString:fur': '#ffffff' });
  assert.deepEqual(tints.head, [1, 0, 0, 1]);
  assert.deepEqual(tints.belly, [0, 0, 1, 1]);
  assert.equal(tints.feet[3], 0);
  assert.doesNotThrow(() => paintTints(null));
});

test('food comes up, shrinks with each bite and is gone after the last', () => {
  assert.equal(foodAt('dance', 1), null);
  assert.equal(foodAt('feed', 0).up, 0);
  assert.ok(foodAt('feed', CUES.bites[0] + 0.01).size < foodAt('feed', 0.1).size);
  assert.equal(foodAt('feed', CUES.bites.at(-1)), null);
  assert.ok(foodAt('milk', 3));
});

test('only pets with clips use them, and a device without video says no', () => {
  assert.ok(hasClips({ id: 'tangelo' }));
  for (const id of ['cat', 'dog', 'monkey', 'toString']) assert.ok(!hasClips({ id }), id);
  assert.equal(clipsPlayable(undefined), false);
  assert.ok(existsSync('docs/CLIP_PETS.md'));
});
