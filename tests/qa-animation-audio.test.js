// QA coverage for the pure animation and audio helpers (actions.js
// easing/pose maths, vad.js sample conditioning, voice.js mic-error
// classification). All import safely in Node; no browser APIs run.
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  clampUnit, envelope, easeOutBack, easeInOut, hopPose,
  smoothLevel as smoothPose, blinkAmount, lookTarget, seededUnit, groove,
} from '../js/actions.js';
import { peakLevel, conditionSamples, smoothLevel, rms } from '../js/vad.js';
import { classifyMicError } from '../js/voice.js';
import { sayWithDucking } from '../js/speech.js';

const near = (a, b, eps = 1e-9) => Math.abs(a - b) <= eps;

test('qa: clampUnit bounds values and tames junk', () => {
  assert.equal(clampUnit(-1), 0);
  assert.equal(clampUnit(0.4), 0.4);
  assert.equal(clampUnit(2), 1);
  for (const junk of [NaN, Infinity, -Infinity, undefined]) assert.equal(clampUnit(junk), 0);
});

test('qa: envelope rises, holds and falls within 0..1', () => {
  assert.equal(envelope(0), 0);
  assert.equal(envelope(0.5), 1);
  assert.equal(envelope(1), 0);
  for (let p = 0; p <= 1; p += 0.01) {
    const value = envelope(p);
    assert.ok(value >= 0 && value <= 1, `p=${p}`);
  }
  assert.ok(envelope(0.05) < envelope(0.1)); // still rising
  assert.ok(envelope(0.95) < envelope(0.8)); // falling away
});

test('qa: easings start at 0, end at 1 and easeOutBack overshoots', () => {
  for (const ease of [easeOutBack, easeInOut]) {
    assert.ok(near(ease(0), 0));
    assert.ok(near(ease(1), 1));
    assert.ok(near(ease(-5), 0)); // clamped, not extrapolated
    assert.ok(near(ease(5), 1));
  }
  assert.ok(easeOutBack(0.6) > 1);
  assert.ok(near(easeInOut(0.5), 0.5));
  let previous = 0;
  for (let p = 0; p <= 1; p += 0.05) {
    assert.ok(easeInOut(p) >= previous, `monotonic at ${p}`);
    previous = easeInOut(p);
  }
});

test('qa: hopPose crouches, peaks mid-hop and squashes on landing', () => {
  assert.equal(hopPose(0).y, 0);
  assert.ok(hopPose(0.09).squash > 0 && hopPose(0.09).y === 0); // crouch
  const peak = hopPose(0.53, 2);
  assert.ok(near(peak.y, 2, 1e-6));
  assert.ok(peak.squash < 0); // stretched in the air
  assert.ok(hopPose(0.94).squash > 0 && hopPose(0.94).y === 0); // landing
  assert.ok(near(hopPose(1).y, 0) && near(hopPose(1).squash, 0, 1e-9));
  for (let p = 0; p <= 1; p += 0.01) assert.ok(hopPose(p).y >= 0, `p=${p}`);
});

test('qa: pose smoothing attacks faster than it releases and ignores junk', () => {
  const opened = smoothPose(0, 1, 1 / 60);
  const closed = smoothPose(1, 0, 1 / 60);
  assert.ok(opened > 0 && opened < 1);
  assert.ok(1 - closed < opened); // release moves less per frame
  assert.equal(smoothPose(0.5, 1, 0), 0.5); // no time, no move
  assert.equal(smoothPose(NaN, 0.7, 1 / 60), 0.7);
});

test('qa: blinkAmount is shut only mid-blink', () => {
  assert.equal(blinkAmount(-0.1), 0);
  assert.equal(blinkAmount(0), 0);
  assert.ok(near(blinkAmount(0.08), 1));
  assert.equal(blinkAmount(0.16), 0);
  assert.equal(blinkAmount(10), 0);
});

test('qa: lookTarget has a dead zone and never leaves the unit circle', () => {
  assert.deepEqual(lookTarget(0.01, -0.01), { x: 0, y: 0 });
  const corner = lookTarget(3, 4);
  assert.ok(near(Math.hypot(corner.x, corner.y), 1, 1e-9));
  assert.ok(corner.x > 0 && corner.y > 0);
  const junk = lookTarget(NaN, Infinity);
  assert.ok(Number.isFinite(junk.x) && Number.isFinite(junk.y));
});

test('qa: seededUnit is deterministic, in range and varies with its inputs', () => {
  assert.equal(seededUnit(7, 3), seededUnit(7, 3));
  const values = new Set();
  for (let i = 0; i < 200; i++) {
    const value = seededUnit(42, i, 1);
    assert.ok(value >= 0 && value < 1, String(value));
    values.add(value);
  }
  assert.ok(values.size > 190); // not stuck repeating
  assert.notEqual(seededUnit(1, 2, 0), seededUnit(1, 2, 1));
});

