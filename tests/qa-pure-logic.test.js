// QA edge-case coverage for the pure-logic modules: boundary values,
// hostile saved data, and cross-module invariants that the per-module
// suites do not pin down. Everything imported here is safe in Node
// (no browser APIs are touched at import time).
import test from 'node:test';
import assert from 'node:assert/strict';
import { PETS, findPet } from '../js/pets.js';
import { STATES, nextState, micOpen } from '../js/state.js';
import { DEFAULTS, readSettings, writeSettings, gateQuestion } from '../js/settings.js';
import { VoiceDetector, rms, joinChunks } from '../js/vad.js';
import {
  ACTIONS, REACTIONS, GAMES, GAME_LINES, CUES, FREE_PLAY, SCENES,
  headPoke, pickLine, scoreLine, ribbonText, DIZZY_WINDOW_MS,
} from '../js/actions.js';
import {
  BOXING, SWING, CATCH, POP, PENALTY, PIANO, SCALE, TUNES, HIDE, COPY_ME,
  MATCH, FACES, PALETTE, WARDROBE, SLOTS, BATH,
  cleanOutfit, createPaint, createDress, newRecord,
} from '../js/games.js';
import { RECORDINGS } from '../js/sounds.js';

// ---------- pets ----------

test('qa: findPet never throws on junk ids and always returns a real pet', () => {
  for (const id of [undefined, null, '', 'CAT', ' cat ', 42, {}, []]) {
    assert.equal(findPet(id), PETS[0], String(id));
  }
  for (const pet of PETS) assert.equal(findPet(pet.id), pet);
});

test('qa: pet ids are url/storage-safe slugs and kinds/emoji are unique', () => {
  for (const pet of PETS) assert.match(pet.id, /^[a-z]+$/, pet.id);
  assert.equal(new Set(PETS.map((p) => p.kind)).size, PETS.length);
  assert.equal(new Set(PETS.map((p) => p.emoji)).size, PETS.length);
  assert.equal(new Set(PETS.map((p) => p.food)).size, PETS.length);
});

