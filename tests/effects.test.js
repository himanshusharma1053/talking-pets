// Voice effects: pure preset/sanitise/chain-plan logic from effects.js,
// plus the WebAudio graph voice.js builds from a preset, exercised against
// a fake AudioContext that records nodes and connections. No browser APIs
// and no network; the retained phrase is only ever in memory.
import test, { mock } from 'node:test';
import assert from 'node:assert/strict';
import {
  VOICE_EFFECTS,
  VOICE_EFFECT_IDS,
  VOICE_EFFECT_LIMITS,
  NO_VOICE_EFFECT,
  isVoiceEffectId,
  getVoiceEffect,
  sanitiseVoiceEffect,
  effectTailSeconds,
  playbackRateFor,
  waveshapeCurve,
  softClipValue,
  softClipCurve,
  effectChainPlan,
} from '../js/effects.js';
import {
  playSamples,
  replayLastPhrase,
  hasLastPhrase,
  lastPhraseInfo,
  clearLastPhrase,
  LAST_PHRASE_TTL_MS,
} from '../js/voice.js';

const near = (a, b, eps = 1e-9) => Math.abs(a - b) <= eps;

// --- Presets ---------------------------------------------------------------

test('effects: six presets in UI order, each with label, emoji and blurb', () => {
  assert.deepEqual(VOICE_EFFECT_IDS, ['squeak', 'giant', 'robot', 'cave-echo', 'underwater', 'whisper']);
  assert.deepEqual(VOICE_EFFECTS.map((e) => e.label), ['Squeak', 'Giant', 'Robot', 'Cave Echo', 'Underwater', 'Whisper']);
  for (const effect of VOICE_EFFECTS) {
    assert.ok(effect.emoji.length > 0, effect.id);
    assert.ok(effect.blurb.length > 0, effect.id);
    assert.ok(Object.isFrozen(effect), effect.id);
    assert.ok(Object.isFrozen(effect.filters), effect.id);
    // A preset sanitises to itself, by id and by object.
    assert.deepEqual(sanitiseVoiceEffect(effect.id), effect);
    assert.deepEqual(sanitiseVoiceEffect(effect), effect);
  }
  assert.equal(new Set(VOICE_EFFECTS.map((e) => e.emoji)).size, 6);
});

test('effects: each preset has its character and stays in safe bounds', () => {
  const byId = Object.fromEntries(VOICE_EFFECTS.map((e) => [e.id, e]));
  assert.ok(byId.squeak.rateMultiplier > 1.4);
  assert.ok(byId.giant.rateMultiplier < 0.7);
  assert.ok(byId.giant.filters.some((f) => f.type === 'lowpass'));
  assert.ok(byId.robot.ringMod && byId.robot.waveshape);
  assert.ok(byId['cave-echo'].delay.feedback > 0.3);
  assert.ok(byId.underwater.filters[0].frequency <= 800);
  assert.ok(byId.underwater.delay.lfoRateHz > 0);
  assert.ok(byId.whisper.gain < 0.7 && byId.whisper.levelGain > 1.5);
  assert.ok(byId.whisper.filters.some((f) => f.type === 'highpass'));

  const limits = VOICE_EFFECT_LIMITS;
  for (const effect of VOICE_EFFECTS) {
    assert.ok(effect.rateMultiplier >= limits.rateMultiplier[0] && effect.rateMultiplier <= limits.rateMultiplier[1], effect.id);
    assert.ok(effect.gain >= limits.gain[0] && effect.gain <= limits.gain[1], effect.id);
    if (effect.delay) {
      assert.ok(effect.delay.feedback < 1, `${effect.id} echo must die away`);
      assert.ok(effect.delay.dryGain + effect.delay.wetGain <= 1.4, effect.id);
    }
  }
});

test('effects: id lookup distinguishes effects, Normal and junk', () => {
  for (const id of VOICE_EFFECT_IDS) assert.equal(isVoiceEffectId(id), true);
  assert.equal(isVoiceEffectId('none'), false);
  assert.equal(isVoiceEffectId('bogus'), false);
  assert.equal(isVoiceEffectId(null), false);
  assert.equal(getVoiceEffect('robot').label, 'Robot');
  assert.equal(getVoiceEffect('none'), NO_VOICE_EFFECT);
  assert.equal(getVoiceEffect('bogus'), null);
  assert.equal(getVoiceEffect(undefined), null);
});

