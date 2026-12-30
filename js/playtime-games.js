// More mini-games, pure logic like games.js: no browser APIs, no assets.
// The app feeds in time and taps/swipes and draws whatever `state` says;
// every game works the same drawn flat (2D) or with the 3D pet, because
// positions are plain numbers in each game's own little world.
//
// All mechanics here are generic, long-standing game ideas (stacking,
// lane-running, slicing, mazes, match-three, fishing, tap-racing,
// bowling, hoop toss, ring toss, colour balloon pop) with
// original names, numbers and emoji — nothing copied from any one game.
//
// Shared shape, same as games.js:
//   const game = createStack({ age: 4, seed: 7 });
//   game.state          // everything the UI needs to draw
//   game.update(dt)     // -> array of event strings ('end', 'bite', ...)
//   game.drop() etc.    // one action method per game, documented below
//
// Options for every creator: { age } picks a difficulty band (see
// difficultyForAge), { difficulty: 'gentle'|'easy'|'challenge' } overrides
// it, { seed } makes every random choice repeatable, { random } supplies
// your own random source instead, { seconds } overrides the clock where a
// game has one. A bare function argument is taken as `random`, matching
// the creators in games.js.
//
// Gentle by design: no lives, no score ever goes down, a mistake only
// resets a streak, and every finish earns something. Timed games simply
// end; untimed ones (maze, match-three) end when the goal is reached.

import { stepDt } from './games.js';

export const DIFFICULTIES = ['gentle', 'easy', 'challenge'];

// Age bands: toddlers get slow, wide and forgiving; older kids get speed
// and bigger boards. Unknown ages fall back to the middle band.
export function difficultyForAge(age) {
  if (!Number.isFinite(age)) return 'easy';
  if (age <= 3) return 'gentle';
  if (age <= 5) return 'easy';
  return 'challenge';
}