test('qa: groove bounces on the beat and stays bounded', () => {
  assert.deepEqual(groove(0), { bounce: 0, sway: 0, lean: 1 });
  for (let t = 0; t < 4; t += 0.01) {
    const { bounce, sway, lean } = groove(t);
    assert.ok(bounce >= 0 && bounce <= 1);
    assert.ok(Math.abs(sway) <= 1 && Math.abs(lean) <= 1);
  }
});

test('qa: peakLevel finds the loudest sample either way up', () => {
  assert.equal(peakLevel(new Float32Array(0)), 0);
  assert.ok(near(peakLevel(new Float32Array([0.1, -0.7, 0.3])), 0.7, 1e-6));
});

test('qa: conditionSamples normalises without clipping or mutating the input', () => {
  const loud = new Float32Array(4800).map((_, i) => Math.sin(i / 10) * 0.95);
  const copy = Float32Array.from(loud);
  const out = conditionSamples(loud, 48000);
  assert.equal(out.length, loud.length);
  assert.ok(peakLevel(out) <= 0.9, String(peakLevel(out)));
  assert.deepEqual(loud, copy);
  assert.equal(out[0], 0); // fade-in: no click at the start

  const quiet = new Float32Array(4800).map((_, i) => Math.sin(i / 10) * 0.01);
  assert.ok(rms(conditionSamples(quiet, 48000)) > rms(quiet)); // quiet child boosted
});

test('qa: conditionSamples survives silence, empties and a bad sample rate', () => {
  assert.deepEqual([...conditionSamples(new Float32Array(0), 48000)], []);
  const silence = conditionSamples(new Float32Array(1000), 48000);
  assert.ok(silence.every((v) => v === 0));
  assert.ok(conditionSamples(new Float32Array([1, 2, 3]), 0).every((v) => v === 0));
  const withJunk = conditionSamples(new Float32Array([NaN, 0.5, -0.5, Infinity]), 48000);
  assert.ok(withJunk.every(Number.isFinite));
});

test('qa: level smoothing opens faster than it closes and settles at zero', () => {
  assert.ok(smoothLevel(0, 1, 35) > 0.5);
  assert.ok(smoothLevel(1, 0, 35) > smoothLevel(0, 1, 35) - 0.2);
  assert.equal(smoothLevel(0.001, 0, 1000), 0);
  assert.equal(smoothLevel(NaN, NaN, NaN), 0);
  assert.ok(smoothLevel(0, 5, 1000) <= 1); // target clamped
});

test('qa: mic errors classify into stable codes', () => {
  const named = (name) => Object.assign(new Error('x'), { name });
  assert.equal(classifyMicError(named('NotAllowedError')).code, 'denied');
  assert.equal(classifyMicError(named('SecurityError')).code, 'denied');
  assert.equal(classifyMicError(named('NotFoundError')).code, 'no-device');
  assert.equal(classifyMicError(named('OverconstrainedError')).code, 'no-device');
  assert.equal(classifyMicError(named('NotReadableError')).code, 'busy');
  assert.equal(classifyMicError(named('NotSupportedError')).code, 'unsupported');
  assert.equal(classifyMicError(new Error('needs HTTPS')).code, 'insecure');
  assert.equal(classifyMicError(new Error('???')).code, 'unknown');
  assert.equal(classifyMicError(null).code, 'unknown');
  assert.equal(classifyMicError(undefined).code, 'unknown');
  for (const name of ['NotAllowedError', 'NotFoundError']) {
    const info = classifyMicError(named(name));
    assert.equal(info.retryable, true);
    assert.ok(info.message.length > 10);
  }
  assert.equal(classifyMicError(new Error('needs HTTPS')).retryable, false);
});

test('qa: ducking only when speech starts (no speechSynthesis in Node/Android WebView)', () => {
  const calls = [];
  const sounds = { setDucked: (on) => calls.push(on) };
  // say() returns false here (no synth), so nothing must be ducked.
  assert.equal(sayWithDucking('hello', { speech: {} }, sounds), false);
  assert.deepEqual(calls, []);
  assert.equal(sayWithDucking('', null, sounds), false);
  assert.deepEqual(calls, []);
});

// --- Slice D: moods, surprises, particles, scene/lighting, adaptive DPR ---
import {
  MOODS, MOOD_KEYS, moodPose, SURPRISES, surprisePose, particlePose, burstPose,
  roomScene, sceneLighting, adaptiveDpr, initialQuality,
} from '../js/actions.js';

