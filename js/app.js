import { PETS, findPet } from './pets.js';
import { nextState, micOpen } from './state.js';
import {
  ACTIONS, REACTIONS, GAMES, GAME_LINES, GREETINGS, CUES, SCENES, FREE_PLAY,
  headPoke, pickLine, scoreLine, ribbonText,
} from './actions.js';
import {
  POP, PENALTY, SCALE, PALETTE, WARDROBE, SLOTS, createBoxing, createSwing, createCatch, createPop, createPenalty,
  createPiano, createHide, createSimon, createMatch, createPaint, createDress, createBath, cleanOutfit, newRecord,
} from './games.js';
import { createSounds } from './sounds.js';
import { createVoice, playSamples } from './voice.js';
import { createPetView, renderThumbnails } from './pet3d.js';
import { createHeroPetView, isHeroPet, HERO_ASSETS } from './hero-pet.js';
import { createFeaturesUI } from './features-ui.js';
import { canSpeak, sayWithDucking, hush, isSpeaking, setSpeech } from './speech.js';
import { readSettings, writeSettings, gateQuestion, parseSavedPaint } from './settings.js';

const MIC_REOPEN_MS = 350; // keep the mic shut briefly after the pet makes a sound

// ---------- Small safety nets ----------
// One broken feature (a sound, a save, a 3D hiccup) should never take the
// whole pet down with it, and a corrupt save should heal itself quietly.

// Storage that cannot throw: private browsing, a full disk or a blocked
// origin falls back to memory, so settings and outfits still work for the
// visit even when they cannot be kept.
const storage = (() => {
  try {
    const real = window.localStorage;
    real.setItem('talking-pets:probe', '1');
    real.removeItem('talking-pets:probe');
    return real;
  } catch {
    const memory = new Map();
    return {
      getItem: (key) => memory.get(key) ?? null,
      setItem: (key, value) => memory.set(key, String(value)),
      removeItem: (key) => memory.delete(key),
    };
  }
})();

function safeGet(key) {
  try {
    return storage.getItem(key);
  } catch {
    return null;
  }
}
function safeSet(key, value) {
  try {
    storage.setItem(key, value);
  } catch {
    // Not remembered this time; the app carries on regardless.
  }
}
function safeRemove(key) {
  try {
    storage.removeItem(key);
  } catch {
    // Already gone, or storage is unavailable: either way, carry on.
  }
}
const readFlag = (key) => safeGet(key) === '1';
const writeFlag = (key) => safeSet(key, '1');

// Run one flourish (a sound, a line, a view update) on its own: if it fails,
// the rest of the moment still happens.
function attempt(fn) {
  try {
    const result = fn();
    // Async flourishes too: a rejected resume/connect must not surface as
    // an unhandled rejection and trip the error boundary.
    if (result && typeof result.catch === 'function') result.catch(() => {});
    return result;
  } catch {
    return undefined;
  }
}

// A gentle buzz on phones that support it; silently nothing elsewhere.
// Short and rare on purpose: a poke, a goal, a new record — never a rattle.
function buzz(pattern = 10) {
  if (document.hidden) return;
  attempt(() => navigator.vibrate?.(pattern));
}
const stopBuzz = () => attempt(() => navigator.vibrate?.(0));

const reducedMotion = () => attempt(() => matchMedia('(prefers-reduced-motion: reduce)').matches) ?? false;

// Never say the same line twice in a row when there is a choice: small
// children notice, and variety is half the charm.
let lastLine = '';
function freshLine(lines) {
  const choices = lines.length > 1 ? lines.filter((line) => line !== lastLine) : lines;
  return pickLine(choices.length ? choices : lines);
}
function sayLine(text) {
  if (!pet || !text) return;
  lastLine = text;
  attempt(() => sayWithDucking(text, pet, sounds));
  flapMouth(text);
}
const sayFresh = (lines) => sayLine(freshLine(lines));

// A burst of hearts/stars from the 3D view, when it offers one.
function burst(kind = 'mixed') {
  attempt(() => view?.burst?.(kind));
}

// Lip-sync for the pet's own spoken lines. Speech synthesis gives no
// loudness, so we feed the mouth an amplitude envelope shaped by the line
// itself: syllable-rate flaps, dips at spaces and punctuation, ending when
// the voice does. (Replayed voice uses real analyser amplitude instead.)
// NOTE for pet3d: this only shows if pose() blends v.mouth/mouthSmooth
// into T.mouth outside the 'talking' state too.
let mouthTimer = null;
function stopMouth() {
  clearInterval(mouthTimer);
  mouthTimer = null;
  attempt(() => view?.setMouth(0));
}
function flapMouth(text) {
  stopMouth();
  if (!canSpeak || !settings.speech || !view) return;
  const rate = pet?.speech?.rate ?? 0.92;
  const duration = Math.min(4500, Math.max(500, (text.length / (13 * rate)) * 1000));
  const started = performance.now();
  mouthTimer = setInterval(() => {
    const elapsed = performance.now() - started;
    if (elapsed > duration || (elapsed > 400 && !isSpeaking())) {
      stopMouth();
      return;
    }
    const at = Math.min(text.length - 1, Math.floor((elapsed / duration) * text.length));
    const ch = text[at] ?? '';
    const syllable = Math.abs(Math.sin((elapsed / 1000) * Math.PI * 8.5 * rate));
    const swell = 0.72 + 0.28 * Math.sin((elapsed / 1000) * Math.PI * 2.1);
    let level = (0.22 + 0.62 * syllable) * swell;
    if (' .,!?'.includes(ch)) level *= 0.25; // mouth rests between words
    if ('aeiouAEIOU'.includes(ch)) level = Math.min(1, level * 1.18); // open vowels
    attempt(() => view?.setMouth(level));
  }, 60);
}

// Things the pet pipes up with when it has been left alone a while. Every
// one invites a tap, a chat or a game; none of them nags twice in a row.
const IDLE_QUIPS = [
  'Psst! Tap my tummy!',
  'I can copy what you say. Try me!',
  'Want to play a game?',
  'Boing! I am full of bounces today.',
  'Tickle my feet and see what happens!',
  'Hello? I am still here!',
  'Shall we dance, or have a snack?',
  'Poke my head three times. I dare you!',
];

// Poking the same place again and again gets sillier, not repetitive.
const COMBO_LINES = {
  belly: ['Hee hee! Again, again!', 'My tummy is giggling!', 'Stop, stop — no, keep going!'],
  tail: ['Hey! That is my tail!', 'Round and round we go!', 'You found my wiggly bit!'],
  feet: ['Hop, hop, hop!', 'My feet are dancing!', 'Boing boing boing!'],
  head: ['Bonk!', 'Again? Okay!', 'My head is ringing like a bell!'],
};
function comboLine(zone, count) {
  const lines = COMBO_LINES[zone];
  if (!lines || count < 3) return null;
  // A fresh line at 3, 5, 8 and every fourth poke after that.
  if (![3, 5, 8].includes(count) && (count - 8) % 4 !== 0) return null;
  return lines[Math.min(lines.length - 1, Math.floor((count - 3) / 3))];
}

// The pet's wordless cries. When the device can speak, the pet says a line
// instead, so only the giggle (which no speech voice does well) is kept.
function cry(s, pet, mood, at = 0) {
  if (!canSpeak || !settings.speech || mood === 'giggle') s.call(pet, mood, at);
}

