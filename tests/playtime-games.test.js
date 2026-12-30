import test from 'node:test';
import assert from 'node:assert/strict';
import {
  PLAYTIME_GAMES, createRng, difficultyForAge,
  createStack, createRunner, createSlice,
  generateMaze, solveMaze, createMaze,
  findMatches, createMatch3, MATCH3, createFishing, createRace,
  scoreBowling, createBowling, hoopTrajectory, createHoops, createRings, createBalloons,
} from '../js/playtime-games.js';

const STEP = 1 / 60;
const run = (game, seconds, each = () => {}) => {
  const events = [];
  for (let t = 0; t < seconds && !game.state.over; t += STEP) {
    each(game);
    events.push(...game.update(STEP));
  }
  return events;
};
// Drop / tap helpers that respect each game's own timing.
const dropWhenCentred = (game) => {
  const top = game.state.layers[game.state.layers.length - 1];
  for (let i = 0; i < 600 && Math.abs(game.state.moving.x - top.x) > 0.02; i++) game.update(STEP);
  return game.drop();
};

test('shared: age bands, seeded rng and catalogue', () => {
  assert.equal(difficultyForAge(2), 'gentle');
  assert.equal(difficultyForAge(4), 'easy');
  assert.equal(difficultyForAge(7), 'challenge');
  assert.equal(difficultyForAge('x'), 'easy');
  const a = createRng(42), b = createRng(42);
  assert.deepEqual([a(), a(), a()], [b(), b(), b()]);
  assert.equal(PLAYTIME_GAMES.length, 11);
  for (const entry of PLAYTIME_GAMES) {
    const game = entry.create({ age: 4, seed: 1 });
    assert.equal(game.state.kind, entry.id);
    assert.equal(game.state.score, 0);
    assert.equal(game.state.over, false);
  }
});

test('stack: centred drops are perfect, target height completes', () => {
  const game = createStack({ age: 3, seed: 7 });
  assert.equal(dropWhenCentred(game), 'perfect');
  assert.equal(game.state.height, 1);
  assert.equal(game.state.score, 2);
  let result;
  for (let i = 0; i < 20 && !game.state.over; i++) result = dropWhenCentred(game);
  assert.equal(result, 'complete');
  assert.equal(game.state.height, game.state.target);
  assert.equal(game.drop(), null);
});

test('stack: off-centre trims, a miss wobbles and retries the same block', () => {
  const game = createStack({ age: 8, seed: 3 });
  const width = game.state.moving.width;
  // Drop at the far edge: no overlap with the base at all.
  assert.equal(game.drop(), 'wobble');
  assert.equal(game.state.height, 0);
  assert.equal(game.state.score, 0); // never goes down
  assert.equal(game.state.moving.width, width);
  // Slide part-way in and drop: placed, but narrower than before.
  run(game, 0.9);
  const placed = game.drop();
  assert.ok(['placed', 'perfect'].includes(placed));
  assert.ok(game.state.layers.at(-1).width <= width);
});

test('stack: same seed, same slides; clock ends the game', () => {
  const a = createStack({ seed: 9, seconds: 1 });
  const b = createStack({ seed: 9, seconds: 1 });
  assert.deepEqual(run(a, 2), run(b, 2));
  assert.equal(a.state.over, true);
});

test('runner: lanes clamp, jump works, rows never block every lane', () => {
  const game = createRunner({ age: 5, seed: 11 });
  assert.equal(game.state.lanes, 3);
  assert.equal(game.move(-1), true);
  assert.equal(game.move(-1), false); // already at the edge
  assert.equal(game.move(2), false);
  assert.equal(game.jump(), true);
  assert.equal(game.jump(), false); // already in the air
  run(game, 20);
  const byZ = new Map();
  for (const e of game.state.entities) {
    if (e.type === 'star') continue;
    const key = Math.round(e.z * 10);
    byZ.set(key, (byZ.get(key) ?? 0) + 1);
  }
  for (const blocked of byZ.values()) assert.ok(blocked < game.state.lanes);
  assert.ok(game.state.distance > 0);
  assert.ok(game.state.score >= 0);
});

