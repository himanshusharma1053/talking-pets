import { PETS, findPet } from './pets.js';
import { nextState, micOpen } from './state.js';
import {
  ACTIONS, REACTIONS, GAMES, GAME_LINES, GREETINGS, CUES, SCENES, FREE_PLAY,
  headPoke, pickLine, scoreLine, ribbonText,
} from './actions.js';
import {
  POP, PENALTY, SCALE, PALETTE, WARDROBE, SLOTS, createBoxing, createSwing, createCatch, createPop, createPenalty,
  createPiano, createHide, createCopyMe, createMatch, createPaint, createDress, createBath, cleanOutfit, newRecord,
} from './games.js';
import { createSounds } from './sounds.js';
import { createVoice, playSamples, clearLastPhrase as clearVoiceLastPhrase } from './voice.js';
// pet3d.js (and the 2.1MB of three.js behind it) is deliberately NOT a
// static import: the picker paints first with neutral placeholders and
// it loads on demand (picker thumbnails in idle time, or when a pet is
// picked — see loadPet3d below), and js/sculpt.js likewise only for a
// sculpt pet (see SCULPT_PETS). No pre-rendered pet artwork ships: the
// Muse-generated pictures/thumbnails are disconnected (rights
// gate, ASSETS.md) and every pet is its sculpt or plain 3D model.
import { createFeaturesUI, resolveSnapshot } from './features-ui.js';
import { mount as mountRoutineUI } from './routine-ui.js';
import { mount as mountBoardUI } from './board-ui.js';
import { mount as mountPlaytimeUI } from './playtime-ui.js';
import { canSpeak, sayWithDucking, hush, isSpeaking, setSpeech } from './speech.js';
import { readSettings, writeSettings, gateQuestion, parseSavedPaint, createSafeStorage } from './settings.js';
import { A11Y_STORAGE_KEY, parseA11y, serializeA11y, applyAgeMode, a11yClasses } from './studio.js';

const MIC_REOPEN_MS = 350; // keep the mic shut briefly after the pet makes a sound

// ---------- Small safety nets ----------
// One broken feature (a sound, a save, a 3D hiccup) should never take the
// whole pet down with it, and a corrupt save should heal itself quietly.

// Storage that cannot throw (see createSafeStorage in settings.js, where
// the throwing-storage fallback is unit-tested): private browsing, a full
// disk or a blocked origin falls back to memory for the visit.
const storage = createSafeStorage(() => window.localStorage);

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
// the rest of the moment still happens. Failures are reported, not masked
// (review rule: no silent catch) — but only once per distinct failure, so a
// flourish that runs every frame cannot flood the console.
const attemptFailures = new Set();
function reportAttemptFailure(error) {
  const signature = `${error?.name ?? 'Error'}: ${error?.message ?? error}`;
  if (attemptFailures.has(signature)) return;
  if (attemptFailures.size >= 50) attemptFailures.clear();
  attemptFailures.add(signature);
  console.warn('Talking Pets: a flourish failed and was skipped.', error);
}
// Report a recoverable failure once per distinct key: warm-up and
// fallback paths can fire on every tap, and a broken feature must be
// visible in the console without flooding it (no silent catches).
const warnedOnce = new Set();
function warnOnce(key, message, error) {
  if (warnedOnce.has(key)) return;
  if (warnedOnce.size >= 50) warnedOnce.clear();
  warnedOnce.add(key);
  console.warn(message, error);
}
function attempt(fn) {
  try {
    const result = fn();
    // Async flourishes too: a rejected resume/connect must not surface as
    // an unhandled rejection and trip the error boundary.
    if (result && typeof result.catch === 'function') result.catch(reportAttemptFailure);
    return result;
  } catch (error) {
    reportAttemptFailure(error);
    return undefined;
  }
}

// Forget the retained phrase everywhere it is held: features-ui's copy
// (for the replay button) and voice.js's copy (playSamples remember).
// Both are the same heard phrase; clearing only one would keep it alive
// past the privacy promise. features.clearLastPhrase already drops
// both; the explicit voice clear covers "features not created yet".
function forgetPhrase() {
  attempt(() => features?.clearLastPhrase());
  attempt(() => clearVoiceLastPhrase());
}

// A gentle buzz on phones that support it; silently nothing elsewhere.
// Short and rare on purpose: a poke, a goal, a new record — never a rattle.
function buzz(pattern = 10) {
  if (document.hidden) return;
  attempt(() => navigator.vibrate?.(pattern));
}
const stopBuzz = () => attempt(() => navigator.vibrate?.(0));

const reducedMotion = () => document.body.classList.contains('a11y-reduced-motion')
  || (attempt(() => matchMedia('(prefers-reduced-motion: reduce)').matches) ?? false);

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
  attempt(() => features?.showCaption(text)); // captions mode: words on screen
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
  penalty: createPenalty, piano: createPiano, hide: createHide, 'copy-me': createCopyMe,
  match: createMatch, paint: createPaint, bath: createBath,
  dress: () => createDress(outfit),
};
// In Copy me: the part of the pet you tap, the move it stands for, and its note.
const COPY_ME_MOVE = { head: 'head', belly: 'tummy', feet: 'feet' };
const COPY_ME_NOTE = { head: SCALE[7], tummy: SCALE[4], feet: SCALE[0] };
const pianoKeys = [...document.querySelectorAll('.piano button')];

let pet = null;
let view = null;
let viewToken = 0; // invalidates a late 3D/sculpt load after changing pet
let currentLook = { x: 0, y: 0 }; // last look-at target, handed over on a view swap
let stateStartedAt = 0; // when the current pose began, for mid-beat swaps
let state = 'idle';
let detail = null; // the part poked or the button pressed
let headTaps = [];
let outfit = cleanOutfit(); // what the pet is wearing
let bathTouch = null; // where a finger is scrubbing, during bath time
let scrubbed = 0; // seconds of scrubbing since the last scrubbing sound
let settings = readSettings(storage);
let a11y = parseA11y(safeGet(A11Y_STORAGE_KEY));
let pendingShare = null; // card blob waiting behind the parental gate
function applyA11y() {
  // Toddler/Calm promise words on screen: captions cannot be toggled
  // away inside those modes (a saved profile could lose them).
  if (a11y.ageMode === 'toddler' || a11y.ageMode === 'calm') a11y = { ...a11y, captions: true };
  document.body.classList.remove('a11y-big-buttons', 'a11y-high-contrast', 'a11y-reduced-motion', 'a11y-captions');
  document.body.classList.add(...a11yClasses(a11y));
  attempt(() => view?.setReducedMotion(a11y.reducedMotion ? true : null));
  attempt(() => features?.setAccessibility(a11y));
}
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
let featuresBusy = false; // song/replay playing: mic stays shut
let panelOpen = null; // 'routine' | 'board' | 'playtime': mic stays shut while open
let routineUI = null;
let boardUI = null;
let playtimeUI = null;
let routineGreeted = false;
let panelAnimTimer = null;