// The sound effects that go with each poke and each button.
const SOUNDS = {
  head: (s, pet) => cry(s, pet, 'ouch'),
  belly: (s, pet) => cry(s, pet, 'giggle', 0.9),
  tail: (s, pet) => cry(s, pet, 'yowl'),
  feet: (s, pet) => cry(s, pet, 'happy'),
  dizzy: (s, pet) => {
    s.twinkle();
    cry(s, pet, 'woozy');
  },
  feed: (s) => s.munch(CUES.bites, CUES.gulp),
  milk: (s) => {
    s.slurp();
    s.burp(CUES.burp);
  },
  ball: (s, pet) => {
    s.boing(CUES.ballHit);
    cry(s, pet, 'ouch', CUES.ballHit + 0.1);
  },
  pie: (s, pet) => {
    s.whoosh();
    s.splat(CUES.pieHit);
    cry(s, pet, 'giggle', CUES.pieHit + 1.3);
  },
  dance: (s) => s.dance(),
  toot: (s, pet) => {
    s.toot(CUES.toot);
    cry(s, pet, 'giggle', CUES.toot + 0.9);
  },
  cheer: (s) => s.fanfare(),
  trampoline: (s) => s.bounces(CUES.bounce, Math.round(ACTIONS.trampoline.ms / 1000 / CUES.bounce)),
};

const $ = (id) => document.getElementById(id);
const picker = $('picker');
const stage = $('stage');
const holder = $('pet-holder');
const micNotice = $('mic-notice');
const actionButtons = [...document.querySelectorAll('.controls button')];
const NEW_GAME = {
  boxing: createBoxing, swing: createSwing, catch: createCatch, pop: createPop,
  penalty: createPenalty, piano: createPiano, hide: createHide, simon: createSimon,
  match: createMatch, paint: createPaint, bath: createBath,
  dress: () => createDress(outfit),
};
// In Simon says: the part of the pet you tap, the move it stands for, and its note.
const SIMON_MOVE = { head: 'head', belly: 'tummy', feet: 'feet' };
const SIMON_NOTE = { head: SCALE[7], tummy: SCALE[4], feet: SCALE[0] };
const pianoKeys = [...document.querySelectorAll('.piano button')];

let pet = null;
let view = null;
let state = 'idle';
let detail = null; // the part poked or the button pressed
let headTaps = [];
let outfit = cleanOutfit(); // what the pet is wearing
let bathTouch = null; // where a finger is scrubbing, during bath time
let scrubbed = 0; // seconds of scrubbing since the last scrubbing sound
let settings = readSettings(storage);
setSpeech({ enabled: settings.speech, volume: settings.volume });
let ctx = null;
let output = null; // the app's volume control, in front of the speakers
let sounds = null;
let voice = null;
let playback = null;
let timer = null;
let micTimer = null;
let game = null; // the mini-game being played, if any
let fx = null; // a short flourish inside a game: { kind, t, slot }
let countdown = 0; // seconds of "3, 2, 1, Go!" left before the game starts
let shownScore = 0; // the score the top bar last showed, to spot when it goes up
let choosing = false; // a pet card has been tapped and is celebrating
let firstRun = !readFlag('talking-pets:onboarded');
let micConnecting = false;
let micPrimerSkipped = false; // declined for this visit only; asked again next time
let idleTimer = null;
let attentionTimer = null;
let idleQuips = 0; // how many boredom nudges since the last real interaction
let pokeCombo = { zone: null, count: 0, at: 0 };
let comboTimer = null;
let confettiTimer = null;
let celebrateTimer = null;
let gateToken = 0; // stops a delayed gate question reopening a closed gate
let activePointer = null; // the one finger the pet is following
let lastButton = { key: '', at: 0 };
let lastWholeSecond = null; // for the final-seconds tick in a game
let lastStreak = 0;
let recoveries = []; // times the error boundary had to step in
let stateWatchdog = null; // no animation state may outstay its welcome
let lookTimer = null;
let features = null;
let featuresBusy = false; // song/replay playing: mic stays shut // head/eyes drift back to centre when left alone

const COUNT_STEP = 0.45; // seconds each of 3, 2, 1, Go! is on screen
const COUNT_WORDS = ['Go!', '1', '2', '3'];

// ---------- Pet picker ----------

const CARD_COLORS = {
  cat: '#ffe3bd',
  dog: '#f6dcc4',
  bunny: '#ffdfe6',
  panda: '#dff0e4',
  fox: '#ffd9c2',
  monkey: '#f3e3cf',
  penguin: '#d9e8fb',
  unicorn: '#eedcff',
};

let thumbnails = {};
try {
  thumbnails = renderThumbnails(PETS.filter((p) => !isHeroPet(p)));
} catch {
  // No 3D on this device: the cards fall back to emoji.
}

$('pet-grid').innerHTML = PETS.map((p) => {
  const picture = isHeroPet(p)
    ? `<img class="hero-thumb" src="${HERO_ASSETS[p.id].idle}" alt="${p.kind}" width="240" height="300">`
    : thumbnails[p.id]
    ? `<img src="${thumbnails[p.id]}" alt="${p.kind}" width="240" height="300">`
    : `<span class="pet-emoji">${p.emoji}</span>`;
  return `
  <button class="pet-card" type="button" data-pet="${p.id}" style="--card:${CARD_COLORS[p.id]}">
    ${picture}
    <strong>${p.name}</strong>
  </button>`;
}).join('');

$('pet-grid').addEventListener('click', (e) => {
  const card = e.target.closest('[data-pet]');
  if (!card || choosing) return; // one celebration at a time
  choosing = true;
  card.classList.add('picked');
  picker.classList.add('choosing');
  buzz([15, 40, 25]);
  // A beat for the card to bounce before the pet arrives.
  setTimeout(() => choosePet(card.dataset.pet), reducedMotion() ? 0 : 240);
});

$('change-pet').addEventListener('click', () => {
  buzz(8);
  quiet();
  closeOverlays();
  clearConfetti();
  clearInterval(micTimer);
  clearTimeout(idleTimer);
  clearTimeout(attentionTimer);
  clearTimeout(celebrateTimer);
  resetCombo();
  headTaps = [];
  idleQuips = 0;
  activePointer = null;
  state = 'idle';
  detail = null;
  stage.classList.remove('pet-celebrate', 'attention', 'bored', 'combo');
  delete stage.dataset.combo;
  delete stage.dataset.hint;
  attempt(() => voice?.setEnabled(false));
  featuresBusy = false; attempt(() => features?.stopAll()); attempt(() => features?.clearLastPhrase());
  attempt(() => view?.dispose());
  view = null;
  choosing = false;
  picker.classList.remove('choosing');
  for (const card of $('pet-grid').querySelectorAll('.picked')) card.classList.remove('picked');
  stage.hidden = true;
  picker.hidden = false;
});

// Used when the device cannot draw 3D: a big emoji that still reacts to taps.
function emojiView() {
  holder.innerHTML = `<span class="pet-emoji big">${pet.emoji}</span>`;
  const nothing = () => {};
  // Without a 3D view there are no frames, so keep games running on a timer.
  let clock = null;
  return {
    setState: nothing,
    setMouth: nothing,
    setLook: nothing,
    burst: nothing,
    popIn: nothing,
    setReducedMotion: nothing,
    setOutfit: nothing,
    setGame: nothing,
    worldX: () => 0,
    aim: () => ({ x: 0, y: 0 }),
    paint: () => null,
    getPaint: () => ({}),
    setPaint: nothing,
    clearPaint: nothing,
    setTicker: (fn) => (clock = setInterval(() => fn(0.05), 50)),
    dispose: () => clearInterval(clock),
    pick: () => 'belly',
  };
}

