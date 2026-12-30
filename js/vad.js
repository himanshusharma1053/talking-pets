// Voice activity detection: decides when someone started and stopped talking
// from a stream of loudness (RMS) readings. Pure logic, no browser APIs, so
// it can be unit-tested in Node. Nothing here sends audio anywhere; samples
// only ever live in memory on the device.

export const VAD_DEFAULTS = {
  minThreshold: 0.02, // never treat anything quieter than this as speech
  maxThreshold: 0.14, // ...and never demand a shout, however noisy the room
  noiseMultiplier: 3, // speech must be this many times louder than the room
  // The level that *keeps* an utterance going is lower than the level that
  // starts one (hysteresis), so soft word endings and breathy consonants
  // are not mistaken for silence. Still comfortably above the noise floor.
  endMultiplier: 1.8,
  noiseSmoothing: 0.05, // per ~20ms chunk; scaled by chunk length in process()
  startMs: 80, // loud for this long before it counts as speech
  silenceMs: 700, // quiet for this long ends the utterance (the hangover)
  minSpeechMs: 250, // shorter utterances are discarded as clicks and bumps
  maxSpeechMs: 10000,
};

const clamp = (value, low, high) => Math.min(high, Math.max(low, value));

export class VoiceDetector {
  constructor(options = {}) {
    this.options = { ...VAD_DEFAULTS, ...options };
    this.noiseFloor = 0;
    this.reset();
  }

  // Forget any utterance in progress. The learned noise floor is kept.
  reset() {
    this.speaking = false;
    this.loudMs = 0;
    this.quietMs = 0;
    this.speechMs = 0;
  }

  // Level a sound must reach to start an utterance.
  get threshold() {
    const { minThreshold, maxThreshold, noiseMultiplier } = this.options;
    return clamp(this.noiseFloor * noiseMultiplier, minThreshold, maxThreshold);
  }

  // Lower level that keeps an utterance alive once it has started.
  get endThreshold() {
    const { minThreshold, endMultiplier } = this.options;
    return Math.min(this.threshold, Math.max(minThreshold, this.noiseFloor * endMultiplier));
  }

  // Adapt the noise floor towards `level`. It falls fairly quickly when the
  // room goes quiet but rises slowly, so a passing noise (a door, a sibling)
  // does not immediately raise the bar for the child. `dtMs` makes the rate
  // independent of chunk size: noiseSmoothing is the step per 20ms chunk.
  adaptNoiseFloor(level, dtMs) {
    const { noiseSmoothing } = this.options;
    const base = clamp(noiseSmoothing, 0, 1);
    const alpha = 1 - (1 - base) ** (dtMs / 20);
    const rate = level < this.noiseFloor ? alpha : alpha * 0.35;
    this.noiseFloor += (level - this.noiseFloor) * rate;
    if (!Number.isFinite(this.noiseFloor) || this.noiseFloor < 0) this.noiseFloor = 0;
  }

  // Feed one loudness reading covering dtMs of audio.
  // Returns 'start', 'end', 'discard' or null.
  process(level, dtMs) {
    const { startMs, silenceMs, minSpeechMs, maxSpeechMs } = this.options;
    // Tolerate odd readings (NaN from a glitching device, a stalled tab)
    // rather than wedging the detector in one state forever.
    const value = Number.isFinite(level) ? Math.max(0, level) : 0;
    const dt = Number.isFinite(dtMs) ? clamp(dtMs, 0, 1000) : 0;
    if (dt === 0) return null;

    if (!this.speaking) {
      if (value >= this.threshold) {
        this.loudMs += dt;
        if (this.loudMs < startMs) return null;
        this.speaking = true;
        this.speechMs = this.loudMs;
        this.quietMs = 0;
        return 'start';
      }
      // A single soft chunk in the middle of a word's onset (a breathy
      // "h" or "f") should not restart the onset timer from zero; let the
      // accumulated loud time decay instead. Isolated clicks still die out.
      this.loudMs = Math.max(0, this.loudMs - dt * 2);
      // Only learn the room from sounds that are not speech. Learning from
      // a steady background hum is exactly what this is for; the slow rise
      // in adaptNoiseFloor keeps brief noises from skewing it.
      this.adaptNoiseFloor(value, dt);
      return null;
    }

    this.speechMs += dt;
    if (value >= this.endThreshold) {
      this.quietMs = 0;
    } else {
      this.quietMs += dt;
      // During a pause let the floor fall quickly; let it creep up only
      // very slowly towards steady background noise so a hum that starts
      // mid-utterance cannot keep the recording alive to the 10s cap.
      if (value < this.noiseFloor) this.adaptNoiseFloor(value, dt);
      else this.noiseFloor += (value - this.noiseFloor) * 0.002 * (dt / 20);
    }
    if (this.quietMs < silenceMs && this.speechMs < maxSpeechMs) return null;

    const voicedMs = this.speechMs - this.quietMs;
    this.reset();
    return voicedMs >= minSpeechMs ? 'end' : 'discard';
  }
}

