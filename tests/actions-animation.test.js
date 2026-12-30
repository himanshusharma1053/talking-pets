// Animation polish: pure pose maths in actions.js — anticipation,
// squash-stretch, follow-through, secondary motion, talk jaw envelope,
// idle micro-surprises and reduced-motion calm-alive. No browser needed.
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  hopPose, groove, blinkAmount, blinkInterval, mouthShape, smoothLevel,
  softLimit, SURPRISES, surprisePose, idlePose, lagPose, pokePose,
  dancePose, trampolinePose, talkPose, motionScale, CUES, REACTIONS,
} from '../js/actions.js';

const sweep = (fn, from, to, step = 0.005) => {
  const values = [];
  for (let x = from; x <= to + 1e-9; x += step) values.push(fn(x));
  return values;
};
const finite = (obj) => Object.values(obj).every((v) => typeof v !== 'number' || Number.isFinite(v));

test('hop: anticipation crouch is held to liftoff, not relaxed early', () => {
  assert.equal(hopPose(0).squash, 0);
  assert.ok(hopPose(0.09).squash > 0.05);
  assert.ok(hopPose(0.175).squash > hopPose(0.09).squash, 'deepest just before liftoff');
  assert.equal(hopPose(0.175).y, 0);
});

test('hop: stretch follows speed — launch/fall long, apex hang near-neutral', () => {
  const launch = hopPose(0.3).squash;
  const apex = hopPose(0.53).squash;
  const fall = hopPose(0.8).squash;
  assert.ok(launch < -0.04, `launch stretch ${launch}`);
  assert.ok(fall < -0.04, `fall stretch ${fall}`);
  assert.ok(apex > launch && apex > fall && apex > -0.03, `apex ${apex}`);
  assert.ok(Math.abs(hopPose(0.53, 2).y - 2) < 1e-9, 'peak still reaches height');
});

test('hop: landing squashes, rebounds tall, settles; curve is continuous', () => {
  assert.ok(hopPose(0.94).squash > 0.08, 'impact squash');
  const rebound = sweep((p) => hopPose(p).squash, 0.88, 1, 0.002);
  assert.ok(Math.min(...rebound) < -0.005, 'tall rebound after impact');
  assert.ok(Math.abs(hopPose(1).squash) < 1e-9 && hopPose(1).y === 0);
  let prev = hopPose(0);
  for (let p = 0.002; p <= 1; p += 0.002) {
    const cur = hopPose(p);
    assert.ok(Math.abs(cur.squash - prev.squash) < 0.03, `squash jump at ${p}`);
    assert.ok(Math.abs(cur.y - prev.y) < 0.03, `y jump at ${p}`);
    assert.ok(cur.y >= 0 && cur.air >= 0 && cur.air <= 1 && cur.land >= 0 && cur.land <= 1);
    prev = cur;
  }
  assert.ok(hopPose(0.9).land > hopPose(0.99).land, 'impact pulse decays');
  for (const junk of [NaN, Infinity, -3, 9]) assert.ok(finite(hopPose(junk)));
  assert.equal(hopPose(0.53, NaN).y, hopPose(0.53, 1).y);
});

test('groove: down on the drum beat, hangs between beats, sway holds extremes', () => {
  for (const beat of [0, 0.5, 1, 1.5]) assert.ok(groove(beat).bounce < 1e-9, `beat ${beat}`);
  assert.ok(Math.abs(groove(0.25).bounce - 1) < 1e-9, 'peak on the shaker');
  // Hang: near the top the bounce barely moves; leaving the floor it is fast.
  assert.ok(Math.abs(groove(0.27).bounce - groove(0.25).bounce)
    < Math.abs(groove(0.02).bounce - groove(0).bounce));
  for (const g of sweep((t) => groove(t), 0, 4, 0.01)) {
    assert.ok(g.bounce >= 0 && g.bounce <= 1 && Math.abs(g.sway) <= 1 && Math.abs(g.lean) <= 1);
  }
  assert.deepEqual(groove(NaN), { bounce: 0, sway: 0, lean: 1 });
  assert.deepEqual(groove(0.25, NaN), groove(0.25, 2));
});