function choosePet(id) {
  closeOverlays();
  pet = findPet(id);
  $('pet-name').textContent = pet.name;
  $('feed-emoji').textContent = pet.food;
  picker.hidden = true;
  stage.hidden = false;
  try {
    view = isHeroPet(pet) ? createHeroPetView(holder, pet) : createPetView(holder, pet);
  } catch {
    view = emojiView();
  }
  outfit = savedOutfit(pet.id);
  // Each flourish on its own: a paint or outfit hiccup must not lose the pet.
  attempt(() => view.setOutfit(outfit));
  attempt(() => view.setPaint(savedPaint(pet.id)));
  attempt(() => view.setTicker(tick));
  if (!features) {
    features = createFeaturesUI({ document, storage, pet, greet: false, ctx: () => ctx, output: () => output,
      sounds: () => sounds, view: () => view, sayLine,
      onAction: (e) => {
        if (e.type === 'song-start' || e.type === 'replay') { featuresBusy = true; attempt(() => voice?.setEnabled(false)); if (e.type === 'song-start') { attempt(() => view?.setState('acting', 'dance')); burst('stars'); } }
        else if (e.type === 'song-end' || e.type === 'song-stop' || e.type === 'replay-end') { featuresBusy = false; attempt(() => view?.setState(state, detail)); openMic(); }
        else if (e.type === 'prompt' || e.type === 'present' || e.type === 'greeting') { attempt(() => voice?.setEnabled(false)); openMic(); }
        else if (e.type === 'song' && e.needsAudio) startAudio().then(() => { attempt(() => ctx?.resume()); features?.sing(e.songId); });
        else if (e.type === 'present' || e.type === 'quest-complete') { throwConfetti(24); burst('hearts'); }
      } });
    features.mount($('features-bar'));
  } else features.setPet(pet);
  const greeting = firstRun
    ? [`Hi! I am ${pet.name}! Talk to me, or tap my tummy!`]
    : GREETINGS.hello;
  if (firstRun) stage.dataset.hint = 'talk'; // cleared by the first real tap
  attempt(() => view.popIn?.());
  enter('idle', greeting);
  burst('mixed');
  // The arrival celebration: a bounce for the pet, confetti for the room.
  stage.classList.add('pet-celebrate');
  clearTimeout(celebrateTimer);
  celebrateTimer = setTimeout(() => stage.classList.remove('pet-celebrate'), 1500);
  throwConfetti(firstRun ? 44 : 20);
  if (firstRun) {
    firstRun = false;
    writeFlag('talking-pets:onboarded');
  }
  attempt(() => startAudio());
}

// ---------- Audio ----------

// Browsers only allow audio after a tap, so this runs when a pet is picked.
async function startAudio() {
  try {
    if (!ctx) {
      ctx = new AudioContext();
      output = ctx.createGain();
      output.gain.value = settings.volume;
      output.connect(ctx.destination);
      sounds = createSounds(ctx, output);
    }
    await ctx.resume();
  } catch {
    // No sound on this device: the pet still plays, taps and games included.
    return;
  }
  if (!voice && settings.mic) await maybeConnectMic();
}

// Asking for the microphone out of nowhere frightens grown-ups, so the very
// first time we explain first and only prompt when they tap Allow. Once the
// permission is granted (or they have been through the explanation), the
// pet just listens.
const micNoticeText = micNotice.querySelector('span')?.textContent ?? '';
const micRetryText = $('mic-retry').textContent;

async function maybeConnectMic() {
  if (!settings.mic || voice || micConnecting || micPrimerSkipped) return;
  let permission = null;
  try {
    permission = (await navigator.permissions?.query({ name: 'microphone' }))?.state ?? null;
  } catch {
    permission = null; // this browser cannot tell us; fall back to the flag
  }
  if (permission === 'granted' || readFlag('talking-pets:mic-primed')) {
    await connectMic();
  } else if (permission === 'denied') {
    showMicNotice();
  } else {
    showMicPrimer();
  }
}

function showMicNotice(error) {
  micNotice.classList.remove('mic-primer');
  const span = micNotice.querySelector('span');
  if (span) span.textContent = error?.message ? `🎤 ${error.message}` : micNoticeText;
  $('mic-retry').textContent = micRetryText;
  $('mic-retry').hidden = error?.retryable === false;
  micNotice.hidden = false;
}

function showMicPrimer() {
  micNotice.classList.add('mic-primer');
  const span = micNotice.querySelector('span');
  if (span) {
    span.textContent =
      '🎤 Grown-ups: your pet repeats what it hears, in a silly voice. ' +
      'Sound stays in memory briefly for silly-voice replays, then is forgotten — nothing is saved or sent.';
  }
  $('mic-retry').textContent = 'Allow microphone';
  if (!$('mic-skip')) {
    const skip = document.createElement('button');
    skip.id = 'mic-skip';
    skip.className = 'chip mic-skip';
    skip.type = 'button';
    skip.textContent = 'Not now';
    skip.addEventListener('click', () => {
      micPrimerSkipped = true; // this visit only; taps and games still work
      micNotice.hidden = true;
      micNotice.classList.remove('mic-primer');
    });
    micNotice.append(skip);
  }
  micNotice.hidden = false;
}

async function connectMic() {
  if (!settings.mic || voice || micConnecting || !ctx) return;
  micConnecting = true;
  attempt(() => ctx.resume());
  try {
    voice = await createVoice(ctx, {
      onStart: () => dispatch('heard'),
      onEnd: (samples) => dispatch('speechEnd', samples),
      onDiscard: () => dispatch('speechDiscard'),
      onError: (error) => {
        // Mic taken away mid-session (or failed): drop it, tell a grown-up
        // using the classified code, and never leave the pet deaf silently.
        attempt(() => voice?.stop());
        voice = null;
        if (settings.mic && error?.code !== 'insecure' && error?.code !== 'unsupported') showMicNotice();
        else if (settings.mic) showMicNotice();
        render();
      },
    });
    if (!settings.mic) { // switched off while the request was pending
      attempt(() => voice.stop());
      voice = null;
      return;
    }
    micNotice.hidden = true;
    micNotice.classList.remove('mic-primer');
    if (!stage.hidden) openMic();
  } catch (error) {
    voice = null;
    if (settings.mic) showMicNotice(error);
  } finally {
    micConnecting = false;
  }
  render();
}

$('mic-retry').addEventListener('click', () => {
  // Tapping Allow (or Turn on) is the informed tap: prompt from here.
  writeFlag('talking-pets:mic-primed');
  micPrimerSkipped = false;
  micNotice.hidden = true;
  micNotice.classList.remove('mic-primer');
  if (ctx) connectMic();
  else startAudio();
});

// Open or close the mic for the current activity. It stays shut while the pet
// is speaking a line, so the pet never hears and repeats itself.
function openMic() {
  clearInterval(micTimer);
  if (document.hidden || stage.hidden) {
    attempt(() => voice?.setEnabled(false));
  } else if (featuresBusy || !micOpen(state)) {
    voice?.setEnabled(false);
  } else if (isSpeaking()) {
    voice?.setEnabled(false);
    micTimer = setInterval(() => {
      if (!isSpeaking()) openMic();
    }, 200);
  } else {
    voice?.setEnabled(true, MIC_REOPEN_MS);
  }
}

// ---------- Pet behaviour ----------

function dispatch(event, payload, line) {
  const from = state;
  const to = nextState(state, event);
  if (!to) return;
  // A real interaction (not the pet finishing something) resets boredom.
  if (['heard', 'tap', 'act', 'play', 'sleep'].includes(event)) noteActivity();
  if (['tap', 'act', 'play'].includes(event)) attempt(() => features?.stopSong());
  if (event === 'tap') attempt(() => features?.record('poke'));
  if (event === 'act') attempt(() => features?.record(payload));
  if (event === 'play') attempt(() => features?.record(payload));
  if (event === 'sleep') attempt(() => features?.record('sleep'));
  if (event === 'play') buzz([10, 30, 10]);
  if (event === 'sleep') payload = to === 'sleeping' ? GREETINGS.sleep : GREETINGS.wake;
  if (event === 'tap' && from === 'sleeping') payload = GREETINGS.wake;
  enter(to, payload, line);
}