export function rms(samples) {
  let sum = 0;
  for (let i = 0; i < samples.length; i++) sum += samples[i] * samples[i];
  return samples.length ? Math.sqrt(sum / samples.length) : 0;
}

export function peakLevel(samples) {
  let peak = 0;
  for (let i = 0; i < samples.length; i++) peak = Math.max(peak, Math.abs(samples[i]));
  return peak;
}

// Join recorded chunks into one buffer, dropping trimMs from the end
// (the silence that told us the speaker had finished).
export function joinChunks(chunks, sampleRate, trimMs = 0) {
  const total = chunks.reduce((n, chunk) => n + chunk.length, 0);
  const keep = Math.max(0, total - Math.round((trimMs / 1000) * sampleRate));
  const out = new Float32Array(keep);
  let offset = 0;
  for (const chunk of chunks) {
    if (offset >= keep) break;
    const part = chunk.subarray(0, Math.min(chunk.length, keep - offset));
    out.set(part, offset);
    offset += part.length;
  }
  return out;
}

// Smooth a mouth/loudness level for display: opens quickly when the pet is
// loud, closes more gently, so the mouth flaps with speech instead of
// jittering on every frame or snapping shut between syllables.
// `attackMs`/`releaseMs` are time constants; dtMs is the frame interval.
export function smoothLevel(previous, target, dtMs, { attackMs = 35, releaseMs = 130 } = {}) {
  const goal = Number.isFinite(target) ? clamp(target, 0, 1) : 0;
  const from = Number.isFinite(previous) ? clamp(previous, 0, 1) : 0;
  const dt = Number.isFinite(dtMs) ? clamp(dtMs, 0, 250) : 16;
  const tau = goal > from ? attackMs : releaseMs;
  const alpha = tau > 0 ? 1 - Math.exp(-dt / tau) : 1;
  const next = from + (goal - from) * alpha;
  return next < 0.005 && goal === 0 ? 0 : clamp(next, 0, 1);
}

// Prepare a recording for pitched playback, returning a new buffer (the
// original is left untouched):
//  - a gentle high-pass removes DC offset and handling rumble,
//  - loudness is normalised towards a target RMS so a quiet child is
//    audible and a loud one is not blasted (gain is capped, so mostly-
//    silence is not amplified into hiss),
//  - a peak ceiling plus soft clipping keeps peaks from crackling,
//  - short fades at both ends prevent clicks.
export function conditionSamples(samples, sampleRate, {
  targetRms = 0.16,
  maxGain = 4,
  peakCeiling = 0.89,
  fadeMs = 8,
} = {}) {
  const out = new Float32Array(samples.length);
  if (!samples.length || !(sampleRate > 0)) return out;

  // One-pole high-pass, ~80 Hz.
  const rc = 1 / (2 * Math.PI * 80);
  const dt = 1 / sampleRate;
  const a = rc / (rc + dt);
  let prevIn = 0;
  let prevOut = 0;
  for (let i = 0; i < samples.length; i++) {
    const input = Number.isFinite(samples[i]) ? samples[i] : 0;
    prevOut = a * (prevOut + input - prevIn);
    prevIn = input;
    out[i] = prevOut;
  }

  const level = rms(out);
  const peak = peakLevel(out);
  let gain = level > 0.001 ? clamp(targetRms / level, 0.25, maxGain) : 1;
  if (peak * gain > peakCeiling) gain = peakCeiling / peak;

  const fade = Math.min(Math.round((fadeMs / 1000) * sampleRate), Math.floor(out.length / 2));
  for (let i = 0; i < out.length; i++) {
    let value = out[i] * gain;
    // Soft-clip only the last stretch below full scale; ordinary speech
    // below the ceiling passes through unchanged.
    if (value > peakCeiling) value = peakCeiling + (1 - peakCeiling) * Math.tanh((value - peakCeiling) / (1 - peakCeiling));
    else if (value < -peakCeiling) value = -peakCeiling + (1 - peakCeiling) * Math.tanh((value + peakCeiling) / (1 - peakCeiling));
    if (fade > 0 && i < fade) value *= i / fade;
    else if (fade > 0 && i >= out.length - fade) value *= (out.length - 1 - i) / fade;
    out[i] = value;
  }
  return out;
}