test('runner: toddlers get two lanes and a slower start', () => {
  const tots = createRunner({ age: 2, seed: 1 });
  const big = createRunner({ age: 8, seed: 1 });
  assert.equal(tots.state.lanes, 2);
  run(tots, 1); run(big, 1);
  assert.ok(tots.state.distance < big.state.distance);
});

test('runner: seeded runs repeat exactly', () => {
  const play = () => {
    const game = createRunner({ age: 6, seed: 5 });
    run(game, 10, (g) => { if (g.state.entities[0]?.z < 4) g.move(1); });
    return [game.state.score, game.state.stars, game.state.bumps, game.state.lane];
  };
  assert.deepEqual(play(), play());
});

test('slice: a swipe through tossed fruit scores, combos pay extra', () => {
  const game = createSlice({ age: 4, seed: 2 });
  run(game, 2);
  assert.ok(game.state.items.length > 0);
  // One long swipe through a fruit that is actually in the air.
  const fruit = game.state.items.find((it) => !it.yuck);
  const result = game.slice(fruit.x - 1, fruit.y, fruit.x + 1, fruit.y);
  assert.ok(result.sliced >= 1);
  assert.equal(game.state.sliced, result.sliced);
  assert.ok(game.state.score >= result.sliced);
  assert.equal(game.slice(NaN, 0, 1, 1), null);
  assert.equal(game.slice(0, 0, 0, 0).sliced, 0); // a tap far from fruit
});

test('slice: unsliced fruit falls away without penalty; clock ends it', () => {
  const game = createSlice({ age: 8, seed: 4, seconds: 3 });
  const events = run(game, 5);
  assert.ok(events.includes('toss'));
  assert.equal(game.state.score, 0);
  assert.equal(game.state.over, true);
  assert.equal(game.state.items.length, 0);
});

test('maze: generated mazes are solvable and walls agree both sides', () => {
  for (const seed of [1, 2, 3, 99]) {
    const maze = generateMaze(7, 7, { seed });
    const path = solveMaze(maze);
    assert.deepEqual(path[0], maze.start);
    assert.deepEqual(path.at(-1), maze.goal);
    for (let y = 0; y < 7; y++) for (let x = 0; x < 7; x++) {
      if (x + 1 < 7) assert.equal(maze.cells[y][x].e, maze.cells[y][x + 1].w);
      if (y + 1 < 7) assert.equal(maze.cells[y][x].s, maze.cells[y + 1][x].n);
    }
  }
  assert.deepEqual(generateMaze(5, 5, { seed: 8 }), generateMaze(5, 5, { seed: 8 }));
});

test('maze: following hints reaches the goal with three stars', () => {
  const game = createMaze({ age: 4, seed: 6 });
  let result;
  for (let i = 0; i < 200 && !game.state.over; i++) result = game.move(game.hint());
  assert.equal(result, 'complete');
  assert.equal(game.state.moves, game.state.solutionLength);
  assert.equal(game.state.stars, 3);
  assert.equal(game.move('up'), null);
  assert.equal(game.hint(), null);
});

test('maze: wall bumps cost nothing and bad directions are ignored', () => {
  const game = createMaze({ age: 3, seed: 1 });
  assert.equal(game.state.maze.cols, 5);
  assert.equal(game.move('sideways'), null);
  const wallDir = ['up', 'left'].find((d) => game.state.maze.cells[0][0][d === 'up' ? 'n' : 'w']);
  assert.equal(game.move(wallDir), 'bump');
  assert.equal(game.state.moves, 0);
  assert.equal(game.state.score, 0);
});

test('match3: fresh boards have no matches but always a move', () => {
  for (const age of [2, 4, 8]) {
    const game = createMatch3({ age, seed: age * 10 });
    const { board, cols, rows } = game.state;
    assert.deepEqual(findMatches(board, cols, rows), []);
    assert.ok(game.hint());
    assert.ok(board.every((t) => t >= 0 && t < game.state.kinds));
  }
});

