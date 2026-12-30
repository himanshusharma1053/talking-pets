// Microphone capture and pitched playback, with optional voice effects
// (see effects.js for the presets).
//
// Privacy: microphone audio is processed entirely on this device. The most
// recent phrase is held in memory only, so it can be replayed with a
// different effect; it is forgotten two minutes after it was heard (a
// replay does not extend that), overwritten by the next phrase, dropped
// at any time with clearLastPhrase(), and never recorded to storage or
// sent over the network.

import { VoiceDetector, rms, joinChunks, conditionSamples, smoothLevel } from './vad.js';
import { effectChainPlan, playbackRateFor, softClipCurve, waveshapeCurve } from './effects.js';

const PREROLL_MS = 300; // audio kept from just before speech was detected
const TAIL_MS = 150; // silence left on the end of a recording

// Turn a getUserMedia / device failure into something the app can show a
// grown-up, with a stable `code` it can branch on. Pure, so it is testable.
export function classifyMicError(error) {
  const name = error?.name ?? '';
  const message = String(error?.message ?? error ?? '');
  if (name === 'NotAllowedError' || name === 'PermissionDeniedError' || name === 'SecurityError') {
    return {
      code: 'denied',
      retryable: true,
      message: 'Microphone permission was denied. Allow microphone access in the browser settings, then try again.',
    };
  }
  if (name === 'NotFoundError' || name === 'DevicesNotFoundError' || name === 'OverconstrainedError') {
    return {
      code: 'no-device',
      retryable: true,
      message: 'No microphone was found on this device.',
    };
  }
  if (name === 'NotReadableError' || name === 'TrackStartError' || name === 'AbortError') {
    return {
      code: 'busy',
      retryable: true,
      message: 'The microphone could not be started. It may be in use by another app.',
    };
  }
  if (/HTTPS|localhost|secure context/i.test(message)) {
    return {
      code: 'insecure',
      retryable: false,
      message: 'Microphone access needs HTTPS or localhost.',
    };
  }
  if (name === 'NotSupportedError' || /not supported|no.*getUserMedia/i.test(message)) {
    return {
      code: 'unsupported',
      retryable: false,
      message: 'This browser does not support microphone access.',
    };
  }
  return {
    code: 'unknown',
    retryable: true,
    message: 'The microphone could not be started.',
  };
}

function micFailure(error) {
  const info = classifyMicError(error);
  const failure = new Error(info.message);
  failure.name = 'MicError';
  failure.code = info.code;
  failure.retryable = info.retryable;
  failure.cause = error;
  return failure;
}

