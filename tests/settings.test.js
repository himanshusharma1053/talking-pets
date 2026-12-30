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
