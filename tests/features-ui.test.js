import test from 'node:test';
import assert from 'node:assert/strict';
import {
  createFeaturesUI, resolveSnapshot, padSnapshotForCard, CAPTION_TIMEOUT_MS,
} from '../js/features-ui.js';
import { VOICE_EFFECTS } from '../js/effects.js';
import { SONGS, scheduleSong } from '../js/songs.js';
import { STORAGE_KEY as PROGRESS_KEY, parseProfile } from '../js/progress.js';
import { NEEDS_STORAGE_KEY, createNeeds } from '../js/needs.js';
import { findPet } from '../js/pets.js';
import {
  playSamples, hasLastPhrase as voiceHasLastPhrase,
  clearLastPhrase as clearVoiceLastPhrase, LAST_PHRASE_TTL_MS,
} from '../js/voice.js';

// ---------- Fakes ----------

class FakeElement {
  constructor(tag) {
    this.tagName = tag.toUpperCase();
    this.children = [];
    this.parentNode = null;
    this.dataset = {};
    this.style = {};
    this.attributes = {};
    this.listeners = new Map();
    this.disabled = false;
    this.hidden = false;
    this.type = '';
    this._text = '';
    this._classes = new Set();
    const classes = this._classes;
    this.classList = {
      add: (...names) => names.forEach((n) => classes.add(n)),
      remove: (...names) => names.forEach((n) => classes.delete(n)),
      contains: (name) => classes.has(name),
      toggle: (name, force) => {
        const on = force === undefined ? !classes.has(name) : Boolean(force);
        if (on) classes.add(name); else classes.delete(name);
        return on;
      },
    };
  }

  set className(value) { this._classes = new Set(String(value).split(/\s+/).filter(Boolean)); this.classList = this._makeClassList(); }
  get className() { return [...this._classes].join(' '); }
  _makeClassList() {
    const classes = this._classes;
    return {
      add: (...names) => names.forEach((n) => classes.add(n)),
      remove: (...names) => names.forEach((n) => classes.delete(n)),
      contains: (name) => classes.has(name),
      toggle: (name, force) => {
        const on = force === undefined ? !classes.has(name) : Boolean(force);
        if (on) classes.add(name); else classes.delete(name);
        return on;
      },
    };
  }

  set textContent(value) { this._text = String(value); this.children = []; }
  get textContent() { return this._text + this.children.map((c) => c.textContent).join(''); }

  append(...nodes) {
    for (const node of nodes) {
      node.parentNode = this;
      this.children.push(node);
    }
  }

  replaceChildren(...nodes) {
    for (const child of this.children) child.parentNode = null;
    this.children = [];
    this.append(...nodes);
  }

  remove() {
    if (this.parentNode) {
      this.parentNode.children = this.parentNode.children.filter((c) => c !== this);
      this.parentNode = null;
    }
  }

  setAttribute(name, value) { this.attributes[name] = String(value); }
  getAttribute(name) { return this.attributes[name] ?? null; }

  addEventListener(type, fn) {
    if (!this.listeners.has(type)) this.listeners.set(type, []);
    this.listeners.get(type).push(fn);
  }

  removeEventListener(type, fn) {
    const list = this.listeners.get(type) ?? [];
    this.listeners.set(type, list.filter((f) => f !== fn));
  }

  click() {
    if (this.disabled) return;
    let node = this;
    while (node) {
      for (const fn of node.listeners.get('click') ?? []) fn({ target: this });
      node = node.parentNode;
    }
  }
}

const fakeDocument = () => ({ createElement: (tag) => new FakeElement(tag) });

function fakeStorage(seed = {}) {
  const map = new Map(Object.entries(seed));
  return {
    map,
    getItem: (key) => map.get(key) ?? null,
    setItem: (key, value) => map.set(key, String(value)),
    removeItem: (key) => map.delete(key),
  };
}

const param = (value = 0) => ({
  value,
  setValueAtTime(v) { this.value = v; },
  linearRampToValueAtTime(v) { this.value = v; },
  exponentialRampToValueAtTime(v) { this.value = v; },
  setTargetAtTime(v) { this.value = v; },
});

class FakeNode {
  constructor(kind) {
    this.kind = kind;
    this.connections = [];
    this.started = [];
    this.stopped = 0;
    this.disconnected = 0;
    for (const name of ['gain', 'frequency', 'Q', 'threshold', 'knee', 'ratio',
      'attack', 'release', 'playbackRate', 'delayTime', 'detune']) {
      this[name] = param(name === 'playbackRate' ? 1 : 0);
    }
    this.type = '';
    this.fftSize = 512;
  }

  connect(node) { this.connections.push(node); return node; }
  disconnect() { this.disconnected += 1; this.connections = []; }
  start(t = 0) { this.started.push(t); }
  stop() { this.stopped += 1; }
  getFloatTimeDomainData(array) { array.fill(0.2); }
}

function fakeCtx() {
  const nodes = [];
  const make = (kind) => () => { const node = new FakeNode(kind); nodes.push(node); return node; };
  return {
    currentTime: 0,
    sampleRate: 48000,
    destination: new FakeNode('destination'),
    nodes,
    oscillators: () => nodes.filter((n) => n.kind === 'oscillator'),
    createOscillator: make('oscillator'),
    createGain: make('gain'),
    createBiquadFilter: make('biquad'),
    createDynamicsCompressor: make('compressor'),
    createAnalyser: make('analyser'),
    createWaveShaper: make('waveshaper'),
    createDelay: make('delay'),
    createBufferSource: make('bufferSource'),
    createBuffer: (channels, length, sampleRate) => ({
      duration: length / sampleRate,
      copyToChannel() {},
    }),
  };
}

function fakeTimers() {
  const intervals = new Map();
  const timeouts = new Map();
  let nextId = 1;
  return {
    intervals,
    timeouts,
    setInterval: (fn, ms) => { const id = nextId++; intervals.set(id, { fn, ms }); return id; },
    clearInterval: (id) => intervals.delete(id),
    setTimeout: (fn, ms) => { const id = nextId++; timeouts.set(id, { fn, ms }); return id; },
    clearTimeout: (id) => timeouts.delete(id),
    tickAll: () => { for (const { fn } of [...intervals.values()]) fn(); },
    fireTimeouts: () => {
      const due = [...timeouts.values()];
      timeouts.clear();
      for (const { fn } of due) fn();
    },
  };
}