test('match3: hinted swaps score and refill; non-matches wiggle back', () => {
  const game = createMatch3({ age: 5, seed: 12 });
  const before = [...game.state.board];
  // Find a neighbouring swap that makes nothing and check it undoes itself.
  outer: for (let i = 0; i < before.length - 1; i++) {
    if (i % game.state.cols === game.state.cols - 1) continue;
    const copy = [...before];
    [copy[i], copy[i + 1]] = [copy[i + 1], copy[i]];
    if (!findMatches(copy, game.state.cols, game.state.rows).length && before[i] !== before[i + 1]) {
      assert.equal(game.swap(i, i + 1).result, 'wiggle');
      break outer;
    }
  }
  assert.deepEqual(game.state.board, before);
  assert.equal(game.swap(0, game.state.board.length - 1), null); // not neighbours
  const [i, j] = game.hint();
  const result = game.swap(i, j);
  assert.ok(['match', 'complete'].includes(result.result));
  assert.ok(result.points >= 30);
  assert.equal(game.state.score, result.points);
  assert.ok(game.state.board.every((t) => t !== null));
  assert.deepEqual(findMatches(game.state.board, game.state.cols, game.state.rows), []);
});

test('match3: playing hints reaches the target and completes', () => {
  const game = createMatch3({ age: 2, seed: 21 });
  let result;
  for (let i = 0; i < 100 && !game.state.over; i++) {
    const hint = game.hint();
    assert.ok(hint, 'board should never be stuck');
    result = game.swap(hint[0], hint[1]);
  }
  assert.equal(result.result, 'complete');
  assert.ok(game.state.score >= game.state.target);
  assert.equal(game.swap(0, 1), null);
});

test('match3: targets last a proper game, not 2-4 swaps', () => {
  // Cascades score ~50-85 a swap, so the old 60/120/180 targets ended
  // almost immediately. Hint play across seeds must take a real number
  // of swaps (medians), without grinding on for ever (max).
  assert.deepEqual(
    [MATCH3.gentle.target, MATCH3.easy.target, MATCH3.challenge.target],
    [500, 750, 800],
  );
  for (const [age, lo, hi] of [[2, 5, 10], [4, 9, 15], [8, 12, 20]]) {
    const moves = [];
    for (let seed = 1; seed <= 40; seed++) {
      const game = createMatch3({ age, seed });
      let n = 0;
      while (!game.state.over && n < 100) {
        const hint = game.hint();
        assert.ok(hint, 'board should never be stuck');
        game.swap(hint[0], hint[1]);
        n += 1;
      }
      assert.equal(game.state.over, true);
      moves.push(n);
    }
    moves.sort((a, b) => a - b);
    const median = moves[moves.length >> 1];
    assert.ok(median >= lo && median <= hi,
      `age ${age}: median ${median} swaps (want ${lo}-${hi}), range ${moves[0]}-${moves.at(-1)}`);
    assert.ok(moves.at(-1) <= 30, `age ${age}: longest game ${moves.at(-1)} swaps is not a grind`);
  }
});

test('fishing: cast, wait for the bite, reel in for a catch', () => {
  const game = createFishing({ age: 4, seed: 3 });
  assert.equal(game.reel(), null); // nothing cast yet
  assert.equal(game.cast(), true);
  assert.equal(game.cast(), false); // already waiting
  const events = [];
  for (let i = 0; i < 600 && game.state.phase !== 'bite'; i++) events.push(...game.update(STEP));
  assert.ok(events.includes('bite'));
  assert.equal(game.state.phase, 'bite');
  const quality = game.reel();
  assert.ok(['perfect', 'good'].includes(quality));
  assert.equal(game.state.caught, 1);
  assert.ok(game.state.score > 0);
  assert.equal(Object.values(game.state.collection).reduce((a, b) => a + b, 0), 1);
});

test('fishing: early reel splashes, late reel slips, both retry kindly', () => {
  const game = createFishing({ age: 8, seed: 8 });
  game.cast();
  assert.equal(game.reel(), 'splash');
  assert.equal(game.state.score, 0);
  game.cast();
  const events = run(game, 8); // bite comes and goes unreeled
  assert.ok(events.includes('slipped'));
  assert.equal(game.state.phase, 'slipped');
  assert.equal(game.cast(), true); // straight back in
});