// --- Sanitise --------------------------------------------------------------

test('effects: junk input falls back to Normal, never to silence or NaN', () => {
  for (const junk of [null, undefined, 42, 'bogus', '', {}, [], { id: 'bogus' }, { id: 7 }]) {
    assert.deepEqual(sanitiseVoiceEffect(junk), NO_VOICE_EFFECT, String(junk));
  }
  assert.deepEqual(sanitiseVoiceEffect('none'), NO_VOICE_EFFECT);
});

test('effects: out-of-range and non-finite values are clamped or defaulted', () => {
  const custom = sanitiseVoiceEffect({ rateMultiplier: 99, gain: -5, levelGain: 99 });
  assert.equal(custom.id, 'custom');
  assert.equal(custom.rateMultiplier, VOICE_EFFECT_LIMITS.rateMultiplier[1]);
  assert.equal(custom.gain, VOICE_EFFECT_LIMITS.gain[0]);
  assert.equal(custom.levelGain, VOICE_EFFECT_LIMITS.levelGain[1]);

  const robot = sanitiseVoiceEffect({ id: 'robot', gain: NaN, rateMultiplier: Infinity, levelGain: 'loud' });
  assert.equal(robot.gain, getVoiceEffect('robot').gain);
  assert.equal(robot.rateMultiplier, getVoiceEffect('robot').rateMultiplier);
  assert.equal(robot.levelGain, getVoiceEffect('robot').levelGain);
});

test('effects: partial overrides keep the rest of the preset', () => {
  const cave = sanitiseVoiceEffect({ id: 'cave-echo', delay: { feedback: 9 } });
  assert.equal(cave.delay.feedback, VOICE_EFFECT_LIMITS.delayFeedback[1]);
  assert.equal(cave.delay.timeSeconds, getVoiceEffect('cave-echo').delay.timeSeconds);
  assert.equal(cave.delay.filterFrequency, 1800);

  // Underwater's delay has no feedback filter; an unrelated override must
  // not invent one.
  const underwater = sanitiseVoiceEffect({ id: 'underwater', delay: { feedback: 0.3 } });
  assert.equal(underwater.delay.filterFrequency, null);
  assert.equal(underwater.delay.lfoRateHz, getVoiceEffect('underwater').delay.lfoRateHz);

  assert.equal(sanitiseVoiceEffect({ id: 'cave-echo', delay: null }).delay, null);
  assert.equal(sanitiseVoiceEffect({ id: 'robot', ringMod: { mix: 0 } }).ringMod, null);
  assert.equal(sanitiseVoiceEffect({ id: 'giant', waveshape: { amount: 0 } }).waveshape, null);
  assert.equal(sanitiseVoiceEffect({ delay: { wetGain: 0 } }).delay, null);
});

test('effects: filters are allow-listed, capped and clamped', () => {
  const effect = sanitiseVoiceEffect({
    filters: [
      { type: 'lowpass', frequency: 99999, q: 99, gainDb: 12 },
      { type: 'lowshelf', frequency: 100, q: 0.7, gainDb: 99 },
      { type: 'not-a-filter', frequency: 100 },
      { type: 'highpass', frequency: 200 },
      { type: 'highpass', frequency: 300 },
    ],
  });
  assert.equal(effect.filters.length, VOICE_EFFECT_LIMITS.maxFilters);
  assert.equal(effect.filters[0].frequency, VOICE_EFFECT_LIMITS.filterFrequency[1]);
  assert.equal(effect.filters[0].q, VOICE_EFFECT_LIMITS.filterQ[1]);
  assert.equal(effect.filters[0].gainDb, 0); // gain means nothing on a lowpass
  assert.equal(effect.filters[1].gainDb, VOICE_EFFECT_LIMITS.filterGainDb[1]);
  assert.deepEqual(sanitiseVoiceEffect({ id: 'squeak', filters: null }).filters, []);
});

test('effects: delay LFO can never push the delay time to zero', () => {
  const effect = sanitiseVoiceEffect({ delay: { timeSeconds: 0.01, lfoRateHz: 1, lfoDepthSeconds: 0.02 } });
  assert.ok(effect.delay.lfoDepthSeconds <= effect.delay.timeSeconds * 0.8);
  const still = sanitiseVoiceEffect({ delay: { timeSeconds: 0.2, lfoRateHz: 0, lfoDepthSeconds: 0.01 } });
  assert.equal(still.delay.lfoDepthSeconds, 0);
});