const NOW = new Date(2026, 0, 5, 10, 0, 0).getTime();

function setup(overrides = {}) {
  const storage = overrides.storage ?? fakeStorage();
  const said = [];
  const events = [];
  const soundsPlayed = [];
  const mouth = [];
  const timers = fakeTimers();
  const ctx = overrides.ctx === undefined ? fakeCtx() : overrides.ctx;
  const ui = createFeaturesUI({
    document: fakeDocument(),
    storage,
    pet: findPet('cat'),
    sounds: new Proxy({}, { get: (_t, name) => () => soundsPlayed.push(name) }),
    ctx: () => ctx,
    output: () => ctx?.destination,
    sayLine: (text) => said.push(text),
    view: { setMouth: (level) => mouth.push(level) },
    onAction: (event) => events.push(event),
    now: () => NOW,
    timers,
    ...overrides.ui,
  });
  const container = new FakeElement('div');
  return { ui, container, storage, said, events, soundsPlayed, mouth, timers, ctx };
}

const findAll = (root, pred, out = []) => {
  if (!root) return out;
  if (pred(root)) out.push(root);
  for (const child of root.children) findAll(child, pred, out);
  return out;
};
const byClass = (root, name) => findAll(root, (n) => n.classList?.contains(name));

// ---------- Mount / HUD / greeting ----------

test('mount builds every section and greets once', () => {
  const { ui, container, said, events, storage } = setup();
  const root = ui.mount(container);
  assert.equal(container.children[0], root);
  assert.equal(byClass(root, 'features-fx-chip').length, VOICE_EFFECTS.length + 1, 'Normal + 6 effects');
  assert.equal(byClass(root, 'features-song').length, SONGS.length);
  assert.equal(byClass(root, 'features-prompt').length, 3);
  assert.equal(byClass(root, 'features-quest').length, 3);
  assert.equal(byClass(root, 'features-need').length, 4);
  assert.equal(byClass(root, 'features-need-track').length, 4);
  for (const track of byClass(root, 'features-need-track')) {
    assert.equal(track.getAttribute('role'), 'meter');
    const value = Number(track.getAttribute('aria-valuenow'));
    assert.ok(value >= 0 && value <= 100);
  }
  assert.match(byClass(root, 'features-stars')[0].textContent, /⭐ 0/);
  assert.equal(events.filter((e) => e.type === 'greeting').length, 1);
  assert.equal(events[0].kind, 'first');
  assert.ok(said.some((line) => line === events[0].text), 'greeting is spoken');
  assert.match(byClass(root, 'features-greeting')[0].textContent, /Hello|Hi hi/);
  assert.ok(storage.getItem(NEEDS_STORAGE_KEY), 'needs state persisted after greeting');

  ui.mount(container); // remounting the same instance does not re-greet
  assert.equal(events.filter((e) => e.type === 'greeting').length, 1);
});

test('return greeting reflects a long absence and low needs show in the HUD', () => {
  const old = createNeeds(NOW - 3 * 24 * 3600 * 1000);
  const storage = fakeStorage({
    [NEEDS_STORAGE_KEY]: JSON.stringify({ ...old, hunger: 40 }),
  });
  const { ui, container, events } = setup({ storage });
  ui.mount(container);
  const greeting = events.find((e) => e.type === 'greeting');
  assert.equal(greeting.kind, 'long');
  assert.equal(greeting.mood, 'hungry');
  assert.equal(ui.root.dataset.mood, 'hungry');
  const hunger = byClass(ui.root, 'features-need').find((n) => n.dataset.need === 'hunger');
  assert.ok(hunger.classList.contains('is-low'));
});

test('greet:false mounts quietly; greet() can be called by the caller', () => {
  const { ui, container, events } = setup({ ui: { greet: false } });
  ui.mount(container);
  assert.equal(events.filter((e) => e.type === 'greeting').length, 0);
  ui.greet();
  assert.equal(events.filter((e) => e.type === 'greeting').length, 1);
});

// ---------- Present / stickers / prompts / quests ----------

