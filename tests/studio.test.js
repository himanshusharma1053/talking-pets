import test from 'node:test';
import assert from 'node:assert/strict';
import {
  FRAMES, BACKGROUNDS, STICKERS, CARD_TEXTS, MAX_STICKERS,
  sanitiseSelection, toggleSticker, resolveCardText, cardFilename,
  cardLayout, drawCard, LULLABY_SONG_ID, BEDTIME_TIMERS,
  sanitiseBedtimeMinutes, breathingAt, bedtimeState, formatCountdown,
  AGE_MODES, DEFAULT_A11Y, applyAgeMode, parseA11y, serializeA11y, a11yClasses,
} from '../js/studio.js';
import { SONGS } from '../js/songs.js';

test('studio: catalogues have unique ids and safe defaults', () => {
  for (const list of [FRAMES, BACKGROUNDS, STICKERS, CARD_TEXTS, AGE_MODES]) {
    assert.equal(new Set(list.map((i) => i.id)).size, list.length);
    for (const item of list) assert.ok(item.label);
  }
  assert.deepEqual(sanitiseSelection(null), {
    frame: 'rainbow', background: 'sky', stickers: ['star', 'heart'], text: 'hello',
  });
  assert.deepEqual(sanitiseSelection({ frame: 'nope', background: 7, stickers: ['star', 'star', 'evil'], text: 'x' }), {
    frame: 'rainbow', background: 'sky', stickers: ['star'], text: 'hello',
  });
});

test('studio: sticker toggling caps at MAX_STICKERS, dropping the oldest', () => {
  let sel = sanitiseSelection({ stickers: [] });
  for (const id of ['star', 'heart', 'paw', 'music', 'flower']) sel = toggleSticker(sel, id);
  assert.equal(sel.stickers.length, MAX_STICKERS);
  assert.deepEqual(sel.stickers, ['heart', 'paw', 'music', 'flower']);
  sel = toggleSticker(sel, 'paw');
  assert.deepEqual(sel.stickers, ['heart', 'music', 'flower']);
  assert.deepEqual(toggleSticker(sel, 'not-a-sticker'), sel);
});

test('studio: card words name the pet and filenames are safe', () => {
  assert.equal(resolveCardText('hello', 'Miso'), 'Hello from Miso!');
  assert.equal(resolveCardText('none', 'Miso'), '');
  assert.equal(resolveCardText('bogus', ''), 'Hello from your pet!');
  assert.equal(cardFilename('Miso the Cat!'), 'talking-pets-miso-the-cat-card.png');
  assert.equal(cardFilename('../../etc'), 'talking-pets-etc-card.png');
});

test('studio: layout keeps the photo and stickers inside the card', () => {
  const L = cardLayout(900, 1125);
  assert.ok(L.photo.x > 0 && L.photo.x + L.photo.w < 900);
  assert.ok(L.photo.y + L.photo.h < L.titleY && L.titleY < L.textY && L.textY < 1125);
  assert.equal(L.stickerSlots.length, MAX_STICKERS);
  for (const slot of L.stickerSlots) {
    assert.ok(slot.x > L.photo.x && slot.x < L.photo.x + L.photo.w);
    assert.ok(slot.y > L.photo.y && slot.y < L.photo.y + L.photo.h);
  }
});

function fakeCtx() {
  const calls = [];
  const ctx = { calls };
  for (const name of ['fillRect', 'beginPath', 'arc', 'ellipse', 'fill', 'rect', 'clip', 'save', 'restore', 'stroke', 'drawImage', 'fillText']) {
    ctx[name] = (...args) => calls.push([name, ...args]);
  }
  ctx.createLinearGradient = () => ({ addColorStop: (...a) => calls.push(['addColorStop', ...a]) });
  return ctx;
}

test('studio: drawCard composites snapshot, stickers and words', () => {
  const ctx = fakeCtx();
  const image = { width: 400, height: 300 };
  const result = drawCard(ctx, {
    selection: { frame: 'berry', background: 'night', stickers: ['star', 'paw'], text: 'love' },
    petName: 'Miso', petEmoji: '🐱', image,
  });
  assert.equal(result.words, 'Miso loves you!');
  const drawn = ctx.calls.filter(([n]) => n === 'drawImage');
  assert.equal(drawn.length, 1);
  assert.equal(drawn[0][1], image);
  const texts = ctx.calls.filter(([n]) => n === 'fillText').map(([, t]) => t);
  assert.ok(texts.includes('⭐') && texts.includes('🐾'));
  assert.ok(texts.includes('Miso') && texts.includes('Miso loves you!'));
});