// Stop whatever the pet is doing right now. Confetti and the results card
// are deliberately left alone: they are the celebration for what just ended,
// and their own timers/buttons tidy them away.
function quiet() {
  clearTimeout(timer);
  clearTimeout(stateWatchdog);
  stopMouth();
  attempt(() => playback?.stop());
  playback = null;
  attempt(() => sounds?.stopAll());
  if (featuresBusy) { featuresBusy = false; attempt(() => features?.stopAll()); }
  attempt(() => sounds?.setDucked(false));
  attempt(() => hush());
  game = null;
  fx = null;
  countdown = 0;
  bathTouch = null;
  scrubbed = 0;
  const banner = $('banner');
  banner.hidden = true;
  banner.classList.remove('go', 'count');
  attempt(() => view?.setGame(null));
  for (const key of pianoKeys) key.classList.remove('next');
}

// Every overlay down, so nothing can ever be left stuck over the pet.
function closeOverlays() {
  gateToken += 1;
  $('gate').hidden = true;
  $('gate').classList.remove('shake');
  $('parents').hidden = true;
  hideResults();
}

function resetCombo() {
  clearTimeout(comboTimer);
  pokeCombo = { zone: null, count: 0, at: 0 };
  stage.classList.remove('combo');
  delete stage.dataset.combo;
}

// ---------- Idle boredom ----------
// Left alone, the pet eventually pipes up and wiggles for attention, then
// waits longer each time. Any tap, button or spoken word starts the clock
// again. It never interrupts a game, a nap, a sheet or its own sentence.
function noteActivity() {
  idleQuips = 0;
  stage.classList.remove('attention', 'bored');
  clearTimeout(attentionTimer);
  delete stage.dataset.hint;
  scheduleIdle();
}

// Point the head/eyes somewhere, then let them drift back to centre after
// a couple of seconds so the pet never stares off-screen for good. The 3D
// view smooths the motion; this only chooses targets.
function lookAt(x, y, homeAfter = 2600) {
  attempt(() => view?.setLook(x, y));
  clearTimeout(lookTimer);
  if (homeAfter > 0) lookTimer = setTimeout(() => attempt(() => view?.setLook(0, 0)), homeAfter);
}

function scheduleIdle(delay = 26000) {
  clearTimeout(idleTimer);
  if (state !== 'idle' || stage.hidden || document.hidden) return;
  idleTimer = setTimeout(idleNudge, delay);
}

function idleNudge() {
  if (state !== 'idle' || stage.hidden || document.hidden) return;
  if (featuresBusy || !$('gate').hidden || !$('parents').hidden || !$('results').hidden || isSpeaking() || micNotice.classList.contains('mic-primer')) {
    scheduleIdle(8000); // busy: ask again in a bit, do not barge in
    return;
  }
  stage.classList.add('attention', 'bored');
  clearTimeout(attentionTimer);
  attentionTimer = setTimeout(() => stage.classList.remove('attention', 'bored'), 2800);
  buzz(8);
  // A little head-tracking wiggle to catch the eye: left, right, centre.
  lookAt(-0.75, 0.15, 0);
  setTimeout(() => { if (state === 'idle') lookAt(0.75, 0.15, 0); }, 450);
  setTimeout(() => { if (state === 'idle') lookAt(0, 0.1); }, 900);
  // Shut the mic first so the pet never hears (and repeats) its own quip;
  // openMic polls and reopens once the line has finished.
  attempt(() => voice?.setEnabled(false));
  sayLine(IDLE_QUIPS[idleQuips % IDLE_QUIPS.length]);
  idleQuips += 1;
  openMic();
  scheduleIdle(34000); // longer gaps: a nudge, never a nag
}

// `payload` depends on the activity: the part poked, the button pressed, the
// game chosen, the recording to play back, or lines to say when going to sleep
// or waking. `line` replaces what the pet would normally say.
function enter(to, payload, line) {
  quiet();
  // The results card stays up through the cheer and the quiet moment after it,
  // and goes as soon as anything else is started.
  const cheering = to === 'reacting' && payload === 'cheer';
  if (!cheering && !['idle', 'listening', 'talking'].includes(to)) hideResults();
  state = to;
  detail = ['reacting', 'acting', 'playing'].includes(to) ? payload : null;
  attempt(() => view.setMouth(0));
  attempt(() => view.setState(to, detail));

  const finish = () => dispatch('done');
  // Head-tracking cues: the pet looks at what it is doing, then drifts home.
  const LOOK_CUES = { feed: [0, -0.55], milk: [0, -0.35], ball: [0.4, 0.3], pie: [0, 0.2], dance: [0, 0.15], trampoline: [0, 0.45], bath: [0, -0.4], dress: [0, 0.1], paint: [0, -0.2] };
  const cue = LOOK_CUES[detail] ?? (to === 'sleeping' || to === 'playing' ? [0, 0] : null);
  if (cue) lookAt(cue[0], cue[1]);
  let lines = null;
  switch (to) {
    case 'talking':
      attempt(() => features?.setLastPhrase(payload));
      attempt(() => features?.record('talk'));
      playback = attempt(() =>
        playSamples(ctx, payload, pet.pitch, { effect: features?.getState().effectId, onLevel: (level) => attempt(() => view.setMouth(level)), onDone: () => { attempt(() => sounds?.setDucked(false)); finish(); }, output }),
      ) ?? null;
      if (!playback) timer = setTimeout(finish, 300); // playback failed: never ducked, do not get stuck
      else {
        attempt(() => sounds?.setDucked(true));
        // Real analyser amplitude drives the mouth (onLevel above); this
        // watchdog only fires if the player's onDone somehow never arrives.
        const seconds = playback.durationSeconds ?? ((payload?.length ?? 0) / (ctx?.sampleRate || 48000) / (pet.pitch || 1));
        stateWatchdog = setTimeout(() => { attempt(() => sounds?.setDucked(false)); finish(); }, Math.min(20000, Math.max(1500, seconds * 1000 + 1500)));
      }
      break;
    case 'reacting':
    case 'acting': {
      const entry = (to === 'acting' ? ACTIONS : REACTIONS)[detail];
      lines = line ? [line] : entry.say;
      if (sounds && SOUNDS[detail]) attempt(() => SOUNDS[detail](sounds, pet));
      timer = setTimeout(finish, entry.ms);
      break;
    }
    case 'playing':
      clearConfetti(); // last game's celebration does not rain on this one
      game = NEW_GAME[detail]();
      attempt(() => view.setGame(game.state));
      lines = GAMES[detail].say;
      boardShown = '';
      shownScore = 0;
      lastStreak = 0;
      lastWholeSecond = null;
      delete stage.dataset.streak;
      showColor();
      if (detail === 'dress') renderWardrobe();
      if (detail === 'bath') showTool();
      if (!FREE_PLAY.includes(detail)) startCountdown(); // free play has nothing to race
      break;
    case 'sleeping':
      lines = payload;
      attempt(() => sounds?.startSnoring());
      break;
    case 'listening':
      // If the voice pipeline ever loses an utterance, do not listen forever.
      stateWatchdog = setTimeout(() => dispatch('speechDiscard'), 15000);
      break;
    case 'idle':
      lines = Array.isArray(payload) ? payload : null;
      break;
  }
  if (lines) sayFresh(lines);
  openMic();
  render();
  if (to === 'idle') scheduleIdle();
  else {
    clearTimeout(idleTimer);
    stage.classList.remove('attention', 'bored');
  }
}