// Start listening on the microphone. Rejects with a MicError (see
// classifyMicError: `code`, `retryable`, friendly `message`) if the mic is
// unavailable or denied; `onError` is also called with that error if given,
// and later if the mic track ends or is muted by the system.
export async function createVoice(ctx, { onStart, onEnd, onDiscard, onError } = {}) {
  const notifyError = (error) => {
    try {
      onError?.(error);
    } catch {
      // A broken error handler must not break audio cleanup.
    }
  };

  if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
    const failure = micFailure(new Error('Microphone access needs HTTPS or localhost.'));
    notifyError(failure);
    throw failure;
  }
  if (!ctx?.audioWorklet || typeof AudioWorkletNode === 'undefined') {
    const failure = micFailure(Object.assign(new Error('AudioWorklet is not supported'), { name: 'NotSupportedError' }));
    notifyError(failure);
    throw failure;
  }

  let stream;
  try {
    stream = await navigator.mediaDevices.getUserMedia({
      audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true },
    });
  } catch (error) {
    const failure = micFailure(error);
    notifyError(failure);
    throw failure;
  }

  let source;
  let recorder;
  let mute;
  try {
    await ctx.audioWorklet.addModule('js/recorder-worklet.js');
    source = ctx.createMediaStreamSource(stream);
    recorder = new AudioWorkletNode(ctx, 'recorder');
    mute = ctx.createGain();
    mute.gain.value = 0;
    source.connect(recorder).connect(mute).connect(ctx.destination);
  } catch (error) {
    // Never leave the microphone running if setup fails part-way.
    stream.getTracks().forEach((track) => track.stop());
    source?.disconnect();
    recorder?.disconnect();
    mute?.disconnect();
    const failure = micFailure(error);
    notifyError(failure);
    throw failure;
  }

  const detector = new VoiceDetector();
  const chunkMs = (samples) => (samples.length / ctx.sampleRate) * 1000;
  let enabled = false;
  let stopped = false;
  let ignoreUntil = 0;
  let preroll = [];
  let prerollSamples = 0;
  let recording = null;

  const clearPreroll = () => {
    preroll = [];
    prerollSamples = 0;
  };
  const pushPreroll = (chunk) => {
    preroll.push(chunk);
    prerollSamples += chunk.length;
    const maxSamples = (PREROLL_MS / 1000) * ctx.sampleRate;
    while (prerollSamples > maxSamples && preroll.length > 1) {
      prerollSamples -= preroll.shift().length;
    }
  };

  recorder.port.onmessage = ({ data: chunk }) => {
    if (stopped || !enabled || !chunk?.length) return;

    // During the short reopen delay (so the pet does not hear its own tail)
    // keep the pre-roll ring filled but do not run detection. That way a
    // child who starts speaking the instant the pet stops is not clipped,
    // while the pet's fading tail alone can never trigger a recording.
    if (performance.now() < ignoreUntil) {
      if (!recording) pushPreroll(chunk);
      return;
    }

    if (recording) recording.push(chunk);
    else pushPreroll(chunk);

    const event = detector.process(rms(chunk), chunkMs(chunk));
    if (event === 'start') {
      recording = preroll;
      clearPreroll();
      onStart?.();
    } else if (event === 'end') {
      const trimMs = Math.max(0, detector.options.silenceMs - TAIL_MS);
      const samples = joinChunks(recording, ctx.sampleRate, trimMs);
      recording = null;
      onEnd?.(samples);
    } else if (event === 'discard') {
      recording = null;
      onDiscard?.();
    }
  };

  // If the system takes the mic away mid-session (unplugged, revoked, taken
  // by a call), surface it the same way as a startup failure instead of
  // silently listening to nothing forever.
  const trackHandlers = [];
  for (const track of stream.getTracks()) {
    const onEnded = () => {
      if (stopped) return;
      enabled = false;
      clearLastPhrase(); // mic gone: stop remembering as well as listening
      detector.reset();
      clearPreroll();
      recording = null;
      const failure = micFailure(Object.assign(new Error('Microphone track ended'), { name: 'NotReadableError' }));
      failure.code = 'ended';
      failure.message = 'The microphone stopped. Check it is still connected, then try again.';
      notifyError(failure);
    };
    track.addEventListener?.('ended', onEnded);
    trackHandlers.push([track, onEnded]);
  }

  return {
    // Open or close the mic. delayMs keeps detection shut a little longer so
    // the tail of the pet's own sounds is not picked up (pre-roll is still
    // buffered, see above). Closing drops any partial recording at once:
    // nothing is retained while the mic is meant to be off.
    setEnabled(on, delayMs = 0) {
      if (stopped) return;
      if (on === enabled) {
        // Re-opening an already-open mic with a delay (e.g. the pet just
        // made a sound) extends the ignore window rather than doing nothing.
        if (on && delayMs > 0 && !recording) ignoreUntil = Math.max(ignoreUntil, performance.now() + delayMs);
        return;
      }
      enabled = on;
      if (on) {
        ignoreUntil = performance.now() + Math.max(0, delayMs);
      } else {
        detector.reset();
        clearPreroll();
        recording = null;
      }
    },
    // Release the microphone and every node. Safe to call more than once.
    // The shared AudioContext belongs to the app, so it is not closed here.
    stop() {
      if (stopped) return;
      stopped = true;
      enabled = false;
      // Mic teardown (grown-up switched it off, or an error): the retained
      // phrase goes too. setEnabled(false) deliberately does not do this:
      // that is the routine shut-while-the-pet-speaks, after which the
      // phrase must still be replayable.
      clearLastPhrase();
      detector.reset();
      clearPreroll();
      recording = null;
      recorder.port.onmessage = null;
      for (const [track, handler] of trackHandlers) track.removeEventListener?.('ended', handler);
      stream.getTracks().forEach((track) => track.stop());
      source.disconnect();
      recorder.disconnect();
      mute.disconnect();
    },
  };
}

