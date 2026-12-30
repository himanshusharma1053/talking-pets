import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DEFAULTS, readSettings, writeSettings, gateQuestion } from '../js/settings.js';

function memory() {
  const data = {};
  return { getItem: (k) => data[k] ?? null, setItem: (k, v) => (data[k] = v) };
}

test('settings start at the defaults', () => {
  assert.deepEqual(readSettings(memory()), DEFAULTS);
});

test('settings survive a round trip', () => {
  const s = memory();
  writeSettings(s, { mic: false, speech: false, volume: 0.25 });
  assert.deepEqual(readSettings(s), { mic: false, speech: false, volume: 0.25 });
});

test('broken or out-of-range settings fall back safely', () => {
  const s = memory();
  s.setItem('talking-pets-settings', '{not json');
  assert.deepEqual(readSettings(s), DEFAULTS);
  s.setItem('talking-pets-settings', JSON.stringify({ mic: 'no', volume: 7 }));
  assert.deepEqual(readSettings(s), { ...DEFAULTS, volume: 1 });
});

test('a full storage does not throw', () => {
  writeSettings({ setItem() { throw new Error('full'); } }, DEFAULTS);
});

test('the grown-up question is in words and has a two-digit answer', () => {
  for (let i = 0; i < 200; i++) {
    const q = gateQuestion();
    assert.match(q.text, /^[a-z]+ times [a-z]+$/);
    assert.equal(q.answer.length, 2);
  }
  assert.deepEqual(gateQuestion(() => 0), { text: 'three times nine', answer: '27' });
  assert.deepEqual(gateQuestion(() => 0.99), { text: 'nine times nine', answer: '81' });
});

import { parseSavedPaint } from '../js/settings.js';
test('saved paint with colon region names survives save/reload', () => {
  const saved = JSON.stringify({ 'head:fur': '#ff0000', 'body:belly': '#00ff00', 'bad region!': '#0000ff', 'tail:tip': 'red' });
  assert.deepEqual(parseSavedPaint(saved), { 'head:fur': '#ff0000', 'body:belly': '#00ff00' });
  assert.equal(parseSavedPaint('{corrupt'), null);
});

import { createSafeStorage } from '../js/settings.js';

test('safe storage: throwing storage falls back to memory and reports once', () => {
  // Blocked origin: even reading the storage object throws.
  let reports = 0;
  const blocked = createSafeStorage(
    () => { throw new Error('blocked'); },
    () => { reports += 1; },
  );
  blocked.setItem('k', 'v');
  assert.equal(blocked.getItem('k'), 'v');
  blocked.removeItem('k');
  assert.equal(blocked.getItem('k'), null);
  assert.equal(reports, 1, 'fallback reported exactly once, not silently, not per-op');

  // Private browsing: the object exists but every write throws.
  reports = 0;
  const throwing = {
    getItem() { throw new Error('denied'); },
    setItem() { throw new Error('denied'); },
    removeItem() { throw new Error('denied'); },
  };
  const safe = createSafeStorage(() => throwing, () => { reports += 1; });
  safe.setItem('a', 42);
  assert.equal(safe.getItem('a'), '42', 'values are stringified like localStorage');
  safe.removeItem('a');
  assert.equal(safe.getItem('a'), null);
  assert.equal(reports, 1);
});

test('safe storage: healthy storage passes through; breaking later keeps saving', () => {
  const data = new Map();
  let full = false;
  const real = {
    getItem: (k) => data.get(k) ?? null,
    setItem(k, v) { if (full) throw new Error('full'); data.set(k, String(v)); },
    removeItem: (k) => data.delete(k),
  };
  let reports = 0;
  const safe = createSafeStorage(() => real, () => { reports += 1; });
  safe.setItem('x', '1');
  assert.equal(data.get('x'), '1', 'written to the real storage');
  assert.equal(safe.getItem('x'), '1');
  assert.equal(reports, 0);
  // Disk fills mid-visit: the save must land in memory, not throw or vanish.
  full = true;
  safe.setItem('x', '2');
  assert.equal(safe.getItem('x'), '2', 'memory copy wins after storage breaks');
  assert.equal(reports, 1);
  safe.removeItem('x');
  assert.equal(safe.getItem('x'), null);
});

test('safe storage: a failed save is flushed once storage recovers', () => {
  const data = new Map([['old', 'stale']]);
  let full = true;
  const real = {
    getItem: (k) => data.get(k) ?? null,
    setItem(k, v) { if (full) throw new Error('full'); data.set(k, String(v)); },
    removeItem(k) { if (full) throw new Error('full'); data.delete(k); },
  };
  let reports = 0;
  const safe = createSafeStorage(() => real, () => { reports += 1; });
  safe.setItem('x', '2'); // cannot land yet; kept pending, still readable
  safe.removeItem('old'); // tombstone: stale real copy must not resurrect
  assert.equal(safe.getItem('x'), '2');
  assert.equal(safe.getItem('old'), null);
  assert.equal(data.get('old'), 'stale', 'not yet flushed');
  // Storage recovers (quota freed): the next operation flushes pending
  // writes and the removal, instead of stranding them in memory.
  full = false;
  assert.equal(safe.getItem('x'), '2');
  assert.equal(data.get('x'), '2', 'pending save landed in real storage');
  assert.equal(data.has('old'), false, 'pending removal landed too');
  // And saves go straight through again from then on.
  safe.setItem('y', '3');
  assert.equal(data.get('y'), '3');
  assert.equal(reports, 1, 'fallback still reported exactly once');
});