// --- Rate, tail and curves -------------------------------------------------

test('effects: playback rate passes the pet pitch through with no effect', () => {
  assert.equal(playbackRateFor(1.4, null), 1.4);
  assert.equal(playbackRateFor(1.4, 'none'), 1.4);
  assert.equal(playbackRateFor(1.4, 'bogus'), 1.4);
  assert.equal(playbackRateFor(9, null), 2);
  assert.equal(playbackRateFor(0.1, null), 0.5);
  assert.equal(playbackRateFor(NaN, null), 1);
});

test('effects: with an effect, the effect leads and the pet colours it', () => {
  // Squeak on the squeakiest pet stays followable; Giant on a squeaky cat
  // is still properly deep.
  assert.ok(near(playbackRateFor(1.5, 'squeak'), 1.55 * 1.125));
  assert.ok(near(playbackRateFor(1.4, 'giant'), 0.58 * 1.1));
  assert.ok(playbackRateFor(0.88, 'giant') < playbackRateFor(1.4, 'giant'));
  assert.ok(playbackRateFor(1.4, 'squeak') > playbackRateFor(0.88, 'squeak'));
  for (const id of VOICE_EFFECT_IDS) {
    for (const pitch of [0.88, 1.2, 1.5]) {
      const rate = playbackRateFor(pitch, id);
      assert.ok(rate >= VOICE_EFFECT_LIMITS.playbackRate[0] && rate <= VOICE_EFFECT_LIMITS.playbackRate[1], `${id}@${pitch}`);
    }
  }
  assert.equal(playbackRateFor(2, { rateMultiplier: 2 }), VOICE_EFFECT_LIMITS.playbackRate[1]);
  assert.equal(playbackRateFor(0.5, { rateMultiplier: 0.4 }), VOICE_EFFECT_LIMITS.playbackRate[0]);
});

test('effects: echo tail lasts until the repeats fade, and is capped', () => {
  assert.equal(effectTailSeconds(null), 0);
  assert.equal(effectTailSeconds('robot'), 0);
  assert.equal(effectTailSeconds('squeak'), 0);
  const cave = effectTailSeconds('cave-echo');
  assert.ok(cave > 0.8 && cave < 1.6, String(cave));
  const underwater = effectTailSeconds('underwater');
  assert.ok(underwater > 0 && underwater < 0.3, String(underwater));
  const huge = effectTailSeconds({ delay: { timeSeconds: 0.8, feedback: 0.75, wetGain: 0.8 } });
  assert.equal(huge, VOICE_EFFECT_LIMITS.maxTailSeconds);
});

test('effects: waveshape curve is identity at zero and always bounded', () => {
  const identity = waveshapeCurve(0, 101);
  assert.ok(near(identity[0], -1) && near(identity[50], 0) && near(identity[100], 1));
  for (const amount of [0.2, 0.45, 0.8, 1, 99, NaN]) {
    const curve = waveshapeCurve(amount);
    for (let i = 0; i < curve.length; i++) {
      assert.ok(Math.abs(curve[i]) <= 1, `amount=${amount} i=${i}`);
      if (i > 0) assert.ok(curve[i] >= curve[i - 1], 'monotonic');
    }
    // Odd symmetry: negative peaks round off exactly like positive ones.
    assert.ok(near(curve[0], -curve[curve.length - 1], 1e-6));
  }
  assert.ok(waveshapeCurve(0.8)[1023] < waveshapeCurve(0.2)[1023]);
  assert.equal(waveshapeCurve(0.5, 'junk').length, 1024);
});

test('effects: soft-clip limiter is linear below the knee and never clips', () => {
  assert.equal(softClipValue(0), 0);
  assert.equal(softClipValue(0.5), 0.5);
  assert.equal(softClipValue(-0.7), -0.7);
  assert.equal(softClipValue(NaN), 0);
  let previous = -Infinity;
  for (let x = -10; x <= 10; x += 0.05) {
    const y = softClipValue(x);
    assert.ok(Math.abs(y) <= 0.95, `x=${x} y=${y}`);
    assert.ok(y >= previous, 'monotonic');
    previous = y;
  }
  const curve = softClipCurve();
  assert.ok(Math.max(...curve) < 0.95 && Math.min(...curve) > -0.95);
  assert.ok(near(curve[511], 0, 0.01));
});