// --- The last phrase, kept for replay -------------------------------------
//
// One phrase only, in memory only: playSamples remembers a copy of what it
// played (unless told not to), the next phrase replaces it, and
// clearLastPhrase drops it. The samples themselves are never handed back
// out; replayLastPhrase is the only way to hear them again.

const MAX_RETAINED_SECONDS = 30; // far beyond the 10s recording cap; bounds memory
// How long a heard phrase may be kept for silly-voice replay. Shared with
// features-ui.js, which holds the second copy, so both forget together.
export const LAST_PHRASE_TTL_MS = 120000; // two minutes, as the privacy copy says
let lastPhrase = null; // { samples, sampleRate, rate } or null
let lastPhraseTimer = null;

function cancelLastPhraseTimer() {
  if (lastPhraseTimer !== null) clearTimeout(lastPhraseTimer);
  lastPhraseTimer = null;
}

export function hasLastPhrase() {
  return lastPhrase !== null;
}

// Shape of the retained phrase for UI state and watchdogs, or null. The
// duration is the recording's own length, before any pitch/effect rate.
export function lastPhraseInfo() {
  if (!lastPhrase) return null;
  return {
    sampleCount: lastPhrase.samples.length,
    sampleRate: lastPhrase.sampleRate,
    durationSeconds: lastPhrase.samples.length / lastPhrase.sampleRate,
  };
}

// Forget the retained phrase immediately. Call this when the grown-up
// turns the mic off, closes the gate, or anywhere else "stop listening"
// should also mean "stop remembering".
export function clearLastPhrase() {
  cancelLastPhraseTimer();
  lastPhrase = null;
}

function retainPhrase(samples, sampleRate, rate) {
  if (!samples?.length || !(sampleRate > 0)) return;
  // Copy, so the caller reusing or mutating its buffer cannot corrupt the
  // replay, and cap the length so a stray huge buffer cannot sit in memory.
  const maxSamples = Math.floor(MAX_RETAINED_SECONDS * sampleRate);
  let copy = Float32Array.from(samples);
  if (copy.length > maxSamples) copy = copy.slice(0, maxSamples);
  if (!copy.length) return;
  lastPhrase = { samples: copy, sampleRate, rate: Number.isFinite(rate) ? rate : 1 };
  // Forget it two minutes after it was heard, whether or not anyone
  // replays it. A new phrase replaces (and re-arms) the timer; clearing
  // cancels it, so a stale timer can never drop a newer phrase.
  cancelLastPhraseTimer();
  lastPhraseTimer = setTimeout(clearLastPhrase, LAST_PHRASE_TTL_MS);
  // Node only: a retained phrase must not keep a test/process alive.
  lastPhraseTimer?.unref?.();
}

// --- Effect graph ----------------------------------------------------------
//
// source -> fade -> [filters -> ring-mod -> waveshape -> delay -> gain]
//        -> compressor -> limiter -> analyser -> output
//
// The fade sits before the effects so an echo tail can ring out after the
// recording ends; the analyser sits after the limiter so the mouth follows
// what is actually heard, tail included. With no effect the graph is the
// original source -> fade -> compressor -> analyser -> output, unchanged.