const COUNT_STEP = 0.45; // seconds each of 3, 2, 1, Go! is on screen
const COUNT_WORDS = ['Go!', '1', '2', '3'];

// ---------- Pet picker ----------

const CARD_COLORS = {
  cat: '#ffe3bd',
  dog: '#f6dcc4',
  bunny: '#ffdfe6',
  panda: '#dff0e4',
  fox: '#ffd9c2',
  tangelo: '#ffe0b8',
  monkey: '#f3e3cf',
  penguin: '#d9e8fb',
  unicorn: '#eedcff',
};

// ----- Which view each pet gets -----
// SCULPT_PETS: pets that have a real 3D sculpt in js/sculpt.js
// (loadSculpts() + the pet3d joints interface) and open in the sculpt
// view. Six are sculpted: Biscuit (dog), Miso (cat), Clover (bunny),
// Dumpling (panda), Rusty (fox) and Tangelo (tangelo); Coco, Pebble
// and Sparkle open as their plain code-built 3D models.
// Adding an id here alone is NOT sufficient for a future pet: it first
// needs a prim spec in
// js/sculpt.js PRIM_SPECS (its design spec in js/sculpt-specs.js
// SCULPT_SPECS is not buildable on its own), and only then its id
// here — nothing else in routing needs to change. A pet whose sculpt
// or WebGL fails keeps the neutral placeholder, never a dead stage
// and never a pre-rendered picture.
const SCULPT_PETS = new Set(['dog', 'cat', 'bunny', 'panda', 'fox', 'tangelo']);
const isSculptPet = (petToCheck) => Boolean(petToCheck && SCULPT_PETS.has(petToCheck.id));
const petViewKind = (petToCheck) => (isSculptPet(petToCheck) ? 'sculpt-3d' : '3d');

// Picker cards paint straight away with an emoji-free neutral
// silhouette in the pet's own fur colour — no WebGL, no three.js and
// no shipped artwork before first paint, so the picker works even on
// a device with no GPU. In idle time each placeholder is replaced by
// a thumbnail rendered from that pet's own sculpt/3D canvas
// (generatePickerThumbs below); if that never runs or fails, the
// neutral silhouette simply stays. data-view names the view a tap
// will open, for QA and for anyone reading the DOM.
$('pet-grid').innerHTML = PETS.map((p) => `
  <button class="pet-card" type="button" data-pet="${p.id}" data-view="${petViewKind(p)}" style="--card:${CARD_COLORS[p.id]};--fur:${p.colors.fur};--fur-dark:${p.colors.dark}">
    <span class="pet-thumb pet-thumb-placeholder" aria-hidden="true"><span class="pet-silhouette"></span></span>
    <strong>${p.name}</strong>
  </button>`).join('');
// Rendered picker thumbnails, in memory only for this visit (also the
// photo-booth snapshot while a pet is still on its placeholder).
const pickerThumbs = new Map();

// Warm exactly what the tapped pet needs, on touch-down (before the
// bounce-and-choose beat): the 3D module, or — for a sculpt pet —
// three.js and the sculpt module too. Nothing is fetched for pets
// nobody approached (picker thumbnails aside, which warm the same
// modules in idle time).
let pet3dModule = null;
let sculptModule = null;
function loadPet3d() {
  pet3dModule ??= import('./pet3d.js');
  return pet3dModule;
}
function loadSculptModule() {
  sculptModule ??= import('./sculpt.js');
  return sculptModule;
}
// One pet's sculpt, defensively: sculpt.js may be absent, still landing,
// or shaped differently than promised, and every one of those must end
// on the neutral placeholder (upgradeTo3d reports it), never a broken
// stage.
// Interface (js/sculpt.js): loadSculpts([id]) pre-generates the sculpt,
// applySculpt(pet, model) dresses the pet3d model in it. A module that
// instead resolves loadSculpts() to a { petId: sculpt } map, or exports
// SCULPTS/getSculpt/buildSculpt, is accepted too via pet3d's
// resolveSculpt (the one extraction implementation, unit-tested).
async function loadSculptFor(petToLoad, pet3d) {
  const mod = await loadSculptModule();
  let loaded = null;
  if (typeof mod.loadSculpts === 'function') loaded = await mod.loadSculpts([petToLoad.id]);
  if (typeof mod.applySculpt === 'function') {
    if (typeof mod.hasSculpt === 'function' && !mod.hasSculpt(petToLoad.id)) {
      throw new Error(`no sculpt available for ${petToLoad.id} (${petToLoad.name})`);
    }
    return mod;
  }
  for (const candidate of [loaded, mod.SCULPTS, mod.sculpts, mod.default, mod]) {
    const sculpt = pet3d.resolveSculpt?.(candidate, petToLoad.id);
    if (sculpt) return sculpt;
  }
  throw new Error(`no sculpt available for ${petToLoad.id} (${petToLoad.name})`);
}
// Let the placeholder actually paint (and bounce) between the heavy
// synchronous blocks of a pet load — parsing three.js, polygonising a
// sculpt, compiling WebGL shaders. Those blocks cannot be chunked from
// here (they live in pet3d.js/sculpt.js), but yielding to paint around
// each one stops them stacking into one long freeze, and the neutral
// placeholder stays alive until the living-room swap. The timeout arm
// keeps a hidden/backgrounded tab (where rAF never fires) from hanging
// the load forever.
const yieldToPaint = () => new Promise((resolve) => {
  let done = false;
  const finish = () => { if (!done) { done = true; resolve(); } };
  requestAnimationFrame(() => requestAnimationFrame(finish));
  setTimeout(finish, 120);
});