test('qa: every mood is complete, bounded and distinct', () => {
  const seen = new Set();
  for (const [name, mood] of Object.entries(MOODS)) {
    assert.deepEqual(Object.keys(mood).sort(), [...MOOD_KEYS].sort(), name);
    for (const value of Object.values(mood)) assert.ok(Number.isFinite(value), name);
    assert.ok(mood.lid >= 0 && mood.lid <= 1 && mood.earDroop >= 0 && mood.earDroop <= 1, name);
    assert.ok(mood.mouth >= 0 && mood.mouth <= 1 && mood.wag > 0, name);
    seen.add(JSON.stringify(mood));
  }
  assert.equal(seen.size, Object.keys(MOODS).length);
  // Direction sanity: sad droops more than happy; excited wags fastest.
  assert.ok(MOODS.sad.earDroop > MOODS.happy.earDroop);
  assert.ok(MOODS.sleepy.lid > MOODS.neutral.lid);
  assert.ok(MOODS.excited.wag > MOODS.happy.wag);
  assert.ok(MOODS.grumpy.brow < 0 && MOODS.surprised.brow > 0);
});

test('qa: moodPose copies into out and unknown moods fall back to neutral', () => {
  const out = {};
  assert.equal(moodPose('curious', out), out);
  assert.equal(out.brow, MOODS.curious.brow);
  assert.deepEqual(moodPose('nope'), { ...MOODS.neutral });
  assert.deepEqual(moodPose(undefined), { ...MOODS.neutral });
});

test('qa: surprisePose is zero outside its window and bounded inside', () => {
  for (const [kind, duration] of Object.entries(SURPRISES)) {
    for (const age of [-1, duration, duration + 5, NaN]) {
      const pose = surprisePose(kind, age);
      assert.ok(Object.values(pose).every((v) => v === 0), `${kind}@${age}`);
    }
    for (let age = 0; age < duration; age += 0.02) {
      const pose = surprisePose(kind, age);
      for (const value of Object.values(pose)) assert.ok(Number.isFinite(value) && Math.abs(value) <= 1, `${kind}@${age}`);
    }
  }
  assert.deepEqual(surprisePose('nope', 0.1), surprisePose('yawn', 99));
});

test('qa: surprises have their signature shapes', () => {
  // Peekaboo covers first, then reveals with raised brows.
  assert.ok(surprisePose('peekaboo', 0.5).armCover > 0.7);
  assert.ok(surprisePose('peekaboo', 1.0).brow > 0.3);
  assert.equal(surprisePose('peekaboo', 1.0).armCover, 0);
  // Sneeze: head back in anticipation, forward on the sneeze.
  assert.ok(surprisePose('sneeze', 0.45).headPitch < 0);
  assert.ok(surprisePose('sneeze', 0.62).headPitch > 0);
  // Yawn opens wide with heavy lids mid-way.
  const yawn = surprisePose('yawn', 0.95);
  assert.ok(yawn.mouth > 0.7 && yawn.lid > 0.6);
  // Hiccup hops.
  assert.ok(surprisePose('hiccup', 0.22).y > 0.05);
});

test('qa: particlePose launches, falls, lands and fades deterministically', () => {
  assert.deepEqual(particlePose(5, 3, 0.4), particlePose(5, 3, 0.4));
  const out = {};
  assert.equal(particlePose(5, 3, 0.4, out), out); // reuses scratch, no alloc contract
  for (let i = 0; i < 40; i++) {
    let peak = 0;
    for (let age = 0; age < 2.2; age += 0.05) {
      const pose = particlePose(9, i, age);
      assert.ok(Number.isFinite(pose.x + pose.y + pose.z), `i=${i} age=${age}`);
      if (pose.p < 1) assert.ok(pose.y >= 0.06 - 1e-9, 'never below the floor');
      assert.ok(pose.opacity >= 0 && pose.opacity <= 1);
      peak = Math.max(peak, pose.y);
    }
    assert.ok(peak > 3.2, 'launches above the pet');
    assert.equal(particlePose(9, i, 5).opacity, 0);
    assert.equal(particlePose(9, i, -1).opacity, 0);
  }
});