function buildEffectStages(ctx, preset, input, track, oscillators) {
  const nyquistLimit = ctx.sampleRate > 0 ? ctx.sampleRate * 0.45 : 12000;
  let current = input;

  for (const filter of preset.filters) {
    const node = track(ctx.createBiquadFilter());
    node.type = filter.type;
    node.frequency.value = Math.min(filter.frequency, nyquistLimit);
    node.Q.value = filter.q;
    node.gain.value = filter.gainDb;
    current.connect(node);
    current = node;
  }

  if (preset.ringMod) {
    // Classic ring modulation: the wet path's gain is driven by a sine
    // carrier, multiplying the voice by it. Dry voice is mixed back in so
    // the words stay followable.
    const { frequencyHz, mix } = preset.ringMod;
    const dry = track(ctx.createGain());
    dry.gain.value = 1 - mix;
    const wet = track(ctx.createGain());
    wet.gain.value = 0;
    const carrier = track(ctx.createOscillator());
    carrier.type = 'sine';
    carrier.frequency.value = frequencyHz;
    const carrierGain = track(ctx.createGain());
    carrierGain.gain.value = mix;
    carrier.connect(carrierGain);
    carrierGain.connect(wet.gain);
    oscillators.push(carrier);
    const merge = track(ctx.createGain());
    current.connect(dry).connect(merge);
    current.connect(wet).connect(merge);
    current = merge;
  }

  if (preset.waveshape) {
    const shaper = track(ctx.createWaveShaper());
    shaper.curve = waveshapeCurve(preset.waveshape.amount);
    shaper.oversample = '2x'; // keep the added harmonics from aliasing harshly
    current.connect(shaper);
    current = shaper;
  }

  if (preset.delay) {
    const delay = preset.delay;
    const dry = track(ctx.createGain());
    dry.gain.value = delay.dryGain;
    const delayNode = track(ctx.createDelay(1));
    delayNode.delayTime.value = delay.timeSeconds;
    const feedback = track(ctx.createGain());
    feedback.gain.value = delay.feedback;
    const wet = track(ctx.createGain());
    wet.gain.value = delay.wetGain;
    const merge = track(ctx.createGain());

    current.connect(dry).connect(merge);
    current.connect(delayNode);
    if (delay.filterFrequency) {
      // Darken each repeat as it recirculates, like sound losing its
      // brightness bouncing around a cave. The first repeat stays bright.
      const darken = track(ctx.createBiquadFilter());
      darken.type = 'lowpass';
      darken.frequency.value = Math.min(delay.filterFrequency, nyquistLimit);
      darken.Q.value = 0.5;
      delayNode.connect(darken).connect(feedback).connect(delayNode);
    } else {
      delayNode.connect(feedback).connect(delayNode);
    }
    delayNode.connect(wet).connect(merge);

    if (delay.lfoRateHz > 0 && delay.lfoDepthSeconds > 0) {
      // Slow wobble of the delay time: the underwater chorus.
      const lfo = track(ctx.createOscillator());
      lfo.type = 'sine';
      lfo.frequency.value = delay.lfoRateHz;
      const lfoGain = track(ctx.createGain());
      lfoGain.gain.value = delay.lfoDepthSeconds;
      lfo.connect(lfoGain);
      lfoGain.connect(delayNode.delayTime);
      oscillators.push(lfo);
    }
    current = merge;
  }

  const makeup = track(ctx.createGain());
  makeup.gain.value = preset.gain;
  current.connect(makeup);
  return makeup;
}