test('effects: chain plan orders stages with the analyser after the limiter', () => {
  assert.deepEqual(
    effectChainPlan(null).stages,
    ['source', 'fade', 'compressor', 'analyser', 'output'],
  );
  const robot = effectChainPlan('robot').stages;
  const order = ['filter:highpass', 'ring-mod', 'waveshape', 'gain', 'compressor', 'limiter', 'analyser', 'output'];
  const positions = order.map((stage) => robot.indexOf(stage));
  assert.ok(positions.every((pos) => pos >= 0), robot.join(','));
  assert.deepEqual([...positions].sort((a, b) => a - b), positions);

  const cave = effectChainPlan('cave-echo');
  assert.ok(cave.stages.indexOf('delay') < cave.stages.indexOf('gain'));
  assert.equal(cave.tailSeconds, effectTailSeconds('cave-echo'));
  assert.deepEqual(effectChainPlan('bogus').stages, effectChainPlan(null).stages);
});

// --- The WebAudio graph voice.js builds ------------------------------------

let rafCallback = null;
globalThis.requestAnimationFrame = (callback) => {
  rafCallback = callback;
  return 1;
};
globalThis.cancelAnimationFrame = () => {
  rafCallback = null;
};
const runFrame = () => {
  const callback = rafCallback;
  rafCallback = null;
  callback?.();
};

class FakeParam {
  constructor(value = 0) {
    this.value = value;
    this.events = [];
  }

  setValueAtTime(value, at) {
    this.value = value;
    this.events.push(['set', value, at]);
  }

  linearRampToValueAtTime(value, at) {
    this.events.push(['ramp', value, at]);
  }
}

class FakeNode {
  constructor(kind) {
    this.kind = kind;
    this.connections = [];
    this.disconnects = 0;
  }

  connect(destination) {
    this.connections.push(destination);
    return destination;
  }

  disconnect() {
    this.disconnects += 1;
    this.connections = [];
  }
}

function fakeContext({ sampleRate = 48000, missing = [] } = {}) {
  const created = [];
  const make = (kind, setup) => () => {
    if (missing.includes(kind)) throw new Error(`no ${kind}`);
    const node = new FakeNode(kind);
    setup?.(node);
    created.push(node);
    return node;
  };
  const param = (node, name, value = 0) => {
    node[name] = new FakeParam(value);
    node[name].owner = node;
  };
  const ctx = {
    sampleRate,
    currentTime: 0,
    destination: new FakeNode('destination'),
    created,
    buffers: [],
    createBuffer(channels, length, rate) {
      const buffer = {
        channels,
        length,
        sampleRate: rate,
        duration: length / rate,
        data: null,
        copyToChannel(data) {
          this.data = Float32Array.from(data);
        },
      };
      ctx.buffers.push(buffer);
      return buffer;
    },
    createBufferSource: make('source', (node) => {
      param(node, 'playbackRate', 1);
      node.buffer = null;
      node.onended = null;
      node.starts = 0;
      node.stops = 0;
      node.start = () => { node.starts += 1; };
      node.stop = () => { node.stops += 1; };
    }),
    createGain: make('gain', (node) => param(node, 'gain', 1)),
    createDynamicsCompressor: make('compressor', (node) => {
      for (const name of ['threshold', 'knee', 'ratio', 'attack', 'release']) param(node, name);
    }),
    createAnalyser: make('analyser', (node) => {
      node.fftSize = 2048;
      node.levelValue = 0;
      node.getFloatTimeDomainData = (array) => array.fill(node.levelValue);
    }),
    createBiquadFilter: make('filter', (node) => {
      node.type = 'lowpass';
      // Real BiquadFilterNode AudioParams: frequency, Q (capital), gain.
      // Deliberately no lowercase `q`: providing one masked a real bug
      // where node.q.value threw and effects fell back to plain voice.
      for (const name of ['frequency', 'Q', 'gain']) param(node, name);
    }),
    createDelay: (maxDelay) => {
      const node = make('delay', (n) => param(n, 'delayTime'))();
      node.maxDelay = maxDelay;
      return node;
    },
    createWaveShaper: make('waveshaper', (node) => {
      node.curve = null;
      node.oversample = 'none';
    }),
    createOscillator: make('oscillator', (node) => {
      node.type = 'sine';
      param(node, 'frequency', 440);
      node.starts = 0;
      node.stops = 0;
      node.start = () => { node.starts += 1; };
      node.stop = () => { node.stops += 1; };
    }),
  };
  ctx.byKind = (kind) => created.filter((node) => node.kind === kind);
  return ctx;
}