test('fishing: seeded casts repeat; clock ends the game', () => {
  const play = () => {
    const game = createFishing({ age: 5, seed: 17, seconds: 20 });
    for (let i = 0; i < 3; i++) {
      game.cast();
      run(game, 6);
      if (game.state.phase === 'bite') game.reel();
    }
    run(game, 25);
    return [game.state.score, game.state.caught, game.state.over];
  };
  assert.deepEqual(play(), play());
  assert.equal(play()[2], true);
});

test('race: tapping finishes with a medal; mashing is throttled', () => {
  const game = createRace({ age: 2, seed: 1 });
  assert.equal(game.tap(), 'step');
  assert.equal(game.tap(), null); // too soon after the last tap
  let result;
  for (let i = 0; i < 200 && !game.state.over; i++) {
    game.update(0.15);
    result = game.tap() ?? result;
  }
  assert.equal(result, 'finished');
  assert.equal(game.state.player, 1);
  assert.ok(['gold', 'silver'].includes(game.state.medal));
  assert.ok(game.state.score >= 20);
  assert.equal(game.tap(), null);
});

test('race: rival finishing first does not end your race', () => {
  const game = createRace({ age: 8, seed: 2 });
  const events = run(game, 65); // never tap: rival finishes, clock ends it
  assert.ok(events.includes('rival-finished'));
  assert.equal(game.state.rival, 1);
  assert.equal(game.state.medal, 'rainbow'); // still a medal, no shame
  assert.equal(game.state.score, 0);
});

test('all games: corrupt time steps cannot teleport or rewind', () => {
  for (const entry of PLAYTIME_GAMES) {
    const game = entry.create({ age: 5, seed: 1 });
    for (const dt of [NaN, -5, Infinity, 'soon', undefined]) game.update(dt);
    assert.ok(game.state.time <= 0.1 + 1e-9, entry.id);
    game.update(3600); // a stalled tab counts as one slow frame
    assert.ok(game.state.time <= 0.2 + 1e-9, entry.id);
  }
});

// Run an action game until it is ready for the next action (or over).
const settle = (game) => {
  const events = [];
  for (let i = 0; i < 600 && !game.state.over && game.state.phase !== 'ready'; i++) {
    events.push(...game.update(STEP));
  }
  return events;
};

test('bowling: standard scoring, strikes and spares included', () => {
  assert.equal(scoreBowling(Array(12).fill(10)), 300); // perfect game
  assert.equal(scoreBowling([5, 5, 5, 5, 5, 5, 5, 5, 5, 5, 5], 5), 75); // all spares
  assert.equal(scoreBowling([10, 10, 10], 5), 30); // only settled frames count
  assert.equal(scoreBowling([9, 0, 9, 0], 5), 18);
  assert.equal(scoreBowling([], 5), 0);
});

test('bowling: a centred roll knocks most pins; frames play out', () => {
  const game = createBowling({ age: 5, seed: 3 });
  assert.equal(game.roll(0, 0.85), true);
  assert.equal(game.roll(0, 0.85), false); // already rolling
  settle(game);
  assert.ok(game.state.rolls[0] >= 6, `knocked ${game.state.rolls[0]}`);
  while (!game.state.over) { game.roll(0.1, 0.8); settle(game); }
  assert.equal(game.state.frame, game.state.frames);
  assert.ok(game.state.score > 0);
  assert.ok(game.state.stars >= 1);
  assert.equal(game.roll(0, 1), false);
});

test('bowling: bumpers save toddlers, older kids can gutter', () => {
  const tots = createBowling({ age: 2, seed: 4 });
  tots.roll(1, 0.85);
  const events = settle(tots);
  assert.ok(events.includes('bumper'));
  assert.ok(tots.state.rolls[0] > 0);
  const big = createBowling({ age: 8, seed: 4 });
  big.roll(1, 0.85);
  settle(big);
  assert.equal(big.state.rolls[0], 0);
  assert.equal(big.state.lastRoll.gutter, true);
  assert.equal(big.state.score, 0); // gutter costs nothing but the roll
});

