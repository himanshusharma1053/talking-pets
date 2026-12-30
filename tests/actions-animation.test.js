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

// ---------- Procedural morphs / visemes / secondary motion ----------
import {
  PET_ANIMATION_PROFILES, SCULPT_ANIMATION_PETS, animationProfile,
  createTalkEnvelope, talkEnvelope, visemePose, morphPose, squashScales,
  createSecondaryState, stepSecondary,
} from '../js/actions.js';
import { readFileSync } from 'node:fs';

test('profiles: all six sculpt pets, anatomy-shaped, jaw opening consistent', () => {
  assert.deepEqual([...SCULPT_ANIMATION_PETS].sort(),
    ['bunny', 'cat', 'dog', 'fox', 'panda', 'tangelo']);
  for (const id of SCULPT_ANIMATION_PETS) {
    const profile = animationProfile(id);
    assert.equal(profile, PET_ANIMATION_PROFILES[id]);
    for (const value of Object.values(profile)) assert.ok(Number.isFinite(value) && value > 0, id);
    // PO P0: opening must not vary by pet — jaw gain is 1 for everyone.
    assert.equal(profile.jaw, 1, `${id} jaw gain`);
  }
  assert.ok(animationProfile('bunny').earFlop > animationProfile('panda').earFlop * 3,
    'bunny ears flop, panda ears barely move');
  assert.ok(animationProfile('bunny').earStiffness < animationProfile('cat').earStiffness);
  assert.ok(animationProfile('fox').tailLag > animationProfile('dog').tailLag, 'fox tail arrives late');
  assert.ok(animationProfile('panda').cheek > animationProfile('cat').cheek);
  assert.ok(animationProfile('nope').jaw === 1, 'unknown pet gets the default profile');
});

test('viseme: silence is a resting smile, loud opens the jaw consistently', () => {
  for (const id of SCULPT_ANIMATION_PETS) {
    const quiet = visemePose(0, 1.2, { petId: id, smile: 0.4 });
    assert.equal(quiet.jaw, 0, `${id} jaw shut in silence`);
    assert.ok(quiet.smile > 0.2, `${id} resting smile survives`);
    const loud = visemePose(1, 1.2, { petId: id });
    assert.ok(loud.jaw > 0.85, `${id} loud jaw ${loud.jaw}`);
    const mid = visemePose(0.55, 1.2, { petId: id });
    assert.ok(mid.jaw > 0.35 && mid.jaw < loud.jaw, `${id} mid jaw`);
  }
  // Same level + phase => near-identical opening across the cast.
  const jaws = SCULPT_ANIMATION_PETS.map((id) => visemePose(0.8, 2.4, { petId: id }).jaw);
  assert.ok(Math.max(...jaws) - Math.min(...jaws) < 0.02, `jaw spread ${jaws}`);
});

test('viseme: wide/open/round families cross-fade continuously', () => {
  let prev = visemePose(0.75, 0, { petId: 'fox' });
  let sawWide = false; let sawRound = false;
  for (let phase = 0.02; phase < 14; phase += 0.02) {
    const cur = visemePose(0.75, phase, { petId: 'fox' });
    for (const key of ['jaw', 'wide', 'tall', 'round', 'smile', 'cheek', 'brow', 'squint']) {
      assert.ok(Math.abs(cur[key] - prev[key]) < 0.05, `${key} jump at phase ${phase}`);
      assert.ok(Number.isFinite(cur[key]), key);
    }
    sawWide ||= cur.wideWeight > 0.55;
    sawRound ||= cur.roundWeight > 0.55;
    assert.ok(cur.wideWeight + cur.openWeight + cur.roundWeight <= 1.15);
    prev = cur;
  }
  assert.ok(sawWide && sawRound, 'both wide and round shapes occur while talking');
  const widePhase = sweep((ph) => visemePose(0.6, ph), 0, 14, 0.05)
    .reduce((best, v) => (v.wideWeight > best.wideWeight ? v : best));
  const roundPhase = sweep((ph) => visemePose(0.9, ph), 0, 14, 0.05)
    .reduce((best, v) => (v.roundWeight > best.roundWeight ? v : best));
  assert.ok(widePhase.wide > roundPhase.wide, 'wide viseme is wider than round');
  assert.ok(roundPhase.round > widePhase.round, 'round viseme rounds more');
  assert.ok(finite(visemePose(NaN, NaN, { petId: 'dog', smile: NaN })));
});