test('safe storage: blocked-then-unblocked origin recovers and migrates', () => {
  const data = new Map([['talking-pets:best:simon', '7']]);
  let blocked = true;
  const real = {
    getItem: (k) => data.get(k) ?? null,
    setItem: (k, v) => data.set(k, String(v)),
    removeItem: (k) => data.delete(k),
  };
  const safe = createSafeStorage(
    () => { if (blocked) throw new Error('blocked'); return real; },
    () => {},
  );
  safe.setItem('k', 'v');
  blocked = false;
  assert.equal(safe.getItem('k'), 'v');
  assert.equal(data.get('k'), 'v', 'save made while blocked landed after recovery');
  assert.equal(data.get('talking-pets:best:copy-me'), '7', 'legacy best migrated on recovery');
  assert.equal(data.has('talking-pets:best:simon'), false);
});

import { migrateLegacyBestScores } from '../js/settings.js';
test('copy-me best score migrates from the legacy simon id, keeping the higher', () => {
  const store = (entries) => {
    const data = new Map(Object.entries(entries));
    return {
      data,
      getItem: (k) => data.get(k) ?? null,
      setItem: (k, v) => data.set(k, String(v)),
      removeItem: (k) => data.delete(k),
    };
  };
  // Legacy only: carried over, legacy key removed.
  let s = store({ 'talking-pets:best:simon': '12' });
  migrateLegacyBestScores(s);
  assert.equal(s.data.get('talking-pets:best:copy-me'), '12');
  assert.equal(s.data.has('talking-pets:best:simon'), false);
  // Both: the higher best wins either way round.
  s = store({ 'talking-pets:best:simon': '5', 'talking-pets:best:copy-me': '9' });
  migrateLegacyBestScores(s);
  assert.equal(s.data.get('talking-pets:best:copy-me'), '9');
  s = store({ 'talking-pets:best:simon': '9', 'talking-pets:best:copy-me': '5' });
  migrateLegacyBestScores(s);
  assert.equal(s.data.get('talking-pets:best:copy-me'), '9');
  // Corrupt legacy never clobbers a real best; nothing to migrate is a no-op.
  s = store({ 'talking-pets:best:simon': 'banana', 'talking-pets:best:copy-me': '4' });
  migrateLegacyBestScores(s);
  assert.equal(s.data.get('talking-pets:best:copy-me'), '4');
  s = store({});
  migrateLegacyBestScores(s);
  assert.equal(s.data.size, 0);
  // Startup wiring: creating the app storage migrates without app.js help.
  s = store({ 'talking-pets:best:simon': '3' });
  const safe = createSafeStorage(() => s, () => {});
  assert.equal(safe.getItem('talking-pets:best:copy-me'), '3');
  assert.equal(s.data.has('talking-pets:best:simon'), false);
  // A failed migration write leaves the legacy score in place to retry.
  const failing = store({ 'talking-pets:best:simon': '8' });
  failing.setItem = () => { throw new Error('full'); };
  assert.throws(() => migrateLegacyBestScores(failing));
  assert.equal(failing.data.get('talking-pets:best:simon'), '8');
});

test('writeSettings reports a refused save instead of swallowing it', () => {
  const warnings = [];
  const original = console.warn;
  console.warn = (...args) => warnings.push(args);
  try {
    assert.equal(writeSettings({ setItem() { throw new Error('full'); } }, DEFAULTS), false);
    assert.equal(writeSettings(memory(), DEFAULTS), true);
  } finally {
    console.warn = original;
  }
  assert.equal(warnings.length, 1);
});

test('safe storage: broken writes still read pre-existing non-pending keys', () => {
  // Disk full from the start: every write/probe throws, reads work.
  // Values saved before it broke must stay visible; only pending
  // writes/tombstones shadow the real copy.
  const data = new Map([['settings', 'kept'], ['outfit', 'crown'], ['gone', 'stale']]);
  const real = {
    getItem: (k) => data.get(k) ?? null,
    setItem() { throw new Error('full'); },
    removeItem() { throw new Error('full'); },
  };
  let reports = 0;
  const safe = createSafeStorage(() => real, () => { reports += 1; });
  assert.equal(safe.getItem('settings'), 'kept', 'non-pending key reads through broken storage');
  assert.equal(safe.getItem('missing'), null);
  safe.setItem('settings', 'new'); // pending: shadows the real copy
  assert.equal(safe.getItem('settings'), 'new');
  assert.equal(safe.getItem('outfit'), 'crown', 'other keys still read from real storage');
  safe.removeItem('gone'); // tombstone: stale real copy must not win
  assert.equal(safe.getItem('gone'), null);
  assert.equal(data.get('gone'), 'stale', 'removal not yet flushed');
  assert.equal(reports, 1, 'fallback reported exactly once');
});