test('bowling: seeded games repeat roll for roll', () => {
  const play = () => {
    const game = createBowling({ age: 6, seed: 14 });
    while (!game.state.over) { game.roll(0.05, 0.9); settle(game); }
    return [game.state.rolls, game.state.score];
  };
  assert.deepEqual(play(), play());
});

test('hoops: a solved arc swishes; trajectory preview agrees', () => {
  const game = createHoops({ age: 5, seed: 2 });
  const { x: d, y } = game.state.hoop;
  const angle = 55, rad = (angle * Math.PI) / 180;
  const v = Math.sqrt(7.5 * d * d / (2 * Math.cos(rad) ** 2 * (d * Math.tan(rad) - (y - 1))));
  const power = (v - 4) / 7;
  assert.ok(hoopTrajectory(angle, power).some((p) => Math.abs(p.x - d) < 0.4 && Math.abs(p.y - y) < 0.15));
  assert.equal(game.throwBall(angle, power), true);
  assert.equal(game.throwBall(angle, power), false);
  const events = settle(game);
  assert.ok(events.includes('swish') || events.includes('basket'));
  assert.equal(game.state.baskets, 1);
  assert.ok(game.state.score >= 2);
});

test('hoops: weak throws miss kindly and shots run out', () => {
  const game = createHoops({ age: 3, seed: 1 });
  while (!game.state.over) { game.throwBall(30, 0.05); settle(game); }
  assert.equal(game.state.taken, game.state.shots);
  assert.equal(game.state.baskets, 0);
  assert.equal(game.state.score, 0);
  assert.equal(game.throwBall(50, 0.5), false);
});

test('rings: aiming at the middle peg lands it for top points', () => {
  const game = createRings({ age: 3, seed: 2 });
  assert.equal(game.toss(0, 2.4 / 4.4), true);
  assert.equal(game.toss(0, 0.5), false);
  const events = settle(game);
  assert.ok(events.includes('landed'));
  assert.equal(game.state.lastToss.peg, 'rainbow');
  assert.equal(game.state.score, 25);
  assert.deepEqual(game.state.colours, ['rainbow']);
});

test('rings: wild tosses score little or nothing; rings run out', () => {
  const game = createRings({ age: 8, seed: 5 });
  while (!game.state.over) { game.toss(1, 1); settle(game); }
  assert.equal(game.state.thrown, game.state.rings);
  assert.ok(game.state.score >= 0);
  assert.equal(game.toss(0, 0.5), false);
});

test('balloons: only the asked-for colour pops, others wobble', () => {
  const game = createBalloons({ age: 4, seed: 6 });
  for (let i = 0; i < 600 && game.state.balloons.length < 6; i++) game.update(STEP);
  const wrong = game.state.balloons.find((b) => !b.golden && b.colour !== game.state.target.id);
  const right = game.state.balloons.find((b) => b.colour === game.state.target.id);
  assert.ok(wrong && right, 'both colours should be in the air');
  assert.equal(game.pop(wrong.id), 'wobble');
  assert.equal(game.state.score, 0);
  assert.ok(game.state.balloons.some((b) => b.id === wrong.id)); // still there
  assert.equal(game.pop(right.id), 'pop');
  assert.equal(game.state.score, 2);
  assert.equal(game.pop(99999), null);
});

test('balloons: target colour changes after enough pops; clock ends it', () => {
  const game = createBalloons({ age: 2, seed: 9, seconds: 30 });
  const first = game.state.target.id;
  for (let i = 0; i < 3600 && game.state.target.id === first && !game.state.over; i++) {
    game.update(STEP);
    const match = game.state.balloons.find((b) => b.colour === game.state.target.id);
    if (match) game.pop(match.id);
  }
  assert.notEqual(game.state.target.id, first);
  const events = run(game, 35);
  assert.ok(events.includes('end'));
  assert.equal(game.state.balloons.length, 0);
});