// Picker thumbnails from the pets' own sculpt/3D canvas: one pet per
// idle slice, so polygonising a sculpt never stacks onto first paint
// or the bounce-and-choose beat, and paused while the stage is open
// (the picked pet's load owns the main thread then). Generating a
// sculpt here also warms its geometry cache for the pick. Any failure
// (no WebGL, module fetch) is reported once and the neutral
// placeholders stay — the picker never depends on this succeeding.
let pickerThumbsStarted = false;
function generatePickerThumbs() {
  if (pickerThumbsStarted) return;
  pickerThumbsStarted = true;
  const idle = (fn) => {
    if (window.requestIdleCallback) requestIdleCallback(fn, { timeout: 2500 });
    else setTimeout(fn, 350);
  };
  idle(async () => {
    try {
      const [pet3d, sculptMod] = await Promise.all([loadPet3d(), loadSculptModule()]);
      for (const p of PETS) {
        if (pickerThumbs.has(p.id)) continue;
        // Wait for the picker to be the screen again; checking once a
        // second is free and a stage visit must not fight thumbnails.
        while (picker.hidden) await new Promise((r) => setTimeout(r, 1000));
        if (isSculptPet(p)) await sculptMod.loadSculpts?.([p.id]);
        const images = pet3d.renderThumbnails([p], 240, 300, { sculpt: sculptMod });
        const src = images?.[p.id];
        if (!src) throw new Error(`no thumbnail rendered for ${p.id}`);
        pickerThumbs.set(p.id, src);
        const placeholder = $('pet-grid')
          .querySelector(`[data-pet="${p.id}"] .pet-thumb-placeholder`);
        if (placeholder) {
          const img = document.createElement('img');
          img.className = 'pet-thumb';
          img.src = src;
          img.alt = p.kind;
          img.width = 240;
          img.height = 300;
          img.decoding = 'async';
          placeholder.replaceWith(img);
        }
        await new Promise((r) => idle(r));
      }
    } catch (error) {
      pet3dModule = null; // a pick may retry the download
      sculptModule = null;
      warnOnce(`picker-thumbs:${error?.message ?? error}`,
        'Talking Pets: picker thumbnails could not be rendered; keeping the neutral placeholders.',
        error);
    }
  });
}
generatePickerThumbs();

// Warming is triggered by several intent signals (hover, focus,
// touch-down); do the work once per pet. A failed warm clears the mark
// so the next signal — or the pick itself — retries.
const warmedPets = new Set();
const sculptWarmedPets = new Set();
function warmPet(id, { generate = false } = {}) {
  const alreadyWarmed = warmedPets.has(id);
  if (alreadyWarmed && (!generate || sculptWarmedPets.has(id))) return;
  warmedPets.add(id);
  if (generate) sculptWarmedPets.add(id);
  const p = findPet(id);
  const warmFailed = (what) => (error) => {
    warmedPets.delete(id);
    sculptWarmedPets.delete(id);
    warnOnce(
      `warm:${what}:${error?.message ?? error}`,
      `Talking Pets: warming ${what} failed; it will retry when the pet is chosen.`,
      error,
    );
  };
  if (isSculptPet(p)) {
    loadPet3d().catch((error) => { pet3dModule = null; warmFailed('the 3D module')(error); });
    // Fetch the sculpt module on touch-down, but defer generation to
    // idle time: polygonising is one synchronous ~250-500ms block and
    // must not jank the bounce-and-choose beat. If the child picks the
    // pet before idle fires, upgradeTo3d generates then, behind the
    // neutral placeholder; the geometry cache makes the second call free.
    // Hover/focus only fetch modules: sweeping a mouse across the
    // grid must not polygonise all six sculpts. Generation is
    // touch-down only (generate), still deferred to idle time.
    if (generate) loadSculptModule()
      .then((mod) => {
        const generateSculpt = () => {
          Promise.resolve(mod.loadSculpts?.([p.id])).catch(warmFailed('the sculpt'));
        };
        if (window.requestIdleCallback) requestIdleCallback(generateSculpt, { timeout: 1500 });
        else setTimeout(generateSculpt, 300);
      })
      .catch((error) => { sculptModule = null; warmFailed('the sculpt module')(error); });
  } else {
    loadPet3d().catch((error) => { pet3dModule = null; warmFailed('the 3D module')(error); });
  }
}
// Intent signals, earliest first: hover/focus give desktop and keyboard
// users a head start of seconds; touch-down is the last chance before
// the bounce-and-choose beat. warmPet dedupes, so firing all three for
// one card costs nothing. Nothing warms for a card nobody approached.
for (const intent of ['pointerover', 'focusin']) {
  $('pet-grid').addEventListener(intent, (e) => {
    const card = e.target.closest('[data-pet]');
    if (card) warmPet(card.dataset.pet);
  });
}
$('pet-grid').addEventListener('pointerdown', (e) => {
  const card = e.target.closest('[data-pet]');
  if (card) warmPet(card.dataset.pet, { generate: true });
});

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
  attempt(() => features?.closeBedtime('pet-change'));
  attempt(() => features?.closePanels());
  routineGreeted = false;
  featuresBusy = false; attempt(() => features?.stopAll()); forgetPhrase();
  viewToken++; // a 3D/sculpt load still in flight must not resurrect this pet
  attempt(() => view?.dispose());
  view = null;
  currentLook = { x: 0, y: 0 };
  delete stage.dataset.view;
  choosing = false;
  picker.classList.remove('choosing');
  for (const card of $('pet-grid').querySelectorAll('.picked')) card.classList.remove('picked');
  stage.hidden = true;
  picker.hidden = false;
  // stopAll/close events above may have reopened the mic while the
  // stage was still visible; the picker must not listen.
  attempt(() => voice?.setEnabled(false));
});

