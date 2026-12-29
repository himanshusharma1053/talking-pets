// Microphone capture and pitched playback.
//
// Privacy: microphone audio is processed entirely on this device. It is
// held in memory only long enough to be repeated back, and is never
// recorded to storage or sent over the network.

import { VoiceDetector, rms, joinChunks, conditionSamples, smoothLevel } from './vad.js';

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

// Play recorded samples faster or slower, which also raises or lowers the
// pitch. Simple resampling is deliberate: at the pets' gentle rates
// (roughly 0.9-1.5x) it is the clearest, lowest-latency option and gives
// each pet its character; time-stretch pitch shifting would add artefacts
// and smear consonants young children are still learning to hear.
// onLevel is called with the smoothed loudness (0..1) to drive the mouth.
export function playSamples(ctx, samples, rate, { onLevel, onDone, output = ctx.destination } = {}) {
  const safeRate = Number.isFinite(rate) ? Math.min(2, Math.max(0.5, rate)) : 1;
  const conditioned = conditionSamples(samples ?? new Float32Array(0), ctx.sampleRate);
  const buffer = ctx.createBuffer(1, Math.max(1, conditioned.length), ctx.sampleRate);
  if (conditioned.length) buffer.copyToChannel(conditioned, 0);

  const source = ctx.createBufferSource();
  source.buffer = buffer;
  source.playbackRate.value = safeRate;

  // A short fade in/out on top of the sample fades, then a gentle compressor
  // so excited shouts and quiet whispers come back at a similar volume.
  const fade = ctx.createGain();
  const compressor = ctx.createDynamicsCompressor();
  compressor.threshold.value = -18;
  compressor.knee.value = 24;
  compressor.ratio.value = 4;
  compressor.attack.value = 0.004;
  compressor.release.value = 0.18;
  const analyser = ctx.createAnalyser();
  analyser.fftSize = 512;
  source.connect(fade).connect(compressor).connect(analyser).connect(output);

  const now = ctx.currentTime;
  const duration = buffer.duration / safeRate;
  const fadeIn = Math.min(0.01, duration / 4);
  const fadeOut = Math.min(0.04, duration / 3);
  fade.gain.setValueAtTime(0, now);
  fade.gain.linearRampToValueAtTime(1, now + fadeIn);
  fade.gain.setValueAtTime(1, Math.max(now + fadeIn, now + duration - fadeOut));
  fade.gain.linearRampToValueAtTime(0, now + duration);

  const wave = new Float32Array(analyser.fftSize);
  let level = 0;
  let lastFrameAt = performance.now();
  let lastSent = -1;
  let finished = false;
  let frame = requestAnimationFrame(function tick() {
    if (finished) return;
    analyser.getFloatTimeDomainData(wave);
    // The newest samples sit at the end of the analyser window; measuring
    // only those keeps the mouth in step with what is heard right now.
    const recent = wave.subarray(wave.length / 2);
    let peak = 0;
    for (let i = 0; i < recent.length; i++) peak = Math.max(peak, Math.abs(recent[i]));
    // Blend RMS (body of the sound) with peak (plosives like "p" and "t"),
    // with a small dead-zone so room hiss does not make the mouth tremble.
    const raw = Math.max(0, rms(recent) * 3.2 + peak * 0.55 - 0.04);
    const nowMs = performance.now();
    level = smoothLevel(level, Math.min(1, raw), nowMs - lastFrameAt);
    lastFrameAt = nowMs;
    if (Math.abs(level - lastSent) >= 0.01) {
      lastSent = level;
      onLevel?.(level);
    }
    frame = requestAnimationFrame(tick);
  });

  const cleanUp = () => {
    if (finished) return;
    finished = true;
    cancelAnimationFrame(frame);
    source.onended = null;
    source.disconnect();
    fade.disconnect();
    compressor.disconnect();
    analyser.disconnect();
    onLevel?.(0);
  };
  source.onended = () => {
    cleanUp();
    onDone?.();
  };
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
  };
}