function render() {
  if (!pet) return;
  const asleep = state === 'sleeping';
  stage.dataset.state = state;
  stage.dataset.detail = detail ?? '';
  stage.dataset.scene = asleep ? 'night' : (state === 'playing' && SCENES[detail]) || 'room';
  $('mic-dot').hidden = state !== 'listening';
  $('hud').hidden = state !== 'playing';
  renderHud();
  $('sleep-emoji').textContent = asleep ? '☀️' : '🌙';
  $('sleep').setAttribute('aria-label', asleep ? 'Wake' : 'Sleep');
  for (const button of actionButtons) button.disabled = asleep && button.id !== 'sleep';
}

// ---------- Mini-games ----------

// Called before every frame while a pet is on screen. Wrapped so that one
// bad frame ends the game gracefully instead of freezing the pet mid-pose.
function tick(dt) {
  try {
    tickGame(dt);
  } catch {
    recoverFromError();
  }
}

function tickGame(dt) {
  if (!game || document.hidden) return;
  if (countdown > 0) {
    // The game waits while 3, 2, 1, Go! counts down.
    const before = Math.ceil(countdown / COUNT_STEP);
    countdown -= dt;
    const now = Math.max(0, Math.ceil(countdown / COUNT_STEP));
    if (now !== before) showCount(now);
    return;
  }
  if (fx && (fx.t += dt) > 0.6) fx = null;
  if (bathTouch && game.state.kind === 'bath' && game.rub(view.pick(bathTouch.x, bathTouch.y), dt)) {
    // Scrubbing makes a little noise every so often, not on every frame.
    if ((scrubbed += dt) > 0.28) {
      scrubbed = 0;
      if (game.state.tool === 'shower') sounds?.whoosh();
      else sounds?.bloop();
    }
  }
  for (const event of game.update(dt)) {
    if (event === 'spawn') sounds?.blip();
    else if (event === 'miss') {
      sounds?.miss();
      fx = { kind: 'miss', t: 0 };
    } else if (event === 'star') {
      sounds?.ding();
      buzz(12);
      fx = { kind: 'star', t: 0 };
    } else if (event === 'bell') {
      sounds?.bell();
      buzz([15, 40, 15]);
      fx = { kind: 'bell', t: 0 };
    } else if (event === 'catch') {
      sounds?.chomp();
      buzz(10);
      fx = { kind: 'catch', t: 0 };
    } else if (event === 'yuck') {
      sounds?.yuck();
      buzz([25, 40, 25]);
      fx = { kind: 'yuck', t: 0 };
    } else if (event === 'drop') {
      fx = { kind: 'miss', t: 0 }; // food on the floor: a wobble, no scolding
    } else if (event === 'blow') sounds?.bloop();
    else if (event === 'goal') {
      sounds?.cheer();
      buzz([20, 50, 30]);
      throwConfetti(18);
      burst('stars');
      sayLine('Goal!');
    } else if (event === 'save') {
      sounds?.boing();
      buzz(18);
      fx = { kind: 'save', t: 0 };
    } else if (event === 'deal') sounds?.flourish();
    else if (event === 'hidden') sayFresh(GAME_LINES.hidden);
    else if (event === 'peek') sounds?.call(pet, 'giggle');
    else if (event === 'show') {
      sounds?.note(SIMON_NOTE[game.state.showing], pet);
      sayLine(GAME_LINES.parts[game.state.showing]);
    } else if (event === 'go') sounds?.blip();
    else if (event === 'clean') {
      sounds?.fanfare();
      buzz([20, 50, 20, 50, 40]);
      throwConfetti();
      burst('hearts');
      sayFresh(GAME_LINES.clean);
    } else if (event === 'end') {
      if (FREE_PLAY.includes(game.state.kind)) dispatch('quit'); // nothing to score
      else endGame();
      return;
    }
  }
  attempt(() => view.setGame({ ...game.state, fx }));
  renderHud();
}

function gameTap(zone, clientX, clientY) {
  if (!game || countdown > 0) return; // no scoring before "Go!"
  const { kind } = game.state;
  if (kind === 'boxing') {
    if (!zone?.startsWith('pad')) return;
    const slot = Number(zone.slice(3));
    if (!game.hit(slot)) return;
    fx = { kind: 'hit', slot, t: 0 };
    sounds?.thud();
    buzz(15);
  } else if (kind === 'catch') {
    game.steer(view.worldX(clientX));
  } else if (kind === 'penalty') {
    const target = view.aim(clientX, clientY, PENALTY.goalZ);
    if (game.shoot(target.x, target.y)) {
      sounds?.kick();
      buzz(18);
    }
  } else if (kind === 'hide') {
    if (!zone?.startsWith('spot')) return;
    const result = game.guess(Number(zone.slice(4)));
    if (result === 'found') {
      sounds?.ding();
      buzz([15, 40, 25]);
      throwConfetti(16);
      burst('stars');
      sayFresh(GAME_LINES.found);
    } else if (result === 'wrong') {
      sounds?.miss();
      buzz(22);
    }
  } else if (kind === 'simon') {
    const part = SIMON_MOVE[zone];
    const result = part && game.tap(part);
    if (!result) return;
    if (result === 'wrong') {
      sounds?.miss();
      buzz([25, 40, 25]);
      sayFresh(GAME_LINES.wrong);
      return;
    }
    sounds?.note(SIMON_NOTE[part], pet);
    buzz(8);
    fx = { kind: 'touch', part, t: 0 };
    if (result === 'round') {
      sounds?.ding();
      buzz([15, 40, 25]);
      throwConfetti(16);
      burst('stars');
      sayFresh(GAME_LINES.round);
    }
  } else if (kind === 'bath') {
    bathTouch = { x: clientX, y: clientY }; // the scrubbing itself happens frame by frame
  } else if (kind === 'dress') {
    // Clothes are chosen from the wardrobe, not by tapping the pet.
  } else if (kind === 'paint') {
    if (!view.paint(clientX, clientY, game.state.color)) return;
    game.stroke();
    sounds?.pop();
    fx = { kind: 'paint', t: 0 };
    if (game.state.strokes % 4 === 1) sayFresh(GAME_LINES.painted);
    savePaint();
  } else if (kind === 'piano' || kind === 'match') {
    // These are played on their own keys and cards, not on the pet.
  } else if (kind === 'pop') {
    if (!zone?.startsWith('bubble')) return;
    // Each bubble on screen is drawn in the slot given by its id.
    const slot = Number(zone.slice(6));
    const bubble = game.state.bubbles.find((b) => b.id % POP.pool === slot);
    if (!bubble) return;
    const popped = game.pop(bubble.id);
    if (!popped) return;
    if (popped === 'gold') {
      fx = { kind: 'gold', x: bubble.x, y: bubble.y, t: 0 };
      sounds?.ding();
      buzz([12, 30, 20]);
    } else {
      fx = { kind: 'pop', x: bubble.x, y: bubble.y, t: 0 };
      sounds?.pop();
      buzz(8);
    }
  } else {
    const push = game.push();
    if (!push) return;
    sounds?.whoosh();
    if (push === 'perfect') {
      fx = { kind: 'perfect', t: 0 };
      sounds?.ding();
      buzz([10, 30, 18]);
    } else {
      buzz(8);
    }
  }
}

function startCountdown() {
  countdown = COUNT_STEP * COUNT_WORDS.length;
  showCount(COUNT_WORDS.length);
}