// The neutral placeholder: an emoji-free silhouette in the pet's own
// fur colour. It is what a pet starts on while its sculpt/3D view
// loads and what it keeps if that load fails (no WebGL, sculpt
// missing) — taps and games still run on its ticker, and its photo
// snapshot is the sculpt-canvas picker thumbnail when one rendered.
function placeholderView(petToShow) {
  holder.innerHTML = `<div class="pet-placeholder" aria-hidden="true"
    style="--fur:${petToShow.colors.fur};--fur-dark:${petToShow.colors.dark}">
    <span class="pet-silhouette"></span></div>`;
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
    snapshot: () => pickerThumbs.get(petToShow.id) ?? null,
    pick: () => 'belly',
  };
}



// The view a pet starts on while its 3D/sculpt view loads, and the
// one it keeps if that load fails: the neutral placeholder above.
function showPlaceholder(petToShow) {
  view = placeholderView(petToShow);
  stage.dataset.view = 'placeholder';
  return view;
}

// Re-apply the moment to a freshly swapped-in view: bedtime and songs
// own the pose over the app state, and an action already in progress
// (dance, feed, a poke) resumes mid-beat instead of restarting, so the
// placeholder->3D swap never breaks the fun it interrupts.
function restorePose(targetView) {
  const featureState = attempt(() => features?.getState());
  if (featureState?.bedtime) attempt(() => targetView.setState('sleeping', null));
  else if (featureState?.singing) attempt(() => targetView.setState('acting', 'dance'));
  else {
    const elapsed = Math.max(0, (performance.now() - stateStartedAt) / 1000);
    attempt(() => targetView.setState(state, detail, { t: elapsed }));
  }
}

// Load three.js (and, for a sculpt pet, its sculpt) and swap the
// placeholder for the real 3D view. Every failure — no WebGL, sculpt
// module missing/still landing, sculpt joints incomplete — keeps or
// restores the neutral placeholder and reports once. The child always
// has a working pet; a later pick may retry the download.
async function upgradeTo3d(token, petAtPick) {
  try {
    // Fetch/parse in the background while the neutral placeholder paints
    // and the arrival bounce plays; only the unavoidable synchronous
    // blocks (module evaluation, sculpt polygonising, WebGL setup) run
    // on the main thread, each separated by a yield to paint so the
    // placeholder never freezes for their sum. Marks feed the real-phone
    // check in docs/PERFORMANCE.md (performance.getEntriesByType).
    attempt(() => performance.mark(`tp-placeholder-${token}`));
    const pet3dPromise = loadPet3d();
    const sculptModulePromise = isSculptPet(petAtPick) ? loadSculptModule() : null;
    // A failed sculpt fetch is reported by loadSculptFor below, which
    // awaits the same cached promise; this arm only stops an unhandled
    // rejection while the placeholder is still painting.
    sculptModulePromise?.catch(() => null);
    await yieldToPaint();
    const pet3d = await pet3dPromise;
    if (token !== viewToken) return; // changed pet while loading
    await yieldToPaint(); // placeholder animates before polygonising
    const sculpt = isSculptPet(petAtPick) ? await loadSculptFor(petAtPick, pet3d) : null;
    if (token !== viewToken) return;
    await yieldToPaint(); // and again before WebGL setup/shader compile
    if (token !== viewToken) return;
    const oldView = view;
    // Snapshot the placeholder for a short crossfade into the 3D
    // living room, so the scene change is a fade, not a jump cut.
    // The clone is inert (no taps, hidden from AT, ids stripped) and is
    // removed on transitionend or a timeout, whichever comes first;
    // reduced-motion users keep the instant swap.
    let fadeClone = null;
    if (!reducedMotion()) {
      const placeholder = holder.querySelector('.pet-placeholder');
      if (placeholder) {
        fadeClone = placeholder.cloneNode(true);
        fadeClone.removeAttribute('id');
        for (const el of fadeClone.querySelectorAll('[id]')) el.removeAttribute('id');
        fadeClone.setAttribute('aria-hidden', 'true');
        fadeClone.style.pointerEvents = 'none';
        fadeClone.style.zIndex = '3';
        fadeClone.style.transition = 'opacity 360ms ease-out';
      }
    }
    // Paint applied to the placeholder (or saved earlier) rides over.
    const paint = { ...savedPaint(petAtPick.id), ...(attempt(() => oldView?.getPaint?.()) ?? {}) };
    // Dispose the placeholder first, in the same beat, so no stale
    // placeholder node can outlive the swap or wipe the new canvas.
    // No blank frame is painted in between.
    attempt(() => oldView?.dispose());
    let real;
    try {
      real = pet3d.createPetView(holder, petAtPick, sculpt ? { sculpt } : {});
    } catch (error) {
      // Put the placeholder back exactly as it was, then report below.
      showPlaceholder(petAtPick);
      attempt(() => view.setOutfit(outfit));
      attempt(() => view.setPaint(paint));
      attempt(() => view.setTicker(tick));
      applyA11y();
      attempt(() => view.setLook(currentLook.x, currentLook.y));
      restorePose(view);
      if (game) attempt(() => view.setGame({ ...game.state, fx }));
      throw error;
    }
    view = real;
    stage.dataset.view = real.viewKind ?? (sculpt ? 'sculpt-3d' : '3d');
    attempt(() => performance.measure(
      `talking-pets:pet-load:${petAtPick.id}`, `tp-placeholder-${token}`));
    if (fadeClone && token === viewToken) {
      holder.append(fadeClone);
      const removeFade = () => fadeClone.remove();
      fadeClone.addEventListener('transitionend', removeFade, { once: true });
      setTimeout(removeFade, 500); // transitionend may never fire if hidden
      requestAnimationFrame(() => { fadeClone.style.opacity = '0'; });
    }
    attempt(() => view.setOutfit(outfit));
    attempt(() => view.setPaint(paint));
    attempt(() => view.setTicker(tick));
    applyA11y(); // reduced motion and friends, on the new view too
    attempt(() => view.setLook(currentLook.x, currentLook.y)); // still watching the finger
    restorePose(view);
    if (game) attempt(() => view.setGame({ ...game.state, fx }));
    if (state === 'idle' && !featuresBusy) {
      attempt(() => view.popIn?.());
      burst('mixed'); // the 3D arrival gets its little celebration
    }
  } catch (error) {
    if (token !== viewToken) return;
    pet3dModule = null; // a later pick may retry the download
    sculptModule = null;
    console.warn(
      `Talking Pets: 3D view for ${petAtPick.name} unavailable, keeping the neutral placeholder pet.`,
      error,
    );
  }
}