const phrase = (seconds = 1, sampleRate = 48000) =>
  Float32Array.from({ length: seconds * sampleRate }, (_, i) => Math.sin(i / 20) * 0.5);

test('voice: no effect builds the original graph with original settings', () => {
  clearLastPhrase();
  const ctx = fakeContext();
  const output = new FakeNode('output');
  let done = 0;
  const levels = [];
  const handle = playSamples(ctx, phrase(), 1.4, {
    onLevel: (level) => levels.push(level),
    onDone: () => { done += 1; },
    output,
  });
  assert.deepEqual(ctx.created.map((n) => n.kind), ['source', 'gain', 'compressor', 'analyser']);
  const [source, fade, compressor, analyser] = ctx.created;
  assert.deepEqual(source.connections, [fade]);
  assert.deepEqual(fade.connections, [compressor]);
  assert.deepEqual(compressor.connections, [analyser]);
  assert.deepEqual(analyser.connections, [output]);
  assert.equal(compressor.threshold.value, -18);
  assert.equal(compressor.ratio.value, 4);
  assert.equal(source.playbackRate.value, 1.4);
  assert.equal(handle.effect, 'none');
  assert.equal(handle.effectApplied, false); // Normal is not an effect
  assert.equal(handle.effectError, null);
  assert.equal(handle.rate, 1.4);
  assert.ok(near(handle.durationSeconds, 1 / 1.4, 1e-6));

  source.onended();
  assert.equal(done, 1);
  assert.equal(levels.at(-1), 0);
  assert.ok(ctx.created.every((node) => node.disconnects >= 1));
});

test('voice: robot builds ring-mod, saturation and a limiter before the analyser', () => {
  clearLastPhrase();
  const ctx = fakeContext();
  const output = new FakeNode('output');
  let done = 0;
  const handle = playSamples(ctx, phrase(), 1.4, {
    effect: 'robot',
    onDone: () => { done += 1; },
    output,
  });
  assert.equal(handle.effect, 'robot');
  assert.equal(handle.rate, playbackRateFor(1.4, 'robot'));

  const [carrier] = ctx.byKind('oscillator');
  assert.equal(carrier.frequency.value, 55);
  assert.equal(carrier.starts, 1);
  // The carrier drives a gain param (the wet path), not an audio input.
  const carrierGain = carrier.connections[0];
  assert.equal(carrierGain.kind, 'gain');
  assert.equal(carrierGain.gain.value, getVoiceEffect('robot').ringMod.mix);
  assert.ok(carrierGain.connections[0] instanceof FakeParam);

  const shapers = ctx.byKind('waveshaper');
  assert.equal(shapers.length, 2); // saturation, then the safety limiter
  const limiter = shapers[1];
  assert.ok(Math.max(...limiter.curve) < 0.95);
  const [compressor] = ctx.byKind('compressor');
  const [analyser] = ctx.byKind('analyser');
  assert.equal(compressor.threshold.value, -15);
  assert.equal(compressor.ratio.value, 6);
  assert.deepEqual(compressor.connections, [limiter]);
  assert.deepEqual(limiter.connections, [analyser]);
  assert.deepEqual(analyser.connections, [output]);

  handle.stop();
  assert.equal(done, 0); // interrupted: onDone is not called
  assert.equal(carrier.stops, 1);
  assert.ok(ctx.created.every((node) => node.disconnects >= 1));
});

test('voice: cave echo keeps playing (and reporting levels) through its tail', () => {
  clearLastPhrase();
  mock.timers.enable({ apis: ['setTimeout'] });
  try {
    const ctx = fakeContext();
    const levels = [];
    let done = 0;
    const handle = playSamples(ctx, phrase(), 1.2, {
      effect: 'cave-echo',
      onLevel: (level) => levels.push(level),
      onDone: () => { done += 1; },
      output: new FakeNode('output'),
    });
    assert.ok(handle.durationSeconds > 1 / handle.rate + 0.8, String(handle.durationSeconds));
    const [delayNode] = ctx.byKind('delay');
    assert.equal(delayNode.delayTime.value, 0.28);
    // Feedback loop: delay -> darken filter -> feedback gain -> delay.
    const darken = delayNode.connections.find((node) => node.kind === 'filter');
    assert.ok(darken);
    const feedback = darken.connections[0];
    assert.equal(feedback.gain.value, getVoiceEffect('cave-echo').delay.feedback);
    assert.deepEqual(feedback.connections, [delayNode]);

    const [source] = ctx.byKind('source');
    source.onended();
    assert.equal(done, 0); // echo still ringing: not done, mic stays shut
    ctx.byKind('analyser')[0].levelValue = 0.2;
    runFrame();
    assert.ok(levels.at(-1) > 0, 'mouth follows the echo tail');

    mock.timers.tick(effectTailSeconds('cave-echo') * 1000 + 10);
    assert.equal(done, 1);
    assert.equal(levels.at(-1), 0);
  } finally {
    mock.timers.reset();
  }
});

