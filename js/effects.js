// Voice effect presets: pure data and maths, no browser APIs, so this
// module can be unit-tested in Node and imported anywhere. voice.js turns
// a preset into a WebAudio graph; nothing here touches the network or
// storage, and the audio itself never leaves the device.
//
// A preset is plain data:
//   rateMultiplier  playback-rate multiplier (see playbackRateFor)
//   gain            makeup/trim gain applied before the limiter
//   levelGain       scales the analyser level that drives the mouth, so a
//                   quiet effect (whisper) still moves the mouth visibly
//   filters         up to three biquads, in order:
//                   { type, frequency, q, gainDb } (gainDb only shelves/peaking)
//   delay           { timeSeconds, feedback, wetGain, dryGain,
//                     filterFrequency, lfoRateHz, lfoDepthSeconds } or null.
//                   filterFrequency darkens each repeat (null = no filter);
//                   the LFO wobbles the delay time (underwater chorus).
//   waveshape       { amount } gentle saturation, or null
//   ringMod         { frequencyHz, mix } robot ring modulation, or null
//
// Every value that reaches the audio graph goes through
// sanitiseVoiceEffect first, so a corrupt setting or a hand-edited preset
// can never produce feedback howl, a NaN gain, or a rate that turns speech
// into chipmunk noise.

const clamp = (value, low, high) => Math.min(high, Math.max(low, value));

// The hard bounds sanitiseVoiceEffect enforces. Feedback stays well below
// 1 so an echo always dies away; gains and rates stay in ranges a young
// child can still understand.
export const VOICE_EFFECT_LIMITS = Object.freeze({
  rateMultiplier: Object.freeze([0.4, 2]),
  gain: Object.freeze([0.1, 1.6]),
  levelGain: Object.freeze([0.5, 2.5]),
  filterFrequency: Object.freeze([40, 12000]),
  filterQ: Object.freeze([0.3, 8]),
  filterGainDb: Object.freeze([-18, 18]),
  maxFilters: 3,
  delayTimeSeconds: Object.freeze([0.005, 0.8]),
  delayFeedback: Object.freeze([0, 0.75]),
  delayWetGain: Object.freeze([0, 0.8]),
  delayDryGain: Object.freeze([0.2, 1]),
  delayFilterFrequency: Object.freeze([200, 8000]),
  delayLfoRateHz: Object.freeze([0, 5]),
  delayLfoDepthSeconds: Object.freeze([0, 0.02]),
  waveshapeAmount: Object.freeze([0, 1]),
  ringModFrequencyHz: Object.freeze([20, 400]),
  ringModMix: Object.freeze([0, 1]),
  // Overall playback rate after the pet's pitch and the effect combine.
  playbackRate: Object.freeze([0.4, 2.4]),
  maxTailSeconds: 2.5,
});

const FILTER_TYPES = new Set([
  'lowpass', 'highpass', 'bandpass', 'peaking', 'lowshelf', 'highshelf', 'notch', 'allpass',
]);

function deepFreeze(value) {
  if (value && typeof value === 'object') {
    for (const child of Object.values(value)) deepFreeze(child);
    Object.freeze(value);
  }
  return value;
}

// The neutral preset: exactly the playback the app had before effects.
// It is not one of the six effect buttons, but 'none' is a valid effect id
// everywhere an effect is accepted, so the UI can offer a Normal chip.
export const NO_VOICE_EFFECT = deepFreeze({
  id: 'none',
  label: 'Normal',
  emoji: '🔊',
  blurb: "The pet's usual voice",
  rateMultiplier: 1,
  gain: 1,
  levelGain: 1,
  filters: [],
  delay: null,
  waveshape: null,
  ringMod: null,
});

