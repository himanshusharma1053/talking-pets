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