test('voice: stopping during the echo tail cancels the pending finish', () => {
  clearLastPhrase();
  mock.timers.enable({ apis: ['setTimeout'] });
  try {
    const ctx = fakeContext();
    let done = 0;
    const handle = playSamples(ctx, phrase(), 1.2, {
      effect: 'cave-echo',
      onDone: () => { done += 1; },
    });
    ctx.byKind('source')[0].onended();
    handle.stop();
    mock.timers.tick(5000);
    assert.equal(done, 0);
  } finally {
    mock.timers.reset();
  }
});

test('voice: underwater wobbles its delay time with an LFO', () => {
  clearLastPhrase();
  const ctx = fakeContext();
  const handle = playSamples(ctx, phrase(), 1.3, { effect: 'underwater' });
  const [delayNode] = ctx.byKind('delay');
  assert.equal(delayNode.delayTime.value, getVoiceEffect('underwater').delay.timeSeconds);
  const [lfo] = ctx.byKind('oscillator');
  assert.equal(lfo.frequency.value, getVoiceEffect('underwater').delay.lfoRateHz);
  const lfoGain = lfo.connections[0];
  assert.equal(lfoGain.gain.value, getVoiceEffect('underwater').delay.lfoDepthSeconds);
  assert.deepEqual(lfoGain.connections, [delayNode.delayTime]);
  const [filter] = ctx.byKind('filter');
  assert.equal(filter.type, 'lowpass');
  assert.equal(filter.frequency.value, 750);
  handle.stop();
});

test('voice: a missing node type falls back to plain, but loudly', () => {
  clearLastPhrase();
  const ctx = fakeContext({ missing: ['delay'] });
  const output = new FakeNode('output');
  let done = 0;
  const errors = [];
  const logged = mock.method(console, 'error', () => {});
  let handle;
  try {
    handle = playSamples(ctx, phrase(), 1.2, {
      effect: 'cave-echo',
      onDone: () => { done += 1; },
      onEffectError: (error, info) => errors.push([error, info]),
      output,
    });
  } finally {
    logged.mock.restore();
  }
  // The fallback is surfaced three ways, never silently masked.
  assert.equal(handle.effect, 'cave-echo');
  assert.equal(handle.effectApplied, false);
  assert.ok(handle.effectError instanceof Error);
  assert.equal(errors.length, 1);
  assert.equal(errors[0][1].effect, 'cave-echo');
  assert.equal(logged.mock.calls.length, 1);
  const [compressor] = ctx.byKind('compressor');
  const [analyser] = ctx.byKind('analyser');
  assert.equal(compressor.threshold.value, -18); // plain settings restored
  assert.deepEqual(analyser.connections, [output]);
  ctx.byKind('source')[0].onended();
  assert.equal(done, 1); // no tail timer: finishes with the recording
});

test('voice: whisper still moves the mouth thanks to levelGain', () => {
  clearLastPhrase();
  const levelFor = (effect) => {
    const ctx = fakeContext();
    const levels = [];
    // The level is smoothed over real time: give both voices the same 16 ms frame,
    // or the comparison depends on how fast this machine happens to run.
    let now = 1000;
    const clock = mock.method(performance, 'now', () => now);
    try {
      const handle = playSamples(ctx, phrase(), 1.2, {
        effect,
        onLevel: (level) => levels.push(level),
      });
      ctx.byKind('analyser')[0].levelValue = 0.1;
      now += 16;
      runFrame();
      handle.stop();
    } finally {
      clock.mock.restore();
    }
    return levels[0] ?? 0;
  };
  const plain = levelFor(null);
  const whisper = levelFor('whisper');
  assert.ok(plain > 0);
  assert.ok(whisper > plain * 1.4, `whisper=${whisper} plain=${plain}`);
});