// A small repeatable random source (mulberry32). Same seed, same game:
// handy for daily challenges, replays and tests.
export function createRng(seed = 1) {
  let a = (Number.isFinite(seed) ? Math.floor(seed) : 1) >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// Resolve the shared options into { difficulty, random, seconds, seed }.
// A misbehaving random source is made safe the same way games.js does it.
function options(opts) {
  const o = typeof opts === 'function' ? { random: opts } : (opts ?? {});
  const difficulty = DIFFICULTIES.includes(o.difficulty) ? o.difficulty : difficultyForAge(o.age);
  const seed = Number.isFinite(o.seed) ? Math.floor(o.seed) : Math.floor(Math.random() * 2 ** 31);
  const source = typeof o.random === 'function' ? o.random : createRng(seed);
  const random = () => {
    const r = source();
    return Number.isFinite(r) ? Math.min(0.999999, Math.max(0, r)) : 0.5;
  };
  const seconds = Number.isFinite(o.seconds) && o.seconds > 0 ? o.seconds : null;
  return { difficulty, random, seconds, seed, raw: o };
}

const pick = (random, list) => list[Math.floor(random() * list.length)];

// Shared clock fields. `tick` advances time and reports the finish once.
function clock(g, seconds) {
  g.seconds = seconds;
  g.time = 0;
  g.left = seconds;
  return (dt) => {
    g.time += dt;
    if (seconds === null) return false;
    g.left = Math.max(0, seconds - g.time);
    if (g.left > 0 || g.over) return false;
    g.over = true;
    return true;
  };
}

const base = (kind, o) => ({
  kind, difficulty: o.difficulty, seed: o.seed,
  score: 0, streak: 0, bestStreak: 0, over: false,
});
const streakUp = (g) => { g.streak += 1; g.bestStreak = Math.max(g.bestStreak, g.streak); };

// ---------------------------------------------------------------- stack
export const STACK = {
  range: 1.4, // the moving block slides between -range and +range
  gentle: { seconds: 60, speed: 0.55, perfect: 0.16, startWidth: 1.3, target: 8 },
  easy: { seconds: 60, speed: 0.85, perfect: 0.12, startWidth: 1.15, target: 10 },
  challenge: { seconds: 60, speed: 1.2, perfect: 0.09, startWidth: 1.0, target: 12 },
};

// A block slides back and forth above the tower; tap to drop it. Whatever
// hangs over the edge is trimmed away, a centred drop is "perfect" and
// widens the block a little, and a total miss just wobbles — the same
// block comes back for another try. Reach the target height to finish.
export function createStack(opts) {
  const o = options(opts);
  const cfg = STACK[o.difficulty];
  const g = {
    ...base('stack', o), target: cfg.target, height: 0, perfects: 0, wobbles: 0,
    layers: [{ x: 0, width: cfg.startWidth }], // layers[0] is the base
    moving: null,
  };
  const tick = clock(g, o.seconds ?? cfg.seconds);

  function spawn(width) {
    const fromLeft = o.random() < 0.5;
    g.moving = { x: fromLeft ? -STACK.range : STACK.range, width, dir: fromLeft ? 1 : -1 };
  }
  spawn(cfg.startWidth);

  return {
    state: g,
    // Events: 'end'.
    update(dt) {
      dt = stepDt(dt);
      if (g.over) return [];
      if (tick(dt)) return ['end'];
      const speed = cfg.speed * (1 + g.height * 0.06);
      const m = g.moving;
      m.x += m.dir * speed * dt;
      if (m.x > STACK.range) { m.x = STACK.range; m.dir = -1; }
      if (m.x < -STACK.range) { m.x = -STACK.range; m.dir = 1; }
      return [];
    },
    // Drop the moving block. Returns 'perfect', 'placed', 'wobble',
    // 'complete' (target reached) or null once over.
    drop() {
      if (g.over) return null;
      const top = g.layers[g.layers.length - 1];
      const m = g.moving;
      const left = Math.max(top.x - top.width / 2, m.x - m.width / 2);
      const right = Math.min(top.x + top.width / 2, m.x + m.width / 2);
      if (right - left <= 0.02) {
        g.wobbles += 1;
        g.streak = 0;
        spawn(m.width); // same block, fresh slide — no harm done
        return 'wobble';
      }
      const perfect = Math.abs(m.x - top.x) <= cfg.perfect;
      const placed = perfect
        ? { x: top.x, width: Math.min(cfg.startWidth, m.width + 0.05) }
        : { x: (left + right) / 2, width: right - left };
      g.layers.push(placed);
      g.height += 1;
      g.score += perfect ? 2 : 1;
      if (perfect) { g.perfects += 1; streakUp(g); } else g.streak = 0;
      if (g.height >= cfg.target) { g.over = true; g.moving = null; return 'complete'; }
      spawn(placed.width);
      return perfect ? 'perfect' : 'placed';
    },
  };
}

// --------------------------------------------------------------- runner
export const RUNNER = {
  spawnZ: 30, // how far ahead things appear; they reach you at z = 0
  gentle: { seconds: 45, lanes: 2, speed: 6, gap: 1.5 },
  easy: { seconds: 45, lanes: 3, speed: 8, gap: 1.2 },
  challenge: { seconds: 45, lanes: 3, speed: 10, gap: 0.95 },
};

// The pet runs by itself; swipe to change lane, tap to jump puddles.
// Bushes must be dodged, stars are collected. A bump only breaks the
// streak and slows you briefly — the run always carries on. A row never
// blocks every lane, so there is always a way through.
export function createRunner(opts) {
  const o = options(opts);
  const cfg = RUNNER[o.difficulty];
  const g = {
    ...base('runner', o), lanes: cfg.lanes, lane: Math.floor(cfg.lanes / 2),
    distance: 0, stars: 0, bumps: 0, jumps: 0, speed: cfg.speed,
    airborne: false, jumpHeight: 0, entities: [],
  };
  const tick = clock(g, o.seconds ?? cfg.seconds);
  let nextId = 0, wait = 0.8, airLeft = 0, invulnerable = 0, slowLeft = 0, bonus = 0;

  function spawnRow() {
    const lanes = [...Array(cfg.lanes).keys()];
    // Shuffle, then block some lanes but always leave at least one free.
    for (let i = lanes.length - 1; i > 0; i--) {
      const j = Math.floor(o.random() * (i + 1));
      [lanes[i], lanes[j]] = [lanes[j], lanes[i]];
    }
    const blocked = o.difficulty === 'challenge' && o.random() < 0.45 ? cfg.lanes - 1 : 1;
    for (let i = 0; i < blocked; i++) {
      g.entities.push({ id: nextId++, lane: lanes[i], z: RUNNER.spawnZ, type: o.random() < 0.5 ? 'puddle' : 'bush' });
    }
    if (o.random() < 0.5) {
      g.entities.push({ id: nextId++, lane: lanes[blocked], z: RUNNER.spawnZ, type: 'star' });
    }
  }

  return {
    state: g,
    // Events: 'star', 'bump', 'jumped', 'end'.
    update(dt) {
      dt = stepDt(dt);
      if (g.over) return [];
      if (tick(dt)) return ['end'];
      const events = [];
      slowLeft = Math.max(0, slowLeft - dt);
      invulnerable = Math.max(0, invulnerable - dt);
      g.speed = (cfg.speed + Math.min(4, g.time * 0.05)) * (slowLeft > 0 ? 0.55 : 1);
      g.distance += g.speed * dt;
      if (airLeft > 0) {
        airLeft = Math.max(0, airLeft - dt);
        g.airborne = airLeft > 0;
        g.jumpHeight = Math.sin((1 - airLeft / 0.55) * Math.PI);
      }
      wait -= dt;
      if (wait <= 0) { spawnRow(); wait = cfg.gap * (cfg.speed / g.speed); }
      g.entities = g.entities.filter((e) => {
        const before = e.z;
        e.z -= g.speed * dt;
        if (before > 0 && e.z <= 0 && e.lane === g.lane) {
          if (e.type === 'star') { g.stars += 1; streakUp(g); events.push('star'); return false; }
          if (e.type === 'puddle' && g.airborne) { bonus += 2; streakUp(g); events.push('jumped'); return false; }
          if (invulnerable === 0) {
            g.bumps += 1; g.streak = 0; invulnerable = 1; slowLeft = 0.8;
            events.push('bump');
          }
          return false;
        }
        return e.z > -2;
      });
      g.score = Math.floor(g.distance / 10) + g.stars * 5 + bonus;
      return events;
    },
    // Move one lane left (-1) or right (+1). Returns whether you moved.
    move(dir) {
      if (g.over || (dir !== -1 && dir !== 1)) return false;
      const lane = Math.min(cfg.lanes - 1, Math.max(0, g.lane + dir));
      if (lane === g.lane) return false;
      g.lane = lane;
      return true;
    },
    // Jump (over puddles). Returns whether the jump started.
    jump() {
      if (g.over || g.airborne) return false;
      airLeft = 0.55;
      g.airborne = true;
      g.jumps += 1;
      return true;
    },
  };
}

// ---------------------------------------------------------- fruit slice
export const SLICE = {
  gravity: 5.5, pool: 10,
  fruits: ['🍎', '🍊', '🍋', '🍉', '🍓', '🍍', '🥝', '🍑'],
  yucks: ['🧦', '🥾'],
  gentle: { seconds: 45, gap: 0.95, yuckChance: 0, toss: 4.0 },
  easy: { seconds: 45, gap: 0.78, yuckChance: 0.08, toss: 4.4 },
  challenge: { seconds: 45, gap: 0.62, yuckChance: 0.13, toss: 4.8 },
};

// Fruit is tossed up in arcs; swipe through it to slice it. Slicing
// several with one swipe earns combo points. A stray sock is a harmless
// splat, and fruit that falls unsliced costs nothing. World: x in
// [-2, 2], y from 0 (bottom) to about 2.4 at the top of a toss.
export function createSlice(opts) {
  const o = options(opts);
  const cfg = SLICE[o.difficulty];
  const g = { ...base('slice', o), sliced: 0, splats: 0, bestCombo: 0, items: [] };
  const tick = clock(g, o.seconds ?? cfg.seconds);
  let nextId = 0, wait = 0.4;

  return {
    state: g,
    // Events: 'toss', 'missed', 'end'.
    update(dt) {
      dt = stepDt(dt);
      if (g.over) return [];
      if (tick(dt)) { g.items = []; return ['end']; }
      const events = [];
      wait -= dt;
      if (wait <= 0 && g.items.length < SLICE.pool) {
        const yuck = o.random() < cfg.yuckChance;
        const x = (o.random() * 2 - 1) * 1.4;
        g.items.push({
          id: nextId++, yuck, icon: pick(o.random, yuck ? SLICE.yucks : SLICE.fruits),
          x, y: -0.2, vx: -x * 0.25 + (o.random() * 2 - 1) * 0.4,
          vy: cfg.toss + o.random() * 1.1, r: 0.34, spin: (o.random() * 2 - 1) * 3,
        });
        wait = cfg.gap;
        events.push('toss');
      }
      g.items = g.items.filter((it) => {
        it.vy -= SLICE.gravity * dt;
        it.x += it.vx * dt;
        it.y += it.vy * dt;
        if (it.y < -0.45 && it.vy < 0) {
          if (!it.yuck) events.push('missed');
          return false;
        }
        return true;
      });
      return events;
    },
    // Swipe from (x1, y1) to (x2, y2). Returns { sliced, yucks, points }
    // or null for an unusable swipe / once over.
    slice(x1, y1, x2, y2) {
      if (g.over || ![x1, y1, x2, y2].every(Number.isFinite)) return null;
      const dx = x2 - x1, dy = y2 - y1;
      const len2 = dx * dx + dy * dy;
      const hit = (it) => {
        const t = len2 === 0 ? 0 : Math.min(1, Math.max(0, ((it.x - x1) * dx + (it.y - y1) * dy) / len2));
        return Math.hypot(it.x - (x1 + t * dx), it.y - (y1 + t * dy)) <= it.r + 0.08;
      };
      const hits = g.items.filter(hit);
      g.items = g.items.filter((it) => !hits.includes(it));
      const sliced = hits.filter((it) => !it.yuck).length;
      const yucks = hits.length - sliced;
      const points = sliced + Math.max(0, sliced - 1) * 2; // combo bonus
      g.sliced += sliced;
      g.splats += yucks;
      g.score += points;
      g.bestCombo = Math.max(g.bestCombo, sliced);
      if (sliced > 0 && yucks === 0) streakUp(g);
      if (yucks > 0) g.streak = 0;
      return { sliced, yucks, points };
    },
  };
}

// ----------------------------------------------------------------- maze
export const MAZE = {
  gentle: { cols: 5, rows: 5 },
  easy: { cols: 7, rows: 7 },
  challenge: { cols: 9, rows: 9 },
};
const DIRS = { up: [0, -1, 'n', 's'], down: [0, 1, 's', 'n'], left: [-1, 0, 'w', 'e'], right: [1, 0, 'e', 'w'] };

// A fresh maze: cells[row][col] = { n, e, s, w } true where a wall stands.
// Carved by a random walk, so every cell is reachable and there is always
// a way from start (top-left) to goal (bottom-right).
export function generateMaze(cols, rows, opts) {
  const o = options(opts);
  cols = Math.min(15, Math.max(3, Math.floor(cols) || 5));
  rows = Math.min(15, Math.max(3, Math.floor(rows) || 5));
  const cells = Array.from({ length: rows }, () =>
    Array.from({ length: cols }, () => ({ n: true, e: true, s: true, w: true })));
  const seen = new Set(['0,0']);
  const stack = [[0, 0]];
  while (stack.length) {
    const [x, y] = stack[stack.length - 1];
    const optionsHere = Object.values(DIRS)
      .map(([dx, dy, wall, other]) => ({ nx: x + dx, ny: y + dy, wall, other }))
      .filter(({ nx, ny }) => nx >= 0 && ny >= 0 && nx < cols && ny < rows && !seen.has(`${nx},${ny}`));
    if (!optionsHere.length) { stack.pop(); continue; }
    const { nx, ny, wall, other } = pick(o.random, optionsHere);
    cells[y][x][wall] = false;
    cells[ny][nx][other] = false;
    seen.add(`${nx},${ny}`);
    stack.push([nx, ny]);
  }
  return { cols, rows, cells, start: { x: 0, y: 0 }, goal: { x: cols - 1, y: rows - 1 } };
}

// Shortest path through a maze as a list of { x, y } (start first, goal
// last), or [] if there is none. Also powers the in-game hint.
export function solveMaze(maze, from = maze.start, to = maze.goal) {
  const key = (x, y) => `${x},${y}`;
  const parent = new Map([[key(from.x, from.y), null]]);
  const queue = [[from.x, from.y]];
  while (queue.length) {
    const [x, y] = queue.shift();
    if (x === to.x && y === to.y) {
      const path = [];
      for (let k = key(x, y); k; k = parent.get(k)) {
        const [px, py] = k.split(',').map(Number);
        path.unshift({ x: px, y: py });
      }
      return path;
    }
    for (const [dx, dy, wall] of Object.values(DIRS)) {
      const nx = x + dx, ny = y + dy;
      if (maze.cells[y][x][wall] || parent.has(key(nx, ny))) continue;
      if (nx < 0 || ny < 0 || nx >= maze.cols || ny >= maze.rows) continue;
      parent.set(key(nx, ny), key(x, y));
      queue.push([nx, ny]);
    }
  }
  return [];
}

// Wander the maze to the goal. Bumping a wall costs nothing, the trail
// shows where you have been, and hint() points the right way. Finishing
// earns 1-3 stars by how direct the route was. No clock.
export function createMaze(opts) {
  const o = options(opts);
  const cfg = MAZE[o.difficulty];
  const maze = generateMaze(o.raw.cols ?? cfg.cols, o.raw.rows ?? cfg.rows, { random: o.random });
  const solution = solveMaze(maze);
  const g = {
    ...base('maze', o), maze, player: { ...maze.start }, goal: maze.goal,
    trail: [{ ...maze.start }], moves: 0, bumps: 0, stars: 0,
    solutionLength: Math.max(0, solution.length - 1),
  };
  const tick = clock(g, null); // counts up only, for the UI

  return {
    state: g,
    update(dt) { if (!g.over) tick(stepDt(dt)); return []; },
    // Step 'up'|'down'|'left'|'right'. Returns 'step', 'bump',
    // 'complete' or null for a bad direction / once over.
    move(dir) {
      if (g.over || !DIRS[dir]) return null;
      const [dx, dy, wall] = DIRS[dir];
      if (g.maze.cells[g.player.y][g.player.x][wall]) { g.bumps += 1; return 'bump'; }
      g.player = { x: g.player.x + dx, y: g.player.y + dy };
      g.moves += 1;
      g.trail.push({ ...g.player });
      if (g.player.x === g.goal.x && g.player.y === g.goal.y) {
        g.over = true;
        g.stars = g.moves <= g.solutionLength * 1.3 ? 3 : g.moves <= g.solutionLength * 2 ? 2 : 1;
        g.score = g.stars * 10;
        return 'complete';
      }
      return 'step';
    },
    // The next direction on the shortest route from where you stand.
    hint() {
      if (g.over) return null;
      const path = solveMaze(g.maze, g.player, g.goal);
      if (path.length < 2) return null;
      const dx = path[1].x - g.player.x, dy = path[1].y - g.player.y;
      return Object.keys(DIRS).find((d) => DIRS[d][0] === dx && DIRS[d][1] === dy) ?? null;
    },
  };
}

// ------------------------------------------------------------- match-3
export const MATCH3 = {
  icons: ['🍓', '🍋', '🍇', '🫐', '🍊', '🍏'],
  // Targets sized from simulated hint play: cascades score ~50-85 a
  // swap on average, so the old 60/120/180 finished in 2-4 swaps —
  // over before it started. These last a proper game (medians about
  // 7 / 12 / 16 swaps; a lucky cascade can still end one sooner).
  gentle: { cols: 4, rows: 5, kinds: 4, target: 500 },
  easy: { cols: 6, rows: 6, kinds: 5, target: 750 },
  challenge: { cols: 7, rows: 7, kinds: 6, target: 800 },
};

// Indices (row-major) that form a line of 3+ of a kind, sorted.
export function findMatches(board, cols, rows) {
  const found = new Set();
  const run = (cells) => {
    let start = 0;
    for (let i = 1; i <= cells.length; i++) {
      if (i === cells.length || board[cells[i]] !== board[cells[start]] || board[cells[start]] === null) {
        if (board[cells[start]] !== null && i - start >= 3) {
          for (let j = start; j < i; j++) found.add(cells[j]);
        }
        start = i;
      }
    }
  };
  for (let y = 0; y < rows; y++) run([...Array(cols).keys()].map((x) => y * cols + x));
  for (let x = 0; x < cols; x++) run([...Array(rows).keys()].map((y) => y * cols + x));
  return [...found].sort((a, b) => a - b);
}

// A swap [i, j] that would make a match, or null if the board is stuck.
export function findMatch3Hint(board, cols, rows) {
  for (let i = 0; i < board.length; i++) {
    const x = i % cols, y = Math.floor(i / cols);
    for (const j of [x + 1 < cols ? i + 1 : -1, y + 1 < rows ? i + cols : -1]) {
      if (j < 0 || board[i] === board[j]) continue;
      [board[i], board[j]] = [board[j], board[i]];
      const ok = findMatches(board, cols, rows).length > 0;
      [board[i], board[j]] = [board[j], board[i]];
      if (ok) return [i, j];
    }
  }
  return null;
}

// Swap neighbouring treats to line up three or more; they pop, more fall
// in, and chains multiply the points. A swap that makes no match simply
// wiggles back. No move limit — reach the target score to finish, and a
// stuck board quietly reshuffles itself. Board is row-major tile kinds
// (0..kinds-1, see MATCH3.icons); different from the pairs game in
// games.js, which is a memory game.
export function createMatch3(opts) {
  const o = options(opts);
  const cfg = MATCH3[o.difficulty];
  const { cols, rows, kinds } = cfg;
  const g = {
    ...base('match3', o), cols, rows, kinds, target: cfg.target,
    board: [], moves: 0, cascades: 0, reshuffles: 0,
  };
  const tick = clock(g, null);

  const freshTile = () => Math.floor(o.random() * kinds);
  function fill() {
    // Fill avoiding ready-made matches, and retry until a move exists.
    for (let attempt = 0; attempt < 50; attempt++) {
      const board = new Array(cols * rows).fill(null);
      for (let i = 0; i < board.length; i++) {
        const x = i % cols, y = Math.floor(i / cols);
        let tile = freshTile();
        const bad = (t) =>
          (x >= 2 && board[i - 1] === t && board[i - 2] === t) ||
          (y >= 2 && board[i - cols] === t && board[i - 2 * cols] === t);
        while (bad(tile)) tile = (tile + 1) % kinds;
        board[i] = tile;
      }
      if (findMatch3Hint(board, cols, rows)) return board;
    }
    return g.board; // practically unreachable; keeps the old board
  }
  g.board = fill();

  const index = (cell) => {
    if (Number.isInteger(cell)) return cell >= 0 && cell < cols * rows ? cell : -1;
    if (cell && Number.isInteger(cell.x) && Number.isInteger(cell.y) &&
        cell.x >= 0 && cell.x < cols && cell.y >= 0 && cell.y < rows) return cell.y * cols + cell.x;
    return -1;
  };

  return {
    state: g,
    update(dt) { if (!g.over) tick(stepDt(dt)); return []; },
    // A swap that would match right now, as [i, j], for a hint button.
    hint() { return g.over ? null : findMatch3Hint([...g.board], cols, rows); },
    // Swap two cells (indices, or { x, y }). Returns
    // { result: 'match'|'wiggle'|'complete', points, cascades, reshuffled }
    // or null for a non-neighbour / bad cell / once over.
    swap(a, b) {
      if (g.over) return null;
      const i = index(a), j = index(b);
      if (i < 0 || j < 0 || i === j) return null;
      const adjacent = Math.abs((i % cols) - (j % cols)) + Math.abs(Math.floor(i / cols) - Math.floor(j / cols)) === 1;
      if (!adjacent) return null;
      [g.board[i], g.board[j]] = [g.board[j], g.board[i]];
      if (!findMatches(g.board, cols, rows).length) {
        [g.board[i], g.board[j]] = [g.board[j], g.board[i]];
        return { result: 'wiggle', points: 0, cascades: 0, reshuffled: false };
      }
      g.moves += 1;
      let points = 0, cascade = 0;
      for (;;) {
        const matched = findMatches(g.board, cols, rows);
        if (!matched.length || cascade >= 20) break;
        cascade += 1;
        points += matched.length * 10 * cascade;
        for (const cell of matched) g.board[cell] = null;
        for (let x = 0; x < cols; x++) { // gravity, then refill from the top
          const kept = [];
          for (let y = rows - 1; y >= 0; y--) if (g.board[y * cols + x] !== null) kept.push(g.board[y * cols + x]);
          for (let y = rows - 1; y >= 0; y--) g.board[y * cols + x] = kept[rows - 1 - y] ?? freshTile();
        }
      }
      g.cascades += cascade;
      g.score += points;
      streakUp(g);
      let reshuffled = false;
      if (!findMatch3Hint(g.board, cols, rows)) {
        g.board = fill();
        g.reshuffles += 1;
        reshuffled = true;
      }
      if (g.score >= cfg.target) {
        g.over = true;
        return { result: 'complete', points, cascades: cascade, reshuffled };
      }
      return { result: 'match', points, cascades: cascade, reshuffled };
    },
  };
}

// -------------------------------------------------------------- fishing
export const FISHING = {
  fish: [
    { id: 'minnow', icon: '🐟', points: 5, weight: 5 },
    { id: 'sunny', icon: '🐠', points: 10, weight: 3 },
    { id: 'puffer', icon: '🐡', points: 15, weight: 2 },
    { id: 'golden', icon: '✨🐟', points: 30, weight: 1 },
  ],
  gentle: { seconds: 60, biteMin: 1.2, biteMax: 2.8, window: 1.6 },
  easy: { seconds: 60, biteMin: 1.5, biteMax: 3.5, window: 1.2 },
  challenge: { seconds: 60, biteMin: 2.0, biteMax: 4.5, window: 0.9 },
};

// Cast, wait for the bobber to dip, then reel in quickly: the faster the
// reel, the better the catch. Reeling too early is a splash, too late
// and the fish slips away — either way you just cast again.
export function createFishing(opts) {
  const o = options(opts);
  const cfg = FISHING[o.difficulty];
  const g = {
    ...base('fishing', o), phase: 'idle', // idle|waiting|bite|caught|slipped
    caught: 0, splashes: 0, slipped: 0, collection: {}, lastCatch: null,
    bobberX: 0, biteAge: 0, biteWindow: cfg.window,
  };
  const tick = clock(g, o.seconds ?? cfg.seconds);
  let biteIn = 0, pending = null;

  const chooseFish = () => {
    const total = FISHING.fish.reduce((sum, f) => sum + f.weight, 0);
    let roll = o.random() * total;
    for (const fish of FISHING.fish) { roll -= fish.weight; if (roll < 0) return fish; }
    return FISHING.fish[0];
  };

  return {
    state: g,
    // Events: 'bite', 'slipped', 'end'.
    update(dt) {
      dt = stepDt(dt);
      if (g.over) return [];
      if (tick(dt)) return ['end'];
      if (g.phase === 'waiting') {
        biteIn -= dt;
        if (biteIn <= 0) { g.phase = 'bite'; g.biteAge = 0; return ['bite']; }
      } else if (g.phase === 'bite') {
        g.biteAge += dt;
        if (g.biteAge > cfg.window) {
          g.phase = 'slipped';
          g.slipped += 1;
          g.streak = 0;
          pending = null;
          return ['slipped'];
        }
      }
      return [];
    },
    // Throw the line. Returns whether the cast happened.
    cast() {
      if (g.over || g.phase === 'waiting' || g.phase === 'bite') return false;
      g.phase = 'waiting';
      g.bobberX = (o.random() * 2 - 1) * 1.4;
      biteIn = cfg.biteMin + o.random() * (cfg.biteMax - cfg.biteMin);
      pending = chooseFish();
      g.lastCatch = null;
      return true;
    },
    // Reel in. Returns 'perfect'|'good' for a catch, 'splash' if too
    // early, or null when there is nothing to reel.
    reel() {
      if (g.over) return null;
      if (g.phase === 'waiting') {
        g.phase = 'idle';
        g.splashes += 1;
        g.streak = 0;
        pending = null;
        return 'splash';
      }
      if (g.phase !== 'bite' || !pending) return null;
      const quality = g.biteAge <= cfg.window * 0.35 ? 'perfect' : 'good';
      const points = pending.points + (quality === 'perfect' ? 5 : 0);
      g.score += points;
      g.caught += 1;
      g.collection[pending.id] = (g.collection[pending.id] ?? 0) + 1;
      g.lastCatch = { ...pending, points, quality };
      streakUp(g);
      g.phase = 'caught';
      pending = null;
      return quality;
    },
  };
}

// ----------------------------------------------------------------- race
export const RACE = {
  gentle: { seconds: 60, step: 0.035, rival: 0.022 },
  easy: { seconds: 60, step: 0.03, rival: 0.03 },
  challenge: { seconds: 60, step: 0.026, rival: 0.036 },
};

// A tap-to-run race against a friendly rival pet. Progress is 0..1 for
// both runners. The rival eases off when far ahead and hurries when far
// behind, so finishes stay close; if the rival finishes first the race
// carries on until you do — everyone gets a medal.
export function createRace(opts) {
  const o = options(opts);
  const cfg = RACE[o.difficulty];
  const g = {
    ...base('race', o), player: 0, rival: 0, taps: 0,
    place: null, medal: null, rivalFinished: false,
  };
  const tick = clock(g, o.seconds ?? cfg.seconds);
  let cooldown = 0, pace = 1, paceLeft = 0;

  return {
    state: g,
    // Events: 'rival-finished', 'end' (clock ran out; medal still given).
    update(dt) {
      dt = stepDt(dt);
      if (g.over) return [];
      if (tick(dt)) {
        g.medal = g.medal ?? 'rainbow';
        g.score = Math.max(g.score, Math.round(g.player * 20));
        return ['end'];
      }
      cooldown = Math.max(0, cooldown - dt);
      const events = [];
      if (!g.rivalFinished) {
        paceLeft -= dt;
        if (paceLeft <= 0) { pace = 0.85 + o.random() * 0.3; paceLeft = 2; }
        const gap = g.rival - g.player;
        const rubber = gap > 0.15 ? 0.85 : gap < -0.15 ? 1.1 : 1;
        g.rival = Math.min(1, g.rival + cfg.rival * pace * rubber * dt);
        if (g.rival >= 1) { g.rivalFinished = true; events.push('rival-finished'); }
      }
      return events;
    },
    // One running tap. Returns 'step', 'finished', or null if the tap was
    // too soon after the last (mashing does not help) / once over.
    tap() {
      if (g.over || cooldown > 0) return null;
      cooldown = 0.12;
      g.taps += 1;
      g.player = Math.min(1, g.player + cfg.step);
      if (g.player >= 1) {
        g.over = true;
        g.place = g.rivalFinished ? 2 : 1;
        g.medal = g.place === 1 ? 'gold' : 'silver';
        g.score = g.place === 1 ? 30 : 20;
        return 'finished';
      }
      return 'step';
    },
  };
}

// -------------------------------------------------------------- bowling
export const BOWLING = {
  pins: [ // triangle, head pin first; x across the lane, z down it
    [0, 0], [-0.28, 0.8], [0.28, 0.8], [-0.56, 1.6], [0, 1.6], [0.56, 1.6],
    [-0.84, 2.4], [-0.28, 2.4], [0.28, 2.4], [0.84, 2.4],
  ],
  gentle: { frames: 5, bumpers: true, aimScale: 0.7, chain: 0.97 },
  easy: { frames: 5, bumpers: false, aimScale: 1, chain: 0.92 },
  challenge: { frames: 10, bumpers: false, aimScale: 1.15, chain: 0.88 },
};

// Standard bowling scoring for a list of rolls over `frames` frames,
// counting only what is settled so far (a strike waits for its bonus
// rolls). The last frame may hold the usual extra rolls.
export function scoreBowling(rolls, frames = 10) {
  let score = 0, at = 0;
  for (let frame = 0; frame < frames; frame++) {
    if (at >= rolls.length) break;
    if (frame === frames - 1) {
      score += rolls.slice(at).reduce((sum, r) => sum + r, 0);
      break;
    }
    if (rolls[at] === 10) { // strike: this frame plus the next two rolls
      if (at + 2 >= rolls.length) break;
      score += 10 + rolls[at + 1] + rolls[at + 2];
      at += 1;
    } else if (at + 1 < rolls.length && rolls[at] + rolls[at + 1] === 10) { // spare
      if (at + 2 >= rolls.length) break;
      score += 10 + rolls[at + 2];
      at += 2;
    } else if (at + 1 < rolls.length) {
      score += rolls[at] + rolls[at + 1];
      at += 2;
    } else break;
  }
  return score;
}

// Tenpin bowling, physics-lite: aim and power send the ball down the
// lane, pins it touches fall, and falling pins knock their neighbours.
// Proper frames, strikes, spares and last-frame extra rolls, scored by
// scoreBowling. Toddlers get bumpers so the ball can never gutter, and
// fewer frames; a gutter ball still just moves the game along.
export function createBowling(opts) {
  const o = options(opts);
  const cfg = BOWLING[o.difficulty];
  const freshPins = () => BOWLING.pins.map(([x, z], id) => ({ id, x, z, standing: true, fallAt: null }));
  const g = {
    ...base('bowling', o), frames: cfg.frames, frame: 1, rolls: [], frameRolls: [],
    pins: freshPins(), phase: 'ready', // ready|rolling|result
    ball: null, lastRoll: null, strikes: 0, spares: 0, gutters: 0, stars: 0,
  };
  const tick = clock(g, null);
  let settleLeft = 0, knockedThisRoll = 0, gutter = false;

  function knock(pin, events, energy) {
    if (!pin.standing) return;
    pin.standing = false;
    pin.fallAt = g.time;
    knockedThisRoll += 1;
    events.push('pin');
    // Falling pins take neighbours with them, but the energy fades with
    // each generation, so strikes are earned rather than automatic.
    // Nearest neighbours first, shuffled a little so left and right
    // rolls behave the same on average.
    const neighbours = g.pins
      .filter((other) => other.standing && other !== pin)
      .map((other) => ({ other, dist: Math.hypot(other.x - pin.x, other.z - pin.z) }))
      .sort((a, b) => (a.dist + o.random() * 0.2) - (b.dist + o.random() * 0.2));
    for (const { other, dist } of neighbours) {
      if (dist < 0.95 && o.random() < cfg.chain * energy * (1.15 - dist)) {
        knock(other, events, energy * 0.85);
      }
    }
  }

  function settle(events) {
    const pins = knockedThisRoll;
    g.rolls.push(pins);
    g.frameRolls.push(pins);
    const [first, second] = g.frameRolls;
    const strike = g.frameRolls.length === 1 && pins === 10;
    const spare = g.frameRolls.length === 2 && first < 10 && first + second === 10;
    if (strike) { g.strikes += 1; streakUp(g); events.push('strike'); }
    else if (spare) { g.spares += 1; streakUp(g); events.push('spare'); }
    else if (gutter) { g.gutters += 1; g.streak = 0; events.push('gutter'); }
    g.lastRoll = { pins, strike, spare, gutter };
    g.score = scoreBowling(g.rolls, cfg.frames);

    const last = g.frame === cfg.frames;
    const frameOver = last
      ? g.frameRolls.length === 3 ||
        (g.frameRolls.length === 2 && first < 10 && first + second < 10)
      : strike || g.frameRolls.length === 2;
    if (frameOver && last) {
      g.over = true;
      g.phase = 'result';
      const perFrame = g.score / cfg.frames;
      g.stars = perFrame >= 12 ? 3 : perFrame >= 7 ? 2 : 1;
      events.push('complete');
      return;
    }
    if (frameOver) {
      g.frame += 1;
      g.frameRolls = [];
      g.pins = freshPins();
      events.push('frame');
    } else if (last && (strike || spare ||
        (first === 10 && g.frameRolls.length === 2 && second === 10))) {
      g.pins = freshPins(); // bonus rolls in the last frame get fresh pins
    }
    g.phase = 'ready';
    g.ball = null;
  }

  return {
    state: g,
    // Events: 'pin', 'strike', 'spare', 'gutter', 'frame', 'complete'.
    update(dt) {
      dt = stepDt(dt);
      if (g.over) return [];
      tick(dt);
      const events = [];
      if (g.phase !== 'rolling' || !g.ball) return events;
      const ball = g.ball;
      ball.vx += ball.spin * dt * 1.6; // spin curves the ball
      ball.x += ball.vx * dt;
      ball.z += ball.speed * dt;
      if (cfg.bumpers && Math.abs(ball.x) > 1.05) {
        ball.x = Math.sign(ball.x) * 1.05;
        ball.vx = -ball.vx * 0.6;
        events.push('bumper');
      }
      gutter = !cfg.bumpers && Math.abs(ball.x) > 1.15;
      if (!gutter) {
        for (const pin of g.pins) {
          if (pin.standing && Math.abs(ball.z - pin.z) < 0.45 && Math.abs(ball.x - pin.x) < 0.42) {
            knock(pin, events, Math.min(1, ball.speed / 9));
            ball.speed = Math.max(2.2, ball.speed * 0.88);
            ball.vx += (pin.x - ball.x) * 0.35; // deflects off the pin
          }
        }
      }
      if (ball.z > 4.2) {
        settleLeft -= dt;
        if (settleLeft <= 0) settle(events);
      }
      return events;
    },
    // Roll the ball: aim -1 (left) to 1 (right), power 0..1, optional
    // spin -1..1. Returns whether the roll started.
    roll(aim, power, spin = 0) {
      if (g.over || g.phase !== 'ready') return false;
      if (![aim, power, spin].every(Number.isFinite)) return false;
      const a = Math.min(1, Math.max(-1, aim)) * cfg.aimScale;
      const p = Math.min(1, Math.max(0, power));
      knockedThisRoll = 0;
      gutter = false;
      settleLeft = 0.35;
      g.phase = 'rolling';
      g.ball = {
        x: a * 0.9, z: -6, vx: a * 0.55,
        speed: 4.5 + p * 5.5, spin: Math.min(1, Math.max(-1, spin)),
      };
      return true;
    },
  };
}

// ----------------------------------------------------------- basketball
export const HOOPS = {
  gravity: 7.5, launchX: 0, launchY: 1,
  gentle: { shots: 10, distance: 3.1, rim: 0.48, hoopY: 2.7, moving: 0 },
  easy: { shots: 10, distance: 3.9, rim: 0.4, hoopY: 3.0, moving: 0 },
  challenge: { shots: 12, distance: 4.5, rim: 0.34, hoopY: 3.1, moving: 0.35 },
};
const hoopSpeed = (power) => 4 + Math.min(1, Math.max(0, power)) * 7;

// Where a throw will go, for drawing an aim arc: points until it lands.
export function hoopTrajectory(angle, power, steps = 24) {
  const rad = (Math.min(80, Math.max(15, angle)) * Math.PI) / 180;
  const v = hoopSpeed(power);
  const points = [];
  for (let i = 0; i <= steps; i++) {
    const t = (i / steps) * 1.6;
    const x = HOOPS.launchX + v * Math.cos(rad) * t;
    const y = HOOPS.launchY + v * Math.sin(rad) * t - 0.5 * HOOPS.gravity * t * t;
    points.push({ x, y });
    if (y < 0 && i > 0) break;
  }
  return points;
}

// Toss the ball through the hoop: pick an angle and power, watch the
// arc. Baskets score 2, a clean swish 3, streaks add a bonus; misses
// bounce off rim or backboard and cost nothing. The hoop sits a little
// differently each shot, and slides side to side for older kids.
export function createHoops(opts) {
  const o = options(opts);
  const cfg = HOOPS[o.difficulty];
  const g = {
    ...base('hoops', o), shots: cfg.shots, taken: 0, baskets: 0, swishes: 0,
    phase: 'ready', // ready|flying|result
    hoop: { x: cfg.distance, y: cfg.hoopY, rim: cfg.rim },
    ball: null, lastShot: null,
  };
  const tick = clock(g, null);
  let hoopBase = cfg.distance, resultLeft = 0, scored = false, touched = false;

  function nextHoop() {
    hoopBase = cfg.distance + (o.random() * 2 - 1) * 0.35;
    g.hoop.x = hoopBase;
  }
  nextHoop();

  return {
    state: g,
    // Events: 'basket', 'swish', 'rim', 'miss', 'complete'.
    update(dt) {
      dt = stepDt(dt);
      if (g.over) return [];
      tick(dt);
      const events = [];
      if (cfg.moving) g.hoop.x = hoopBase + Math.sin(g.time * 1.1) * cfg.moving;
      if (g.phase === 'result') {
        resultLeft -= dt;
        if (resultLeft <= 0) {
          if (g.taken >= cfg.shots) { g.over = true; events.push('complete'); }
          else { g.phase = 'ready'; g.ball = null; nextHoop(); }
        }
        return events;
      }
      if (g.phase !== 'flying' || !g.ball) return events;
      const ball = g.ball;
      const beforeY = ball.y;
      ball.vy -= HOOPS.gravity * dt;
      ball.x += ball.vx * dt;
      ball.y += ball.vy * dt;
      // Dropping through the rim?
      if (!scored && ball.vy < 0 && beforeY > g.hoop.y && ball.y <= g.hoop.y &&
          Math.abs(ball.x - g.hoop.x) < cfg.rim) {
        scored = true;
        const swish = !touched && Math.abs(ball.x - g.hoop.x) < cfg.rim * 0.45;
        const points = (swish ? 3 : 2) + (g.streak >= 2 ? 1 : 0);
        g.score += points;
        g.baskets += 1;
        if (swish) g.swishes += 1;
        streakUp(g);
        g.lastShot = { result: swish ? 'swish' : 'basket', points };
        events.push(swish ? 'swish' : 'basket');
      }
      // Rim and backboard bounces (physics-lite).
      for (const rimX of [g.hoop.x - cfg.rim, g.hoop.x + cfg.rim]) {
        const dx = ball.x - rimX, dy = ball.y - g.hoop.y;
        const dist = Math.hypot(dx, dy);
        if (!scored && dist > 0.001 && dist < 0.06) {
          ball.x = rimX + (dx / dist) * 0.06;
          ball.y = g.hoop.y + (dy / dist) * 0.06;
          ball.vx = (dx / dist) * Math.max(0.8, Math.abs(ball.vx) * 0.4);
          ball.vy = (dy / dist) * Math.max(0.6, Math.abs(ball.vy) * 0.4);
          touched = true;
          events.push('rim');
        }
      }
      if (ball.x > g.hoop.x + cfg.rim + 0.18 && ball.y > g.hoop.y - 0.2 && ball.y < g.hoop.y + 1.1 && ball.vx > 0) {
        ball.x = g.hoop.x + cfg.rim + 0.18;
        ball.vx = -ball.vx * 0.5;
        touched = true;
        events.push('rim');
      }
      if (ball.y <= 0.18) {
        ball.y = 0.18;
        if (!scored) {
          g.streak = 0;
          g.lastShot = { result: 'miss', points: 0 };
          events.push('miss');
        }
        g.phase = 'result';
        resultLeft = 0.7;
      }
      return events;
    },
    // Throw: angle in degrees, power 0..1. Returns whether it launched.
    throwBall(angle, power) {
      if (g.over || g.phase !== 'ready' || ![angle, power].every(Number.isFinite)) return false;
      const rad = (Math.min(80, Math.max(15, angle)) * Math.PI) / 180;
      const v = hoopSpeed(power);
      scored = false;
      touched = false;
      g.taken += 1;
      g.phase = 'flying';
      g.ball = { x: HOOPS.launchX, y: HOOPS.launchY, vx: v * Math.cos(rad), vy: v * Math.sin(rad) };
      return true;
    },
  };
}

// ------------------------------------------------------------ ring toss
export const RINGS = {
  pegs: [ // x across, z away; the middle peg is the prize
    { x: -1.2, z: 1.2, value: 5, colour: 'red' }, { x: 0, z: 1.2, value: 10, colour: 'blue' },
    { x: 1.2, z: 1.2, value: 5, colour: 'yellow' }, { x: -1.2, z: 2.4, value: 10, colour: 'green' },
    { x: 0, z: 2.4, value: 25, colour: 'rainbow' }, { x: 1.2, z: 2.4, value: 10, colour: 'purple' },
    { x: -1.2, z: 3.6, value: 15, colour: 'orange' }, { x: 0, z: 3.6, value: 15, colour: 'pink' },
    { x: 1.2, z: 3.6, value: 15, colour: 'teal' },
  ],
  gentle: { rings: 8, capture: 0.55, wobble: 0.1 },
  easy: { rings: 8, capture: 0.42, wobble: 0.18 },
  challenge: { rings: 10, capture: 0.32, wobble: 0.26 },
};

// Toss rings onto pegs: aim left-right, power for distance. A ring that
// lands on a peg scores its value, a near miss leans and scores 1, and
// landing on every colour earns a rainbow bonus. Top-down world: the
// ring flies from (0, 0) to x = aim * 2, z = power * 4.4, give or take
// a little wobble.
export function createRings(opts) {
  const o = options(opts);
  const cfg = RINGS[o.difficulty];
  const g = {
    ...base('rings', o), rings: cfg.rings, thrown: 0, landed: 0,
    pegs: RINGS.pegs.map((peg) => ({ ...peg, rings: 0 })),
    colours: [], phase: 'ready', // ready|flying|result
    ring: null, lastToss: null,
  };
  const tick = clock(g, null);
  let flight = null, resultLeft = 0;

  return {
    state: g,
    // Events: 'landed', 'lean', 'miss', 'rainbow', 'complete'.
    update(dt) {
      dt = stepDt(dt);
      if (g.over) return [];
      tick(dt);
      const events = [];
      if (g.phase === 'result') {
        resultLeft -= dt;
        if (resultLeft <= 0) {
          if (g.thrown >= cfg.rings) { g.over = true; events.push('complete'); }
          else { g.phase = 'ready'; g.ring = null; }
        }
        return events;
      }
      if (g.phase !== 'flying' || !flight) return events;
      flight.t += dt / 0.75;
      const t = Math.min(1, flight.t);
      g.ring = {
        x: flight.to.x * t, z: flight.to.z * t,
        height: Math.sin(t * Math.PI) * 1.1, t,
      };
      if (t < 1) return events;
      const { x, z } = flight.to;
      let nearest = null, nearestDist = Infinity;
      for (const peg of g.pegs) {
        const dist = Math.hypot(peg.x - x, peg.z - z);
        if (dist < nearestDist) { nearestDist = dist; nearest = peg; }
      }
      if (nearestDist <= cfg.capture) {
        nearest.rings += 1;
        g.landed += 1;
        g.score += nearest.value;
        streakUp(g);
        g.lastToss = { result: 'landed', peg: nearest.colour, points: nearest.value };
        events.push('landed');
        if (!g.colours.includes(nearest.colour)) {
          g.colours.push(nearest.colour);
          if (g.colours.length === g.pegs.length) { g.score += 30; events.push('rainbow'); }
        }
      } else if (nearestDist <= cfg.capture * 1.9) {
        g.score += 1;
        g.lastToss = { result: 'lean', peg: nearest.colour, points: 1 };
        events.push('lean');
      } else {
        g.streak = 0;
        g.lastToss = { result: 'miss', peg: null, points: 0 };
        events.push('miss');
      }
      flight = null;
      g.phase = 'result';
      resultLeft = 0.6;
      return events;
    },
    // Toss a ring: aim -1..1, power 0..1. Returns whether it flew.
    toss(aim, power) {
      if (g.over || g.phase !== 'ready' || ![aim, power].every(Number.isFinite)) return false;
      const wobble = () => (o.random() * 2 - 1) * cfg.wobble;
      flight = {
        t: 0,
        to: {
          x: Math.min(1, Math.max(-1, aim)) * 2 + wobble(),
          z: Math.min(1, Math.max(0, power)) * 4.4 + wobble(),
        },
      };
      g.thrown += 1;
      g.phase = 'flying';
      g.ring = { x: 0, z: 0, height: 0, t: 0 };
      return true;
    },
  };
}

// ---------------------------------------------------------- balloon pop
export const BALLOONS = {
  colours: [
    { id: 'red', hex: '#ff5d5d' }, { id: 'blue', hex: '#4d96ff' },
    { id: 'yellow', hex: '#ffd93d' }, { id: 'green', hex: '#6bcb77' },
    { id: 'purple', hex: '#9b72f2' }, { id: 'pink', hex: '#ff7ac3' },
  ],
  gentle: { seconds: 45, gap: 1.0, rise: 0.75, kinds: 3, targetEvery: 3 },
  easy: { seconds: 45, gap: 0.85, rise: 1.0, kinds: 4, targetEvery: 3 },
  challenge: { seconds: 45, gap: 0.7, rise: 1.3, kinds: 6, targetEvery: 4 },
};

// Balloons float up; pop only the colour the pet asks for. The wrong
// colour just wobbles (it does not pop), a golden balloon is always
// worth bonus points, and balloons that float away cost nothing.
// Distinct from the bubble game in games.js: this one is colour-matching.
export function createBalloons(opts) {
  const o = options(opts);
  const cfg = BALLOONS[o.difficulty];
  const palette = BALLOONS.colours.slice(0, cfg.kinds);
  const g = {
    ...base('balloons', o), popped: 0, wobbles: 0, balloons: [],
    target: palette[0], targetProgress: 0,
  };
  const tick = clock(g, o.seconds ?? cfg.seconds);
  let nextId = 0, wait = 0.3;

  const newTarget = () => {
    const others = palette.filter((c) => c.id !== g.target.id);
    g.target = pick(o.random, others);
    g.targetProgress = 0;
  };
  g.target = pick(o.random, palette);

  return {
    state: g,
    // Events: 'float', 'escape', 'target' (new colour asked for), 'end'.
    update(dt) {
      dt = stepDt(dt);
      if (g.over) return [];
      if (tick(dt)) { g.balloons = []; return ['end']; }
      const events = [];
      wait -= dt;
      if (wait <= 0 && g.balloons.length < 12) {
        const golden = o.random() < 0.07;
        // The asked-for colour turns up often enough to keep it fun.
        const colour = golden ? { id: 'golden', hex: '#ffc93d' }
          : o.random() < 0.42 ? g.target : pick(o.random, palette);
        g.balloons.push({
          id: nextId++, colour: colour.id, hex: colour.hex, golden,
          x: (o.random() * 2 - 1) * 1.7, y: -0.4, sway: o.random() * 6.28, r: 0.36,
        });
        wait = cfg.gap;
        events.push('float');
      }
      g.balloons = g.balloons.filter((b) => {
        b.y += cfg.rise * (b.golden ? 1.25 : 1) * dt;
        b.x += Math.sin(g.time * 1.6 + b.sway) * 0.25 * dt;
        if (b.y > 4.4) { events.push('escape'); return false; }
        return true;
      });
      return events;
    },
    // Pop a balloon by id. Returns 'pop', 'gold', 'wobble' (wrong colour,
    // balloon stays) or null if it has floated away / once over.
    pop(id) {
      if (g.over) return null;
      const balloon = g.balloons.find((b) => b.id === id);
      if (!balloon) return null;
      if (!balloon.golden && balloon.colour !== g.target.id) {
        g.wobbles += 1;
        g.streak = 0;
        return 'wobble';
      }
      g.balloons = g.balloons.filter((b) => b !== balloon);
      g.popped += 1;
      g.score += balloon.golden ? 5 : 2;
      streakUp(g);
      if (!balloon.golden) {
        g.targetProgress += 1;
        if (g.targetProgress >= cfg.targetEvery) newTarget();
      }
      return balloon.golden ? 'gold' : 'pop';
    },
  };
}

// ------------------------------------------------------------ catalogue
// For a games menu: id, display bits, the ages it suits, and its creator.
// `view` is a hint for the UI — all of these draw happily either way.
export const PLAYTIME_GAMES = [
  { id: 'stack', title: 'Stack the Tower', icon: '🧱', ages: '3+', view: '2D or 3D', create: createStack },
  { id: 'runner', title: 'Pet Run', icon: '🏃', ages: '3+', view: '3D or 2D', create: createRunner },
  { id: 'slice', title: 'Fruit Slice', icon: '🍉', ages: '4+', view: '2D', create: createSlice },
  { id: 'maze', title: 'Maze Wander', icon: '🌀', ages: '3+', view: '2D or 3D', create: createMaze },
  { id: 'match3', title: 'Treat Match', icon: '🍓', ages: '4+', view: '2D', create: createMatch3 },
  { id: 'fishing', title: 'Fishing Pond', icon: '🎣', ages: '3+', view: '2D or 3D', create: createFishing },
  { id: 'race', title: 'Tap Race', icon: '🏁', ages: '2+', view: '2D or 3D', create: createRace },
  { id: 'bowling', title: 'Bowling', icon: '🎳', ages: '3+', view: '3D or 2D', create: createBowling },
  { id: 'hoops', title: 'Hoop Toss', icon: '🏀', ages: '4+', view: '2D or 3D', create: createHoops },
  { id: 'rings', title: 'Ring Toss', icon: '⭕', ages: '3+', view: '2D or 3D', create: createRings },
  { id: 'balloons', title: 'Balloon Pop', icon: '🎈', ages: '2+', view: '2D', create: createBalloons },
];