test('talk envelope: onset accent, peak decay, phase only while voiced', () => {
  const env = createTalkEnvelope();
  for (let i = 0; i < 30; i++) talkEnvelope(env, 0, 1 / 60);
  assert.equal(env.phase, 0, 'silence never cycles visemes');
  assert.equal(env.level, 0);
  talkEnvelope(env, 0.9, 1 / 60);
  assert.ok(env.onset > 0.1, 'syllable onset accents');
  assert.ok(env.level > 0.2 && env.level < 0.9, 'fast attack, not instant');
  const phaseAfterVoice = env.phase;
  for (let i = 0; i < 60; i++) talkEnvelope(env, 0.8, 1 / 60);
  assert.ok(env.phase > phaseAfterVoice + 0.5, 'phase advances while voiced');
  assert.ok(env.peak >= env.level * 0.95);
  for (let i = 0; i < 240; i++) talkEnvelope(env, 0, 1 / 60);
  assert.ok(env.level < 0.02 && env.talking < 0.05, 'releases to silence');
  assert.ok(finite(talkEnvelope(createTalkEnvelope(), NaN, NaN)));
  assert.ok(finite(talkEnvelope(null, Infinity, Infinity)));
});

test('morph: blink/lid/squint combine; sculpt encoding keeps smile a smile', () => {
  const resting = morphPose({ petId: 'cat', mouth: 0.02, jaw: 0.01, smile: 0.5, cheek: 1.1 });
  assert.ok(resting.sculptOpen <= 0.08, 'resting smile stays under sculpt open threshold');
  assert.ok(resting.lidClose > 0.1, 'smile squints');
  assert.ok(resting.headScaleX > 1.005, 'cheeks puff the head');
  assert.ok(resting.cheekLift > 0 && resting.cheekOut > 0);
  const talking = morphPose({ petId: 'bunny', mouth: 0.9, jaw: 0.88, smile: 0.2, wideWeight: 0.8 });
  assert.ok(talking.sculptOpen > 0.85, 'jaw drives sculpt mouth/jaw joint');
  assert.ok(talking.muzzleY < -0.025, 'muzzle drops with the jaw (deformation, not decal)');
  assert.ok(talking.muzzleZ > 0, 'muzzle pushes forward');
  assert.ok(talking.headScaleX > resting.headScaleX, 'wide viseme widens the face');
  const blink = morphPose({ blink: 1, lid: 0, smile: 0 });
  assert.equal(blink.lidClose, 1);
  assert.equal(blink.sculptEyes, 0, 'blink fully closes sculpt lids');
  const sleepy = morphPose({ blink: 0, lid: 1, smile: 0 });
  assert.ok(sleepy.sculptEyes < 0.25, 'mood lid reaches sculpt eyes (was dropped)');
  const browUp = morphPose({ brow: 1, eyeSize: 1 });
  assert.ok(browUp.sculptEyeSize > 1.04, 'brow lift retracts sculpt lids');
  assert.ok(browUp.browLift > 0.05);
  for (const id of SCULPT_ANIMATION_PETS) {
    const m = morphPose({ petId: id, mouth: 0.8, jaw: 0.75, smile: 0.6, cheek: 1.2, brow: 0.5 });
    assert.ok(m.sculptOpen > 0.7 && m.headScaleX > 1 && m.cheekScale > 1.15, id);
  }
  assert.ok(finite(morphPose({ mouth: NaN, jaw: NaN, smile: NaN, cheek: NaN, brow: NaN })));
});

test('squash scales: volume preserved, head/torso counter-scale', () => {
  for (const squash of [-0.15, -0.05, 0, 0.05, 0.12, 0.2]) {
    const s = squashScales(squash, { petId: 'panda' });
    assert.ok(Math.abs(s.x * s.y * s.z - 1) < 0.02, `volume at ${squash}: ${s.x * s.y * s.z}`);
  }
  const landed = squashScales(0.12);
  assert.ok(landed.y < 1 && landed.x > 1, 'flat and wide on landing');
  assert.ok(landed.torsoX > landed.x, 'torso bulges most');
  assert.ok(landed.headX > 1 && landed.headX < landed.x, 'head follows, less');
  const hang = squashScales(-0.1);
  assert.ok(hang.y > 1 && hang.x < 1, 'tall and narrow in the hang');
  assert.ok(squashScales(0.12, { petId: 'panda' }).y < squashScales(0.12, { petId: 'cat' }).y,
    'round panda squashes more than cat');
  assert.ok(finite(squashScales(NaN)));
  assert.equal(squashScales(0).x, 1);
});