// ---------- My day / Board games / Playtime games ----------
// Mounted by features-ui into its panels on every open, disposed on
// close (board/playtime timers must not run behind another screen).
// While a panel is open the mic stays shut, so the pet never hears or
// repeats game chatter or its own praise; closing reopens it.

function sayPanel(text) {
  attempt(() => voice?.setEnabled(false));
  sayLine(text);
}

// A brief pet pose for a routine step or a win, then back to whatever
// the app state says — unless something else has taken over meanwhile.
function panelPose(animState, animDetail, ms = 2600) {
  attempt(() => view?.setState(animState, animDetail));
  clearTimeout(panelAnimTimer);
  panelAnimTimer = setTimeout(() => {
    if (state === 'idle') attempt(() => view?.setState(state, detail));
  }, Math.min(4000, Math.max(1200, ms)));
}

const ROUTINE_SOUNDS = {
  pop: (s) => s.pop(), star: (s) => s.twinkle(), bell: (s) => s.bell(),
  tune: (s) => s.flourish(), win: (s) => s.fanfare(), goal: (s) => s.cheer(),
  appear: (s) => s.bloop(), catch: (s) => s.chomp(),
};

// Routine stars are once per activity per day (undo/redo cannot farm
// them), kept in one small on-device record that resets each morning.
function awardRoutineStars(activityId, amount) {
  const today = new Date();
  const key = `${today.getFullYear()}-${today.getMonth() + 1}-${today.getDate()}`;
  let saved = null;
  try { saved = JSON.parse(safeGet('talking-pets:routine-stars')); } catch { saved = null; }
  const ids = saved?.date === key && Array.isArray(saved.ids) ? saved.ids : [];
  if (ids.includes(activityId)) return 0;
  ids.push(activityId);
  safeSet('talking-pets:routine-stars', JSON.stringify({ date: key, ids }));
  return attempt(() => features?.awardStars(amount, 'routine')?.earned) ?? 0;
}

function onRoutineActivity(event) {
  noteActivity();
  if (!event || event.type !== 'complete' || event.alreadyDone) return;
  // Praise was already spoken by routine-ui via sayPanel; here the pet
  // acts it out: pose, sound, needs gift, stars, celebration.
  attempt(() => features?.applyNeedsEffects(event.needsEffects));
  awardRoutineStars(event.activityId, 2);
  const anim = event.animation ?? {};
  const pose = anim.state === 'playing' ? ['reacting', 'cheer']
    : anim.state === 'listening' ? ['idle', null]
    : [anim.state ?? 'reacting', anim.detail ?? 'cheer'];
  panelPose(pose[0], pose[1], (event.activity?.playDurationSec ?? 3) * 700);
  if (sounds && ROUTINE_SOUNDS[event.sound?.cue]) attempt(() => ROUTINE_SOUNDS[event.sound.cue](sounds));
  burst('hearts');
  buzz([12, 30, 20]);
  if (event.progress?.complete) {
    awardRoutineStars('__day__', 5);
    throwConfetti(40);
    burst('stars');
  }
}

function onRoutineSong(songId) {
  noteActivity();
  // Same route as a tapped song chip with no audio yet.
  startAudio().then(() => { attempt(() => ctx?.resume()); attempt(() => features?.sing(songId)); });
}

// A board/playtime win: stars into the shared wallet, quest/needs
// credit via record('play'), and a celebration. The sub-UI has
// already spoken its own result line.
function onPanelWin(kind, result) {
  noteActivity();
  const stars = kind === 'playtime'
    ? Math.min(3, Math.max(1, Math.floor(result?.stars) || 1))
    : 3;
  attempt(() => features?.awardStars(stars, kind));
  attempt(() => features?.record('play'));
  panelPose('reacting', 'cheer', 3000);
  attempt(() => sounds?.fanfare());
  burst('stars');
  throwConfetti(28);
  buzz([15, 40, 15, 40, 35]);
}

function mountRoutinePanel(el) {
  if (routineUI) return;
  routineUI = attempt(() => mountRoutineUI(el, {
    storage, say: sayPanel, onActivity: onRoutineActivity, onSong: onRoutineSong,
  })) ?? null;
  if (routineUI && !routineGreeted) {
    routineGreeted = true;
    attempt(() => routineUI.greet());
  } else attempt(() => routineUI?.refresh({ reload: true }));
}

function mountBoardPanel(el) {
  if (boardUI) return;
  boardUI = attempt(() => mountBoardUI(el, {
    petName: pet?.name, say: sayPanel, onWin: (result) => onPanelWin('board', result),
  })) ?? null;
}

// Playtime games draw the chosen pet, so they get its identity (just
// id/name/kind/emoji — playtime-ui's petInfoFor shape), not the whole
// pet record with voice and colours.
const chosenPetInfo = () => (pet
  ? { id: pet.id, name: pet.name, kind: pet.kind, emoji: pet.emoji }
  : undefined);

function mountPlaytimePanel(el) {
  if (playtimeUI) { attempt(() => playtimeUI.setPet(chosenPetInfo())); return; }
  const age = a11y.ageMode === 'toddler' ? 3 : a11y.ageMode === 'calm' ? 5 : 6;
  playtimeUI = attempt(() => mountPlaytimeUI(el, {
    pet: chosenPetInfo(),
    say: sayPanel, age, onWin: (result) => onPanelWin('playtime', result),
  })) ?? null;
}

function disposePanelUI(name) {
  if (name === 'routine') { attempt(() => routineUI?.dispose()); routineUI = null; }
  if (name === 'board') { attempt(() => boardUI?.destroy()); boardUI = null; }
  if (name === 'playtime') { attempt(() => playtimeUI?.dispose()); playtimeUI = null; }
}