// The six effects, in the order the UI should show them. Tuned to stay
// intelligible: the fun is in the colour, not in losing the words.
export const VOICE_EFFECTS = deepFreeze([
  {
    id: 'squeak',
    label: 'Squeak',
    emoji: '🐭',
    blurb: 'Tiny and squeaky',
    rateMultiplier: 1.55,
    gain: 0.95,
    levelGain: 1,
    filters: [
      { type: 'highpass', frequency: 350, q: 0.7, gainDb: 0 },
      { type: 'peaking', frequency: 3500, q: 0.8, gainDb: 4 },
    ],
    delay: null,
    waveshape: null,
    ringMod: null,
  },
  {
    id: 'giant',
    label: 'Giant',
    emoji: '🦖',
    blurb: 'Big and rumbly',
    rateMultiplier: 0.58,
    gain: 1.3,
    levelGain: 1.1,
    filters: [
      { type: 'lowshelf', frequency: 180, q: 0.7, gainDb: 6 },
      { type: 'lowpass', frequency: 1100, q: 0.5, gainDb: 0 },
    ],
    delay: null,
    waveshape: { amount: 0.45 },
    ringMod: null,
  },
  {
    id: 'robot',
    label: 'Robot',
    emoji: '🤖',
    blurb: 'Beepy robot voice',
    rateMultiplier: 0.95,
    gain: 1.5,
    levelGain: 1.2,
    filters: [
      { type: 'highpass', frequency: 300, q: 0.7, gainDb: 0 },
      { type: 'peaking', frequency: 1800, q: 0.7, gainDb: 3 },
    ],
    delay: null,
    waveshape: { amount: 0.8 },
    ringMod: { frequencyHz: 55, mix: 0.65 },
  },
  {
    id: 'cave-echo',
    label: 'Cave Echo',
    emoji: '🦇',
    blurb: 'Echoes in a cave',
    rateMultiplier: 0.94,
    gain: 0.9,
    levelGain: 1,
    filters: [{ type: 'lowpass', frequency: 4200, q: 0.5, gainDb: 0 }],
    delay: {
      timeSeconds: 0.28,
      feedback: 0.42,
      wetGain: 0.5,
      dryGain: 0.85,
      filterFrequency: 1800,
      lfoRateHz: 0,
      lfoDepthSeconds: 0,
    },
    waveshape: null,
    ringMod: null,
  },
  {
    id: 'underwater',
    label: 'Underwater',
    emoji: '🐠',
    blurb: 'Bubbly and wobbly',
    rateMultiplier: 0.82,
    gain: 1.05,
    levelGain: 1.4,
    filters: [{ type: 'lowpass', frequency: 750, q: 1, gainDb: 0 }],
    delay: {
      timeSeconds: 0.018,
      feedback: 0.25,
      wetGain: 0.35,
      dryGain: 0.8,
      filterFrequency: null,
      lfoRateHz: 0.6,
      lfoDepthSeconds: 0.006,
    },
    waveshape: null,
    ringMod: null,
  },
  {
    id: 'whisper',
    label: 'Whisper',
    emoji: '🤫',
    blurb: 'Soft and secret',
    rateMultiplier: 0.98,
    gain: 0.55,
    levelGain: 1.8,
    filters: [
      { type: 'highpass', frequency: 900, q: 0.7, gainDb: 0 },
      { type: 'highshelf', frequency: 6000, q: 0.7, gainDb: 5 },
    ],
    delay: null,
    waveshape: null,
    ringMod: null,
  },
]);

export const VOICE_EFFECT_IDS = Object.freeze(VOICE_EFFECTS.map((effect) => effect.id));

// True only for the six effect ids ('none' is valid input elsewhere, but
// it is not an effect). Use this to validate a stored setting.
export function isVoiceEffectId(id) {
  return VOICE_EFFECT_IDS.includes(id);
}

// The frozen preset for an id, NO_VOICE_EFFECT for 'none', or null for
// anything unknown. Callers that just want something playable should use
// sanitiseVoiceEffect, which falls back to Normal instead of null.
export function getVoiceEffect(id) {
  if (id === 'none') return NO_VOICE_EFFECT;
  return VOICE_EFFECTS.find((effect) => effect.id === id) ?? null;
}

const number = (value, fallback, [low, high]) =>
  (Number.isFinite(value) ? clamp(value, low, high) : fallback);

function text(value, fallback, maxChars) {
  if (typeof value !== 'string') return fallback;
  const trimmed = value.trim();
  return trimmed ? [...trimmed].slice(0, maxChars).join('') : fallback;
}

function sanitiseFilter(input) {
  if (!input || typeof input !== 'object' || !FILTER_TYPES.has(input.type)) return null;
  const usesGain = input.type === 'peaking' || input.type === 'lowshelf' || input.type === 'highshelf';
  return {
    type: input.type,
    frequency: number(input.frequency, 1000, VOICE_EFFECT_LIMITS.filterFrequency),
    q: number(input.q, 0.7, VOICE_EFFECT_LIMITS.filterQ),
    gainDb: usesGain ? number(input.gainDb, 0, VOICE_EFFECT_LIMITS.filterGainDb) : 0,
  };
}