test('blink: fast close, shut hold, slower reopen; seeded spacing varies', () => {
  assert.equal(blinkAmount(0), 0);
  assert.equal(blinkAmount(0.07), 1, 'fully shut before halfway');
  assert.equal(blinkAmount(0.09), 1, 'still shut after halfway');
  assert.ok(blinkAmount(0.13) > 0 && blinkAmount(0.13) < 1, 'reopening');
  assert.equal(blinkAmount(0.16), 0);
  // Closing covers more ground early than reopening does late.
  assert.ok(blinkAmount(0.04) > blinkAmount(0.12));
  assert.equal(blinkAmount(0.08, NaN), 1, 'junk duration falls back');
  const gaps = new Set(sweep((i) => blinkInterval(3, i), 0, 60, 1));
  assert.ok(gaps.size > 20, 'uneven spacing');
  for (const gap of gaps) assert.ok(gap === 0.24 || (gap >= 1.9 && gap <= 5.1));
  assert.equal(blinkInterval(3, 5), blinkInterval(3, 5), 'deterministic');
});

test('mouth: every channel continuous, jaw is an envelope, extras fade in', () => {
  let prev = mouthShape(0);
  for (let o = 0.01; o <= 1; o += 0.01) {
    const cur = mouthShape(o);
    for (const key of ['wide', 'tall', 'jaw', 'round', 'tongue', 'teeth']) {
      assert.ok(Math.abs(cur[key] - prev[key]) < 0.04, `${key} jump at ${o}`);
    }
    prev = cur;
  }
  assert.ok(mouthShape(0.45).wide > mouthShape(0).wide, 'smile-open widens');
  assert.ok(mouthShape(1).wide < mouthShape(0.45).wide, 'loud rounds narrower');
  assert.ok(mouthShape(1).tall > mouthShape(0.5).tall);
  assert.ok(mouthShape(0.25).jaw < 0.25 * mouthShape(1).jaw, 'quiet jaw barely drops');
  assert.equal(mouthShape(0).tongue, 0);
  assert.equal(mouthShape(1).tongue, 1);
  assert.equal(mouthShape(1).teeth, 1);
  assert.equal(mouthShape(0).round, 0);
  assert.equal(mouthShape(1).round, 1);
  const out = {};
  assert.equal(mouthShape(0.5, out), out, 'scratch reuse');
});

test('surprises: new wiggle/stretch join rotation, all start/end at zero', () => {
  assert.ok(SURPRISES.wiggle > 0 && SURPRISES.stretch > 0);
  for (const [kind, duration] of Object.entries(SURPRISES)) {
    for (const age of [0, duration - 0.001]) {
      const pose = surprisePose(kind, age);
      for (const [key, value] of Object.entries(pose)) {
        assert.ok(Math.abs(value) < 0.02, `${kind}.${key}=${value} at ${age}`);
      }
    }
    for (const pose of sweep((age) => surprisePose(kind, age), 0, duration, 0.02)) {
      assert.ok(finite(pose));
      for (const value of Object.values(pose)) assert.ok(Math.abs(value) <= 1, kind);
    }
  }
  const wiggle = surprisePose('wiggle', 0.7);
  assert.ok(wiggle.tail > 0.5 && wiggle.mouth > 0.2, 'tail-led happy wiggle');
  assert.ok(surprisePose('wiggle', 1.25).y > 0.03, 'release hop');
  const stretch = surprisePose('stretch', 0.9);
  assert.ok(stretch.squash < -0.05 && stretch.lid > 0.3, 'stretched tall, sleepy lids');
});

