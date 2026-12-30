// Pure-helper tests for playtime-ui.js (QA 30 Dec 2026): star farming
// via Finish/Play again, idle Pet Run, Hoop auto-win defaults, and the
// drawn pet matching the chosen pet. DOM behaviour is covered by the
// Chromium smoke; these pin the rules that decide wallet stars.
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  starsFor, earnedStarsFor, earlyFinishThreshold, petInfoFor, HOOP_DEFAULT_AIM,
} from '../js/playtime-ui.js';
import { createHoops, createRunner } from '../js/playtime-games.js';

test('Finish at once earns no stars in any game (no Finish/Play-again farming)', () => {
  for (const id of ['stack', 'runner', 'slice', 'maze', 'match3', 'fishing',
    'race', 'bowling', 'hoops', 'rings', 'balloons']) {
    assert.equal(
      earnedStarsFor(id, { score: 0, target: 120 }, { finishedEarly: true, inputs: 0 }),
      0, id);
  }
  // A little score is still not enough for an early Finish to pay out.
  assert.equal(earnedStarsFor('hoops', { score: 2 }, { finishedEarly: true, inputs: 1 }), 0);
  assert.equal(earnedStarsFor('match3', { score: 30, target: 120 },
    { finishedEarly: true, inputs: 1 }), 0);
  assert.ok(earlyFinishThreshold('match3', { target: 120 }) > 30);
});

test('real play earns stars, early or natural', () => {
  assert.equal(earnedStarsFor('hoops', { score: 4 }, { finishedEarly: true, inputs: 2 }), 1);
  assert.equal(earnedStarsFor('match3', { score: 60, target: 120 },
    { finishedEarly: true, inputs: 3 }), 1);
  assert.equal(earnedStarsFor('stack', { score: 16 }, { inputs: 12 }), 3);
  assert.equal(earnedStarsFor('race', { score: 30, medal: 'gold' }, { inputs: 40 }), 3);
  // Natural finish with no score at all pays nothing.
  assert.equal(earnedStarsFor('slice', { score: 0 }, { inputs: 0 }), 0);
  assert.equal(starsFor('stack', { score: 16 }), 3);
});

test('Pet Run left idle earns no stars however far it runs itself', () => {
  const game = createRunner({ difficulty: 'easy', seed: 7 });
  for (let t = 0; t < 3000 && !game.state.over; t++) game.update(0.02);
  assert.ok(game.state.over);
  assert.ok(game.state.score > 25, `idle score ${game.state.score} would rate 2 stars`);
  assert.equal(earnedStarsFor('runner', game.state, { inputs: 0 }), 0);
  assert.equal(earnedStarsFor('runner', game.state, { inputs: 2 }), 0);
  assert.ok(earnedStarsFor('runner', game.state, { inputs: 9 }) >= 1);
});

test('Hoop default aim is not an auto-win on any band', () => {
  for (const difficulty of ['gentle', 'easy', 'challenge']) {
    let baskets = 0;
    let shots = 0;
    for (let seed = 1; seed <= 20; seed++) {
      const game = createHoops({ difficulty, seed });
      for (let shot = 0; shot < 10; shot++) {
        game.throwBall(HOOP_DEFAULT_AIM.angle, HOOP_DEFAULT_AIM.power / 100);
        shots += 1;
        for (let t = 0; t < 300 && game.state.phase !== 'ready' && !game.state.over; t++) {
          game.update(0.016);
        }
      }
      baskets += game.state.baskets;
    }
    assert.ok(baskets < shots / 2, `${difficulty}: ${baskets}/${shots} default baskets`);
  }
});

test('drawn pet matches the chosen pet; rival never matches it', () => {
  assert.deepEqual(
    (({ name, emoji, rivalEmoji }) => ({ name, emoji, rivalEmoji }))(
      petInfoFor({ pet: { id: 'cat', name: 'Miso', kind: 'Cat', emoji: '🐱' } })),
    { name: 'Miso', emoji: '🐱', rivalEmoji: '🐶' });
  assert.equal(petInfoFor({ pet: { id: 'bunny', name: 'Clover' } }).emoji, '🐰');
  assert.equal(petInfoFor({ petId: 'penguin', petName: 'Pebble' }).emoji, '🐧');
  assert.equal(petInfoFor({ petEmoji: '🦊', petName: 'Rusty' }).emoji, '🦊');
  assert.equal(petInfoFor({}).emoji, '🐶');
  assert.equal(petInfoFor({}).name, 'your pet');
});

// ---------- Sideways / small-portrait layout (Builder A, 30 Dec 2026) ----------

import { PLAYTIME_UI_CSS, tileFontSize } from '../js/playtime-ui.js';

test('Treat Match emoji scales with the stage, capped on big screens', () => {
  assert.equal(tileFontSize(6), 'min(2.42rem, 12.0cqw)');
  assert.equal(tileFontSize(4), 'min(2.60rem, 18.0cqw)');
  assert.equal(tileFontSize(7), 'min(2.07rem, 10.3cqw)');
  // At the 306px landscape stage a 6-wide tile is 51px; 12cqw = 37px
  // emoji fits inside it (the old fixed 2.42rem overflowed ~32px tiles).
  assert.ok(306 * 0.12 < 306 / 6);
  assert.match(PLAYTIME_UI_CSS, /\.play-stage\{[^}]*container-type:inline-size/);
});

test('landscape: controls beside the stage, stage sized by height', () => {
  assert.match(PLAYTIME_UI_CSS, /grid-template-columns:minmax\(280px,350px\) minmax\(0,1fr\)/);
  assert.match(PLAYTIME_UI_CSS, /\.play-game-view>\.play-stage\{grid-column:2;grid-row:1\/-1/);
  // ~408x306 stage at 390px tall; Treat Match 306 square (~51px tiles).
  assert.match(PLAYTIME_UI_CSS, /\.play-stage\{width:min\(100%,calc\(\(100dvh - 84px\)\*4\/3\)\)/);
  assert.match(PLAYTIME_UI_CSS, /\.play-stage--match3\{width:min\(100%,calc\(100dvh - 84px\)\)\}/);
  assert.doesNotMatch(PLAYTIME_UI_CSS, /100dvh - 196px/);
});

test('small portrait: stage capped by the controls the game has', () => {
  assert.match(PLAYTIME_UI_CSS, /:has\(\.play-slider\) \.play-stage\{width:min\(100%,calc\(\(100dvh - 360px\)\*4\/3\)\)\}/);
  assert.match(PLAYTIME_UI_CSS, /:has\(\.play-dpad\) \.play-stage/);
  // -360: the old -340 cap put Finish at bottom 650 in a 640 viewport.
  assert.match(PLAYTIME_UI_CSS, /\.play-stage--match3\{width:min\(100%,calc\(100dvh - 360px\)\)/);
  assert.match(PLAYTIME_UI_CSS, /\.play-menu\{grid-template-columns:repeat\(3,minmax\(0,1fr\)\)/);
});