test('daily present claims once, persists, and celebrates', () => {
  const { ui, container, storage, events, said } = setup();
  ui.mount(container);
  const present = byClass(ui.root, 'features-present')[0];
  assert.match(present.textContent, /Open today's present/);
  present.click();
  assert.equal(ui.getState().presentClaimed, true);
  assert.equal(present.disabled, true);
  assert.match(present.textContent, /come back tomorrow/);
  const profile = parseProfile(storage.getItem(PROGRESS_KEY));
  assert.equal(profile.totals.presentsClaimed, 1);
  assert.equal(events.filter((e) => e.type === 'present').length, 1);
  assert.ok(said.length >= 2, 'pet announces the present');
  const again = ui.claimPresent();
  assert.equal(again.alreadyClaimed, true);
  assert.equal(parseProfile(storage.getItem(PROGRESS_KEY)).totals.presentsClaimed, 1);
});

test('sticker album toggles open with owned/locked slots', () => {
  const { ui, container } = setup();
  ui.mount(container);
  const grid = byClass(ui.root, 'features-stickers')[0];
  assert.equal(grid.hidden, true);
  assert.equal(byClass(ui.root, 'features-sticker').length, 24);
  byClass(ui.root, 'features-stickers-toggle')[0].click();
  assert.equal(grid.hidden, false);
  const locked = byClass(ui.root, 'features-sticker').filter((s) => s.classList.contains('is-locked'));
  assert.equal(locked.length, 24);
  assert.match(locked[0].getAttribute('aria-label'), /Hint:/);
  assert.match(byClass(ui.root, 'features-stickers-toggle')[0].textContent, /Stickers 0\/24/);
});

test('tapping a prompt card speaks its line and awards stars once', () => {
  const { ui, container, said, events } = setup();
  ui.mount(container);
  const prompt = ui.getState().prompts[0];
  const card = byClass(ui.root, 'features-prompt').find((c) => c.dataset.prompt === prompt.id);
  card.click();
  assert.ok(said.includes(prompt.say));
  assert.equal(ui.getState().stars, 2);
  const doneCard = byClass(ui.root, 'features-prompt').find((c) => c.dataset.prompt === prompt.id);
  assert.ok(doneCard.classList.contains('is-done'));
  doneCard.click();
  assert.equal(ui.getState().stars, 2, 'no double award');
  assert.ok(events.some((e) => e.type === 'prompt' && e.promptId === prompt.id && e.awarded === 2));
});

test('record() feeds needs, quests and prompt cards; unknown actions are safe', () => {
  const { ui, container, events } = setup();
  ui.mount(container);
  const before = Object.fromEntries(ui.getState().needs.map((n) => [n.key, n.value]));
  const summary = ui.record('feed');
  assert.equal(summary.action, 'feed');
  const after = Object.fromEntries(ui.getState().needs.map((n) => [n.key, n.value]));
  assert.ok(after.hunger > before.hunger, 'feeding fills the tummy meter');

  // Drive one of today's quests to completion through record().
  const quest = ui.getState().quests.find((q) => !q.done);
  let last;
  for (let i = 0; i < quest.target; i++) last = ui.record(quest.action);
  const done = ui.getState().quests.find((q) => q.id === quest.id);
  assert.equal(done.done, true);
  assert.ok(last.questsCompleted.includes(quest.id) || done.claimed);
  assert.ok(events.some((e) => e.type === 'quest-complete' && e.questId === quest.id));

  const stars = ui.getState().stars;
  const noop = ui.record('definitely-not-an-action');
  assert.equal(noop.starsAwarded, 0);
  assert.equal(ui.getState().stars, stars);
  assert.equal(ui.record().action, '');
});

// ---------- Voice FX + replay ----------

test('voice FX picker persists and replays the last phrase differently', () => {
  const { ui, container, storage, events } = setup();
  ui.mount(container);
  const replay = byClass(ui.root, 'features-replay')[0];
  // Tappable even with nothing to replay, so the tap can explain itself
  // (a disabled button gave no feedback at all — QA 30 Dec).
  assert.equal(replay.disabled, false);
  assert.equal(replay.getAttribute('aria-disabled'), 'true');
  assert.equal(ui.replay(), false);

  const played = [];
  ui.setLastPhrase(null, (effectId, preset, hooks) => {
    played.push({ effectId, preset, hooks });
    return { stop() {} };
  });
  assert.equal(replay.disabled, false);

  const robot = byClass(ui.root, 'features-fx-chip').find((c) => c.dataset.effect === 'robot');
  robot.click();
  assert.equal(ui.getState().effectId, 'robot');
  assert.ok(robot.classList.contains('is-selected'));
  assert.equal(robot.getAttribute('aria-pressed'), 'true');
  assert.equal(storage.getItem('talking-pets:voice-effect'), 'robot');
  assert.deepEqual(played.map((p) => p.effectId), ['robot'], 'picking a voice replays in it');
  assert.equal(played[0].preset.id, 'robot');
  assert.equal(typeof played[0].hooks.onLevel, 'function');

  replay.click();
  assert.deepEqual(played.map((p) => p.effectId), ['robot', 'robot']);
  assert.ok(events.some((e) => e.type === 'replay' && e.effectId === 'robot'));

  assert.equal(ui.selectEffect('not-a-voice', { replay: false }), 'none');
  ui.setLastPhrase(null);
  assert.equal(ui.getState().hasLastPhrase, false);
  assert.equal(replay.disabled, false);
  assert.equal(replay.getAttribute('aria-disabled'), 'true');

  // The choice survives a fresh instance over the same storage.
  ui.selectEffect('squeak', { replay: false });
  const again = setup({ storage });
  assert.equal(again.ui.getState().effectId, 'squeak');
});

test('replay falls back to playSamples with raw samples and the pet pitch', () => {
  const { ui, container, ctx } = setup();
  ui.mount(container);
  ui.selectEffect('cave-echo', { replay: false });
  ui.setLastPhrase(new Float32Array(4800).fill(0.1));
  assert.equal(ui.replay(), true);
  const sources = ctx.nodes.filter((n) => n.kind === 'bufferSource');
  assert.equal(sources.length, 1);
  assert.ok(sources[0].started.length >= 1);
  assert.ok(sources[0].playbackRate.value > 0);
});

// ---------- Sing-along ----------

test('sing-along schedules pet-voice oscillators, karaoke, lip-sync and dance cues', () => {
  const { ui, container, ctx, timers, events, mouth } = setup();
  ui.mount(container);
  assert.equal(ui.sing('twinkle-twinkle'), true);
  assert.equal(ui.getState().singing, 'twinkle-twinkle');
  assert.equal(ui.root.dataset.singing, 'twinkle-twinkle');
  assert.ok(events.some((e) => e.type === 'song-start' && e.songId === 'twinkle-twinkle'));

  const schedule = scheduleSong('twinkle-twinkle', findPet('cat'), 0.15, { countInBeats: 2 });
  const sungNotes = schedule.events.filter((e) => !e.rest).length;
  assert.ok(ctx.oscillators().length >= sungNotes, 'one oscillator per note, plus vibrato/count-in');
  const noteOsc = ctx.oscillators().find((o) => o.type === schedule.voice.wave);
  assert.ok(noteOsc, "oscillators use the pet's singing wave");
  assert.equal(timers.intervals.size, 1);

  // Mid first line: karaoke highlights a word, mouth moves, dance cue fires.
  ctx.currentTime = schedule.songStartTime + 0.2;
  timers.tickAll();
  const active = byClass(ui.root, 'features-lyric-word').filter((w) => w.classList.contains('is-active'));
  assert.equal(active.length, 1);
  assert.equal(active[0].textContent, 'Twinkle');
  assert.ok(mouth.some((level) => level > 0), 'lip-sync via view.setMouth');
  assert.ok(events.some((e) => e.type === 'dance' && e.cue), 'dance state callback');

  // Natural finish: song-end, mouth closed, sing recorded as play/fun.
  ctx.currentTime = schedule.endTime + 0.1;
  timers.tickAll();
  assert.equal(ui.getState().singing, null);
  assert.equal(ui.root.dataset.singing, undefined);
  assert.ok(events.some((e) => e.type === 'song-end'));
  assert.equal(mouth[mouth.length - 1], 0);
  assert.equal(timers.intervals.size, 0);
});

test('song chip toggles, stopSong cleans up, setPet stops the song', () => {
  const { ui, container, ctx, timers, events } = setup();
  ui.mount(container);
  const chip = byClass(ui.root, 'features-song').find((c) => c.dataset.song === 'row-row-row-your-boat');
  chip.click();
  assert.equal(ui.getState().singing, 'row-row-row-your-boat');
  assert.ok(chip.classList.contains('is-singing'));
  chip.click(); // tap again to stop
  assert.equal(ui.getState().singing, null);
  assert.ok(events.some((e) => e.type === 'song-stop' && e.reason === 'tap'));
  assert.ok(ctx.oscillators().every((o) => o.stopped >= 1), 'oscillators stopped');
  assert.equal(timers.intervals.size, 0);

  ui.sing('mary-had-a-little-lamb');
  ui.setPet(findPet('panda'));
  assert.equal(ui.getState().singing, null);
  assert.equal(ui.getState().petId, 'panda');
  assert.ok(events.some((e) => e.type === 'song-stop' && e.reason === 'pet-change'));
});

test('singing without an AudioContext asks the caller to start audio', () => {
  const { ui, container, events } = setup({ ctx: null });
  ui.mount(container);
  assert.equal(ui.sing('twinkle-twinkle'), false);
  assert.deepEqual(
    events.filter((e) => e.type === 'song'),
    [{ type: 'song', songId: 'twinkle-twinkle', needsAudio: true, quiet: false }],
  );
  assert.equal(ui.sing('wheels-on-the-bus'), false, 'excluded song heals to a valid one');
  assert.equal(events.filter((e) => e.type === 'song').at(-1).songId, SONGS[0].id);
});

// ---------- Robustness / dispose ----------

test('throwing storage and missing deps never break the panel', () => {
  const hostile = {
    getItem() { throw new Error('blocked'); },
    setItem() { throw new Error('full'); },
  };
  const { ui, container } = setup({ storage: hostile, ctx: null });
  ui.mount(container);
  ui.claimPresent();
  assert.equal(ui.getState().presentClaimed, true, 'in-memory fallback keeps the visit working');
  ui.record('bath');
  ui.selectEffect('giant', { replay: false });
  assert.equal(ui.getState().effectId, 'giant');

  const bare = createFeaturesUI({ document: fakeDocument() });
  const box = new FakeElement('div');
  bare.mount(box);
  bare.record('feed');
  assert.equal(bare.sing('twinkle-twinkle'), false);
  bare.dispose();
});

test('dispose removes DOM, stops timers, and remount works', () => {
  const { ui, container, timers } = setup();
  ui.mount(container);
  ui.sing('baa-baa-black-sheep');
  ui.dispose();
  assert.equal(container.children.length, 0);
  assert.equal(ui.root, null);
  assert.equal(timers.intervals.size, 0);
  ui.dispose(); // idempotent
  const root = ui.mount(container);
  assert.equal(container.children[0], root);
  assert.equal(byClass(root, 'features-prompt').length, 3);
});

test('rendered copy is child-safe: no links, ads or tracking language', () => {
  const { ui, container } = setup();
  ui.mount(container);
  const text = ui.root.textContent.toLowerCase();
  for (const banned of ['http', 'www.', 'advert', 'buy now', 'subscribe', 'track']) {
    assert.ok(!text.includes(banned), `copy must not contain ${banned}`);
  }
});

// ---------- My day / board / playtime panels + external awards ----------

test('routine/board/playtime panels: one at a time, mount on open, close events', () => {
  const mounted = [];
  const { ui, container, events } = setup({ ui: {
    onRoutineMount: (el) => mounted.push(['routine', el]),
    onBoardMount: (el) => mounted.push(['board', el]),
    onPlaytimeMount: (el) => mounted.push(['playtime', el]),
  } });
  ui.mount(container);
  for (const cls of ['features-routine-toggle', 'features-board-toggle', 'features-playtime-toggle']) {
    assert.equal(byClass(ui.root, cls).length, 1, cls);
  }
  byClass(ui.root, 'features-routine-toggle')[0].click();
  assert.equal(ui.getState().panelOpen, 'routine');
  assert.equal(byClass(ui.root, 'features-routine')[0].hidden, false);
  assert.deepEqual(mounted.map(([name]) => name), ['routine']);
  assert.equal(mounted[0][1], ui.routineMount);

  byClass(ui.root, 'features-board-toggle')[0].click(); // closes routine first
  assert.equal(ui.getState().panelOpen, 'board');
  assert.equal(byClass(ui.root, 'features-routine')[0].hidden, true);
  assert.equal(byClass(ui.root, 'features-board')[0].hidden, false);
  assert.equal(mounted.at(-1)[1], ui.boardMount);

  ui.openPlaytime();
  assert.equal(ui.getState().panelOpen, 'playtime');
  assert.equal(mounted.at(-1)[1], ui.playtimeMount);
  ui.closePanels();
  assert.equal(ui.getState().panelOpen, null);
  assert.deepEqual(
    events.filter((e) => /-(open|close)$/.test(e.type)).map((e) => e.type),
    ['routine-open', 'routine-close', 'board-open', 'board-close', 'playtime-open', 'playtime-close'],
  );
  // Reopening calls the mount callback again (caller disposed on close).
  ui.openRoutine();
  assert.equal(mounted.filter(([name]) => name === 'routine').length, 2);
  ui.dispose(); // dispose closes the open panel too
  assert.equal(events.at(-1).type, 'routine-close');
});

test('awardStars and applyNeedsEffects feed the shared profile/needs', () => {
  const { ui, container, storage, events } = setup();
  ui.mount(container);
  const before = ui.getState().needs.find((n) => n.key === 'hunger').value;
  assert.equal(ui.awardStars(3, 'board').earned, 3);
  assert.equal(ui.getState().stars, 3);
  assert.equal(parseProfile(storage.getItem(PROGRESS_KEY)).stars, 3, 'persisted, not overwritten later');
  assert.ok(events.some((e) => e.type === 'stars' && e.amount === 3 && e.reason === 'board'));
  assert.equal(ui.awardStars(-5).earned, 0);
  const needs = ui.applyNeedsEffects({ hunger: 10, fun: 500, bogus: 50 });
  assert.equal(needs.find((n) => n.key === 'hunger').value, Math.min(100, before + 10));
  assert.equal(needs.find((n) => n.key === 'fun').value, 100, 'clamped');
  assert.ok(storage.getItem(NEEDS_STORAGE_KEY), 'needs persisted');
});

// ---------- Retained phrase privacy (both copies) ----------
// app.js holds the heard phrase twice: features-ui's copy (replay button)
// and voice.js's copy (playSamples remember). Every forgetting path must
// drop both, two minutes after it was heard at the latest.

function retainBothCopies(ui, ctx) {
  const samples = new Float32Array(4800).fill(0.1);
  ui.setLastPhrase(samples);
  playSamples(ctx, samples, 1.2, {}).stop(); // remember: voice.js copy
  assert.equal(ui.getState().hasLastPhrase, true);
  assert.equal(voiceHasLastPhrase(), true);
}

test('phrase: 2-minute timer forgets both copies and empties replay', () => {
  clearVoiceLastPhrase();
  const { ui, container, ctx, timers } = setup();
  ui.mount(container);
  retainBothCopies(ui, ctx);
  const replay = byClass(ui.root, 'features-replay')[0];
  assert.equal(replay.disabled, false);
  // Exactly one expiry timer, for the shared two-minute TTL.
  assert.equal(timers.timeouts.size, 1);
  assert.equal([...timers.timeouts.values()][0].ms, LAST_PHRASE_TTL_MS);
  assert.equal(LAST_PHRASE_TTL_MS, 120000);

  timers.fireTimeouts();
  assert.equal(ui.getState().hasLastPhrase, false);
  assert.equal(voiceHasLastPhrase(), false, 'voice.js copy forgotten too');
  assert.equal(replay.disabled, false, 'still tappable for feedback');
  assert.equal(replay.getAttribute('aria-disabled'), 'true');
  assert.equal(ui.replay(), false);
  clearVoiceLastPhrase();
});

test('phrase: new phrase replaces timer, clear cancels it, replay keeps it', () => {
  clearVoiceLastPhrase();
  const { ui, container, timers } = setup();
  ui.mount(container);
  ui.setLastPhrase(new Float32Array(100).fill(0.1), () => ({ stop() {} }));
  const [firstId] = timers.timeouts.keys();
  ui.setLastPhrase(new Float32Array(100).fill(0.2), () => ({ stop() {} }));
  assert.equal(timers.timeouts.size, 1, 'old timer replaced, not stacked');
  assert.ok(!timers.timeouts.has(firstId), 'old timer cancelled');

  // Replaying does not re-arm/extend the deadline.
  const [deadlineId] = timers.timeouts.keys();
  assert.equal(ui.replay(), true);
  assert.deepEqual([...timers.timeouts.keys()], [deadlineId]);

  ui.clearLastPhrase();
  assert.equal(timers.timeouts.size, 0, 'clear cancels the timer');
  assert.equal(ui.getState().hasLastPhrase, false);
  clearVoiceLastPhrase();
});

test('phrase: expiry is honoured lazily if the timer was throttled', () => {
  clearVoiceLastPhrase();
  let clock = NOW;
  const { ui, container, ctx } = setup({ ui: { now: () => clock } });
  ui.mount(container);
  retainBothCopies(ui, ctx);
  clock += LAST_PHRASE_TTL_MS - 1;
  assert.equal(ui.getState().hasLastPhrase, true);
  clock += 1; // two minutes after it was heard; timer never fired
  assert.equal(ui.replay(), false, 'replay after expiry is refused');
  assert.equal(ui.getState().hasLastPhrase, false);
  assert.equal(voiceHasLastPhrase(), false, 'voice.js copy forgotten too');
  assert.equal(byClass(ui.root, 'features-replay')[0].getAttribute('aria-disabled'), 'true');
  clearVoiceLastPhrase();
});

test('phrase: pet change and dispose forget both copies; same pet keeps it', () => {
  clearVoiceLastPhrase();
  const { ui, container, ctx, timers } = setup();
  ui.mount(container);
  retainBothCopies(ui, ctx);
  ui.setPet(findPet('cat')); // same pet: not a change
  assert.equal(ui.getState().hasLastPhrase, true);
  ui.setPet(findPet('panda')); // pet change
  assert.equal(ui.getState().hasLastPhrase, false);
  assert.equal(voiceHasLastPhrase(), false);
  assert.equal(timers.timeouts.size, 0, 'expiry timer cancelled');

  retainBothCopies(ui, ctx);
  ui.dispose();
  assert.equal(ui.getState().hasLastPhrase, false);
  assert.equal(voiceHasLastPhrase(), false);
  assert.equal(timers.timeouts.size, 0);
  clearVoiceLastPhrase();
});

test('phrase: clearLastPhrase (mic off / background path) drops both copies', () => {
  clearVoiceLastPhrase();
  const { ui, container, ctx, timers } = setup();
  ui.mount(container);
  retainBothCopies(ui, ctx);
  ui.clearLastPhrase(); // what app.js calls on mic-off, background, pagehide
  assert.equal(ui.getState().hasLastPhrase, false);
  assert.equal(voiceHasLastPhrase(), false);
  assert.equal(timers.timeouts.size, 0);
  assert.equal(byClass(ui.root, 'features-replay')[0].getAttribute('aria-disabled'), 'true');
  clearVoiceLastPhrase();
});

// ---------- QA 30 Dec 2026 regressions (TEAM QA1) ----------

test('say it again with no phrase gives visible + spoken feedback', () => {
  const { ui, container, events, said } = setup();
  ui.mount(container);
  const replay = byClass(ui.root, 'features-replay')[0];
  replay.click(); // the tap itself, not just the API
  const status = byClass(ui.root, 'features-status')[0];
  assert.match(status.textContent, /Talk to your pet first/);
  assert.ok(said.some((line) => /Talk to your pet first/.test(line)), 'pet says it too');
  assert.ok(events.some((e) => e.type === 'replay-empty' && e.expired === false));
});

test('say it again after expiry says the phrase was forgotten', () => {
  clearVoiceLastPhrase();
  let clock = NOW;
  const { ui, container, events } = setup({ ui: { now: () => clock } });
  ui.mount(container);
  ui.setLastPhrase(new Float32Array(100).fill(0.1), () => ({ stop() {} }));
  clock += LAST_PHRASE_TTL_MS + 1;
  byClass(ui.root, 'features-replay')[0].click();
  assert.match(byClass(ui.root, 'features-status')[0].textContent, /forgotten that one/);
  assert.ok(events.some((e) => e.type === 'replay-empty' && e.expired === true));
  clearVoiceLastPhrase();
});

test('bedtime lullaby auto-starts on open, toggles, reports in overlay', () => {
  const { ui, container, ctx, timers } = setup();
  ui.mount(container);
  ctx.state = 'suspended';
  let resumes = 0;
  ctx.resume = () => { resumes += 1; ctx.state = 'running'; return Promise.resolve(); };
  const exit = byClass(ui.root, 'features-bedtime-exit')[0];
  const toggle = byClass(ui.root, 'features-bedtime-toggle')[0];
  let focused = '';
  exit.focus = () => { focused = 'exit'; };
  toggle.focus = () => { focused = 'toggle'; };
  ui.openBedtime();
  assert.equal(focused, 'exit', 'dialog focus moves into bedtime');
  assert.equal(ui.getState().singing, null, 'greeting first, lullaby just after');
  timers.fireTimeouts(); // pending auto-start (1.2s after open)
  const lullaby = byClass(ui.root, 'features-bedtime-lullaby')[0];
  // Auto-start on open is intended (03:xx QA retest verified it; its
  // later absence was a regression, QA P2).
  assert.equal(ui.getState().singing, 'twinkle-twinkle', 'lullaby auto-starts on open');
  assert.equal(resumes, 1, 'suspended audio context resumed in the opening tap');
  assert.match(lullaby.textContent, /Stop lullaby/);
  assert.equal(lullaby.getAttribute('aria-pressed'), 'true');
  assert.match(byClass(ui.root, 'features-bedtime-status')[0].textContent, /Singing/);
  lullaby.click();
  assert.equal(ui.getState().singing, null, 'tap stops the lullaby');
  assert.match(byClass(ui.root, 'features-bedtime-status')[0].textContent, /Quiet now/);
  lullaby.click();
  assert.equal(ui.getState().singing, 'twinkle-twinkle', 'tap restarts the lullaby');
  ui.closeBedtime();
  assert.equal(ui.getState().singing, null, 'Wake up gently stops the lullaby');
  assert.equal(focused, 'toggle', 'focus returns to the Bedtime button');
});

test('lullaby without audio asks for help inside the overlay, keeps quiet flag', () => {
  const { ui, container, events, timers } = setup({ ctx: null });
  ui.mount(container);
  ui.openBedtime();
  timers.fireTimeouts(); // auto-start attempt: no audio yet
  assert.equal(ui.getState().singing, null);
  assert.match(byClass(ui.root, 'features-bedtime-status')[0].textContent, /music can start/);
  byClass(ui.root, 'features-bedtime-lullaby')[0].click(); // manual retry
  assert.equal(ui.getState().singing, null);
  assert.deepEqual(events.filter((e) => e.type === 'song'), [
    { type: 'song', songId: 'twinkle-twinkle', needsAudio: true, quiet: true },
    { type: 'song', songId: 'twinkle-twinkle', needsAudio: true, quiet: true },
  ], 'auto-start and retry both ask for audio, quietly');
  ui.closeBedtime();
});

test('karaoke sits above the song list and words are spaced', () => {
  const { ui, container, ctx, timers } = setup();
  ui.mount(container);
  const order = [];
  (function walk(node) {
    if (node.classList?.contains('features-karaoke')) order.push('karaoke');
    if (node.classList?.contains('features-songs')) order.push('songs');
    node.children?.forEach(walk);
  })(ui.root);
  assert.deepEqual(order, ['karaoke', 'songs'], 'lyrics before the list, not below the fold');
  ui.sing('twinkle-twinkle');
  const schedule = scheduleSong('twinkle-twinkle', findPet('cat'), 0.15, { countInBeats: 2 });
  ctx.currentTime = schedule.songStartTime + 0.2;
  timers.tickAll();
  const karaoke = byClass(ui.root, 'features-karaoke')[0];
  assert.match(karaoke.textContent, /Twinkle twinkle/, 'spaces between lyric words');
  ui.stopSong();
});


// ---------- Builder A regressions (sheet close / bedtime / photo) ----------

test('closing More fun closes panels + photo booth (pet not left deaf)', () => {
  const docListeners = new Map();
  const doc = {
    createElement: (tag) => new FakeElement(tag),
    addEventListener: (type, fn) => docListeners.set(type, fn),
    removeEventListener: (type) => docListeners.delete(type),
  };
  const { ui, container, events } = setup({ ui: { document: doc } });
  ui.mount(container);
  assert.ok(docListeners.has('talking-pets:features-sheet'), 'sheet-close listener wired');
  ui.openBoard();
  ui.openStudio();
  assert.equal(ui.getState().panelOpen, 'board');
  assert.equal(ui.getState().studioOpen, true);
  // features-sheet.js announces the close transition on the document.
  docListeners.get('talking-pets:features-sheet')({ detail: { open: false } });
  assert.equal(ui.getState().panelOpen, null, 'board panel closed with the sheet');
  assert.equal(ui.getState().studioOpen, false, 'photo booth closed with the sheet');
  assert.deepEqual(
    events.filter((e) => /-(open|close)$/.test(e.type)).map((e) => e.type),
    ['board-open', 'studio-open', 'board-close', 'studio-close'],
    'caller hears every close, so it can dispose sub-UIs and reopen the mic',
  );
  ui.dispose();
  assert.equal(docListeners.has('talking-pets:features-sheet'), false, 'listener removed on dispose');
});

test('replay: 2-minute expiry mid-replay emits replay-end exactly once', () => {
  clearVoiceLastPhrase();
  const { ui, container, timers, events } = setup();
  ui.mount(container);
  let stops = 0;
  ui.setLastPhrase(new Float32Array(100).fill(0.1), () => ({ stop() { stops += 1; } }));
  assert.equal(ui.replay(), true);
  timers.fireTimeouts(); // phrase forgotten while the replay is sounding
  assert.equal(ui.getState().hasLastPhrase, false);
  assert.equal(stops, 1, 'sounding replay stopped at expiry');
  assert.equal(events.filter((e) => e.type === 'replay-end').length, 1,
    'caller told the replay ended, so it can reopen the mic');
  ui.stopAll();
  ui.clearLastPhrase();
  assert.equal(events.filter((e) => e.type === 'replay-end').length, 1, 'no duplicate replay-end');
  clearVoiceLastPhrase();
});

test('voice pick while a replay is talking stops it before the new voice', () => {
  const { ui, container, events } = setup();
  ui.mount(container);
  const handles = [];
  ui.setLastPhrase(null, (effectId) => {
    const handle = { effectId, stops: 0, stop() { this.stops += 1; } };
    handles.push(handle);
    return handle;
  });
  ui.selectEffect('robot');
  assert.deepEqual(handles.map((h) => h.effectId), ['robot']);
  ui.selectEffect('giant');
  assert.equal(handles[0].stops, 1, 'current talking stopped on voice pick');
  assert.deepEqual(handles.map((h) => h.effectId), ['robot', 'giant']);
  const types = events.map((e) => e.type);
  assert.ok(types.indexOf('replay-end') < types.lastIndexOf('replay'),
    'replay-end for the old voice precedes the new replay');
  ui.stopAll();
});

test('bedtime: greeting is announced before it is spoken (hush cannot cut it)', () => {
  const log = [];
  const { ui, container, timers } = setup({ ui: {
    onAction: (event) => log.push(`event:${event.type}`),
    sayLine: (text) => log.push(`say:${text}`),
  } });
  ui.mount(container);
  log.length = 0;
  ui.openBedtime();
  timers.fireTimeouts(); // lullaby auto-start
  const start = log.indexOf('event:bedtime-start');
  const greeting = log.findIndex((entry) => entry.startsWith('say:Time to wind down'));
  assert.ok(start !== -1 && greeting !== -1 && start < greeting,
    `bedtime-start precedes greeting: ${log.join(' | ')}`);
  const songStart = log.indexOf('event:song-start');
  assert.ok(songStart > start,
    `lullaby auto-start follows bedtime-start (mic already shut): ${log.join(' | ')}`);
  ui.closeBedtime();
});

test('bedtime: lullaby stop/end keeps bedtime active for the caller guard', () => {
  const { ui, container, ctx, timers, events } = setup();
  ui.mount(container);
  ui.openBedtime();
  timers.fireTimeouts();
  assert.equal(ui.getState().singing, 'twinkle-twinkle', 'auto-started on open');
  byClass(ui.root, 'features-bedtime-lullaby')[0].click(); // stop
  assert.equal(ui.getState().singing, null);
  assert.equal(ui.getState().bedtime, true, 'still bedtime after lullaby stop');
  assert.ok(events.some((e) => e.type === 'song-stop'));
  // Natural end likewise: bedtime survives the song ending.
  byClass(ui.root, 'features-bedtime-lullaby')[0].click();
  const schedule = scheduleSong('twinkle-twinkle', findPet('cat'), ctx.currentTime + 0.15, { countInBeats: 2 });
  ctx.currentTime = schedule.endTime + 0.1;
  timers.tickAll();
  assert.equal(ui.getState().singing, null);
  assert.equal(ui.getState().bedtime, true, 'still bedtime after lullaby ends');
  assert.ok(events.some((e) => e.type === 'song-end'));
  ui.closeBedtime();
  assert.equal(ui.getState().bedtime, false);
});

test('photo booth: snapshot uses the rendered frame, not a file path', () => {
  const fallbackImg = new FakeElement('img');
  fallbackImg.complete = true;
  fallbackImg.naturalWidth = 571;
  // A stray artwork file path (disconnected, unshipped) must not be used.
  assert.equal(resolveSnapshot('assets/pets/kitten-idle.webp', fallbackImg), fallbackImg);
  assert.equal(resolveSnapshot('data:image/png;base64,AAAA', fallbackImg), 'data:image/png;base64,AAAA');
  assert.equal(resolveSnapshot('blob:https://example.invalid/x', fallbackImg), 'blob:https://example.invalid/x');
  assert.equal(resolveSnapshot(null, fallbackImg), fallbackImg);
  const canvas = new FakeElement('canvas');
  assert.equal(resolveSnapshot(canvas, fallbackImg), canvas, 'drawable objects pass through');

  const { ui, container } = setup({ ui: {
    snapshot: () => resolveSnapshot('assets/pets/kitten-idle.webp', fallbackImg),
  } });
  ui.mount(container);
  ui.openStudio();
  assert.equal(ui.getState().hasSnapshot, true, 'card draws the shipped pet, not the emoji');
  ui.closeStudio();
});

test('photo booth: data-URL snapshot loads before it is drawn', () => {
  const created = [];
  const doc = {
    createElement: (tag) => { const node = new FakeElement(tag); created.push(node); return node; },
    addEventListener() {},
    removeEventListener() {},
  };
  const { ui, container } = setup({ ui: {
    document: doc,
    snapshot: () => 'data:image/png;base64,AAAA',
  } });
  ui.mount(container);
  ui.openStudio();
  assert.equal(ui.getState().hasSnapshot, false, 'not drawn before load');
  const img = created.find((node) => node.tagName === 'IMG');
  assert.ok(img, 'snapshot image created');
  for (const fn of img.listeners.get('load') ?? []) fn();
  assert.equal(ui.getState().hasSnapshot, true, 'drawn once loaded');
  ui.closeStudio();
});

test('photo booth: Save/Share hidden where they cannot work (Android, no plugin)', () => {
  let shareRequests = 0;
  const { ui, container, events } = setup({ ui: {
    allowCardSaveShare: false,
    requestShare: () => { shareRequests += 1; },
  } });
  ui.mount(container);
  ui.openStudio();
  assert.equal(byClass(ui.root, 'features-studio-download')[0].hidden, true);
  assert.equal(byClass(ui.root, 'features-studio-share')[0].hidden, true);
  assert.equal(byClass(ui.root, 'features-studio-note')[0].hidden, false, 'honest note instead');
  assert.equal(ui.downloadCard(), false, 'no fake save');
  assert.equal(ui.shareCard(), false, 'no fake share');
  assert.equal(shareRequests, 0);
  assert.ok(!events.some((e) => e.type === 'card-download' || e.type === 'share-request'));
  assert.match(byClass(ui.root, 'features-status')[0].textContent, /not available in this app yet/);
  ui.closeStudio();

  const web = setup();
  web.ui.mount(web.container);
  web.ui.openStudio();
  assert.equal(byClass(web.ui.root, 'features-studio-download')[0].hidden, false, 'web keeps Save');
  assert.equal(byClass(web.ui.root, 'features-studio-share')[0].hidden, false, 'web keeps Share');
  web.ui.closeStudio();
});

test('captions: Toddler and Calm keep words on screen', () => {
  const { ui, container } = setup({ ui: {
    accessibility: { ageMode: 'toddler', captions: false },
  } });
  ui.mount(container);
  assert.equal(ui.getAccessibility().captions, true, 'saved toddler profile keeps captions');
  ui.showCaption('Hello!');
  const caption = byClass(ui.root, 'features-caption')[0];
  assert.equal(caption.hidden, false);
  assert.match(caption.textContent, /Hello!/);
  assert.equal(ui.setAccessibility({ ageMode: 'calm', captions: false }).captions, true);
  ui.showCaption('Sleepy time');
  assert.equal(caption.hidden, false, 'calm captions stay visible');
  assert.equal(ui.setAccessibility({ ageMode: 'standard', captions: false }).captions, false,
    'standard mode may still turn captions off');
});

test('captions: each line clears after ~5s, reset per line (Toddler/Calm)', () => {
  const { ui, container, timers } = setup({ ui: {
    accessibility: { ageMode: 'toddler', captions: false },
  } });
  ui.mount(container);
  const caption = byClass(ui.root, 'features-caption')[0];
  ui.showCaption('Hello!');
  assert.equal(caption.hidden, false);
  assert.equal(CAPTION_TIMEOUT_MS, 5000);
  assert.deepEqual([...timers.timeouts.values()].map((t) => t.ms), [5000],
    'one ~5s timer armed for the line');
  // A new line replaces the timer rather than inheriting the old
  // line's deadline, so it gets its own full 5s.
  ui.showCaption('Again!');
  assert.match(caption.textContent, /Again!/);
  assert.equal(timers.timeouts.size, 1, 'previous caption timer cleared');
  timers.fireTimeouts();
  assert.equal(caption.hidden, true, 'caption clears itself after the timeout');
  // Calm behaves the same.
  ui.setAccessibility({ ageMode: 'calm', captions: false });
  ui.showCaption('Sleepy time');
  assert.equal(caption.hidden, false);
  timers.fireTimeouts();
  assert.equal(caption.hidden, true);
  // Turning captions off hides at once and leaves no timer behind.
  ui.showCaption('One more');
  ui.setAccessibility({ ageMode: 'standard', captions: false });
  assert.equal(caption.hidden, true);
  assert.equal(timers.timeouts.size, 0);
  ui.dispose();
});

test('photo booth: tall snapshot is padded contain-fit, head not cropped', () => {
  // Unit: the padded canvas has the photo window's aspect (so
  // drawCard's cover-fit cannot crop) and the whole pet sits inside
  // it with padding on every side.
  const draws = [];
  const makeCanvas = () => ({
    width: 0, height: 0,
    getContext: () => ({ drawImage: (...args) => draws.push(args) }),
  });
  const tall = { naturalWidth: 576, naturalHeight: 900 }; // tall pet render
  const padded = padSnapshotForCard(tall, makeCanvas);
  assert.ok(Math.abs(padded.width / padded.height - 774 / 765) < 0.01,
    `padded aspect ${padded.width}x${padded.height} matches the photo window`);
  const [, dx, dy, dw, dh] = draws[0];
  assert.ok(dy >= padded.height * 0.05, `head has top padding (${dy}px), not cut off`);
  assert.ok(dy + dh <= padded.height * 0.95, 'feet inside the frame too');
  assert.ok(dx >= padded.width * 0.05 && dx + dw <= padded.width * 0.95,
    'sides padded, whole pet contained');
  assert.ok(Math.abs(dw / dh - 576 / 900) < 0.01, 'pet not stretched');
  // No canvas available (fake DOM): the original drawable is used.
  assert.equal(padSnapshotForCard(tall, () => ({ getContext: () => null })), tall);
  assert.equal(padSnapshotForCard(null, makeCanvas), null);

  // Integration: drawStudio hands drawCard the padded canvas, not the
  // raw tall snapshot that cover-fit used to crop.
  const fallbackImg = new FakeElement('img');
  fallbackImg.complete = true;
  fallbackImg.naturalWidth = 576;
  fallbackImg.naturalHeight = 900;
  const cardDraws = [];
  const doc = {
    createElement: (tag) => {
      const node = new FakeElement(tag);
      if (tag === 'canvas') {
        node.getContext = () => ({
          fillRect() {}, beginPath() {}, arc() {}, fill() {}, rect() {},
          save() {}, clip() {}, restore() {}, stroke() {}, fillText() {},
          drawImage: (...args) => cardDraws.push(args),
        });
      }
      return node;
    },
    addEventListener() {},
    removeEventListener() {},
  };
  const { ui, container } = setup({ ui: { document: doc, snapshot: () => fallbackImg } });
  ui.mount(container);
  ui.openStudio();
  const intoPad = cardDraws.find(([img]) => img === fallbackImg);
  const ontoCard = cardDraws.find(([img]) => img !== fallbackImg);
  assert.ok(intoPad, 'snapshot drawn into the padded canvas');
  assert.ok(ontoCard, 'padded canvas drawn onto the card');
  assert.ok(Math.abs(ontoCard[0].width / ontoCard[0].height - 774 / 765) < 0.01,
    'card receives the window-aspect padded image');
  assert.ok(intoPad[2] > 0, 'pet top is padded inside it, head in frame');
  ui.closeStudio();
});

test('photo booth: opening scrolls the card into view (QA P2)', () => {
  const { ui, container } = setup();
  ui.mount(container);
  const panel = byClass(ui.root, 'features-studio')[0];
  const scrolls = [];
  panel.scrollIntoView = (opts) => scrolls.push(opts);
  ui.openStudio();
  assert.deepEqual(scrolls, [{ block: 'start', behavior: 'auto' }],
    'card brought into view on open, not left below the sheet fold');
  ui.openStudio(); // already open: no redundant scroll
  assert.equal(scrolls.length, 1);
  ui.closeStudio();
  assert.equal(scrolls.length, 1, 'closing does not scroll');
  ui.openStudio();
  assert.equal(scrolls.length, 2, 'reopening scrolls again');
  ui.closeStudio();
});

test('bedtime: Wake up / manual tap before auto-start cancels it', () => {
  const a = setup();
  a.ui.mount(a.container);
  a.ui.openBedtime();
  a.ui.closeBedtime(); // wake before the 1.2s auto-start
  a.timers.fireTimeouts();
  assert.equal(a.ui.getState().singing, null, 'no lullaby after waking');
  assert.ok(!a.events.some((e) => e.type === 'song-start'));

  const b = setup();
  b.ui.mount(b.container);
  b.ui.openBedtime();
  byClass(b.ui.root, 'features-bedtime-lullaby')[0].click(); // manual start wins
  assert.equal(b.ui.getState().singing, 'twinkle-twinkle');
  b.timers.fireTimeouts();
  assert.equal(b.events.filter((e) => e.type === 'song-start').length, 1,
    'pending auto-start does not restart the song');
  b.ui.closeBedtime();
});