test('surprises: anticipation and follow-through signatures', () => {
  // Peekaboo crouches while hidden, stretches + ears back on the reveal.
  assert.ok(surprisePose('peekaboo', 0.55).squash > 0);
  const boo = surprisePose('peekaboo', 0.85);
  assert.ok(boo.squash < 0 && boo.ear < 0 && boo.tail > 0.3);
  // Sneeze rocks back past neutral after the forward snap.
  assert.ok(surprisePose('sneeze', 0.62).headPitch > 0);
  assert.ok(surprisePose('sneeze', 0.85).headPitch < 0, 'follow-through rock-back');
  // Second hiccup is weaker than the first.
  assert.ok(surprisePose('hiccup', 0.7).y < surprisePose('hiccup', 0.22).y);
});

test('idle: alive and non-looping; reduced motion is calm, not frozen', () => {
  const a = idlePose(1.3, { seed: 2 });
  const b = idlePose(1.3, { seed: 5 });
  assert.notDeepEqual(a, b, 'seed offsets the rhythms');
  assert.deepEqual(idlePose(1.3, { seed: 2 }), a, 'deterministic');
  const breaths = sweep((t) => idlePose(t, { seed: 1 }).breath, 0, 6, 0.1);
  assert.ok(Math.max(...breaths) > 0.7 && Math.min(...breaths) < -0.7, 'breathing range');
  // Ear twitch happens sometimes, on one ear, never under reduced motion.
  const twitches = sweep((t) => idlePose(t, { seed: 1 }), 0, 20, 0.05);
  assert.ok(twitches.some((p) => p.earTwitch > 0.1));
  assert.ok(twitches.every((p) => p.earSide === 0 || p.earSide === 1));
  const calm = sweep((t) => idlePose(t, { seed: 1, reducedMotion: true }), 0, 20, 0.05);
  assert.ok(calm.every((p) => p.earTwitch === 0));
  assert.ok(Math.max(...calm.map((p) => Math.abs(p.squash))) > 0.003, 'still breathing');
  assert.ok(Math.max(...calm.map((p) => Math.abs(p.x)))
    < Math.max(...twitches.map((p) => Math.abs(p.x))) * 0.4, 'travel turned down');
  assert.ok(calm.every((p) => p.wag > 0.2), 'tail still gently alive');
  assert.ok(finite(idlePose(NaN, { seed: NaN, wag: NaN })));
  assert.equal(motionScale(true), 0.22);
  assert.equal(motionScale(false), 1);
});

test('lag: secondary motion trails velocity with soft knees', () => {
  const still = lagPose(0, 0);
  assert.ok(Object.values(still).every((v) => v === 0));
  const rising = lagPose(3, 2);
  assert.ok(rising.earX > 0 && rising.tailRx < 0 && rising.armLift < 0);
  assert.ok(rising.tailRz < 0 && rising.headRz < 0, 'trails sideways slide');
  const extreme = lagPose(1000, -1000);
  assert.ok(Math.abs(extreme.earX) <= 0.4 && Math.abs(extreme.tailRz) <= 0.25);
  assert.ok(softLimit(0.1, 0.4) < 0.1 && softLimit(-0.1, 0.4) > -0.1, 'rounded knee');
  assert.equal(softLimit(NaN, 0.4), 0);
});

test('poke: each zone anticipates/follows through; reduced shrinks travel only', () => {
  for (const zone of Object.keys(REACTIONS)) {
    const duration = REACTIONS[zone].ms / 1000;
    for (const pose of sweep((age) => pokePose(zone, age), 0, duration, 0.02)) {
      assert.ok(finite(pose), zone);
      assert.ok(pose.y >= 0 && pose.mouth >= 0 && pose.mouth <= 1, zone);
    }
    assert.equal(pokePose(zone, duration + 1).mouth, 0, 'settles after');
  }
  assert.ok(pokePose('head', 0.05).squash > 0.05, 'duck');
  assert.ok(Math.abs(pokePose('head', 0.2).ears) > 0.02, 'ears trail shake');
  assert.ok(pokePose('tail', 0.5).y > 0.5, 'tail leap');
  assert.ok(pokePose('belly', 0.4).wag > 2, 'tickle wag');
  const full = pokePose('tail', 0.5);
  const calm = pokePose('tail', 0.5, { reducedMotion: true });
  assert.ok(calm.y < full.y * 0.6 && calm.mouth === full.mouth, 'expression kept');
  assert.equal(pokePose('nope', 0.2).y, 0);
});

