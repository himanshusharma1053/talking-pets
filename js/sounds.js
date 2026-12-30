// Sound effects and instruments. Taps, pops, punches, bells and jingles are
// recordings from the sounds/ folder; everything else (the piano, the silly
// noises, the music) is made in the browser. Every generated effect takes `at`:
// how many seconds from now it starts.

// The recordings, and how many takes there are of each. With more than one
// take, a different one plays each time so repeats don't sound mechanical.
// To change a sound, replace its file in sounds/ (see sounds/LICENSE.txt).
export const RECORDINGS = { punch: 3, kick: 2, appear: 2, pop: 3, catch: 2, star: 1, bell: 1, miss: 1, tune: 1, win: 1, goal: 1 };

// A playback rate nudged by up to `amount` (e.g. 0.03 = ±3%), so repeated
// taps and pops do not sound mechanically identical. Pure/testable: pass a
// fixed `random` in tests.
export function variedRate(base = 1, amount = 0.03, random = Math.random) {
  const spread = Math.min(0.25, Math.max(0, amount));
  return base * (1 + (random() * 2 - 1) * spread);
}

// Longer musical recordings keep their pitch; only short effects vary.
const STEADY = new Set(['tune', 'win', 'goal', 'bell']);

// `output` is where everything ends up: the speakers, or a volume control in front of them.
export function createSounds(ctx, output = ctx.destination) {
  // Everything passes through a gentle limiter, so stacked sounds never get harsh.
  const master = ctx.createGain();
  master.gain.value = 0.7;
  const limiter = ctx.createDynamicsCompressor();
  limiter.threshold.value = -14;
  limiter.knee.value = 18;
  limiter.ratio.value = 6;
  limiter.attack.value = 0.003;
  limiter.release.value = 0.25;
  master.connect(limiter).connect(output);

  // A short room echo. A little of it makes thin beeps sound like real objects.
  const room = ctx.createConvolver();
  const tail = ctx.createBuffer(2, ctx.sampleRate * 1.3, ctx.sampleRate);
  for (let channel = 0; channel < 2; channel++) {
    const data = tail.getChannelData(channel);
    for (let i = 0; i < data.length; i++) data[i] = (Math.random() * 2 - 1) * (1 - i / data.length) ** 3;
  }
  room.buffer = tail;
  const roomLevel = ctx.createGain();
  roomLevel.gain.value = 0.22;
  room.connect(roomLevel).connect(master);

  // Sounds play through layered buses, so swapping them silences whatever
  // is playing, and music/ambience can be ducked under the pet's voice
  // (see duck/setDucked) without touching effects or the voice itself.
  //   sfx     taps, pops, game effects
  //   music   dance tune, twinkles, fanfares
  //   ambient snoring and other background loops
  //   voice   the pet's own wordless calls; never ducked
  let buses;
  let ducked = false;
  let duckTimer = null;
  let disposed = false;
  function newBus() {
    const gain = ctx.createGain();
    gain.connect(master);
    gain.connect(room);
    return gain;
  }
  function newBuses() {
    buses = { sfx: newBus(), music: newBus(), ambient: newBus(), voice: newBus() };
    applyDuck(0);
  }
  // Ramp music/ambience down (and effects a little) while the pet speaks
  // or repeats the child, then back up. Ramps avoid clicks and pumping.
  function applyDuck(seconds = 0.18) {
    const t = ctx.currentTime;
    const targets = ducked
      ? { sfx: 0.55, music: 0.22, ambient: 0.3, voice: 1 }
      : { sfx: 1, music: 1, ambient: 1, voice: 1 };
    for (const [name, level] of Object.entries(targets)) {
      const param = buses[name].gain;
      param.cancelScheduledValues(t);
      param.setValueAtTime(param.value, t);
      param.linearRampToValueAtTime(level, t + Math.max(0.01, seconds));
    }
  }
  newBuses();
  const bus = () => buses.sfx;

  // Load the recordings in the background. Until one has arrived (or if it
  // never does), its generated stand-in plays instead.
  const recorded = {};
  const lastTake = {};
  const loading = typeof AbortController !== 'undefined' ? new AbortController() : null;
  for (const [name, takes] of Object.entries(RECORDINGS)) {
    for (let take = 1; take <= takes; take++) {
      fetch(`sounds/${name}${take}.wav`, loading ? { signal: loading.signal } : undefined)
        .then((response) => (response.ok ? response.arrayBuffer() : Promise.reject()))
        .then((bytes) => ctx.decodeAudioData(bytes))
        .then((sound) => {
          if (!disposed) (recorded[name] ??= []).push(sound);
        })
        .catch(() => {});
    }
  }

  // Play a recording. Returns false if it isn't loaded, so the caller can fall back.
  // Takes rotate without repeating the previous one, and short effects get a
  // slight random pitch so repeats stay lively.
  function play(name, { gain = 0.6, rate = 1, into = 'sfx' } = {}) {
    const takes = recorded[name];
    if (disposed || !takes?.length) return false;
    let index = Math.floor(Math.random() * takes.length);
    if (takes.length > 1 && index === lastTake[name]) index = (index + 1) % takes.length;
    lastTake[name] = index;
    const source = ctx.createBufferSource();
    source.buffer = takes[index];
    source.playbackRate.value = STEADY.has(name) ? rate : variedRate(rate, 0.03);
    const level = ctx.createGain();
    level.gain.value = gain;
    source.connect(level).connect(buses[into] ?? bus());
    source.onended = () => {
      source.disconnect();
      level.disconnect();
    };
    source.start();
    return true;
  }

  const noiseBuffer = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
  const noiseData = noiseBuffer.getChannelData(0);
  for (let i = 0; i < noiseData.length; i++) noiseData[i] = Math.random() * 2 - 1;

  // Loudness over time: a quick rise, then a fade. `attack` softens the start.
  function envelope(at, duration, gain, attack = Math.min(0.03, duration / 3), into = 'sfx') {
    const t = ctx.currentTime + at;
    const node = ctx.createGain();
    // Exponential ramps cannot touch zero, so floor the level.
    const peak = Math.max(0.0002, gain);
    node.gain.setValueAtTime(0.0001, t);
    node.gain.exponentialRampToValueAtTime(peak, t + Math.max(0.001, attack));
    node.gain.exponentialRampToValueAtTime(0.0001, t + Math.max(duration, attack + 0.001));
    node.connect(buses[into] ?? bus());
    return { node, t };
  }

  // A single pitched voice. `cutoff` takes the edge off bright waves.
  function tone({ wave = 'sine', from, to = from, at = 0, duration = 0.2, gain = 0.25, vibrato = 0, rate = 9, cutoff = 2600, attack, into }) {
    if (disposed) return;
    const { node, t } = envelope(at, duration, gain, attack, into);
    from = Math.max(20, from);
    to = Math.max(20, to);
    const osc = ctx.createOscillator();
    osc.type = wave;
    osc.frequency.setValueAtTime(from, t);
    osc.frequency.exponentialRampToValueAtTime(to, t + duration);
    const soften = ctx.createBiquadFilter();
    soften.type = 'lowpass';
    soften.frequency.value = cutoff;
    osc.connect(soften).connect(node);
    if (vibrato) {
      const lfo = ctx.createOscillator();
      const depth = ctx.createGain();
      lfo.frequency.value = rate;
      depth.gain.value = vibrato;
      lfo.connect(depth).connect(osc.frequency);
      lfo.start(t);
      lfo.stop(t + duration + 0.05);
    }
    osc.start(t);
    osc.stop(t + duration + 0.05);
  }

  // A burst of filtered noise: crunches, whooshes, thuds.
  function hiss({ at = 0, duration = 0.1, gain = 0.2, freq = 1000, q = 1, attack, into }) {
    if (disposed) return;
    const { node, t } = envelope(at, duration, gain, attack, into);
    const source = ctx.createBufferSource();
    source.buffer = noiseBuffer;
    source.loop = true;
    const filter = ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.value = freq;
    filter.Q.value = q;
    source.connect(filter).connect(node);
    source.start(t);
    source.stop(t + duration + 0.05);
  }

  // Several pure tones sounded together, each fading at its own pace. The
  // recipe of [pitch multiple, loudness, length] decides what it sounds like.
  function strike(freq, recipe, { at = 0, gain = 0.2, length = 1, into } = {}) {
    for (const [multiple, level, fade] of recipe) {
      tone({ from: freq * multiple, at, duration: fade * length, gain: gain * level, attack: 0.004, cutoff: 9000, into });
    }
  }
  // A glockenspiel-like chime: bright, ringing, never shrill.
  const CHIME = [[1, 1, 0.9], [2.76, 0.35, 0.45], [5.4, 0.15, 0.2]];
  const chime = (freq, options) => strike(freq, CHIME, options);
  // A soft piano: the note and its overtones, the high ones dying away first.
  const PIANO = [[1, 1, 1.3], [2, 0.45, 0.9], [3, 0.2, 0.6], [4, 0.1, 0.4]];
  const piano = (freq, options) => strike(freq, PIANO, options);

  const C5 = 523.25;
  const E5 = 659.25;
  const G5 = 783.99;
  const A5 = 880;
  const C6 = 1046.5;

  // The pet's own wordless voice, shaped by its wave and pitch.
  const calls = {
    happy: (wave, p, at) => tone({ wave, from: p * 0.9, to: p * 1.4, at, duration: 0.22, gain: 0.18, cutoff: 1800, into: 'voice' }),
    ouch: (wave, p, at) => tone({ wave, from: p * 1.6, to: p * 0.7, at, duration: 0.35, gain: 0.18, cutoff: 1800, into: 'voice' }),
    yowl: (wave, p, at) => {
      tone({ wave, from: p * 1.1, to: p * 2, at, duration: 0.25, gain: 0.18, cutoff: 1800, into: 'voice' });
      tone({ wave, from: p * 2, to: p * 0.9, at: at + 0.25, duration: 0.45, gain: 0.18, vibrato: p * 0.06, cutoff: 1800, into: 'voice' });
    },
    giggle: (wave, p, at) => {
      for (let i = 0; i < 6; i++) {
        tone({ wave, from: p * (1.3 + (i % 2) * 0.3), to: p * 1.1, at: at + i * 0.12, duration: 0.09, gain: 0.16, cutoff: 1800, into: 'voice' });
      }
    },
    woozy: (wave, p, at) => {
      tone({ wave, from: p * 1.2, to: p * 0.6, at, duration: 1.6, gain: 0.14, vibrato: p * 0.25, rate: 3, cutoff: 1500, into: 'voice' });
    },
  };

  let snoreTimer = null;
  function snoreOnce() {
    hiss({ duration: 1.1, gain: 0.2, freq: 180, q: 2, attack: 0.4, into: 'ambient' });
    tone({ from: 95, to: 70, at: 1.3, duration: 1.0, gain: 0.16, attack: 0.2, into: 'ambient' });
  }

  const TUNE = [C5, E5, G5, E5, A5, G5, E5, C5];
  const BASS = [130.81, 130.81, 174.61, 196];

  return {
    call(pet, mood, at = 0) {
      const make = calls[mood] ?? calls.happy;
      make(pet?.voice?.wave ?? 'sine', pet?.voice?.pitch ?? 600, at);
    },

    // Duck music/ambience (and effects a little) under the pet's voice or
    // its repeat of the child. `duckFor(ms)` restores itself; `setDucked`
    // stays until cleared, for speech whose length is not known up front.
    // Both are safe to call repeatedly; the latest call wins.
    duckFor(ms = 1500) {
      if (disposed) return;
      ducked = true;
      applyDuck();
      clearTimeout(duckTimer);
      duckTimer = setTimeout(() => {
        ducked = false;
        applyDuck(0.35);
      }, Math.max(0, ms));
    },
    setDucked(on) {
      if (disposed) return;
      clearTimeout(duckTimer);
      duckTimer = null;
      ducked = Boolean(on);
      applyDuck(on ? 0.15 : 0.35);
    },

    // ----- Eating and drinking -----
    // A crunch on each bite, soft chewing after it, and a gulp at the end.
    munch(bites, gulp) {
      for (const at of bites) {
        hiss({ at, duration: 0.07, gain: 0.4, freq: 1400, q: 1.2 });
        hiss({ at: at + 0.05, duration: 0.09, gain: 0.28, freq: 800, q: 1.5 });
        for (let chew = 1; chew <= 2; chew++) hiss({ at: at + chew * 0.2, duration: 0.08, gain: 0.1, freq: 700, q: 2 });
      }
      tone({ from: 320, to: 150, at: gulp, duration: 0.16, gain: 0.22 });
    },
    slurp() {
      for (let i = 0; i < 4; i++) {
        tone({ from: 280, to: 620, at: 0.2 + i * 0.45, duration: 0.24, gain: 0.14 });
        hiss({ at: 0.2 + i * 0.45, duration: 0.24, gain: 0.06, freq: 1800, q: 3 });
      }
    },
    burp(at = 0) {
      tone({ wave: 'sawtooth', from: 170, to: 95, at, duration: 0.5, gain: 0.4, vibrato: 35, rate: 38, cutoff: 900 });
      hiss({ at, duration: 0.45, gain: 0.08, freq: 500, q: 1 });
    },
    chomp() {
      if (play('catch')) return;
      hiss({ duration: 0.08, gain: 0.3, freq: 900, q: 1.5 });
      hiss({ at: 0.12, duration: 0.08, gain: 0.3, freq: 900, q: 1.5 });
      chime(A5, { at: 0.05, gain: 0.1, length: 0.5 });
    },
    yuck() {
      tone({ wave: 'sawtooth', from: 260, to: 120, duration: 0.45, gain: 0.22, vibrato: 30, rate: 14, cutoff: 800 });
    },

    // ----- Silly things -----
    toot(at = 0) {
      tone({ wave: 'sawtooth', from: 120, to: 62, at, duration: 0.7, gain: 0.45, vibrato: 30, rate: 55, cutoff: 700 });
      tone({ wave: 'square', from: 240, to: 130, at, duration: 0.5, gain: 0.06, vibrato: 40, rate: 55, cutoff: 900 });
    },
    whoosh(at = 0) {
      hiss({ at, duration: 0.35, gain: 0.22, freq: 700, q: 0.7, attack: 0.15 });
    },
    splat(at = 0) {
      hiss({ at, duration: 0.28, gain: 0.5, freq: 320, q: 0.8 });
      tone({ from: 130, to: 45, at, duration: 0.22, gain: 0.4 });
    },
    boing(at = 0) {
      tone({ from: 240, to: 720, at, duration: 0.1, gain: 0.26 });
      tone({ from: 720, to: 300, at: at + 0.1, duration: 0.45, gain: 0.26, vibrato: 70, rate: 18 });
    },
    twinkle() {
      for (let i = 0; i < 9; i++) chime(1400 + ((i * 577) % 1100), { at: 0.15 + i * 0.26, gain: 0.07, length: 0.5, into: 'music' });
    },
    // A springy boing on every landing.
    bounces(interval, count) {
      for (let i = 0; i < count; i++) {
        const at = i * interval;
        tone({ from: 180, to: 520, at, duration: 0.12, gain: 0.26 });
        tone({ from: 520, to: 260, at: at + 0.12, duration: 0.3, gain: 0.2, vibrato: 50, rate: 20 });
      }
    },
    // Five seconds of beat, bass and tune to dance to.
    dance() {
      for (let i = 0; i < 10; i++) {
        tone({ from: 140, to: 48, at: i * 0.5, duration: 0.18, gain: 0.45, into: 'music' }); // drum
        hiss({ at: i * 0.5 + 0.25, duration: 0.05, gain: 0.08, freq: 6000, q: 1, into: 'music' }); // shaker
        tone({ wave: 'triangle', from: BASS[Math.floor(i / 2) % BASS.length], at: i * 0.5, duration: 0.4, gain: 0.2, into: 'music' });
      }
      for (let i = 0; i < 20; i++) piano(TUNE[i % TUNE.length], { at: i * 0.25, gain: 0.16, length: 0.5, into: 'music' });
    },

    // ----- Game sounds -----
    thud() {
      if (play('punch', { gain: 0.7 })) return;
      hiss({ duration: 0.09, gain: 0.45, freq: 260, q: 1 });
      tone({ from: 170, to: 60, duration: 0.12, gain: 0.45 });
    },
    kick() {
      if (play('kick', { gain: 0.7 })) return;
      hiss({ duration: 0.06, gain: 0.35, freq: 500, q: 1 });
      tone({ from: 150, to: 55, duration: 0.14, gain: 0.5 });
    },
    // A soft wooden tap as something appears.
    blip() {
      if (play('appear', { gain: 0.35 })) return;
      const vary = variedRate(1, 0.05);
      tone({ from: 520 * vary, to: 700 * vary, duration: 0.06, gain: 0.08 });
    },
    miss() {
      if (play('miss', { gain: 0.4 })) return;
      const vary = variedRate(1, 0.04);
      tone({ wave: 'triangle', from: 230 * vary, to: 150 * vary, duration: 0.2, gain: 0.14 });
    },
    ding() {
      if (play('star', { gain: 0.5 })) return;
      chime(E5 * 2 * variedRate(1, 0.015), { gain: 0.18 });
    },
    bell() {
      if (play('bell', { gain: 0.6 })) return;
      chime(C6, { gain: 0.2, length: 1.3 });
      chime(E5 * 2, { at: 0.09, gain: 0.16, length: 1.3 });
      chime(G5 * 2, { at: 0.18, gain: 0.14, length: 1.5 });
    },
    // A crowd going "yaaay", with a little rising chime on top.
    cheer() {
      if (play('goal', { gain: 0.55 })) return;
      hiss({ duration: 1.1, gain: 0.2, freq: 1300, q: 0.4, attack: 0.25 });
      hiss({ duration: 0.9, gain: 0.12, freq: 2600, q: 0.6, attack: 0.3 });
      [C5, E5, G5].forEach((note, i) => chime(note * 2, { at: i * 0.08, gain: 0.12 }));
    },
    // A finished tune on the piano.
    flourish() {
      if (play('tune', { gain: 0.45, into: 'music' })) return;
      chime(C6, { gain: 0.2, length: 1.3 });
      chime(E5 * 2, { at: 0.09, gain: 0.16, length: 1.3 });
    },
    fanfare() {
      if (play('win', { gain: 0.6, into: 'music' })) return;
      [C5, E5, G5, C6].forEach((note, i) => piano(note, { at: i * 0.13, gain: 0.2, length: i === 3 ? 1.2 : 0.5 }));
      [C5, E5, G5].forEach((note) => chime(note * 2, { at: 0.52, gain: 0.08, length: 1.2 }));
    },
    bloop() {
      if (play('appear', { gain: 0.25, rate: 0.8 })) return;
      const vary = variedRate(1, 0.06);
      tone({ from: 420 * vary, to: 780 * vary, duration: 0.12, gain: 0.09 });
    },
    pop() {
      if (play('pop', { gain: 0.6 })) return;
      const vary = variedRate(1, 0.08);
      tone({ from: 1500 * vary, to: 600 * vary, duration: 0.06, gain: 0.2 });
      hiss({ duration: 0.04, gain: 0.15, freq: 2500 * vary, q: 1 });
    },
    // One piano key, with the pet humming along underneath.
    note(freq, pet) {
      piano(freq, { gain: 0.3 });
      tone({ wave: pet?.voice?.wave ?? 'sine', from: freq, duration: 0.3, gain: 0.05, cutoff: 1200, attack: 0.05, into: 'voice' });
    },

    startSnoring() {
      if (disposed || snoreTimer) return; // never stack two snore loops
      snoreOnce();
      snoreTimer = setInterval(snoreOnce, 2800);
    },
    // Cut off everything that is playing or scheduled, and un-duck.
    stopAll() {
      clearInterval(snoreTimer);
      snoreTimer = null;
      clearTimeout(duckTimer);
      duckTimer = null;
      ducked = false;
      if (disposed) return;
      for (const node of Object.values(buses)) node.disconnect();
      newBuses();
    },
    // Release everything this module created: timers, buses, the room echo,
    // the limiter, and any recordings still loading. The shared
    // AudioContext and the app's output node are not touched. Safe to call
    // more than once; afterwards every sound is a no-op.
    dispose() {
      if (disposed) return;
      clearInterval(snoreTimer);
      snoreTimer = null;
      clearTimeout(duckTimer);
      duckTimer = null;
      ducked = false;
      disposed = true;
      loading?.abort();
      for (const node of Object.values(buses)) node.disconnect();
      room.disconnect();
      roomLevel.disconnect();
      master.disconnect();
      limiter.disconnect();
      for (const name of Object.keys(recorded)) delete recorded[name];
    },
  };
}