// Play recorded samples faster or slower, which also raises or lowers the
// pitch. Simple resampling is deliberate: at the pets' gentle rates
// (roughly 0.9-1.5x) it is the clearest, lowest-latency option and gives
// each pet its character; time-stretch pitch shifting would add artefacts
// and smear consonants young children are still learning to hear.
//
// Options:
//   effect     effect id ('squeak', 'giant', 'robot', 'cave-echo',
//              'underwater', 'whisper'), a preset object, or null/'none'
//              for the pet's usual voice. Unknown values fall back to
//              Normal; see effects.js.
//   onLevel    called with the smoothed loudness (0..1) to drive the mouth
//   onDone     called when playback (including any echo tail) finishes;
//              not called if stop() interrupts
//   output     node to play into (the app's volume/ducking chain)
//   sampleRate rate the samples were recorded at, if not ctx.sampleRate
//   remember   keep these samples as the replayable last phrase (default);
//              forgotten LAST_PHRASE_TTL_MS after this call
//   onEffectError  called if an effect graph cannot be built (or its
//              carrier cannot start) and playback degrades; the failure
//              is also logged and reported on the returned handle, never
//              silently masked as a working effect
//
// Returns { stop, effect, effectApplied, effectError, rate,
// durationSeconds } where effectApplied is true only if the requested
// effect graph was actually built (false for Normal, and false when an
// effect fell back to the plain voice) and durationSeconds
// covers the recording at the effective rate plus any effect tail, so
// callers can size watchdogs from it. Ducking stays the caller's job,
// exactly as before: duck before playSamples, unduck in onDone.
export function playSamples(ctx, samples, rate, {
  onLevel,
  onDone,
  onEffectError,
  output = ctx.destination,
  effect = null,
  sampleRate = ctx.sampleRate,
  remember = true,
} = {}) {
  const plan = effectChainPlan(effect);
  const preset = plan.preset;
  const safeRate = playbackRateFor(rate, preset);
  const sourceRate = Number.isFinite(sampleRate) && sampleRate > 0 ? sampleRate : ctx.sampleRate;
  const conditioned = conditionSamples(samples ?? new Float32Array(0), sourceRate);
  // Buffer at the recording's own rate: WebAudio resamples to the context
  // rate, so pitch and duration survive a sample-rate change between
  // recording and replay.
  const buffer = ctx.createBuffer(1, Math.max(1, conditioned.length), sourceRate);
  if (conditioned.length) buffer.copyToChannel(conditioned, 0);
  if (remember) retainPhrase(samples, sourceRate, rate);

  const nodes = [];
  const track = (node) => {
    nodes.push(node);
    return node;
  };
  let oscillators = [];

  const source = track(ctx.createBufferSource());
  source.buffer = buffer;
  source.playbackRate.value = safeRate;

  // A short fade in/out on top of the sample fades, then compression so
  // excited shouts and quiet whispers come back at a similar volume. With
  // an effect the compressor firms up and a soft-clip limiter follows it:
  // filters, echo repeats and makeup gain can stack peaks well past full
  // scale, and the limiter ceiling guarantees none of them clip.
  const fade = track(ctx.createGain());
  const compressor = track(ctx.createDynamicsCompressor());
  const effected = preset.id !== 'none';
  compressor.threshold.value = effected ? -15 : -18;
  compressor.knee.value = effected ? 18 : 24;
  compressor.ratio.value = effected ? 6 : 4;
  compressor.attack.value = effected ? 0.003 : 0.004;
  compressor.release.value = effected ? 0.15 : 0.18;
  const analyser = track(ctx.createAnalyser());
  analyser.fftSize = 512;

  source.connect(fade);
  let tailSeconds = 0;
  let levelGain = 1;
  let effectApplied = false;
  let effectError = null;
  const surfaceEffectError = (error) => {
    effectError = error;
    // Degrading to the plain voice keeps the phrase, but it must be
    // visible: a silent catch here once hid a broken effect graph
    // (node.q instead of node.Q) behind apparently-working playback.
    console.error(`[talking-pets] voice effect "${preset.id}" failed; playing the plain voice instead`, error);
    try {
      onEffectError?.(error, { effect: preset.id });
    } catch (handlerError) {
      console.error('[talking-pets] onEffectError handler failed', handlerError);
    }
  };
  const wirePlain = () => {
    fade.connect(compressor);
    compressor.connect(analyser);
    analyser.connect(output);
  };
  if (!effected) {
    wirePlain();
  } else {
    const effectNodes = [];
    const effectOscillators = [];
    try {
      const effectOut = buildEffectStages(
        ctx,
        preset,
        fade,
        (node) => {
          effectNodes.push(node);
          return node;
        },
        effectOscillators,
      );
      const limiter = ctx.createWaveShaper();
      effectNodes.push(limiter);
      limiter.curve = softClipCurve();
      limiter.oversample = '2x';
      effectOut.connect(compressor);
      compressor.connect(limiter);
      limiter.connect(analyser);
      analyser.connect(output);
      nodes.push(...effectNodes);
      oscillators = effectOscillators;
      tailSeconds = plan.tailSeconds;
      levelGain = preset.levelGain;
      effectApplied = true;
    } catch (error) {
      // An old WebView missing a node type must not lose the phrase:
      // drop the half-built effect graph and play the pet's usual voice,
      // but log/surface it (see surfaceEffectError) so a coding error
      // can never again masquerade as a working effect.
      surfaceEffectError(error);
      for (const node of effectNodes) {
        try {
          node.disconnect();
        } catch {
          // already disconnected
        }
      }
      fade.disconnect();
      compressor.disconnect();
      analyser.disconnect();
      // Restore the plain compressor settings to match the plain graph.
      compressor.threshold.value = -18;
      compressor.knee.value = 24;
      compressor.ratio.value = 4;
      compressor.attack.value = 0.004;
      compressor.release.value = 0.18;
      wirePlain();
    }
  }

  const now = ctx.currentTime;
  const duration = buffer.duration / safeRate;
  const fadeIn = Math.min(0.01, duration / 4);
  const fadeOut = Math.min(0.04, duration / 3);
  fade.gain.setValueAtTime(0, now);
  fade.gain.linearRampToValueAtTime(1, now + fadeIn);
  fade.gain.setValueAtTime(1, Math.max(now + fadeIn, now + duration - fadeOut));
  fade.gain.linearRampToValueAtTime(0, now + duration);

  const wave = new Float32Array(analyser.fftSize);
  const requestFrame = globalThis.requestAnimationFrame?.bind(globalThis);
  const cancelFrame = globalThis.cancelAnimationFrame?.bind(globalThis);
  let level = 0;
  let lastFrameAt = performance.now();
  let lastSent = -1;
  let finished = false;
  let frame = null;
  const tick = () => {
    if (finished) return;
    analyser.getFloatTimeDomainData(wave);
    // The newest samples sit at the end of the analyser window; measuring
    // only those keeps the mouth in step with what is heard right now.
    const recent = wave.subarray(wave.length / 2);
    let peak = 0;
    for (let i = 0; i < recent.length; i++) peak = Math.max(peak, Math.abs(recent[i]));
    // Blend RMS (body of the sound) with peak (plosives like "p" and "t"),
    // with a small dead-zone so room hiss does not make the mouth tremble.
    // levelGain compensates for effects that are deliberately quiet or
    // muffled, so the mouth still tracks the words.
    const raw = Math.max(0, (rms(recent) * 3.2 + peak * 0.55 - 0.04) * levelGain);
    const nowMs = performance.now();
    level = smoothLevel(level, Math.min(1, raw), nowMs - lastFrameAt);
    lastFrameAt = nowMs;
    if (Math.abs(level - lastSent) >= 0.01) {
      lastSent = level;
      onLevel?.(level);
    }
    frame = requestFrame ? requestFrame(tick) : null;
  };
  frame = requestFrame ? requestFrame(tick) : null;

  let tailTimer = null;
  const cleanUp = () => {
    if (finished) return;
    finished = true;
    if (tailTimer !== null) clearTimeout(tailTimer);
    if (frame !== null) cancelFrame?.(frame);
    source.onended = null;
    for (const oscillator of oscillators) {
      try {
        oscillator.stop();
      } catch {
        // already stopped
      }
    }
    for (const node of nodes) {
      try {
        node.disconnect();
      } catch {
        // already disconnected
      }
    }
    onLevel?.(0);
  };
  const finish = () => {
    if (finished) return;
    cleanUp();
    onDone?.();
  };
  source.onended = () => {
    // The recording has ended but an echo may still be ringing; playback
    // (ducking, mouth, mic reopening) is only done once the tail is.
    if (tailSeconds > 0.02 && !finished) {
      tailTimer = setTimeout(finish, tailSeconds * 1000);
    } else {
      finish();
    }
  };
  for (const oscillator of oscillators) {
    try {
      oscillator.start(now);
    } catch (error) {
      // A carrier/LFO that will not start must not lose the phrase, but
      // the effect is degraded: say so instead of pretending it worked.
      effectApplied = false;
      surfaceEffectError(error);
    }
  }
  source.start();

  return {
    // Stop early. onDone is not called, matching the previous behaviour:
    // the caller interrupted playback and already knows what happens next.
    stop() {
      if (finished) return;
      cleanUp();
      try {
        source.stop();
      } catch {
        // already stopped
      }
    },
    effect: preset.id,
    effectApplied,
    effectError,
    rate: safeRate,
    durationSeconds: duration + tailSeconds,
  };
}

// Replay the retained phrase, usually with a different effect:
//   replayLastPhrase(ctx, { effect: 'robot', onLevel, onDone, output })
// `rate` defaults to the rate the phrase was first played at (the pet's
// pitch then); pass the current pet's pitch if the pet has changed since.
// Returns the same handle as playSamples, or null when there is nothing
// to replay yet. Ducking and mic handling stay with the caller, as with
// playSamples. Replaying does NOT extend retention: the phrase is still
// forgotten two minutes after it was first heard, however often it is
// replayed in between (pass remember:true only to deliberately re-arm).
export function replayLastPhrase(ctx, {
  rate,
  effect = null,
  onLevel,
  onDone,
  onEffectError,
  output,
  remember = false,
} = {}) {
  if (!lastPhrase) return null;
  return playSamples(ctx, lastPhrase.samples, rate ?? lastPhrase.rate, {
    onLevel,
    onDone,
    onEffectError,
    output,
    effect,
    sampleRate: lastPhrase.sampleRate,
    remember,
  });
}