// Show the word for this many steps left: 4 is "3", 1 is "Go!", 0 clears it.
function showCount(left) {
  const banner = $('banner');
  banner.hidden = left === 0;
  banner.classList.toggle('go', left === 1);
  banner.classList.toggle('count', left > 1);
  if (left === 0) return;
  banner.innerHTML = `<span>${COUNT_WORDS[left - 1]}</span>`; // a fresh element, so it animates each time
  if (left === 1) {
    sounds?.ding();
    buzz([20, 40, 30]);
  } else {
    sounds?.blip();
    buzz(10);
  }
}

function renderHud() {
  if (!game) return;
  const { score, left, seconds } = game.state;
  if (score > shownScore) {
    // The score pill jumps whenever a star is won, and the gain floats up.
    const pill = $('hud-score').parentElement;
    pill.classList.remove('bump');
    pill.getBoundingClientRect();
    pill.classList.add('bump');
    scorePop(score - shownScore);
    if (score % 10 === 0) throwConfetti(24); // every tenth star rains a little
  }
  shownScore = score;
  const streak = game.state.streak ?? 0;
  if (streak >= 3) stage.dataset.streak = String(streak);
  else delete stage.dataset.streak;
  stage.classList.toggle('streak', streak >= 3);
  if (streak > lastStreak && streak % 5 === 0) {
    throwConfetti(20);
    buzz([12, 30, 12, 30, 24]);
  }
  lastStreak = streak;
  // A soft tick for each of the last three seconds, so the end is no surprise.
  const whole = Math.ceil(left);
  if (seconds > 1 && whole >= 1 && whole <= 3 && whole !== lastWholeSecond && countdown === 0) {
    sounds?.blip();
    buzz(8);
  }
  lastWholeSecond = whole;
  $('hud-time').parentElement.classList.toggle('low', seconds > 1 && left < 5);
  $('hud-time').parentElement.classList.toggle('urgent', seconds > 1 && left <= 3);
  $('hud-score').textContent = score;
  if (game.state.kind === 'match') renderBoard();
  if (game.state.kind === 'bath') {
    for (const button of tools.children) button.classList.toggle('next', button.dataset.tool === game.state.next && !game.state.clean);
  }
  pianoKeys.forEach((key, i) => key.classList.toggle('next', game.state.kind === 'piano' && i === game.state.next));
  $('hud-time').style.transform = `scaleX(${game.state.left / game.state.seconds})`;
}

// A little "+1" (or "+3" for a golden bubble) that floats off the score pill.
function scorePop(gain) {
  const pill = $('hud-score').parentElement;
  if (!pill || pill.querySelectorAll('.score-pop').length > 3) return;
  const pop = document.createElement('span');
  pop.className = 'score-pop';
  pop.textContent = `+${gain}`;
  pill.append(pop);
  setTimeout(() => pop.remove(), 950);
}

// Best scores are kept on this device only.
const bestKey = (kind) => `talking-pets:best:${kind}`;

function bestScore(kind) {
  const raw = safeGet(bestKey(kind));
  if (raw === null) return 0;
  const best = Number(raw);
  if (!Number.isFinite(best) || best < 0) {
    safeRemove(bestKey(kind)); // corrupt save: heal it, start again from none
    return 0;
  }
  return Math.min(9999, Math.floor(best));
}

function endGame() {
  const { kind, score } = game.state;
  const record = newRecord(score, bestScore(kind));
  if (record) safeSet(bestKey(kind), String(score));
  showResults(kind, score, record);
  dispatch('gameOver', 'cheer', scoreLine(score, record));
}

// ----- The card at the end of a game -----

let resultsFor = null;
let counting = null;

function showResults(kind, score, record) {
  resultsFor = kind;
  $('results').classList.toggle('record', Boolean(record));
  $('results').classList.toggle('scored', score > 0);
  $('results-ribbon').textContent = ribbonText(score, record);
  $('results-best').textContent = `Best: ${bestScore(kind)}`;
  $('results').hidden = false;
  // The stars count up from nothing.
  clearInterval(counting);
  let shown = 0;
  $('results-score').textContent = 0;
  counting = setInterval(() => {
    shown = Math.min(score, shown + Math.max(1, Math.ceil(score / 12)));
    $('results-score').textContent = shown;
    if (shown >= score) clearInterval(counting);
  }, 60);
  if (record) {
    buzz([25, 60, 25, 60, 60]);
    burst('stars');
    lookAt(0, 0.4); // gaze up at the confetti
  } else if (score > 0) buzz([15, 40, 25]);
  if (score > 0) throwConfetti(record ? 64 : 40);
}

function hideResults() {
  clearInterval(counting);
  $('results').hidden = true;
  $('results').classList.remove('record', 'scored');
}

$('results-again').addEventListener('click', () => {
  buzz(10);
  hideResults();
  clearConfetti();
  if (resultsFor) dispatch('play', resultsFor);
});
$('results-done').addEventListener('click', () => {
  buzz(8);
  hideResults();
  clearConfetti();
  scheduleIdle();
});

const CONFETTI_COLORS = ['#ff5d5d', '#ffd93d', '#6bcb77', '#4d96ff', '#9b72f2', '#ff7ac3'];

function clearConfetti() {
  clearTimeout(confettiTimer);
  $('confetti').innerHTML = '';
}

function throwConfetti(count = 40) {
  if (reducedMotion()) return; // celebration without the rain, if asked
  const box = $('confetti');
  box.innerHTML = Array.from({ length: Math.min(70, Math.max(0, count)) }, (_, i) => {
    const style = [
      `--x:${Math.random() * 100}%`,
      `--color:${CONFETTI_COLORS[i % CONFETTI_COLORS.length]}`,
      `--time:${1.6 + Math.random() * 1.4}s`,
      `--wait:${Math.random() * 0.5}s`,
      `--drift:${Math.random() * 120 - 60}px`,
      `--spin:${Math.random() * 1440 - 720}deg`,
    ].join(';');
    return `<i style="${style}"></i>`;
  }).join('');
  clearTimeout(confettiTimer);
  confettiTimer = setTimeout(() => (box.innerHTML = ''), 3800);
}

$('hud-quit').addEventListener('click', () => {
  buzz(8);
  dispatch('quit');
});

// ----- Memory match: the cards -----

const board = $('board');
let boardShown = '';

// Redraw the cards, but only when something about them has changed.
function renderBoard() {
  const { cards } = game.state;
  const now = cards.map((card) => (card.matched ? 'm' : card.up ? 'u' : 'd') + card.face).join('');
  if (now === boardShown) return;
  boardShown = now;
  board.style.setProperty('--columns', cards.length <= 6 ? 3 : cards.length === 10 ? 5 : 4);
  board.innerHTML = cards.map((card, i) => {
    const state = card.matched ? 'matched' : card.up ? 'up' : 'down';
    return `<button type="button" class="card ${state}" data-card="${i}" aria-label="Card ${i + 1}">${card.up || card.matched ? card.face : '🐾'}</button>`;
  }).join('');
}

board.addEventListener('pointerdown', (e) => {
  const card = e.target.closest('[data-card]');
  if (!card || game?.state.kind !== 'match' || countdown > 0) return;
  const result = game.flip(Number(card.dataset.card));
  if (!result) return;
  if (result === 'flip') {
    sounds?.blip();
    buzz(6);
  } else if (result === 'miss') {
    sounds?.miss();
    buzz(18);
    fx = { kind: 'miss', t: 0 };
  } else {
    sounds?.ding();
    buzz([12, 30, 20]);
    throwConfetti(12);
    burst('hearts');
    fx = { kind: 'match', t: 0 };
    sayFresh(GAME_LINES.match);
  }
  renderBoard();
  renderHud();
});

// ----- Dressing up: the wardrobe -----

const wardrobe = $('wardrobe');