test('studio: drawCard falls back to an emoji-free neutral silhouette without a snapshot', () => {
  const ctx = fakeCtx();
  // petEmoji is passed by older callers and must be ignored: the
  // portrait is the neutral placeholder silhouette, never an emoji.
  drawCard(ctx, { selection: {}, petName: 'Clover', petEmoji: '🐰', image: null });
  assert.equal(ctx.calls.some(([n]) => n === 'drawImage'), false);
  const texts = ctx.calls.filter(([n]) => n === 'fillText').map(([, t]) => t);
  assert.ok(!texts.includes('🐰') && !texts.includes('🐾'),
    `no emoji portrait in ${JSON.stringify(texts)}`);
  // Head and body ellipses, inside the photo window.
  const ellipses = ctx.calls.filter(([n]) => n === 'ellipse');
  assert.equal(ellipses.length, 2);
  const { photo } = cardLayout();
  for (const [, cx, cy, rx, ry] of ellipses) {
    assert.ok(cx - rx >= photo.x && cx + rx <= photo.x + photo.w);
    assert.ok(cy - ry >= photo.y && cy + ry <= photo.y + photo.h);
  }
});

test('bedtime: lullaby reuses a real song and timers are sanitised', () => {
  assert.ok(SONGS.some((s) => s.id === LULLABY_SONG_ID));
  assert.deepEqual(BEDTIME_TIMERS.map((t) => t.minutes), [0, 1, 3, 5, 10]);
  assert.equal(sanitiseBedtimeMinutes(5), 5);
  assert.equal(sanitiseBedtimeMinutes(999), 0);
  assert.equal(sanitiseBedtimeMinutes('3'), 3);
});

test('bedtime: breathing is slow, labelled and bounded', () => {
  assert.deepEqual(breathingAt(0), { phase: 'in', label: 'Breathe in…', scale: 1 });
  assert.equal(breathingAt(4000).phase, 'out');
  assert.ok(Math.abs(breathingAt(4000).scale - 1.18) < 1e-9);
  assert.equal(breathingAt(8000).phase, 'in');
  for (let ms = 0; ms < 16000; ms += 250) {
    const b = breathingAt(ms);
    assert.ok(b.scale >= 1 && b.scale <= 1.18);
  }
});

test('bedtime: sleep timer counts down and finishes gently', () => {
  assert.deepEqual(bedtimeState(1000, 1, 1000), { active: true, remainingSec: 60, done: false });
  assert.deepEqual(bedtimeState(1000, 1, 61000), { active: false, remainingSec: 0, done: true });
  assert.deepEqual(bedtimeState(1000, 0, 999999), { active: false, remainingSec: 0, done: false });
  assert.equal(formatCountdown(65), '1:05');
  assert.equal(formatCountdown(-3), '0:00');
});

test('accessibility: age modes preset the toggles', () => {
  assert.deepEqual(applyAgeMode('standard'), DEFAULT_A11Y);
  assert.deepEqual(applyAgeMode('toddler'), {
    ageMode: 'toddler', bigButtons: true, highContrast: false, reducedMotion: true, captions: true,
  });
  assert.equal(applyAgeMode('calm').reducedMotion, true);
  assert.deepEqual(applyAgeMode('bogus'), DEFAULT_A11Y);
});

test('accessibility: settings round-trip and heal when corrupt', () => {
  const a11y = { ageMode: 'calm', bigButtons: true, highContrast: true, reducedMotion: false, captions: true };
  assert.deepEqual(parseA11y(serializeA11y(a11y)), a11y);
  assert.deepEqual(parseA11y('not json'), DEFAULT_A11Y);
  assert.deepEqual(parseA11y('{"bigButtons":"yes","ageMode":42}'), DEFAULT_A11Y);
  assert.deepEqual(a11yClasses(a11y), ['a11y-big-buttons', 'a11y-high-contrast', 'a11y-captions']);
  assert.deepEqual(a11yClasses(DEFAULT_A11Y), []);
});