test('secondary: ears/tail/arms trail, overshoot and settle per pet', () => {
  const run = (petId, drive, seconds = 2.5) => {
    const state = createSecondaryState();
    const frames = [];
    for (let t = 0; t < seconds; t += 1 / 60) {
      frames.push({ ...stepSecondary(state, drive(t), 1 / 60, petId) });
    }
    return frames;
  };
  // A hop: rise impulse, then stillness. Ears must lag the impulse
  // (peak after it ends), overshoot past zero, then settle.
  const hop = (t) => ({ rise: t < 0.15 ? 4 : 0, slide: 0, wagPhase: t * 6, wag: 1 });
  const bunny = run('bunny', hop);
  const panda = run('panda', hop);
  const peakAt = (frames, key) => frames.reduce(
    (best, f, i) => (Math.abs(f[key]) > Math.abs(frames[best][key]) ? i : best), 0);
  assert.ok(peakAt(bunny, 'earLx') > 8, 'bunny ear peaks after the impulse (lag)');
  assert.ok(Math.max(...bunny.map((f) => Math.abs(f.earLx)))
    > Math.max(...panda.map((f) => Math.abs(f.earLx))) * 1.8, 'bunny ears flop far more than panda');
  assert.ok(bunny.some((f) => f.earLx < -0.01), 'ear overshoots past neutral');
  assert.ok(Math.abs(bunny.at(-1).earLx) < 0.02, 'ear settles');
  assert.ok(bunny.some((f) => f.earStretchL > 1.005), 'ears stretch while swinging');
  assert.notEqual(bunny[20].earLx, bunny[20].earRx, 'ears are not a stamped pair');
  // Tail wag follows phase with the pet lag; fox swings widest.
  const wagDrive = (t) => ({ wagPhase: t * 6, wag: 2.5 });
  const foxTail = run('fox', wagDrive, 2);
  const bunnyTail = run('bunny', wagDrive, 2);
  assert.ok(Math.max(...foxTail.map((f) => Math.abs(f.tailRz)))
    > Math.max(...bunnyTail.map((f) => Math.abs(f.tailRz))) * 2, 'fox tail wags, bunny puff does not');
  // Arms trail a landing; reduced motion turns the whole layer down.
  const land = (t) => ({ rise: t < 0.1 ? -5 : 0, reducedMotion: false });
  const full = run('dog', land, 1.5);
  const calm = run('dog', (t) => ({ ...land(t), reducedMotion: true }), 1.5);
  assert.ok(Math.max(...full.map((f) => Math.abs(f.armLx))) > 0.03, 'arms trail the landing');
  assert.ok(Math.max(...calm.map((f) => Math.abs(f.armLx)))
    < Math.max(...full.map((f) => Math.abs(f.armLx))) * 0.6, 'reduced motion calms secondary');
  // Stability: junk drive/dt and huge impulses stay bounded and finite.
  const state = createSecondaryState();
  for (const dt of [0, NaN, Infinity, 1, 1 / 240]) {
    const out = stepSecondary(state, { rise: 1e6, slide: NaN, wag: 99, wagPhase: NaN }, dt, 'fox');
    assert.ok(finite(out), `dt ${dt}`);
    assert.ok(Math.abs(out.earLx) <= 0.5 && Math.abs(out.tailRz) <= 0.55);
  }
});

test('poke/dance/trampoline carry smile/cheek/jaw morph channels', () => {
  assert.ok(pokePose('belly', 0.4).smile > 0.5 && pokePose('belly', 0.4).cheek > 1.15);
  assert.ok(pokePose('cheer', 0.3).smile > 0.8);
  assert.ok(pokePose('head', 0.05).jaw > 0.4, 'head poke drops the jaw');
  assert.equal(pokePose('belly', 99).smile, 0, 'settles after');
  assert.ok(dancePose(0.25).smile > dancePose(0).smile, 'smile swells in the hang');
  assert.ok(dancePose(0).brow > dancePose(0.25).brow, 'brows lift on the beat');
  assert.ok(dancePose(0.25).cheek > 1.15);
  assert.ok(trampolinePose(CUES.bounce / 2).smile > trampolinePose(0).smile);
  const talk = talkPose(0.9, 0.4, {}, { petId: 'panda', phase: 2, onset: 0.5 });
  assert.ok(talk.jaw > 0.7 && talk.smile >= 0 && talk.cheek > 1.05);
  assert.ok(talk.brow > talkPose(0.9, 0.4, {}, { petId: 'panda', phase: 2 }).brow,
    'onset lifts brows');
});

test('pet3d wires morphs/visemes/secondary into every sculpt pet', () => {
  const pet3d = readFileSync(new URL('../js/pet3d.js', import.meta.url), 'utf8');
  for (const fn of ['talkEnvelope(', 'visemePose(', 'morphPose(', 'squashScales(', 'stepSecondary(']) {
    assert.ok(pet3d.includes(fn), `pet3d wires ${fn}`);
  }
  assert.match(pet3d, /S\.mouth\.x = morph\.sculptOpen/, 'jaw encoded to sculpt');
  assert.match(pet3d, /S\.eyes\.x = morph\.sculptEyes/, 'blink/lid/squint encoded to sculpt');
  assert.match(pet3d, /morph\.muzzleY/, 'muzzle travels with jaw');
  assert.match(pet3d, /secondary\.earLz/, 'per-ear secondary springs applied');
  assert.match(pet3d, /secondary\.tailRz/, 'tail secondary spring applied');
  assert.match(pet3d, /model\.petId = pet\.id/, 'per-pet profile selected');
});