function renderWardrobe() {
  const { slot, outfit: worn } = game.state;
  const tabs = SLOTS.map(([id, icon]) => `<button type="button" class="tab${id === slot ? ' on' : ''}" data-slot="${id}" aria-label="${id}">${icon}</button>`).join('');
  const items = WARDROBE[slot].map((item) => `<button type="button" class="item${worn[slot] === item.id ? ' on' : ''}" data-item="${item.id}" aria-label="${item.id}">${item.icon}</button>`).join('');
  wardrobe.innerHTML = `<div class="tabs">${tabs}</div><div class="items">${items}</div>`;
}

wardrobe.addEventListener('click', (e) => {
  if (game?.state.kind !== 'dress' || countdown > 0) return;
  const tab = e.target.closest('[data-slot]');
  const item = e.target.closest('[data-item]');
  if (tab) {
    game.choose(tab.dataset.slot);
    sounds?.blip();
    buzz(6);
  } else if (item) {
    const result = game.wear(item.dataset.item);
    if (!result) return;
    outfit = { ...game.state.outfit };
    attempt(() => view.setOutfit(outfit));
    saveOutfit();
    sounds?.pop();
    buzz(10);
    if (result === 'on') {
      fx = { kind: 'wear', t: 0 };
      if (game.state.changes % 3 === 1) sayFresh(GAME_LINES.dressed);
    }
  } else return;
  renderWardrobe();
});

// Each pet's outfit is kept on this device.
const outfitKey = (id) => `talking-pets:outfit:${id}`;

function savedOutfit(id) {
  const raw = safeGet(outfitKey(id));
  if (raw === null) return cleanOutfit();
  try {
    return cleanOutfit(JSON.parse(raw));
  } catch {
    safeRemove(outfitKey(id)); // corrupt save: heal it, start undressed
    return cleanOutfit();
  }
}

function saveOutfit() {
  safeSet(outfitKey(pet.id), JSON.stringify(outfit));
}

// ----- Bath time: the soap, shower and towel -----

const tools = $('tools');

function showTool() {
  for (const button of tools.children) button.classList.toggle('on', button.dataset.tool === game?.state.tool);
}

tools.addEventListener('click', (e) => {
  const button = e.target.closest('[data-tool]');
  if (!button || game?.state.kind !== 'bath' || countdown > 0) return;
  game.choose(button.dataset.tool);
  sounds?.blip();
  buzz(8);
  showTool();
});

// ----- Painting: the colours -----

const palette = $('palette');
palette.innerHTML =
  PALETTE.map((color) => `<button type="button" class="swatch" data-color="${color}" style="--color:${color}" aria-label="Colour"></button>`).join('') +
  '<button type="button" class="swatch wash" id="wash" aria-label="Wash the paint off">🧽</button>';

function showColor() {
  for (const swatch of palette.querySelectorAll('[data-color]')) swatch.classList.toggle('on', swatch.dataset.color === game?.state.color);
}

palette.addEventListener('click', (e) => {
  const swatch = e.target.closest('.swatch');
  if (!swatch || game?.state.kind !== 'paint' || countdown > 0) return;
  if (swatch.id === 'wash') {
    attempt(() => view.clearPaint());
    savePaint();
    sounds?.whoosh();
    buzz(10);
  } else {
    game.choose(swatch.dataset.color);
    sounds?.blip();
    buzz(6);
    showColor();
  }
});

// Each pet's paint is kept on this device, so it stays painted next time.
const paintKey = (id) => `talking-pets:paint:${id}`;

function savedPaint(id) {
  const raw = safeGet(paintKey(id));
  if (raw === null) return {};
  const paint = parseSavedPaint(raw);
  if (paint === null) { safeRemove(paintKey(id)); return {}; } // corrupt save: heal it
  return paint;
}

function savePaint() {
  const paint = attempt(() => view.getPaint());
  if (paint) safeSet(paintKey(pet.id), JSON.stringify(paint));
}

pianoKeys.forEach((key, i) => {
  key.addEventListener('pointerdown', () => {
    if (game?.state.kind !== 'piano' || countdown > 0) return;
    const result = game.press(i);
    if (!result) return;
    sounds?.note(SCALE[i], pet);
    buzz(result === 'free' ? 5 : 10);
    if (result === 'tune') {
      sounds?.flourish();
      buzz([15, 40, 15, 40, 35]);
      throwConfetti(24);
      burst('stars');
    }
    fx = { kind: 'note', key: i, right: result !== 'free', t: 0 };
    renderHud();
  });
});

// ---------- Taps and buttons ----------

holder.classList.add('no-touch-scroll'); // scrubbing/steering never scrolls the page

holder.addEventListener('pointerdown', (e) => {
  // One finger at a time: a second palm or sibling finger must not yank the
  // pet, the bath sponge or the catching game across the screen.
  if (activePointer !== null && e.pointerId !== activePointer) return;
  activePointer = e.pointerId;
  noteActivity();
  const rect0 = holder.getBoundingClientRect();
  if (rect0.width && rect0.height) {
    lookAt(((e.clientX - rect0.left) / rect0.width) * 2 - 1, -(((e.clientY - rect0.top) / rect0.height) * 2 - 1));
  }
  let zone = attempt(() => view.pick(e.clientX, e.clientY));
  if (state === 'playing') {
    attempt(() => gameTap(zone, e.clientX, e.clientY));
    return;
  }
  // Fingers are still flying when a game ends: stray taps on the pet don't
  // sweep the results away. Its own buttons, or any other button, close it.
  if (!$('results').hidden) return;
  if (!zone) return;
  if (state === 'reacting' && detail === 'dizzy') return; // too dizzy to notice
  if (state === 'sleeping') {
    buzz(8);
    dispatch('tap', zone); // a gentle wake-up
    return;
  }
  if (zone === 'head') {
    ({ taps: headTaps, zone } = headPoke(headTaps, performance.now()));
  }
  // Combo pokes: same place, quickly, again and again gets sillier lines,
  // a firmer buzz and (for the head) the dizzy spin.
  const now = performance.now();
  pokeCombo =
    pokeCombo.zone === zone && now - pokeCombo.at < 3500
      ? { zone, count: pokeCombo.count + 1, at: now }
      : { zone, count: 1, at: now };
  clearTimeout(comboTimer);
  comboTimer = setTimeout(resetCombo, 3600);
  stage.classList.toggle('combo', pokeCombo.count >= 3);
  if (pokeCombo.count >= 3) stage.dataset.combo = String(pokeCombo.count);
  else delete stage.dataset.combo;
  if (zone === 'dizzy') {
    buzz([20, 50, 20, 50, 40]);
    throwConfetti(16);
    burst('stars');
    resetCombo();
  } else if (pokeCombo.count === 5 || pokeCombo.count === 8) {
    buzz([12, 30, 12, 30, 20]);
    burst(zone === 'belly' ? 'hearts' : 'stars');
  } else if (pokeCombo.count >= 5) buzz([12, 30, 12, 30, 20]);
  else if (pokeCombo.count >= 3) buzz([12, 30, 16]);
  else buzz(10);
  dispatch('tap', zone, comboLine(zone, pokeCombo.count) ?? undefined);
});

// The pet watches your finger or mouse, and in the catching game runs after it.
holder.addEventListener('pointermove', (e) => {
  if (activePointer !== null && e.pointerId !== activePointer) return;
  if (game?.state.kind === 'catch' && countdown === 0) {
    const x = attempt(() => view.worldX(e.clientX));
    if (Number.isFinite(x)) game.steer(x);
  }
  if (bathTouch) bathTouch = { x: e.clientX, y: e.clientY };
  const rect = holder.getBoundingClientRect();
  if (!rect.width || !rect.height) return;
  lookAt(((e.clientX - rect.left) / rect.width) * 2 - 1, -(((e.clientY - rect.top) / rect.height) * 2 - 1));
});
holder.addEventListener('pointerleave', () => lookAt(0, 0, 0));
for (const lifted of ['pointerup', 'pointercancel', 'pointerleave']) {
  holder.addEventListener(lifted, (e) => {
    if (activePointer === null || e.pointerId === activePointer) activePointer = null;
    bathTouch = null;
  });
}
// A drag on the pet is play, not a scroll or a pull-to-refresh.
holder.addEventListener('touchmove', (e) => e.preventDefault(), { passive: false });