function sanitiseFilters(input, fallback) {
  if (input === undefined) return fallback.map((filter) => ({ ...filter }));
  if (input === null) return [];
  const list = Array.isArray(input) ? input : [input];
  return list
    .map(sanitiseFilter)
    .filter(Boolean)
    .slice(0, VOICE_EFFECT_LIMITS.maxFilters);
}

const DELAY_DEFAULTS = {
  timeSeconds: 0.25,
  feedback: 0.3,
  wetGain: 0.35,
  dryGain: 0.85,
  filterFrequency: null,
  lfoRateHz: 0,
  lfoDepthSeconds: 0,
};

function sanitiseDelay(input, fallback) {
  if (input === undefined) return fallback ? { ...fallback } : null;
  if (!input || typeof input !== 'object') return null;
  const base = fallback ?? DELAY_DEFAULTS;
  const limits = VOICE_EFFECT_LIMITS;
  const timeSeconds = number(input.timeSeconds, base.timeSeconds, limits.delayTimeSeconds);
  const wetGain = number(input.wetGain, base.wetGain, limits.delayWetGain);
  // A delay nobody can hear is just a volume cut; drop it entirely.
  if (wetGain < 0.01) return null;
  const lfoRateHz = number(input.lfoRateHz, base.lfoRateHz, limits.delayLfoRateHz);
  return {
    timeSeconds,
    feedback: number(input.feedback, base.feedback, limits.delayFeedback),
    wetGain,
    dryGain: number(input.dryGain, base.dryGain, limits.delayDryGain),
    filterFrequency: input.filterFrequency === undefined
      ? base.filterFrequency
      : input.filterFrequency === null
        ? null
        : number(input.filterFrequency, base.filterFrequency ?? 2000, limits.delayFilterFrequency),
    lfoRateHz,
    // The wobble must never push the delay time to (or past) zero.
    lfoDepthSeconds: lfoRateHz > 0
      ? Math.min(
        number(input.lfoDepthSeconds, base.lfoDepthSeconds, limits.delayLfoDepthSeconds),
        timeSeconds * 0.8,
      )
      : 0,
  };
}

function sanitiseWaveshape(input, fallback) {
  if (input === undefined) return fallback ? { ...fallback } : null;
  if (!input || typeof input !== 'object') return null;
  const amount = number(input.amount, fallback?.amount ?? 0, VOICE_EFFECT_LIMITS.waveshapeAmount);
  return amount < 0.01 ? null : { amount };
}

function sanitiseRingMod(input, fallback) {
  if (input === undefined) return fallback ? { ...fallback } : null;
  if (!input || typeof input !== 'object') return null;
  const mix = number(input.mix, fallback?.mix ?? 0, VOICE_EFFECT_LIMITS.ringModMix);
  if (mix < 0.01) return null;
  return {
    frequencyHz: number(
      input.frequencyHz,
      fallback?.frequencyHz ?? 55,
      VOICE_EFFECT_LIMITS.ringModFrequencyHz,
    ),
    mix,
  };
}

const PARAM_KEYS = ['rateMultiplier', 'gain', 'levelGain', 'filters', 'delay', 'waveshape', 'ringMod'];

// Turn anything a caller might pass — an effect id, 'none', null, a preset
// object, a partial override of a known preset ({ id: 'robot', gain: 1.2 }),
// or junk — into a complete, clamped, frozen preset that is always safe to
// build an audio graph from. Unknown ids and junk fall back to Normal:
// a wrong effect must never silence or blast the pet.
export function sanitiseVoiceEffect(input) {
  if (typeof input === 'string') {
    const preset = getVoiceEffect(input);
    return preset ? sanitiseVoiceEffect({ ...preset }) : NO_VOICE_EFFECT;
  }
  if (!input || typeof input !== 'object') return NO_VOICE_EFFECT;

  const known = getVoiceEffect(input.id);
  const hasParams = PARAM_KEYS.some((key) => input[key] !== undefined);
  if (!known && !hasParams) return NO_VOICE_EFFECT;
  const base = known ?? NO_VOICE_EFFECT;
  const limits = VOICE_EFFECT_LIMITS;

  return deepFreeze({
    id: known ? known.id : 'custom',
    label: text(input.label, known ? known.label : 'Custom', 40),
    emoji: text(input.emoji, known ? known.emoji : '🔊', 4),
    blurb: text(input.blurb, known ? known.blurb : '', 80),
    rateMultiplier: number(input.rateMultiplier, base.rateMultiplier, limits.rateMultiplier),
    gain: number(input.gain, base.gain, limits.gain),
    levelGain: number(input.levelGain, base.levelGain, limits.levelGain),
    filters: sanitiseFilters(input.filters, base.filters),
    delay: sanitiseDelay(input.delay, base.delay),
    waveshape: sanitiseWaveshape(input.waveshape, base.waveshape),
    ringMod: sanitiseRingMod(input.ringMod, base.ringMod),
  });
}