test('qa: every pet colour (including optional feet) is a hex colour and voice wave is real', () => {
  const waves = ['sine', 'square', 'sawtooth', 'triangle'];
  for (const pet of PETS) {
    assert.ok(waves.includes(pet.voice.wave), `${pet.id} wave`);
    assert.ok(pet.blurb.length > 0, pet.id);
    for (const [part, colour] of Object.entries(pet.colors)) {
      assert.match(colour, /^#[0-9a-f]{6}$/i, `${pet.id} ${part}`);
    }
  }
});

// ---------- state ----------

test('qa: unknown events are ignored from every state', () => {
  for (const state of STATES) {
    for (const event of ['bogus', '', undefined, null]) {
      assert.equal(nextState(state, event), null, `${state}/${event}`);
    }
  }
  assert.equal(new Set(STATES).size, STATES.length);
});

test('qa: sleep and play interrupt timed activities, mic stays shut outside idle/listening', () => {
  for (const state of ['listening', 'talking', 'reacting', 'acting', 'playing']) {
    assert.equal(nextState(state, 'sleep'), 'sleeping', state);
  }
  assert.equal(nextState('playing', 'play'), 'playing'); // restart
  assert.equal(nextState('playing', 'act'), 'acting');
  assert.equal(nextState('listening', 'done'), null);
  assert.equal(nextState('listening', 'tap'), 'reacting');
  for (const state of [...STATES, 'bogus', undefined]) {
    assert.equal(micOpen(state), state === 'idle' || state === 'listening', String(state));
  }
});

// ---------- settings ----------

const storageOf = (value) => ({ getItem: () => value, setItem() {} });

test('qa: settings tolerate non-object JSON and a throwing storage', () => {
  for (const saved of ['null', '5', '"x"', 'true', '[]', '{broken']) {
    assert.deepEqual(readSettings(storageOf(saved)), DEFAULTS, saved);
  }
  const throwing = { getItem() { throw new Error('blocked'); }, setItem() {} };
  assert.deepEqual(readSettings(throwing), DEFAULTS);
});

test('qa: settings clamp volume, drop unknown keys and keep valid booleans', () => {
  const read = (obj) => readSettings(storageOf(JSON.stringify(obj)));
  assert.equal(read({ volume: -3 }).volume, 0);
  assert.equal(read({ volume: 0 }).volume, 0);
  assert.equal(read({ volume: 1 }).volume, 1);
  assert.equal(read({ volume: 'loud' }).volume, DEFAULTS.volume);
  assert.deepEqual(read({ mic: false, speech: true, volume: 0.5, extra: 'x' }),
    { mic: false, speech: true, volume: 0.5 });
  assert.ok(Object.isFrozen(DEFAULTS));
});

test('qa: writeSettings writes one JSON value under the settings key', () => {
  const writes = [];
  writeSettings({ setItem: (k, v) => writes.push([k, v]) }, { mic: true, speech: false, volume: 0.3 });
  assert.equal(writes.length, 1);
  assert.equal(writes[0][0], 'talking-pets-settings');
  assert.deepEqual(JSON.parse(writes[0][1]), { mic: true, speech: false, volume: 0.3 });
});

test('qa: every gate question multiplies out to its answer', () => {
  const words = ['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine'];
  // Sweep the injected random across its whole range, in pairs.
  for (let i = 0; i < 49; i++) {
    const seq = [(i % 7) / 7, Math.floor(i / 7) / 7];
    let at = 0;
    const q = gateQuestion(() => seq[at++ % seq.length]);
    const [a, , b] = q.text.split(' ');
    assert.equal(Number(q.answer), words.indexOf(a) * words.indexOf(b), q.text);
    assert.ok(words.indexOf(a) >= 3 && words.indexOf(b) >= 3, q.text);
  }
});

// ---------- vad ----------

test('qa: detector can start a second utterance after the first ends', () => {
  const d = new VoiceDetector();
  const feed = (level, ms) => {
    const events = [];
    for (let t = 0; t < ms; t += 20) { const e = d.process(level, 20); if (e) events.push(e); }
    return events;
  };
  assert.deepEqual(feed(0.2, 600), ['start']);
  assert.deepEqual(feed(0.001, 1000), ['end']);
  assert.deepEqual(feed(0.2, 600), ['start']);
  assert.deepEqual(feed(0.001, 1000), ['end']);
});

test('qa: detector threshold never drops below the configured minimum', () => {
  const d = new VoiceDetector({ minThreshold: 0.05 });
  for (let t = 0; t < 5000; t += 20) d.process(0, 20);
  assert.ok(d.threshold >= 0.05, String(d.threshold));
  assert.equal(d.process(0.049, 20), null);
});

test('qa: reset keeps the learned noise floor', () => {
  const d = new VoiceDetector();
  for (let t = 0; t < 5000; t += 20) d.process(0.015, 20);
  const learned = d.threshold;
  d.reset();
  assert.equal(d.threshold, learned);
});

test('qa: rms of a constant signal is its magnitude, sign aside', () => {
  assert.equal(rms(new Float32Array([1, 1, 1, 1])), 1);
  assert.equal(rms(new Float32Array([-0.25, -0.25])), 0.25);
  assert.ok(Math.abs(rms(new Float32Array([3, 4])) - Math.sqrt(12.5)) < 1e-12);
});

test('qa: joinChunks handles empty input and exact trims without mutating chunks', () => {
  assert.deepEqual([...joinChunks([], 48000)], []);
  assert.deepEqual([...joinChunks([new Float32Array(0), new Float32Array([7])], 48000)], [7]);
  const chunks = [new Float32Array([1, 2]), new Float32Array([3, 4])];
  assert.deepEqual([...joinChunks(chunks, 1000, 4)], []);
  assert.deepEqual([...chunks[0]], [1, 2]);
  assert.deepEqual([...chunks[1]], [3, 4]);
});

// ---------- actions ----------

test('qa: every timed cue lands inside its action', () => {
  for (const bite of CUES.bites) assert.ok(bite * 1000 < ACTIONS.feed.ms, `bite ${bite}`);
  assert.ok(CUES.gulp * 1000 < ACTIONS.feed.ms);
  assert.ok(CUES.burp * 1000 < ACTIONS.milk.ms);
  const bites = [...CUES.bites].sort((a, b) => a - b);
  assert.deepEqual(CUES.bites, bites); // bites happen in order
});

test('qa: all spoken lines are non-empty strings', () => {
  const groups = [
    ...Object.values(ACTIONS), ...Object.values(REACTIONS), ...Object.values(GAMES),
  ].map((entry) => entry.say);
  groups.push(...Object.values(GAME_LINES).filter(Array.isArray));
  for (const lines of groups) {
    assert.ok(lines.length > 0);
    for (const line of lines) assert.ok(typeof line === 'string' && line.trim().length > 0, line);
  }
  for (const word of Object.values(GAME_LINES.parts)) assert.ok(word.length > 0);
});

test('qa: score and ribbon wording at zero, one and record scores', () => {
  assert.equal(scoreLine(0, true), "Let's try again!");
  assert.equal(scoreLine(1, true), '1 star! A new record!');
  assert.equal(ribbonText(0, true), 'Have another go!');
  assert.equal(ribbonText(1, false), 'Well played!');
});

test('qa: headPoke window boundary is exclusive and input is not mutated', () => {
  const recent = [0, 100];
  const atEdge = headPoke(recent, DIZZY_WINDOW_MS); // first poke exactly expires
  assert.equal(atEdge.zone, 'head');
  assert.deepEqual(recent, [0, 100]);
  assert.equal(headPoke([0, 100], DIZZY_WINDOW_MS - 1).zone, 'dizzy');
});

test('qa: pickLine with a single line always returns it', () => {
  for (const r of [0, 0.5, 0.999999]) assert.equal(pickLine(['only'], r), 'only');
});

test('qa: free-play games have no scene timer pressure and scenes name real games', () => {
  for (const name of FREE_PLAY) assert.ok(name in GAMES, name);
  for (const game of Object.keys(SCENES)) assert.ok(game in GAMES, game);
});

// ---------- games helpers ----------

test('qa: newRecord needs a positive score that beats the best', () => {
  assert.equal(newRecord(0, 0), false);
  assert.equal(newRecord(5, 5), false);
  assert.equal(newRecord(6, 5), true);
  assert.equal(newRecord(1, undefined), true);
  assert.equal(newRecord(1, null), true);
  assert.equal(newRecord(-1, 0), false);
});

test('qa: cleanOutfit survives junk saved data and drops unknown slots', () => {
  const empty = { head: null, eyes: null, neck: null };
  for (const saved of [undefined, null, 'crown', 42, [], { head: 42 }]) {
    assert.deepEqual(cleanOutfit(saved), empty, JSON.stringify(saved));
  }
  assert.deepEqual(
    cleanOutfit({ head: 'crown', eyes: 'shades', neck: 'cape', feet: 'shoes' }),
    { head: 'crown', eyes: 'shades', neck: 'cape' },
  );
  // An item in the wrong slot is refused.
  assert.deepEqual(cleanOutfit({ head: 'shades' }), empty);
});

test('qa: paint only accepts palette colours and counts strokes', () => {
  const paint = createPaint();
  assert.equal(paint.state.color, PALETTE[0]);
  paint.choose('#123456');
  assert.equal(paint.state.color, PALETTE[0]);
  paint.choose(PALETTE[3]);
  assert.equal(paint.state.color, PALETTE[3]);
  paint.stroke(); paint.stroke();
  assert.equal(paint.state.strokes, 2);
  assert.deepEqual(paint.update(10), []); // free play never ends on a clock
});

test('qa: dress refuses unknown drawers and items from other drawers', () => {
  const dress = createDress();
  dress.choose('feet');
  assert.equal(dress.state.slot, 'head');
  assert.equal(dress.wear('shades'), null); // eyes item while head drawer is open
  assert.equal(dress.state.changes, 0);
  assert.deepEqual(dress.update(10), []);
});

test('qa: wardrobe slots, ids and icons are consistent and unique', () => {
  assert.deepEqual(SLOTS.map(([slot]) => slot).sort(), Object.keys(WARDROBE).sort());
  for (const [slot, items] of Object.entries(WARDROBE)) {
    assert.ok(items.length > 0, slot);
    assert.equal(new Set(items.map((i) => i.id)).size, items.length, slot);
    for (const item of items) {
      assert.match(item.id, /^[a-z]+$/, item.id);
      assert.ok(item.icon.length > 0, item.id);
    }
  }
});

test('qa: game tuning constants are sane', () => {
  for (const cfg of [BOXING, SWING, CATCH, POP, PENALTY, PIANO, HIDE, COPY_ME, MATCH]) {
    assert.ok(cfg.seconds > 0 && cfg.seconds <= 120, JSON.stringify(cfg));
  }
  assert.ok(BOXING.minLife < BOXING.startLife);
  assert.ok(SWING.starAngle < SWING.bellAngle && SWING.bellAngle <= SWING.maxAngle);
  assert.ok(CATCH.range <= CATCH.spread);
  assert.ok(POP.pool > 0 && POP.goldenChance > 0 && POP.goldenChance < 1);
  assert.ok(MATCH.firstPairs < MATCH.maxPairs && MATCH.maxPairs <= FACES.length);
  assert.equal(new Set(FACES).size, FACES.length);
  assert.deepEqual([...FACES].sort(), PETS.map((p) => p.emoji).sort());
  assert.equal(new Set(PALETTE).size, PALETTE.length);
  for (const colour of PALETTE) assert.match(colour, /^#[0-9a-f]{6}$/i, colour);
  assert.deepEqual(BATH.tools, ['soap', 'shower', 'towel']);
});

test('qa: piano scale rises and every tune note is a real key', () => {
  assert.equal(SCALE.length, PIANO.keys);
  for (let i = 1; i < SCALE.length; i++) assert.ok(SCALE[i] > SCALE[i - 1]);
  // Roughly an octave: top key about double the bottom.
  assert.ok(Math.abs(SCALE.at(-1) / SCALE[0] - 2) < 0.01);
  for (const tune of TUNES) {
    assert.ok(tune.length > 0);
    for (const key of tune) assert.ok(Number.isInteger(key) && key >= 0 && key < PIANO.keys);
  }
  for (const part of COPY_ME.parts) assert.ok(part in GAME_LINES.parts, part);
});

// ---------- sounds ----------

test('qa: recording names are fetch-safe and take counts are positive', () => {
  let total = 0;
  for (const [name, takes] of Object.entries(RECORDINGS)) {
    assert.match(name, /^[a-z]+$/, name);
    assert.ok(Number.isInteger(takes) && takes >= 1 && takes <= 5, name);
    total += takes;
  }
  assert.ok(total >= 10);
});