for (const button of actionButtons) {
  button.addEventListener('click', () => {
    // Swallow an accidental double-tap of the very same button; tapping a
    // different one, or the same one a beat later, still works at once.
    const key = button.id || button.dataset.game || button.dataset.action;
    const now = performance.now();
    if (key === lastButton.key && now - lastButton.at < 300) return;
    lastButton = { key, at: now };
    noteActivity();
    buzz(8);
    if (button.id === 'sleep') dispatch('sleep');
    else if (button.dataset.game) dispatch('play', button.dataset.game);
    else dispatch('act', button.dataset.action);
  });
}

// Any touch anywhere counts as company for the idle clock.
document.addEventListener('pointerdown', () => {
  if (!stage.hidden) noteActivity();
}, { passive: true });

// Stop listening and go quiet while the app is in the background; pick the
// thread back up cleanly when it returns. Games do not run (or drain their
// clock) while nobody is looking: leaving mid-game ends it, as before.
document.addEventListener('visibilitychange', () => {
  if (document.hidden) {
    stopBuzz();
    stopMouth();
    clearTimeout(idleTimer);
    clearTimeout(attentionTimer);
    stage.classList.remove('attention', 'bored');
    activePointer = null;
    bathTouch = null;
    if (!stage.hidden) {
      if (state !== 'sleeping') enter('idle');
      else quiet();
    }
    clearInterval(micTimer);
    featuresBusy = false; attempt(() => features?.stopAll()); attempt(() => features?.clearLastPhrase());
    attempt(() => voice?.setEnabled(false));
    attempt(() => ctx?.suspend());
  } else if (!stage.hidden) {
    attempt(() => ctx?.resume());
    noteActivity(); // no boredom quip the instant you come back
    openMic();
    if (state === 'sleeping') attempt(() => sounds?.startSnoring());
    else scheduleIdle();
  }
});

window.addEventListener('pagehide', () => {
  stopBuzz();
  clearTimeout(idleTimer);
  clearInterval(micTimer);
  attempt(() => voice?.setEnabled(false));
  attempt(() => hush());
});

// Escape always gets you out: a sheet, the results, or a game.
document.addEventListener('keydown', (e) => {
  if (e.key !== 'Escape') return;
  if (!$('gate').hidden || !$('parents').hidden) closeOverlays();
  else if (!$('results').hidden) {
    hideResults();
    clearConfetti();
  } else if (state === 'playing') dispatch('quit');
});

// iPhones ignore the "no zoom" page setting, so block pinch and double-tap
// zoom here, and stop a long press raising a callout over the pet.
for (const type of ['gesturestart', 'gesturechange', 'dblclick']) {
  document.addEventListener(type, (e) => e.preventDefault(), { passive: false });
}
for (const screen of [picker, stage]) {
  screen.addEventListener('contextmenu', (e) => e.preventDefault());
}

// ---------- Error boundary ----------
// Last resort: if something unexpected throws, put the pet back to a calm
// idle with no overlays stuck, rather than leaving a frozen screen. Rate
// limited so a repeating fault cannot spin in a recovery loop.
function recoverFromError() {
  const now = Date.now();
  recoveries = recoveries.filter((at) => now - at < 10000);
  if (recoveries.length >= 3) return;
  recoveries.push(now);
  stopBuzz();
  attempt(() => closeOverlays());
  clearConfetti();
  if (!pet || !view || stage.hidden) return;
  attempt(() => quiet());
  state = 'idle';
  detail = null;
  stage.classList.add('recovered');
  setTimeout(() => stage.classList.remove('recovered'), 1200);
  attempt(() => view.setMouth(0));
  attempt(() => view.setState('idle', null));
  attempt(() => render());
  attempt(() => openMic());
  scheduleIdle();
}
window.addEventListener('error', () => recoverFromError());
window.addEventListener('unhandledrejection', () => recoverFromError());

// ---------- Grown-ups: a question to get in, then the settings ----------

const gate = $('gate');
const parents = $('parents');
let question = null;
let typed = '';

function openGate() {
  gateToken += 1;
  parents.hidden = true; // one sheet at a time
  question = gateQuestion();
  typed = '';
  $('gate-question').textContent = question.text;
  $('gate-typed').textContent = '';
  gate.classList.remove('shake');
  gate.hidden = false;
}

$('grown-ups').addEventListener('click', openGate);
$('gate-close').addEventListener('click', () => {
  gateToken += 1; // a pending "new question" must not reopen a closed gate
  gate.hidden = true;
  gate.classList.remove('shake');
});

$('gate-keys').addEventListener('click', (e) => {
  const key = e.target.closest('[data-key]')?.dataset.key;
  if (!key) return;
  typed = key === 'back' ? typed.slice(0, -1) : (typed + key).slice(0, 2);
  $('gate-typed').textContent = typed;
  if (typed.length < question.answer.length) return;
  if (typed === question.answer) {
    gateToken += 1;
    gate.hidden = true;
    openParents();
  } else {
    // Wrong: a new question, so the answer can't be found by trying them all.
    buzz(20);
    gate.classList.remove('shake');
    void gate.offsetWidth;
    gate.classList.add('shake');
    const token = gateToken;
    setTimeout(() => {
      if (token === gateToken && !gate.hidden) openGate();
    }, 400);
  }
});

function openParents() {
  gate.hidden = true;
  $('set-mic').checked = settings.mic;
  $('set-speech').checked = settings.speech;
  $('set-volume').value = Math.round(settings.volume * 100);
  $('privacy').hidden = true;
  parents.hidden = false;
}

function applySettings() {
  writeSettings(storage, settings);
  attempt(() => setSpeech({ enabled: settings.speech, volume: settings.volume }));
  if (output) output.gain.value = settings.volume;
  if (!settings.mic) attempt(() => features?.clearLastPhrase());
  if (!settings.mic && voice) {
    attempt(() => voice.stop());
    voice = null;
  }
  if (!settings.mic) micNotice.hidden = true;
  if (settings.mic && !voice && ctx) {
    // A grown-up flipping this switch is the informed tap: no primer needed.
    writeFlag('talking-pets:mic-primed');
    micPrimerSkipped = false;
    connectMic();
  }
  render();
}

$('set-mic').addEventListener('change', (e) => {
  settings = { ...settings, mic: e.target.checked };
  applySettings();
});
$('set-speech').addEventListener('change', (e) => {
  settings = { ...settings, speech: e.target.checked };
  applySettings();
});
$('set-volume').addEventListener('input', (e) => {
  settings = { ...settings, volume: Number(e.target.value) / 100 };
  applySettings();
});
$('show-privacy').addEventListener('click', () => {
  const frame = $('privacy');
  if (!frame.src) frame.src = 'privacy.html';
  frame.hidden = !frame.hidden;
});
$('parents-close').addEventListener('click', () => {
  parents.hidden = true;
  scheduleIdle();
});

// Everything is in place: lift the loading screen.
document.body.classList.add('ready');

// In the Android app the files are already on the phone, so no offline copy is needed.
if ('serviceWorker' in navigator && !window.Capacitor) {
  navigator.serviceWorker.register('sw.js').catch(() => {});
}