// --- Retention and replay --------------------------------------------------

test('voice: last phrase is retained in memory and replayed with a new effect', () => {
  clearLastPhrase();
  assert.equal(hasLastPhrase(), false);
  assert.equal(lastPhraseInfo(), null);
  assert.equal(replayLastPhrase(fakeContext(), { effect: 'robot' }), null);

  const ctx = fakeContext();
  const samples = phrase(1);
  const handle = playSamples(ctx, samples, 1.4, { output: new FakeNode('output') });
  handle.stop();
  assert.equal(hasLastPhrase(), true);
  assert.deepEqual(lastPhraseInfo(), { sampleCount: 48000, sampleRate: 48000, durationSeconds: 1 });

  // Mutating the caller's buffer afterwards cannot corrupt the replay.
  samples.fill(0);
  const replayCtx = fakeContext();
  const replay = replayLastPhrase(replayCtx, { effect: 'robot', output: new FakeNode('output') });
  assert.ok(replay);
  assert.equal(replay.effect, 'robot');
  assert.equal(replay.rate, playbackRateFor(1.4, 'robot')); // original pet pitch remembered
  const peak = Math.max(...replayCtx.buffers[0].data.map(Math.abs));
  assert.ok(peak > 0.1, String(peak));
  replay.stop();

  // A different pet pitch can be supplied for the replay.
  const replay2Ctx = fakeContext();
  const replay2 = replayLastPhrase(replay2Ctx, { effect: 'giant', rate: 0.88 });
  assert.equal(replay2.rate, playbackRateFor(0.88, 'giant'));
  replay2.stop();

  clearLastPhrase();
  assert.equal(hasLastPhrase(), false);
  assert.equal(replayLastPhrase(fakeContext(), { effect: 'squeak' }), null);
});

test('voice: remember=false and empty playback never clobber the last phrase', () => {
  clearLastPhrase();
  const ctx = fakeContext();
  playSamples(ctx, phrase(), 1.2, { remember: false }).stop();
  assert.equal(hasLastPhrase(), false);

  playSamples(fakeContext(), phrase(), 1.2, {}).stop();
  assert.equal(hasLastPhrase(), true);
  playSamples(fakeContext(), new Float32Array(0), 1.2, {}).stop();
  assert.equal(hasLastPhrase(), true);
  assert.equal(lastPhraseInfo().sampleCount, 48000);
  clearLastPhrase();
});

test('voice: retained phrase is capped and keeps its recording sample rate', () => {
  clearLastPhrase();
  const ctx = fakeContext({ sampleRate: 48000 });
  // 31 seconds at a 1kHz recording rate: retained copy caps at 30s, and
  // the buffer is created at the recording rate so pitch is preserved.
  const handle = playSamples(ctx, phrase(31, 1000), 1.2, { sampleRate: 1000 });
  assert.equal(ctx.buffers[0].sampleRate, 1000);
  assert.equal(lastPhraseInfo().sampleCount, 30000);
  assert.equal(lastPhraseInfo().durationSeconds, 30);
  handle.stop();

  const replayCtx = fakeContext({ sampleRate: 44100 });
  const replay = replayLastPhrase(replayCtx, { effect: 'squeak' });
  assert.equal(replayCtx.buffers[0].sampleRate, 1000);
  replay.stop();
  clearLastPhrase();
});

test('voice: every effect actually builds its graph (no plain fallback)', () => {
  // Regression: node.q.value (lowercase) threw in real browsers, the
  // catch silently wired the plain graph, and every effect sounded
  // Normal. With a spec-accurate fake (Q only) that must fail here.
  for (const id of VOICE_EFFECT_IDS) {
    clearLastPhrase();
    const ctx = fakeContext();
    const errors = [];
    const logged = mock.method(console, 'error', () => {});
    let handle;
    try {
      handle = playSamples(ctx, phrase(), 1.2, {
        effect: id,
        onEffectError: (error) => errors.push(error),
        output: new FakeNode('output'),
      });
    } finally {
      logged.mock.restore();
    }
    assert.equal(handle.effectApplied, true, `${id} must not fall back to plain`);
    assert.equal(handle.effectError, null, id);
    assert.deepEqual(errors, [], id);
    assert.equal(logged.mock.calls.length, 0, `${id} logged an effect error`);
    // Effected compressor + limiter prove it is not the plain graph.
    const [compressor] = ctx.byKind('compressor');
    assert.equal(compressor.threshold.value, -15, id);
    assert.ok(ctx.byKind('waveshaper').length >= 1, `${id} limiter`);
    // Every preset filter got its Q (capital) set from preset q.
    const preset = getVoiceEffect(id);
    const filters = ctx.byKind('filter');
    assert.ok(filters.length >= preset.filters.length, id);
    preset.filters.forEach((filter, i) => {
      assert.equal(filters[i].type, filter.type, `${id} filter ${i}`);
      assert.equal(filters[i].Q.value, filter.q, `${id} filter ${i} Q`);
      assert.equal(filters[i].frequency.value, filter.frequency, `${id} filter ${i} frequency`);
    });
    handle.stop();
  }
  clearLastPhrase();
});