test('qa: confetti + star burst never cross the face (PO blocker)', () => {
  // Eyes sit at |x|≈0.43, head half-width ≈1.14: every visible
  // celebration particle must stay in the side curtains, at any age,
  // seed or motion setting — arrival/dance must not hide the eyes.
  for (const seed of [1, 9, 4242]) {
    for (let i = 0; i < 72; i++) {
      for (let age = 0; age < 2.2; age += 0.04) {
        const pose = particlePose(seed, i, age);
        if (pose.opacity > 0) {
          assert.ok(Math.abs(pose.x) >= 0.95, `confetti seed=${seed} i=${i} age=${age} x=${pose.x}`);
          assert.ok(pose.scale <= 0.15, 'confetti pieces stay small');
        }
      }
    }
    for (let i = 0; i < 18; i++) {
      for (const motion of [0, 0.5, 1]) {
        for (let age = 0; age < 1.2; age += 0.03) {
          const pose = burstPose(seed, i, age, motion);
          if (pose.opacity > 0) {
            assert.ok(Math.abs(pose.x) >= 1.0, `burst seed=${seed} i=${i} age=${age} x=${pose.x}`);
            assert.ok(pose.scale <= 0.35, 'burst sprites stay small');
            assert.ok(pose.y >= 2.2 && pose.y <= 3.9, 'burst beside the head, not over it');
          }
        }
      }
    }
  }
  assert.deepEqual(burstPose(5, 3, 0.3, 1), burstPose(5, 3, 0.3, 1), 'burst deterministic');
  const out = {};
  assert.equal(burstPose(5, 3, 0.3, 1, out), out, 'burst reuses scratch');
  assert.equal(burstPose(5, 3, 5, 1).opacity, 0);
  assert.equal(burstPose(5, 3, -1, 1).opacity, 0);
});

test('qa: roomScene maps game scenes onto room variants', () => {
  assert.equal(roomScene('room').variant, 'room');
  assert.equal(roomScene('park').variant, 'park');
  assert.equal(roomScene('pitch').variant, 'park');
  assert.equal(roomScene('bath').variant, 'bath');
  assert.deepEqual(roomScene('night'), { variant: 'room', lighting: 'night' });
  assert.equal(roomScene('show').lighting, 'evening');
  assert.equal(roomScene('unknown').variant, 'room');
  assert.equal(roomScene(undefined).variant, 'room');
});

test('qa: sceneLighting dims through the day and seasons tint only daylight', () => {
  const day = sceneLighting('day');
  const evening = sceneLighting('evening');
  const night = sceneLighting('night');
  assert.ok(day.keyIntensity > evening.keyIntensity && evening.keyIntensity > night.keyIntensity);
  assert.equal(day.lampIntensity, 0);
  assert.ok(night.lampIntensity > evening.lampIntensity);
  assert.deepEqual(sceneLighting('bogus'), day);
  const autumn = sceneLighting('day', 'autumn');
  assert.notEqual(autumn.key, day.key);
  assert.equal(sceneLighting('night', 'autumn').key, night.key); // no tint at night
  const out = {};
  assert.equal(sceneLighting('day', null, out), out);
});

test('qa: adaptiveDpr steps down fast, up slowly, and stays in bounds', () => {
  assert.equal(adaptiveDpr(2, 25), 1.75);
  assert.equal(adaptiveDpr(0.9, 40), 0.85); // floor
  assert.equal(adaptiveDpr(1, 10), 1.25);
  assert.equal(adaptiveDpr(2, 8), 2); // ceiling
  assert.equal(adaptiveDpr(1.5, 16), 1.5); // hysteresis band: hold
  assert.equal(adaptiveDpr(1.5, 21), 1.5);
  assert.ok(Number.isFinite(adaptiveDpr(NaN, NaN)));
});

test('qa: adaptiveDpr drops two steps on a really struggling device', () => {
  assert.equal(adaptiveDpr(2, 50), 1.5); // >34ms: -0.5, playable in 1-2 windows
  assert.equal(adaptiveDpr(1.25, 100), 0.85); // still floored
  assert.equal(adaptiveDpr(2, 34), 1.75); // boundary: single step
});

test('qa: initialQuality starts below full, lower still on slow signals', () => {
  // Nobody starts at DPR 2 + 1024 shadow; headroom earns it back.
  assert.deepEqual(initialQuality({ dpr: 3 }), { dpr: 1.5, maxDpr: 2, shadowTier: 1, slow: false });
  assert.deepEqual(initialQuality({ dpr: 2, cores: 4 }), { dpr: 1.25, maxDpr: 2, shadowTier: 1, slow: true });
  assert.deepEqual(initialQuality({ dpr: 2, memory: 2 }), { dpr: 1, maxDpr: 2, shadowTier: 0, slow: true });
  assert.deepEqual(initialQuality({ dpr: 1 }), { dpr: 1, maxDpr: 1, shadowTier: 1, slow: false });
  assert.equal(initialQuality({}).dpr, 1);
  assert.equal(initialQuality({ dpr: NaN }).maxDpr, 1);
  // Unknown signals (Safari: no deviceMemory) are not treated as slow,
  // but the conservative start still protects them.
  assert.equal(initialQuality({ dpr: 2, cores: 8, memory: null }).dpr, 1.5);
});
