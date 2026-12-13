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
import { canSpeak, say, hush, isSpeaking, setSpeech } from './speech.js';
import { readSettings, writeSettings, gateQuestion } from './settings.js';

const MIC_REOPEN_MS = 350; // keep the mic shut briefly after the pet makes a sound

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
let settings = readSettings(localStorage);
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
  thumbnails = renderThumbnails(PETS);
} catch {
  // No 3D on this device: the cards fall back to emoji.
}

$('pet-grid').innerHTML = PETS.map((p) => {
  const picture = thumbnails[p.id]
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
  if (card) choosePet(card.dataset.pet);
});

$('change-pet').addEventListener('click', () => {
  quiet();
  clearInterval(micTimer);
  voice?.setEnabled(false);
  view?.dispose();
  view = null;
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
  pet = findPet(id);
  $('pet-name').textContent = pet.name;
  $('feed-emoji').textContent = pet.food;
  picker.hidden = true;
  stage.hidden = false;
  try {
    view = createPetView(holder, pet);
  } catch {
    view = emojiView();
  }
  outfit = savedOutfit(pet.id);
  view.setOutfit(outfit);
  view.setPaint(savedPaint(pet.id));
  view.setTicker(tick);
  enter('idle', GREETINGS.hello);
  startAudio();
}

// ---------- Audio ----------

// Browsers only allow audio after a tap, so this runs when a pet is picked.
async function startAudio() {
  if (!ctx) {
    ctx = new AudioContext();
    output = ctx.createGain();
    output.gain.value = settings.volume;
    output.connect(ctx.destination);
    sounds = createSounds(ctx, output);
  }
  await ctx.resume();
  if (!voice && settings.mic) await connectMic();
}

async function connectMic() {
  if (!settings.mic) return;
  try {
    voice = await createVoice(ctx, {
      onStart: () => dispatch('heard'),
      onEnd: (samples) => dispatch('speechEnd', samples),
      onDiscard: () => dispatch('speechDiscard'),
    });
    micNotice.hidden = true;
    if (!stage.hidden) openMic();
  } catch {
    micNotice.hidden = false;
  }
  render();
}

$('mic-retry').addEventListener('click', connectMic);

// Open or close the mic for the current activity. It stays shut while the pet
// is speaking a line, so the pet never hears and repeats itself.
function openMic() {
  clearInterval(micTimer);
  if (!micOpen(state)) {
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
  if (event === 'sleep') payload = to === 'sleeping' ? GREETINGS.sleep : GREETINGS.wake;
  if (event === 'tap' && from === 'sleeping') payload = GREETINGS.wake;
  enter(to, payload, line);
}

// Stop whatever the pet is doing right now.
function quiet() {
  clearTimeout(timer);
  playback?.stop();
  playback = null;
  sounds?.stopAll();
  hush();
  game = null;
  fx = null;
  countdown = 0;
  bathTouch = null;
  $('banner').hidden = true;
  view?.setGame(null);
  for (const key of pianoKeys) key.classList.remove('next');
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
  view.setMouth(0);
  view.setState(to, detail);

  const finish = () => dispatch('done');
  let lines = null;
  switch (to) {
    case 'talking':
      playback = playSamples(ctx, payload, pet.pitch, { onLevel: view.setMouth, onDone: finish, output });
      break;
    case 'reacting':
    case 'acting': {
      const entry = (to === 'acting' ? ACTIONS : REACTIONS)[detail];
      lines = line ? [line] : entry.say;
      if (sounds) SOUNDS[detail](sounds, pet);
      timer = setTimeout(finish, entry.ms);
      break;
    }
    case 'playing':
      game = NEW_GAME[detail]();
      view.setGame(game.state);
      lines = GAMES[detail].say;
      boardShown = '';
      shownScore = 0;
      showColor();
      if (detail === 'dress') renderWardrobe();
      if (detail === 'bath') showTool();
      if (!FREE_PLAY.includes(detail)) startCountdown(); // free play has nothing to race
      break;
    case 'sleeping':
      lines = payload;
      sounds?.startSnoring();
      break;
    case 'idle':
      lines = Array.isArray(payload) ? payload : null;
      break;
  }
  if (lines) say(pickLine(lines), pet);
  openMic();
  render();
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

// Called before every frame while a pet is on screen.
function tick(dt) {
  if (!game) return;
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
      fx = { kind: 'star', t: 0 };
    } else if (event === 'bell') {
      sounds?.bell();
      fx = { kind: 'bell', t: 0 };
    } else if (event === 'catch') {
      sounds?.chomp();
      fx = { kind: 'catch', t: 0 };
    } else if (event === 'yuck') {
      sounds?.yuck();
      fx = { kind: 'yuck', t: 0 };
    } else if (event === 'blow') sounds?.bloop();
    else if (event === 'goal') {
      sounds?.cheer();
      say('Goal!', pet);
    } else if (event === 'save') sounds?.boing();
    else if (event === 'deal') sounds?.flourish();
    else if (event === 'hidden') say(pickLine(GAME_LINES.hidden), pet);
    else if (event === 'peek') sounds?.call(pet, 'giggle');
    else if (event === 'show') {
      sounds?.note(SIMON_NOTE[game.state.showing], pet);
      say(GAME_LINES.parts[game.state.showing], pet);
    } else if (event === 'go') sounds?.blip();
    else if (event === 'clean') {
      sounds?.fanfare();
      throwConfetti();
      say(pickLine(GAME_LINES.clean), pet);
    } else if (event === 'end') {
      if (FREE_PLAY.includes(game.state.kind)) dispatch('quit'); // nothing to score
      else endGame();
      return;
    }
  }
  view.setGame({ ...game.state, fx });
  renderHud();
}

function gameTap(zone, clientX, clientY) {
  const { kind } = game.state;
  if (kind === 'boxing') {
    if (!zone?.startsWith('pad')) return;
    const slot = Number(zone.slice(3));
    if (!game.hit(slot)) return;
    fx = { kind: 'hit', slot, t: 0 };
    sounds?.thud();
  } else if (kind === 'catch') {
    game.steer(view.worldX(clientX));
  } else if (kind === 'penalty') {
    const target = view.aim(clientX, clientY, PENALTY.goalZ);
    if (game.shoot(target.x, target.y)) sounds?.kick();
  } else if (kind === 'hide') {
    if (!zone?.startsWith('spot')) return;
    const result = game.guess(Number(zone.slice(4)));
    if (result === 'found') {
      sounds?.ding();
      say(pickLine(GAME_LINES.found), pet);
    } else if (result === 'wrong') sounds?.miss();
  } else if (kind === 'simon') {
    const part = SIMON_MOVE[zone];
    const result = part && game.tap(part);
    if (!result) return;
    if (result === 'wrong') {
      sounds?.miss();
      say(pickLine(GAME_LINES.wrong), pet);
      return;
    }
    sounds?.note(SIMON_NOTE[part], pet);
    fx = { kind: 'touch', part, t: 0 };
    if (result === 'round') {
      sounds?.ding();
      say(pickLine(GAME_LINES.round), pet);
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
    if (game.state.strokes % 4 === 1) say(pickLine(GAME_LINES.painted), pet);
    savePaint();
  } else if (kind === 'piano' || kind === 'match') {
    // These are played on their own keys and cards, not on the pet.
  } else if (kind === 'pop') {
    if (!zone?.startsWith('bubble')) return;
    // Each bubble on screen is drawn in the slot given by its id.
    const slot = Number(zone.slice(6));
    const bubble = game.state.bubbles.find((b) => b.id % POP.pool === slot);
    if (!bubble || !game.pop(bubble.id)) return;
    fx = { kind: 'pop', x: bubble.x, y: bubble.y, t: 0 };
    sounds?.pop();
  } else {
    const push = game.push();
    if (!push) return;
    sounds?.whoosh();
    if (push === 'perfect') fx = { kind: 'perfect', t: 0 };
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
  if (left === 0) return;
  banner.innerHTML = `<span>${COUNT_WORDS[left - 1]}</span>`; // a fresh element, so it animates each time
  if (left === 1) sounds?.ding();
  else sounds?.blip();
}

function renderHud() {
  if (!game) return;
  const { score, left, seconds } = game.state;
  if (score > shownScore) {
    // The score pill jumps whenever a star is won.
    const pill = $('hud-score').parentElement;
    pill.classList.remove('bump');
    pill.getBoundingClientRect();
    pill.classList.add('bump');
  }
  shownScore = score;
  $('hud-time').parentElement.classList.toggle('low', seconds > 1 && left < 5);
  $('hud-score').textContent = score;
  if (game.state.kind === 'match') renderBoard();
  if (game.state.kind === 'bath') {
    for (const button of tools.children) button.classList.toggle('next', button.dataset.tool === game.state.next && !game.state.clean);
  }
  pianoKeys.forEach((key, i) => key.classList.toggle('next', game.state.kind === 'piano' && i === game.state.next));
  $('hud-time').style.transform = `scaleX(${game.state.left / game.state.seconds})`;
}

// Best scores are kept on this device only.
const bestKey = (kind) => `talking-pets:best:${kind}`;

function bestScore(kind) {
  try {
    return Number(localStorage.getItem(bestKey(kind))) || 0;
  } catch {
    return 0;
  }
}

function endGame() {
  const { kind, score } = game.state;
  const record = newRecord(score, bestScore(kind));
  if (record) {
    try {
      localStorage.setItem(bestKey(kind), String(score));
    } catch {
      // Private browsing: the record just isn't remembered.
    }
  }
  showResults(kind, score, record);
  dispatch('gameOver', 'cheer', scoreLine(score, record));
}

// ----- The card at the end of a game -----

let resultsFor = null;
let counting = null;

function showResults(kind, score, record) {
  resultsFor = kind;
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
  if (score > 0) throwConfetti();
}

function hideResults() {
  clearInterval(counting);
  $('results').hidden = true;
}

$('results-again').addEventListener('click', () => {
  hideResults();
  if (resultsFor) dispatch('play', resultsFor);
});
$('results-done').addEventListener('click', hideResults);

const CONFETTI_COLORS = ['#ff5d5d', '#ffd93d', '#6bcb77', '#4d96ff', '#9b72f2', '#ff7ac3'];

function throwConfetti() {
  const box = $('confetti');
  box.innerHTML = Array.from({ length: 40 }, (_, i) => {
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
  setTimeout(() => (box.innerHTML = ''), 3800);
}

$('hud-quit').addEventListener('click', () => dispatch('quit'));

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
  if (!card || game?.state.kind !== 'match') return;
  const result = game.flip(Number(card.dataset.card));
  if (!result) return;
  if (result === 'flip') sounds?.blip();
  else if (result === 'miss') {
    sounds?.miss();
    fx = { kind: 'miss', t: 0 };
  } else {
    sounds?.ding();
    fx = { kind: 'match', t: 0 };
    say(pickLine(GAME_LINES.match), pet);
  }
  renderBoard();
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
  if (game?.state.kind !== 'dress') return;
  const tab = e.target.closest('[data-slot]');
  const item = e.target.closest('[data-item]');
  if (tab) {
    game.choose(tab.dataset.slot);
    sounds?.blip();
  } else if (item) {
    const result = game.wear(item.dataset.item);
    outfit = { ...game.state.outfit };
    view.setOutfit(outfit);
    saveOutfit();
    sounds?.pop();
    if (result === 'on') {
      fx = { kind: 'wear', t: 0 };
      if (game.state.changes % 3 === 1) say(pickLine(GAME_LINES.dressed), pet);
    }
  } else return;
  renderWardrobe();
});

// Each pet's outfit is kept on this device.
const outfitKey = (id) => `talking-pets:outfit:${id}`;

function savedOutfit(id) {
  try {
    return cleanOutfit(JSON.parse(localStorage.getItem(outfitKey(id))));
  } catch {
    return cleanOutfit();
  }
}

function saveOutfit() {
  try {
    localStorage.setItem(outfitKey(pet.id), JSON.stringify(outfit));
  } catch {
    // Private browsing: the outfit just isn't remembered.
  }
}

// ----- Bath time: the soap, shower and towel -----

const tools = $('tools');

function showTool() {
  for (const button of tools.children) button.classList.toggle('on', button.dataset.tool === game?.state.tool);
}

tools.addEventListener('click', (e) => {
  const button = e.target.closest('[data-tool]');
  if (!button || game?.state.kind !== 'bath') return;
  game.choose(button.dataset.tool);
  sounds?.blip();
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
  if (!swatch || game?.state.kind !== 'paint') return;
  if (swatch.id === 'wash') {
    view.clearPaint();
    savePaint();
    sounds?.whoosh();
  } else {
    game.choose(swatch.dataset.color);
    sounds?.blip();
    showColor();
  }
});

// Each pet's paint is kept on this device, so it stays painted next time.
const paintKey = (id) => `talking-pets:paint:${id}`;

function savedPaint(id) {
  try {
    return JSON.parse(localStorage.getItem(paintKey(id))) ?? {};
  } catch {
    return {};
  }
}

function savePaint() {
  try {
    localStorage.setItem(paintKey(pet.id), JSON.stringify(view.getPaint()));
  } catch {
    // Private browsing: the paint just isn't remembered.
  }
}

pianoKeys.forEach((key, i) => {
  key.addEventListener('pointerdown', () => {
    if (game?.state.kind !== 'piano') return;
    const result = game.press(i);
    if (!result) return;
    sounds?.note(SCALE[i], pet);
    if (result === 'tune') sounds?.flourish();
    fx = { kind: 'note', key: i, right: result !== 'free', t: 0 };
  });
});

// ---------- Taps and buttons ----------

holder.addEventListener('pointerdown', (e) => {
  let zone = view.pick(e.clientX, e.clientY);
  if (state === 'playing') {
    gameTap(zone, e.clientX, e.clientY);
    return;
  }
  // Fingers are still flying when a game ends: stray taps on the pet don't
  // sweep the results away. Its own buttons, or any other button, close it.
  if (!$('results').hidden) return;
  if (!zone) return;
  if (state === 'reacting' && detail === 'dizzy') return; // too dizzy to notice
  if (zone === 'head' && state !== 'sleeping') {
    ({ taps: headTaps, zone } = headPoke(headTaps, performance.now()));
  }
  dispatch('tap', zone);
});

// The pet watches your finger or mouse, and in the catching game runs after it.
holder.addEventListener('pointermove', (e) => {
  if (game?.state.kind === 'catch') game.steer(view.worldX(e.clientX));
  if (bathTouch) bathTouch = { x: e.clientX, y: e.clientY };
  const rect = holder.getBoundingClientRect();
  view.setLook(((e.clientX - rect.left) / rect.width) * 2 - 1, -(((e.clientY - rect.top) / rect.height) * 2 - 1));
});
holder.addEventListener('pointerleave', () => view.setLook(0, 0));
for (const lifted of ['pointerup', 'pointercancel', 'pointerleave']) holder.addEventListener(lifted, () => (bathTouch = null));

for (const button of actionButtons) {
  button.addEventListener('click', () => {
    if (button.id === 'sleep') dispatch('sleep');
    else if (button.dataset.game) dispatch('play', button.dataset.game);
    else dispatch('act', button.dataset.action);
  });
}

// Stop listening and go quiet while the app is in the background.
document.addEventListener('visibilitychange', () => {
  if (stage.hidden) return;
  if (document.hidden) {
    if (state !== 'sleeping') enter('idle');
    else quiet();
    clearInterval(micTimer);
    voice?.setEnabled(false);
  } else {
    openMic();
    if (state === 'sleeping') sounds?.startSnoring();
  }
});

// iPhones ignore the "no zoom" page setting, so block pinch and double-tap zoom here.
for (const type of ['gesturestart', 'gesturechange', 'dblclick']) {
  document.addEventListener(type, (e) => e.preventDefault(), { passive: false });
}

// ---------- Grown-ups: a question to get in, then the settings ----------

const gate = $('gate');
const parents = $('parents');
let question = null;
let typed = '';

function openGate() {
  question = gateQuestion();
  typed = '';
  $('gate-question').textContent = question.text;
  $('gate-typed').textContent = '';
  gate.hidden = false;
}

$('grown-ups').addEventListener('click', openGate);
$('gate-close').addEventListener('click', () => (gate.hidden = true));

$('gate-keys').addEventListener('click', (e) => {
  const key = e.target.closest('[data-key]')?.dataset.key;
  if (!key) return;
  typed = key === 'back' ? typed.slice(0, -1) : (typed + key).slice(0, 2);
  $('gate-typed').textContent = typed;
  if (typed.length < question.answer.length) return;
  if (typed === question.answer) {
    gate.hidden = true;
    openParents();
  } else {
    // Wrong: a new question, so the answer can't be found by trying them all.
    gate.classList.remove('shake');
    void gate.offsetWidth;
    gate.classList.add('shake');
    setTimeout(openGate, 400);
  }
});

function openParents() {
  $('set-mic').checked = settings.mic;
  $('set-speech').checked = settings.speech;
  $('set-volume').value = Math.round(settings.volume * 100);
  $('privacy').hidden = true;
  parents.hidden = false;
}

function applySettings() {
  writeSettings(localStorage, settings);
  setSpeech({ enabled: settings.speech, volume: settings.volume });
  if (output) output.gain.value = settings.volume;
  if (!settings.mic && voice) {
    voice.stop();
    voice = null;
  }
  if (!settings.mic) micNotice.hidden = true;
  if (settings.mic && !voice && ctx) connectMic();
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
$('parents-close').addEventListener('click', () => (parents.hidden = true));

// Everything is in place: lift the loading screen.
document.body.classList.add('ready');

// In the Android app the files are already on the phone, so no offline copy is needed.
if ('serviceWorker' in navigator && !window.Capacitor) {
  navigator.serviceWorker.register('sw.js').catch(() => {});
}