// How long the effect keeps sounding after the recording itself ends (the
// echo repeats). Playback is not "done" — and the mic must not reopen —
// until this tail has played out.
export function effectTailSeconds(effect) {
  const { delay } = sanitiseVoiceEffect(effect);
  if (!delay) return 0;
  // Count repeats until they fade below audibility next to the dry voice.
  let repeats = 1;
  let level = delay.wetGain;
  while (level * delay.feedback >= 0.02 && repeats < 12) {
    level *= delay.feedback;
    repeats += 1;
  }
  return Math.min(VOICE_EFFECT_LIMITS.maxTailSeconds, repeats * delay.timeSeconds + 0.08);
}

// Combine the pet's pitch with an effect's rate multiplier. With no effect
// the pet's rate passes through exactly as before. With an effect, the
// effect leads and the pet's pitch only colours it (a quarter weight):
// multiplying outright would make Giant on a squeaky cat barely deep, and
// Squeak on the bunny too fast to follow.
export function playbackRateFor(baseRate, effect) {
  const base = Number.isFinite(baseRate) ? clamp(baseRate, 0.5, 2) : 1;
  const preset = sanitiseVoiceEffect(effect);
  if (preset.id === 'none') return base;
  const coloured = preset.rateMultiplier * (1 + (base - 1) * 0.25);
  return clamp(coloured, ...VOICE_EFFECT_LIMITS.playbackRate);
}

// Saturation curve for a WaveShaperNode: tanh soft-clipping whose slope at
// zero is 1, so quiet speech keeps its volume and only peaks round off.
// Amount 0 is the identity; the output can never reach full scale.
export function waveshapeCurve(amount, length = 1024) {
  const size = Number.isFinite(length) ? clamp(Math.round(length), 16, 8192) : 1024;
  const strength = number(amount, 0, VOICE_EFFECT_LIMITS.waveshapeAmount) * 3;
  const curve = new Float32Array(size);
  for (let i = 0; i < size; i++) {
    const x = (i / (size - 1)) * 2 - 1;
    curve[i] = strength < 0.001 ? x : Math.tanh(strength * x) / strength;
  }
  return curve;
}

// Final safety ceiling: perfectly linear up to the knee, then easing
// towards the ceiling. Whatever the filters, echo and makeup gain stack
// up to, the speakers never see a sample past the ceiling.
export function softClipValue(value, { knee = 0.7, ceiling = 0.95 } = {}) {
  const safeKnee = number(knee, 0.7, [0.1, 0.95]);
  const safeCeiling = clamp(number(ceiling, 0.95, [0.2, 0.99]), safeKnee + 0.01, 0.99);
  const x = Number.isFinite(value) ? value : 0;
  const magnitude = Math.abs(x);
  if (magnitude <= safeKnee) return x;
  const headroom = safeCeiling - safeKnee;
  return Math.sign(x) * (safeKnee + headroom * Math.tanh((magnitude - safeKnee) / headroom));
}

export function softClipCurve(length = 1024, options = {}) {
  const size = Number.isFinite(length) ? clamp(Math.round(length), 16, 8192) : 1024;
  const curve = new Float32Array(size);
  for (let i = 0; i < size; i++) {
    curve[i] = softClipValue((i / (size - 1)) * 2 - 1, options);
  }
  return curve;
}

// The ordered stages voice.js will build for an effect, plus the derived
// numbers it needs. Pure, so the chain shape can be tested without a
// browser; the analyser always sits after the limiter so the mouth follows
// what is actually heard, echo tail included.
export function effectChainPlan(effect) {
  const preset = sanitiseVoiceEffect(effect);
  const isNone = preset.id === 'none';
  const stages = ['source', 'fade'];
  if (!isNone) {
    for (const filter of preset.filters) stages.push(`filter:${filter.type}`);
    if (preset.ringMod) stages.push('ring-mod');
    if (preset.waveshape) stages.push('waveshape');
    if (preset.delay) stages.push('delay');
    stages.push('gain');
  }
  stages.push('compressor');
  if (!isNone) stages.push('limiter');
  stages.push('analyser', 'output');
  return deepFreeze({
    preset,
    stages,
    tailSeconds: effectTailSeconds(preset),
  });
}
