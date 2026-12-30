import test from 'node:test';
import assert from 'node:assert/strict';
import { createFeaturesUI } from '../js/features-ui.js';
import { VOICE_EFFECTS } from '../js/effects.js';
import { SONGS, scheduleSong } from '../js/songs.js';
import { STORAGE_KEY as PROGRESS_KEY, parseProfile } from '../js/progress.js';
import { NEEDS_STORAGE_KEY, createNeeds } from '../js/needs.js';
import { findPet } from '../js/pets.js';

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
  let nextId = 1;
  return {
    intervals,
    setInterval: (fn, ms) => { const id = nextId++; intervals.set(id, { fn, ms }); return id; },
    clearInterval: (id) => intervals.delete(id),
    tickAll: () => { for (const { fn } of [...intervals.values()]) fn(); },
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
  assert.equal(replay.disabled, true, 'nothing to replay yet');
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
  assert.equal(replay.disabled, true);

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
    [{ type: 'song', songId: 'twinkle-twinkle', needsAudio: true }],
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
