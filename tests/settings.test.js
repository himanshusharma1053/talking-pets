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