test('dance: squash lands on the beat, stretch in the hang, spin only full motion', () => {
  assert.ok(dancePose(0).squash > 0.05, 'landing squash on the drum');
  assert.ok(dancePose(0.25).squash < 0, 'stretch at the hang');
  assert.ok(dancePose(0.25).y > dancePose(0).y);
  assert.ok(dancePose(0.25).eyesClosed > 0.5, 'bliss at the top');
  assert.ok(Math.abs(dancePose(4.5).ry) > 3, 'final spin underway');
  const calm = sweep((t) => dancePose(t, { reducedMotion: true }), 0, 5, 0.05);
  assert.ok(calm.every((p) => Math.abs(p.ry) < 0.3), 'no spin reduced');
  assert.ok(Math.max(...calm.map((p) => p.y)) > 0.05, 'still grooves reduced');
  for (const pose of sweep((t) => dancePose(t), 0, 5, 0.02)) assert.ok(finite(pose));
});

test('trampoline: contact on the boing cue, mat dip, spin every other bounce', () => {
  const contact = trampolinePose(0);
  assert.equal(contact.mat, 1);
  assert.ok(contact.squash > 0.1 && contact.y < 0, 'loaded mat');
  const apex = trampolinePose(CUES.bounce / 2);
  assert.ok(apex.y > 0.7 && apex.mat < 0.05, 'hang above the mat');
  assert.ok(trampolinePose(CUES.bounce * 0.82).squash < -0.02, 'fall stretch');
  assert.ok(Math.abs(trampolinePose(CUES.bounce).mat - 1) < 1e-9, 'next boing contact');
  assert.equal(trampolinePose(CUES.bounce * 0.5).ry, 0, 'first bounce no spin');
  assert.ok(trampolinePose(CUES.bounce * 1.5).ry > 3, 'second bounce spins');
  const calm = sweep((t) => trampolinePose(t, { reducedMotion: true }), 0, 3, 0.05);
  assert.ok(calm.every((p) => p.ry === 0), 'no spin reduced');
  assert.ok(Math.max(...calm.map((p) => p.y)) > 0.2, 'still bounces reduced');
  for (const pose of sweep((t) => trampolinePose(t), 0, 5.4, 0.02)) assert.ok(finite(pose));
});

test('talk: jaw envelope drives nod/cheek/gesture; quiet stays mostly face', () => {
  const quiet = talkPose(0.15, 0.3);
  const loud = talkPose(0.95, 0.3);
  assert.ok(loud.jaw > quiet.jaw * 4);
  assert.ok(loud.cheek > quiet.cheek && loud.gesture > quiet.gesture);
  assert.ok(loud.wag > quiet.wag && loud.ears < quiet.ears);
  assert.equal(talkPose(0).mouth, 0);
  assert.ok(finite(talkPose(NaN, NaN)));
  const out = {};
  assert.equal(talkPose(0.5, 0, out), out);
  assert.equal(talkPose(0.6, 0, out).shape, out.shape, 'shape scratch reused');
});

test('smoothLevel: junk rates/dt cannot produce NaN', () => {
  assert.ok(Number.isFinite(smoothLevel(0.5, 1, 0.016, NaN, NaN)));
  assert.ok(Number.isFinite(smoothLevel(0.5, 1, Infinity)));
  assert.ok(smoothLevel(0, 1, 1 / 60) > 1 - smoothLevel(1, 0, 1 / 60), 'attack > release');
});