function choosePet(id) {
  closeOverlays();
  pet = findPet(id);
  $('pet-name').textContent = pet.name;
  $('feed-emoji').textContent = pet.food;
  picker.hidden = true;
  stage.hidden = false;
  const token = ++viewToken;
  currentLook = { x: 0, y: 0 };
  showPlaceholder(pet);
  // Every pet is sculpt or plain 3D: three.js (and the sculpt) load
  // now, only because this pet was picked, then swap in over the
  // neutral placeholder, which stays if the load fails. See upgradeTo3d.
  upgradeTo3d(token, pet);
  outfit = savedOutfit(pet.id);
  // Each flourish on its own: a paint or outfit hiccup must not lose the pet.
  attempt(() => view.setOutfit(outfit));
  attempt(() => view.setPaint(savedPaint(pet.id)));
  attempt(() => view.setTicker(tick));
  applyA11y();
  if (!features) {
    features = createFeaturesUI({ document, storage, pet, greet: false, ctx: () => ctx, output: () => output,
      accessibility: a11y,
      // Android app: package.json ships no Capacitor filesystem/share
      // plugin, so Save/Share cannot work there — hide them rather
      // than claim a picture was saved when nothing happened.
      allowCardSaveShare: !window.Capacitor?.isNativePlatform?.(),
      // Photo booth snapshot: a 3D/sculpt view renders a frame (data
      // URL); the neutral placeholder returns its sculpt-canvas picker
      // thumbnail, or null before one rendered. resolveSnapshot drops
      // anything that is not a data:/blob: URL or drawable, so a stray
      // file path can never 404 into the card.
      snapshot: () => resolveSnapshot(attempt(() => view?.snapshot?.()), null),
      // Sharing a card always goes through the grown-ups gate first.
      requestShare: (blob, filename) => { pendingShare = { blob, filename }; openGate('share'); },
      sounds: () => sounds, view: () => view, sayLine,
      onRoutineMount: mountRoutinePanel,
      onBoardMount: mountBoardPanel,
      onPlaytimeMount: mountPlaytimePanel,
      onAction: (e) => {
        // Bedtime owns the mic and the pose until Wake up gently: a
        // lullaby stopping/ending, a replay expiring or a panel closing
        // underneath it must not reopen the mic or wake the pet up.
        const inBedtime = () => Boolean(attempt(() => features?.getState().bedtime));
        const keepBedtime = () => {
          featuresBusy = true;
          attempt(() => voice?.setEnabled(false));
          attempt(() => view?.setState('sleeping', null));
        };
        if (['routine-open', 'board-open', 'playtime-open', 'studio-open'].includes(e.type)) {
          panelOpen = e.type.replace('-open', '');
          attempt(() => voice?.setEnabled(false));
          attempt(() => features?.stopSong());
          // Opening a panel while the pet is mid-listen: clear the
          // listening pose/state now, not at the 15s watchdog.
          if (state === 'listening') dispatch('speechDiscard');
          noteActivity();
          clearTimeout(idleTimer); // no boredom quips over a panel
        }
        else if (['routine-close', 'board-close', 'playtime-close', 'studio-close'].includes(e.type)) {
          const name = e.type.replace('-close', '');
          disposePanelUI(name);
          if (panelOpen === name) panelOpen = null;
          if (inBedtime()) keepBedtime();
          else { openMic(); scheduleIdle(); }
        }
        else if (e.type === 'voice-effect') {
          // Picking a voice stops the current talking (repeat playback
          // and/or spoken line) before the replay in the new voice.
          attempt(() => hush());
          stopMouth();
          if (playback) {
            attempt(() => playback.stop());
            playback = null;
            attempt(() => sounds?.setDucked(false));
          }
          if (state === 'talking') dispatch('done');
        }
        // Quiet = the bedtime lullaby (auto-starts on open): if Wake
        // up gently was tapped while audio was starting, do not start
        // singing on the stage; in bedtime the mic stays shut.
        else if (e.type === 'song' && e.needsAudio) startAudio().then(() => { attempt(() => ctx?.resume()); if (e.quiet && !inBedtime()) return; features?.sing(e.songId, { quiet: Boolean(e.quiet) }); });
        else if (e.type === 'replay' && e.needsAudio) startAudio().then(() => { attempt(() => ctx?.resume()); if (ctx) features?.replay(); });
        else if (e.type === 'song-start' || e.type === 'replay') { featuresBusy = true; attempt(() => voice?.setEnabled(false)); if (e.type === 'song-start' && !inBedtime()) { attempt(() => view?.setState('acting', 'dance')); burst('stars'); } }
        else if (['song-end', 'song-stop', 'replay-end', 'replay-error', 'replay-empty'].includes(e.type)) {
          if (inBedtime()) keepBedtime();
          else { featuresBusy = false; attempt(() => view?.setState(state, detail)); openMic(); }
        }
        else if (e.type === 'prompt' || e.type === 'present' || e.type === 'greeting') {
          attempt(() => voice?.setEnabled(false));
          if (inBedtime()) keepBedtime(); else openMic();
        }
        else if (e.type === 'bedtime-start') { featuresBusy = true; attempt(() => voice?.setEnabled(false)); attempt(() => hush()); attempt(() => view?.setState('sleeping', null)); }
        else if (e.type === 'bedtime-end') { featuresBusy = false; attempt(() => view?.setState(state, detail)); openMic(); }
        else if (e.type === 'quest-complete') { throwConfetti(24); burst('hearts'); }
      } });
    features.mount($('features-bar'));
  } else features.setPet(pet);
  // A playtime panel normally closes (and is disposed) on pet change,
  // but if one is still mounted it must redraw with the new pet.
  attempt(() => playtimeUI?.setPet(chosenPetInfo()));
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
      'Only the most recent phrase stays in memory, for up to two minutes, for silly-voice replays, then it is forgotten — nothing is saved or sent.';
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
        forgetPhrase(); // mic gone: stop remembering as well as listening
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
  if (attempt(() => features?.getState().bedtime)) {
    // Bedtime: mic stays shut until Wake up gently, whatever ended.
    featuresBusy = true;
    attempt(() => voice?.setEnabled(false));
  } else if (document.hidden || stage.hidden) {
    attempt(() => voice?.setEnabled(false));
  } else if (featuresBusy || panelOpen || !micOpen(state)) {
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

// Closing the More fun sheet closes the panels inside it and reopens
// the mic (features-sheet.js announces the transition; features-ui.js
// closes its panels on the same event).
document.addEventListener('talking-pets:features-sheet', (e) => {
  if (e.detail?.open !== false) return;
  attempt(() => features?.closePanels());
  openMic(); // no-op shut while bedtime/song/replay owns the mic
  scheduleIdle();
});

// ---------- Pet behaviour ----------

function dispatch(event, payload, line) {
  const from = state;
  const to = nextState(state, event);
  if (!to) return;
  // A real interaction (not the pet finishing something) resets boredom.
  if (['heard', 'tap', 'act', 'play', 'sleep'].includes(event)) noteActivity();
  if (['act', 'play', 'sleep'].includes(event)) attempt(() => features?.closePanels());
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

// Where focus returns when a grown-ups dialog closes (gate/parents).
let dialogReturnFocus = null;

// Every overlay down, so nothing can ever be left stuck over the pet.
function closeOverlays() {
  gateToken += 1;
  const dialogWasOpen = !$('gate').hidden || !$('parents').hidden;
  $('gate').hidden = true;
  $('gate').classList.remove('shake');
  $('parents').hidden = true;
  hideResults();
  // Escape/error recovery: focus goes back where it came from, not BODY.
  if (dialogWasOpen) restoreDialogFocus();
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
  currentLook = { x, y };
  attempt(() => view?.setLook(x, y));
  clearTimeout(lookTimer);
  if (homeAfter > 0) {
    lookTimer = setTimeout(() => {
      currentLook = { x: 0, y: 0 };
      attempt(() => view?.setLook(0, 0));
    }, homeAfter);
  }
}

function scheduleIdle(delay = 26000) {
  clearTimeout(idleTimer);
  if (state !== 'idle' || stage.hidden || document.hidden) return;
  idleTimer = setTimeout(idleNudge, delay);
}

function idleNudge() {
  if (state !== 'idle' || stage.hidden || document.hidden) return;
  if (featuresBusy || panelOpen || !$('gate').hidden || !$('parents').hidden || !$('results').hidden || isSpeaking() || micNotice.classList.contains('mic-primer')) {
    scheduleIdle(8000); // busy: ask again in a bit, do not barge in
    return;
  }
  stage.classList.add('attention', 'bored');
  clearTimeout(attentionTimer);
  attentionTimer = setTimeout(() => stage.classList.remove('attention', 'bored'), 2800);
  buzz(8);
  // A little head-tracking wiggle to catch the eye: left, right, centre.
  // Reduced motion keeps the pet alive but calm: a smaller, slower sway.
  const sway = reducedMotion() ? 0.3 : 0.75;
  lookAt(-sway, 0.15, 0);
  setTimeout(() => { if (state === 'idle') lookAt(sway, 0.15, 0); }, reducedMotion() ? 700 : 450);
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
  stateStartedAt = performance.now();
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
  $('sleep-label').textContent = asleep ? 'Wake' : 'Sleep';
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
    // The game waits while 3, 2, 1, Go! counts down. Clamp at exactly 0:
    // an overshoot below zero used to strand every `countdown === 0`
    // check (catch-game drag steering, the final-seconds beep) forever.
    const before = Math.ceil(countdown / COUNT_STEP);
    countdown = Math.max(0, countdown - dt);
    const now = Math.ceil(countdown / COUNT_STEP);
    if (now !== before) {
      // A long frame can jump straight past "Go!" (before > 1, now 0):
      // still beep the Go, so the start is never silent.
      if (now === 0 && before > 1) { sounds?.ding(); buzz([20, 40, 30]); }
      showCount(now);
    }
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
      sounds?.note(COPY_ME_NOTE[game.state.showing], pet);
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
  } else if (kind === 'copy-me') {
    const part = COPY_ME_MOVE[zone];
    const result = part && game.tap(part);
    if (!result) return;
    if (result === 'wrong') {
      sounds?.miss();
      buzz([25, 40, 25]);
      sayFresh(GAME_LINES.wrong);
      return;
    }
    sounds?.note(COPY_ME_NOTE[part], pet);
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
  if (seconds > 1 && whole >= 1 && whole <= 3 && whole !== lastWholeSecond && countdown <= 0) {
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
  attempt(() => $('results-again')?.focus());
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
  // Side curtains only (PO blocker): pieces used to fall across the
  // whole arena, straight over the pet's eyes on arrival/dance. They
  // now fall in the outer columns (eyes sit around 38–62% of the
  // arena width) with a small outward drift, never crossing the face.
  box.innerHTML = Array.from({ length: Math.min(70, Math.max(0, count)) }, (_, i) => {
    const left = i % 2 === 0;
    const style = [
      `--x:${left ? 2 + Math.random() * 14 : 84 + Math.random() * 14}%`,
      `--color:${CONFETTI_COLORS[i % CONFETTI_COLORS.length]}`,
      `--time:${1.6 + Math.random() * 1.4}s`,
      `--wait:${Math.random() * 0.5}s`,
      `--drift:${(left ? -1 : 1) * Math.random() * 26}px`,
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

// ----- Pair match: the cards -----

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
  if (game?.state.kind === 'catch' && countdown <= 0) {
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
    clearInterval(micTimer);
    if (attempt(() => features?.getState().bedtime)) {
      // Backgrounding during bedtime stops the lullaby but keeps
      // bedtime itself: mic shut, sleep pose, no idle reset.
      attempt(() => features?.closePanels());
      attempt(() => features?.stopAll());
      forgetPhrase();
      featuresBusy = true;
      attempt(() => voice?.setEnabled(false));
      attempt(() => view?.setState('sleeping', null));
    } else {
      if (!stage.hidden) {
        if (state !== 'sleeping') enter('idle');
        else quiet();
      }
      attempt(() => features?.closePanels());
      featuresBusy = false; attempt(() => features?.stopAll()); forgetPhrase();
      attempt(() => voice?.setEnabled(false));
    }
    attempt(() => ctx?.suspend());
  } else if (!stage.hidden) {
    attempt(() => ctx?.resume());
    if (attempt(() => features?.getState().bedtime)) {
      // Back from background still in bedtime: mic stays shut and
      // the pet stays asleep; the lullaby does not restart itself.
      featuresBusy = true;
      attempt(() => voice?.setEnabled(false));
      attempt(() => view?.setState('sleeping', null));
      return;
    }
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
  forgetPhrase(); // leaving/background: do not keep the heard phrase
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

// Zoom stays allowed (viewport has no user-scalable=no and no gesture
// blockers): grown-ups with low vision must be able to pinch-zoom.
// Only stop a long press raising a callout over the pet.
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
  attempt(() => features?.closePanels());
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

// Dialog focus (QA 30 Dec: gate/parents left focus on BODY): remember
// where focus was, move it into the dialog on open, give it back on
// close. Re-opening the gate for a fresh question must not steal focus
// from the keypad or overwrite the return target.
function focusIntoDialog(dialog, targetId) {
  const active = document.activeElement;
  if (active && active !== document.body && !dialog.contains(active)
    && !$('gate').contains(active) && !$('parents').contains(active)) {
    dialogReturnFocus = active;
  }
  attempt(() => $(targetId)?.focus());
}
function restoreDialogFocus() {
  const target = dialogReturnFocus;
  dialogReturnFocus = null;
  if (target && document.contains(target)) attempt(() => target.focus());
  else attempt(() => $('grown-ups')?.focus());
}

let gatePurpose = 'parents'; // 'parents' settings, or 'share' a photo-booth card
function openGate(purpose = 'parents') {
  gatePurpose = purpose;
  gateToken += 1;
  const wasHidden = gate.hidden;
  parents.hidden = true; // one sheet at a time
  question = gateQuestion();
  typed = '';
  $('gate-question').textContent = question.text;
  $('gate-typed').textContent = '';
  gate.classList.remove('shake');
  gate.hidden = false;
  if (wasHidden) focusIntoDialog(gate, 'gate-close');
}

$('grown-ups').addEventListener('click', () => openGate('parents'));
$('gate-close').addEventListener('click', () => {
  gateToken += 1; // a pending "new question" must not reopen a closed gate
  pendingShare = null; // a card never shares without the gate being passed
  gate.hidden = true;
  gate.classList.remove('shake');
  restoreDialogFocus();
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
    if (gatePurpose === 'share') { sharePendingCard(); restoreDialogFocus(); }
    else openParents();
  } else {
    // Wrong: a new question, so the answer can't be found by trying them all.
    buzz(20);
    gate.classList.remove('shake');
    void gate.offsetWidth;
    gate.classList.add('shake');
    const token = gateToken;
    setTimeout(() => {
      // Preserve the purpose: a wrong answer while sharing must retry the
      // share gate, not fall through to the parents' settings (and strand
      // the pending card). openGate() defaults to 'parents'.
      if (token === gateToken && !gate.hidden) openGate(gatePurpose);
    }, 400);
  }
});

// Only ever called after the parental gate is passed, from that tap, so
// the share sheet keeps its user gesture. The card was made on-device;
// nothing was uploaded to get here.
function sharePendingCard() {
  const pending = pendingShare;
  pendingShare = null;
  if (!pending) return;
  // No Capacitor share/filesystem plugin ships in the Android app and
  // the Share button is hidden there; never fake a download instead.
  if (window.Capacitor?.isNativePlatform?.()) return;
  const file = attempt(() => new File([pending.blob], pending.filename, { type: 'image/png' }));
  if (file && attempt(() => navigator.canShare?.({ files: [file] }))) {
    attempt(() => navigator.share({ files: [file], title: 'Talking Pets card' }));
    return;
  }
  // No share sheet (desktop etc.): save the PNG instead.
  const url = attempt(() => URL.createObjectURL(pending.blob));
  if (!url) return;
  const link = document.createElement('a');
  link.href = url;
  link.download = pending.filename;
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 4000);
}

function syncA11yControls() {
  $('set-age-mode').value = a11y.ageMode;
  $('set-big-buttons').checked = a11y.bigButtons;
  $('set-high-contrast').checked = a11y.highContrast;
  $('set-reduced-motion').checked = a11y.reducedMotion;
  $('set-captions').checked = a11y.captions;
}
function saveA11y() {
  safeSet(A11Y_STORAGE_KEY, serializeA11y(a11y));
  applyA11y();
  syncA11yControls();
}

function openParents() {
  gate.hidden = true;
  $('set-mic').checked = settings.mic;
  $('set-speech').checked = settings.speech;
  $('set-volume').value = Math.round(settings.volume * 100);
  syncA11yControls();
  $('privacy').hidden = true;
  parents.hidden = false;
  focusIntoDialog(parents, 'parents-close');
}

function applySettings() {
  writeSettings(storage, settings);
  attempt(() => setSpeech({ enabled: settings.speech, volume: settings.volume }));
  if (output) output.gain.value = settings.volume;
  if (!settings.mic) forgetPhrase(); // mic off: stop remembering too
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
$('set-age-mode').addEventListener('change', (e) => {
  a11y = { ...applyAgeMode(e.target.value), highContrast: a11y.highContrast };
  saveA11y();
});
for (const [id, key] of [['set-big-buttons', 'bigButtons'], ['set-high-contrast', 'highContrast'],
  ['set-reduced-motion', 'reducedMotion'], ['set-captions', 'captions']]) {
  $(id).addEventListener('change', (e) => { a11y = { ...a11y, [key]: e.target.checked }; saveA11y(); });
}
$('show-privacy').addEventListener('click', () => {
  const frame = $('privacy');
  if (!frame.src) frame.src = 'privacy.html';
  frame.hidden = !frame.hidden;
});
$('parents-close').addEventListener('click', () => {
  parents.hidden = true;
  restoreDialogFocus();
  scheduleIdle();
});

// Everything is in place: lift the loading screen.
applyA11y();
document.body.classList.add('ready');

// In the Android app the files are already on the phone, so no offline copy is needed.
// Register when the browser is idle so the precache never competes with
// first paint or the picker thumbnails on a slow connection.
if ('serviceWorker' in navigator && !window.Capacitor) {
  const register = () => navigator.serviceWorker.register('sw.js').catch((error) => {
    warnOnce('service-worker', 'Talking Pets: offline support could not register.', error);
  });
  if (window.requestIdleCallback) requestIdleCallback(register, { timeout: 4000 });
  else setTimeout(register, 1500);
}