test('voice: cave-echo feedback filter Q is set (second Q site)', () => {
  clearLastPhrase();
  const ctx = fakeContext();
  const handle = playSamples(ctx, phrase(), 1.2, { effect: 'cave-echo' });
  assert.equal(handle.effectApplied, true);
  const [delayNode] = ctx.byKind('delay');
  const darken = delayNode.connections.find((node) => node.kind === 'filter');
  assert.ok(darken, 'feedback darken filter');
  assert.equal(darken.Q.value, 0.5);
  handle.stop();
  clearLastPhrase();
});

// --- Retention expiry (privacy: forgotten after two minutes) ------------

test('voice: retained phrase is forgotten after two minutes', () => {
  assert.equal(LAST_PHRASE_TTL_MS, 120000);
  clearLastPhrase();
  mock.timers.enable({ apis: ['setTimeout'] });
  try {
    playSamples(fakeContext(), phrase(), 1.2, {}).stop();
    assert.equal(hasLastPhrase(), true);
    mock.timers.tick(LAST_PHRASE_TTL_MS - 1);
    assert.equal(hasLastPhrase(), true, 'still replayable just before 2 minutes');
    mock.timers.tick(1);
    assert.equal(hasLastPhrase(), false, 'forgotten at 2 minutes');
    assert.equal(lastPhraseInfo(), null);
    assert.equal(replayLastPhrase(fakeContext(), { effect: 'robot' }), null);
  } finally {
    mock.timers.reset();
    clearLastPhrase();
  }
});

test('voice: a new phrase replaces the expiry timer; clear cancels it', () => {
  clearLastPhrase();
  mock.timers.enable({ apis: ['setTimeout'] });
  try {
    playSamples(fakeContext(), phrase(1), 1.2, {}).stop();
    mock.timers.tick(60000);
    // New phrase at t=60s: the old deadline (t=120s) must not drop it.
    playSamples(fakeContext(), phrase(2), 1.2, {}).stop();
    assert.equal(lastPhraseInfo().sampleCount, 96000);
    mock.timers.tick(60000);
    assert.equal(hasLastPhrase(), true, 'old timer was replaced, not inherited');
    mock.timers.tick(60000);
    assert.equal(hasLastPhrase(), false, 'forgotten 2 minutes after the new phrase');

    // Clearing cancels the timer: it cannot drop a later phrase.
    playSamples(fakeContext(), phrase(1), 1.2, {}).stop();
    mock.timers.tick(60000);
    clearLastPhrase();
    playSamples(fakeContext(), phrase(1), 1.2, {}).stop();
    mock.timers.tick(60000);
    assert.equal(hasLastPhrase(), true, 'cancelled timer did not fire on the new phrase');
    mock.timers.tick(60000);
    assert.equal(hasLastPhrase(), false);
  } finally {
    mock.timers.reset();
    clearLastPhrase();
  }
});

test('voice: replaying does not extend the two-minute retention', () => {
  clearLastPhrase();
  mock.timers.enable({ apis: ['setTimeout'] });
  try {
    playSamples(fakeContext(), phrase(), 1.2, {}).stop();
    mock.timers.tick(90000);
    const replay = replayLastPhrase(fakeContext(), { effect: 'robot' });
    assert.ok(replay, 'replayable at 90s');
    replay.stop();
    mock.timers.tick(30000);
    assert.equal(hasLastPhrase(), false, 'forgotten 2 minutes after it was heard, replay or not');
  } finally {
    mock.timers.reset();
    clearLastPhrase();
  }
});
