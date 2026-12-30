// Board & party games for two players on the SAME device (pass-and-play),
// one player against the pet, or solo where that makes sense.
//
// Pure logic, no browser APIs, no storage, no network: nothing here can
// reach another person — no online play, no chat, no names are collected.
// The UI draws `game.state`, forwards taps to `game.move(...)` (or the
// named alias, e.g. `flip`, `drop`, `roll`), and shows the result object
// each move returns. An invalid move returns null and changes nothing.
//
// Every game shares one shape:
//   const game = createTicTacToe({ mode: 'pet', difficulty: 'easy' });
//   game.state            plain data for rendering (read it fresh each draw)
//   game.move(...)        the current player's move; result object or null
//   game.legalMoves()     what move() would accept right now
//   game.winner()         0, 1, 'draw', or null while playing
//   game.reset(options?)  rematch: scores cleared, wins tally kept, the
//                         starting player swaps unless options.first is set
//   game.aiMove()         pet games only: make the pet's move (call it after
//                         a short delay so the child sees their own move
//                         land first). Null when it is not the pet's turn.
//   game.aiTurn()         dice/pair-match pet games: aiMove until the turn ends
//   game.tick(dtSeconds)  pair-match/reaction only: advance timers (rAF dt)
//
// Options for every create* function:
//   mode        '2p' (pass-and-play, default), 'pet' (vs the pet AI), or
//               'solo' where listed in BOARD_GAMES. Unknown values fall
//               back to '2p' rather than crashing.
//   difficulty  'easy' (default: the pet makes mistakes, rolls a smaller
//               die, reacts slowly) or 'medium' (the pet takes wins,
//               blocks yours, rolls a fair die, reacts faster — but is
//               still beatable; nothing here plays perfectly).
//   random      a () => [0, 1) source. Inject createRng(seed) for a
//               deterministic game (tests, replays); a misbehaving source
//               is clamped, never trusted.
//   first       0 or 1, who starts (default 0).
//
// Players are always 0 and 1; state.labels says who they are
// (['Player 1', 'Player 2'], ['You', 'Pet'] or ['You'] solo). In 'pet'
// mode move() only accepts the child's move — the pet moves via aiMove(),
// except rock-paper-scissors and reaction race, where the pet's pick /
// reaction time is generated inside the round. In rock-paper-scissors
// pass-and-play the first pick is kept OUT of state until both players
// have picked, so the UI can safely render state on the pass screen;
// still show a "pass to Player 2" screen between picks.

// ---------- Shared helpers ----------

// A random source made safe: always a number in [0, 1), even if the one
// handed in misbehaves, so a die can never land off the board.
function safeRandom(random) {
  return () => {
    const r = typeof random === 'function' ? random() : NaN;
    return Number.isFinite(r) ? Math.min(0.999999, Math.max(0, r)) : 0.5;
  };
}

// Deterministic PRNG (mulberry32) from any seed, for tests and replays:
// the same seed always deals the same cards and rolls the same dice.
export function createRng(seed = 1) {
  let h = 2166136261; // FNV-1a, so string seeds work too
  const text = String(seed);
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  let a = h >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const whole = (n) => Number.isInteger(n);
const other = (player) => 1 - player;
const clampInt = (value, low, high, fallback) =>
  whole(value) ? Math.min(high, Math.max(low, value)) : fallback;

function pickFrom(list, random) {
  return list[Math.min(list.length - 1, Math.floor(random() * list.length))];
}

function rollDie(random, sides) {
  return 1 + Math.floor(random() * sides);
}

// The pet's die: on easy it takes smaller hops so a young child wins more
// often; on medium it rolls the same fair die as the child.
export function petDieSides(difficulty) {
  return difficulty === 'medium' ? 6 : 4;
}

function normalise(options, allowedModes) {
  const opts = options && typeof options === 'object' ? options : {};
  return {
    mode: allowedModes.includes(opts.mode) ? opts.mode : '2p',
    difficulty: opts.difficulty === 'medium' ? 'medium' : 'easy',
    first: opts.first === 1 ? 1 : 0,
    random: safeRandom(opts.random ?? Math.random),
    raw: opts,
  };
}

function labelsFor(mode) {
  if (mode === 'pet') return ['You', 'Pet'];
  if (mode === 'solo') return ['You'];
  return ['Player 1', 'Player 2'];
}

// Fields every game state carries. `wins`/`draws` survive reset() so the
// UI can show a running tally across rematches.
function baseState(kind, cfg) {
  return {
    kind,
    mode: cfg.mode,
    difficulty: cfg.difficulty,
    labels: labelsFor(cfg.mode),
    first: cfg.mode === 'solo' ? 0 : cfg.first,
    turn: cfg.mode === 'solo' ? 0 : cfg.first,
    scores: [0, 0],
    moves: 0,
    winner: null, // 0 | 1 | 'draw' | null
    over: false,
    lastMove: null,
    wins: [0, 0],
    draws: 0,
  };
}

// End the game exactly once, updating the rematch tally.
function finish(state, winner) {
  if (state.over) return;
  state.over = true;
  state.winner = winner;
  if (winner === 'draw') state.draws += 1;
  else state.wins[winner] += 1;
}

// Wrap a game's fresh-state builder + actions into the shared shape.
// `build(cfg)` returns a new state; reset() rebuilds it, keeping the
// tally and swapping who starts (unless told otherwise), and keeps using
// the same random stream so a seeded game stays deterministic.
function makeGame(kind, allowedModes, options, build, actions) {
  let cfg = normalise(options, allowedModes);
  let state = build(cfg);
  const game = {
    get state() {
      return state;
    },
    winner: () => state.winner,
    reset(next = {}) {
      const tally = { wins: state.wins, draws: state.draws };
      const merged = { ...cfg.raw, ...next };
      if (next.first === undefined && cfg.mode !== 'solo') {
        merged.first = other(state.first); // loser-or-not, take turns starting
      }
      cfg = normalise({ ...merged, random: cfg.random }, allowedModes);
      state = build(cfg);
      state.wins = tally.wins;
      state.draws = tally.draws;
      if (actions.onReset) actions.onReset(cfg);
      return state;
    },
  };
  for (const [name, fn] of Object.entries(actions)) {
    if (name !== 'onReset') game[name] = (...args) => fn(() => state, cfg, ...args);
  }
  return game;
}

// In pet mode the child is player 0 and the pet is player 1; move() must
// not let a stray tap play the pet's turn for it.
const childsTurn = (state) => state.mode !== 'pet' || state.turn === 0;
const petsTurn = (state) => state.mode === 'pet' && state.turn === 1 && !state.over;

// ---------- Tic-tac-toe ----------

export const TIC_TAC_TOE = { size: 3, marks: ['X', 'O'] };
const TTT_LINES = [
  [0, 1, 2], [3, 4, 5], [6, 7, 8], // rows
  [0, 3, 6], [1, 4, 7], [2, 5, 8], // columns
  [0, 4, 8], [2, 4, 6], // diagonals
];

function tttWinningLine(board, player) {
  return TTT_LINES.find((line) => line.every((cell) => board[cell] === player)) ?? null;
}

// Where the pet plays. Medium: win, else block, else centre/corners/sides
// (no fork defence, so a clever child still wins). Easy: usually a random
// square — it will miss wins and blocks, which is the point.
export function ticTacToeAiMove(board, player, difficulty = 'easy', random = Math.random) {
  random = safeRandom(random);
  const empty = board.flatMap((cell, i) => (cell === null ? [i] : []));
  if (empty.length === 0) return null;
  if (difficulty !== 'medium' && random() < 0.65) return pickFrom(empty, random);

  const completes = (who) =>
    empty.find((cell) => {
      board[cell] = who;
      const wins = tttWinningLine(board, who) !== null;
      board[cell] = null;
      return wins;
    });
  const tiers = [
    [completes(player)],
    [completes(other(player))],
    [4],
    [0, 2, 6, 8],
    [1, 3, 5, 7],
  ];
  for (const tier of tiers) {
    const options = tier.filter((cell) => cell !== undefined && board[cell] === null);
    if (options.length > 0) return pickFrom(options, random);
  }
  return pickFrom(empty, random);
}

export function createTicTacToe(options) {
  const play = (get, cfg, cell, byPet) => {
    const s = get();
    if (s.over || !whole(cell) || cell < 0 || cell > 8 || s.board[cell] !== null) return null;
    if (byPet ? !petsTurn(s) : !childsTurn(s)) return null;
    const player = s.turn;
    s.board[cell] = player;
    s.moves += 1;
    const line = tttWinningLine(s.board, player);
    const draw = !line && s.moves === 9;
    s.winningLine = line ? [...line] : null;
    if (line) {
      s.scores[player] += 1;
      finish(s, player);
    } else if (draw) {
      finish(s, 'draw');
    } else {
      s.turn = other(player);
    }
    s.lastMove = { player, cell, winner: s.winner, winningLine: s.winningLine };
    return { ...s.lastMove, draw };
  };

  return makeGame('tic-tac-toe', ['2p', 'pet'], options,
    (cfg) => ({ ...baseState('tic-tac-toe', cfg), board: Array(9).fill(null), winningLine: null }),
    {
      move: (get, cfg, cell) => play(get, cfg, cell, false),
      legalMoves: (get) => (get().over ? [] : get().board.flatMap((c, i) => (c === null ? [i] : []))),
      aiMove: (get, cfg) => {
        const s = get();
        if (!petsTurn(s)) return null;
        return play(get, cfg, ticTacToeAiMove(s.board, 1, s.difficulty, cfg.random), true);
      },
    });
}

// ---------- Pair match ----------

export const PAIR_MATCH = { minPairs: 2, maxPairs: 8, defaultPairs: 6, showTime: 0.9 };
export const PAIR_MATCH_FACES = ['🐱', '🐶', '🐰', '🐼', '🦊', '😺', '🐵', '🐧', '🦄'];

// Solo star rating: gentle — finishing always earns at least one star.
export function memoryStars(pairs, moves) {
  if (moves <= Math.ceil(pairs * 1.5)) return 3;
  if (moves <= Math.ceil(pairs * 2.5)) return 2;
  return 1;
}

// Which card the pet turns over. It remembers cards it has seen face up
// (seenFaces, one entry per card, null if never seen). Medium usually
// remembers a known pair; easy usually forgets. `open` holds the card
// already face up this turn, if any.
export function pairMatchAiFlip(cards, open, seenFaces, difficulty = 'easy', random = Math.random) {
  random = safeRandom(random);
  const down = cards.flatMap((card, i) => (!card.up && !card.matched ? [i] : []));
  if (down.length === 0) return null;
  const recall = difficulty === 'medium' ? 0.9 : 0.35;

  // Cards whose mate's hiding place is known.
  let known = [];
  if (open.length === 1) {
    const face = cards[open[0]].face;
    known = down.filter((i) => seenFaces[i] === face);
  } else {
    const byFace = new Map();
    for (const i of down) {
      if (seenFaces[i] === null) continue;
      if (!byFace.has(seenFaces[i])) byFace.set(seenFaces[i], []);
      byFace.get(seenFaces[i]).push(i);
    }
    known = [...byFace.values()].filter((group) => group.length >= 2).flat();
  }

  if (known.length > 0) {
    if (random() < recall) return open.length === 1 ? known[0] : pickFrom(known, random);
    // Forgot: deliberately avoid the known card(s) if anything else is left,
    // so easy really does make the mistake.
    const rest = down.filter((i) => !known.includes(i));
    if (rest.length > 0) return pickFrom(rest, random);
  }
  return pickFrom(down, random);
}

export function createPairMatch(options) {
  const pairsOf = (cfg) => clampInt(cfg.raw.pairs, PAIR_MATCH.minPairs, PAIR_MATCH.maxPairs, PAIR_MATCH.defaultPairs);

  const build = (cfg) => {
    const pairs = pairsOf(cfg);
    const faces = [...PAIR_MATCH_FACES];
    for (let i = faces.length - 1; i > 0; i--) {
      const j = Math.floor(cfg.random() * (i + 1));
      [faces[i], faces[j]] = [faces[j], faces[i]];
    }
    const deck = [...faces.slice(0, pairs), ...faces.slice(0, pairs)];
    for (let i = deck.length - 1; i > 0; i--) {
      const j = Math.floor(cfg.random() * (i + 1));
      [deck[i], deck[j]] = [deck[j], deck[i]];
    }
    return {
      ...baseState('pair-match', cfg),
      pairs,
      cards: deck.map((face) => ({ face, up: false, matched: false })),
      open: [], // indices face up this turn (0, 1 or 2)
      phase: 'pick', // 'pick' | 'reveal' (two mismatched cards showing)
      revealLeft: 0, // seconds until they turn back (tick counts down)
      seenFaces: Array(deck.length).fill(null), // what the pet has seen
      matchedPairs: 0,
      movesBy: [0, 0],
      elapsed: 0, // seconds since the first flip (solo timer / pace)
      started: false,
      stars: null, // solo only, set when finished
    };
  };

  const turnBack = (s) => {
    for (const i of s.open) s.cards[i].up = false;
    s.open = [];
    s.phase = 'pick';
    s.revealLeft = 0;
    if (s.mode !== 'solo') s.turn = other(s.turn);
  };

  const flip = (get, cfg, index, byPet) => {
    const s = get();
    if (s.over || s.phase !== 'pick' || !whole(index)) return null;
    if (byPet ? !petsTurn(s) : !childsTurn(s)) return null;
    const card = s.cards[index];
    if (!card || card.up || card.matched) return null;

    s.started = true;
    card.up = true;
    s.seenFaces[index] = card.face; // the pet watches every flip
    s.open.push(index);
    const player = s.turn;
    if (s.open.length === 1) {
      s.lastMove = { player, index, face: card.face, event: 'flip' };
      return { ...s.lastMove };
    }

    s.moves += 1;
    s.movesBy[player] += 1;
    const [a, b] = s.open;
    if (s.cards[a].face !== s.cards[b].face) {
      s.phase = 'reveal';
      s.revealLeft = PAIR_MATCH.showTime;
      s.lastMove = { player, index, face: card.face, event: 'miss', open: [...s.open] };
      return { ...s.lastMove };
    }

    s.cards[a].matched = s.cards[b].matched = true;
    s.open = [];
    s.matchedPairs += 1;
    s.scores[player] += 1;
    // A match earns another turn (classic rules); solo just keeps going.
    if (s.matchedPairs === s.pairs) {
      if (s.mode === 'solo') {
        s.stars = memoryStars(s.pairs, s.moves);
        finish(s, 0);
      } else if (s.scores[0] === s.scores[1]) {
        finish(s, 'draw');
      } else {
        finish(s, s.scores[0] > s.scores[1] ? 0 : 1);
      }
    }
    s.lastMove = { player, index, face: card.face, event: 'match', winner: s.winner };
    return { ...s.lastMove };
  };

  const actions = {
    move: (get, cfg, index) => flip(get, cfg, index, false),
    flip: (get, cfg, index) => flip(get, cfg, index, false),
    legalMoves: (get) => {
      const s = get();
      if (s.over || s.phase !== 'pick') return [];
      return s.cards.flatMap((card, i) => (!card.up && !card.matched ? [i] : []));
    },
    // Advance the solo timer and the mismatch reveal. Returns events:
    // 'turn-back' when the two showing cards flip down and the turn passes.
    tick: (get, cfg, dt) => {
      const s = get();
      const events = [];
      if (s.over || !Number.isFinite(dt) || dt <= 0) return events;
      const step = Math.min(dt, 60);
      if (s.started) s.elapsed += step;
      if (s.phase === 'reveal' && (s.revealLeft -= step) <= 0) {
        turnBack(s);
        events.push('turn-back');
      }
      return events;
    },
    // Turn the mismatched pair back now (e.g. the child taps to continue).
    resolve: (get) => {
      const s = get();
      if (s.over || s.phase !== 'reveal') return false;
      turnBack(s);
      return true;
    },
    aiMove: (get, cfg) => {
      const s = get();
      if (!petsTurn(s) || s.phase !== 'pick') return null;
      return flip(get, cfg, pairMatchAiFlip(s.cards, s.open, s.seenFaces, s.difficulty, cfg.random), true);
    },
    // The pet's whole turn in one call (matches chain; a miss resolves).
    aiTurn: (get, cfg) => {
      const results = [];
      for (let guard = 0; guard < 40 && petsTurn(get()); guard++) {
        const s = get();
        if (s.phase === 'reveal') {
          actions.resolve(get, cfg);
          break;
        }
        const result = actions.aiMove(get, cfg);
        if (!result) break;
        results.push(result);
      }
      if (get().phase === 'reveal') actions.resolve(get, cfg);
      return results;
    },
  };
  actions.update = actions.tick;
  return makeGame('pair-match', ['2p', 'pet', 'solo'], options, build, actions);
}

// ---------- Dice races: ladders & slides mini, pet race ----------

export const LADDERS_AND_SLIDES = {
  size: 30,
  ladders: { 3: 16, 8: 18, 12: 25, 21: 28 },
  slides: { 17: 6, 23: 10, 27: 15, 29: 19 },
};

export const PET_RACE = {
  size: 20,
  boosts: { 3: 6, 11: 15, 17: 19 }, // tailwind squares
  puddles: { 7: 4, 14: 10, 18: 13 }, // muddy puddles slide you back
};

// Shared engine: roll, move, maybe slide/climb, first to reach or pass
// the finish wins (no exact-roll frustration for little kids).
function createDiceRace(kind, config, options) {
  const specials = {};
  for (const [from, to] of Object.entries(config.up)) specials[from] = { event: config.upEvent, to };
  for (const [from, to] of Object.entries(config.down)) specials[from] = { event: config.downEvent, to };

  const build = (cfg) => ({
    ...baseState(kind, cfg),
    size: config.size,
    positions: cfg.mode === 'solo' ? [0] : [0, 0], // 0 = start, size = finish
    rolls: [0, 0],
    lastRoll: null,
  });

  const roll = (get, cfg, byPet) => {
    const s = get();
    if (s.over) return null;
    if (byPet ? !petsTurn(s) : !childsTurn(s)) return null;
    const player = s.turn;
    const sides = byPet ? petDieSides(s.difficulty) : 6;
    const value = rollDie(cfg.random, sides);
    const from = s.positions[player];
    const landed = Math.min(config.size, from + value);
    let to = landed;
    let event = 'move';
    if (landed < config.size && specials[landed]) {
      ({ event, to } = specials[landed]);
    }
    s.positions[player] = to;
    s.rolls[player] += 1;
    s.moves += 1;
    s.lastRoll = value;
    const extraTurn = config.extraOnSix && value === 6 && to < config.size && s.mode !== 'solo';
    if (to >= config.size) {
      s.scores[player] += 1;
      finish(s, player);
      event = 'win';
    } else if (!extraTurn && s.mode !== 'solo') {
      s.turn = other(player);
    }
    s.lastMove = { player, roll: value, sides, from, landed, to, event, extraTurn, winner: s.winner };
    return { ...s.lastMove };
  };

  const actions = {
    move: (get, cfg) => roll(get, cfg, false),
    roll: (get, cfg) => roll(get, cfg, false),
    legalMoves: (get) => (get().over ? [] : ['roll']),
    aiMove: (get, cfg) => (petsTurn(get()) ? roll(get, cfg, true) : null),
    aiTurn: (get, cfg) => {
      const results = [];
      for (let guard = 0; guard < 20 && petsTurn(get()); guard++) {
        const result = roll(get, cfg, true);
        if (!result) break;
        results.push(result);
      }
      return results;
    },
  };
  return makeGame(kind, ['2p', 'pet', 'solo'], options, build, actions);
}

export function createLaddersAndSlides(options) {
  return createDiceRace('ladders-and-slides', {
    size: LADDERS_AND_SLIDES.size, up: LADDERS_AND_SLIDES.ladders, upEvent: 'ladder',
    down: LADDERS_AND_SLIDES.slides, downEvent: 'slide', extraOnSix: false,
  }, options);
}

export function createPetRace(options) {
  return createDiceRace('pet-race', {
    size: PET_RACE.size, up: PET_RACE.boosts, upEvent: 'boost',
    down: PET_RACE.puddles, downEvent: 'puddle', extraOnSix: true, // roll a 6, go again
  }, options);
}

// ---------- Four in a Row mini (6 columns x 5 rows) ----------

export const FOUR_IN_A_ROW = { cols: 6, rows: 5, inARow: 4 };

// Row a counter dropped in `col` would land on (0 = top), or -1 if full.
export function fourInARowDropRow(board, col) {
  if (!whole(col) || col < 0 || col >= FOUR_IN_A_ROW.cols) return -1;
  for (let row = FOUR_IN_A_ROW.rows - 1; row >= 0; row--) {
    if (board[row][col] === null) return row;
  }
  return -1;
}

function fourInARowLine(board, row, col, player) {
  for (const [dr, dc] of [[0, 1], [1, 0], [1, 1], [1, -1]]) {
    const cells = [[row, col]];
    for (const sign of [1, -1]) {
      let r = row + dr * sign;
      let c = col + dc * sign;
      while (board[r]?.[c] === player) {
        cells.push([r, c]);
        r += dr * sign;
        c += dc * sign;
      }
    }
    if (cells.length >= FOUR_IN_A_ROW.inARow) return cells.slice(0, FOUR_IN_A_ROW.inARow);
  }
  return null;
}

// Which column the pet drops in. Medium: win, else block, else avoid
// handing the child an immediate win, preferring the middle. Easy:
// usually a random column — it will miss wins and blocks.
export function fourInARowAiColumn(board, player, difficulty = 'easy', random = Math.random) {
  random = safeRandom(random);
  const legal = [];
  for (let col = 0; col < FOUR_IN_A_ROW.cols; col++) {
    if (fourInARowDropRow(board, col) >= 0) legal.push(col);
  }
  if (legal.length === 0) return null;
  if (difficulty !== 'medium' && random() < 0.6) return pickFrom(legal, random);

  const winsWith = (col, who) => {
    const row = fourInARowDropRow(board, col);
    if (row < 0) return false;
    board[row][col] = who;
    const wins = fourInARowLine(board, row, col, who) !== null;
    board[row][col] = null;
    return wins;
  };
  const centreFirst = [...legal].sort(
    (a, b) => Math.abs(a - (FOUR_IN_A_ROW.cols - 1) / 2) - Math.abs(b - (FOUR_IN_A_ROW.cols - 1) / 2),
  );
  const winning = centreFirst.find((col) => winsWith(col, player));
  if (winning !== undefined) return winning;
  const blocking = centreFirst.find((col) => winsWith(col, other(player)));
  if (blocking !== undefined) return blocking;
  const safe = centreFirst.filter((col) => {
    const row = fourInARowDropRow(board, col);
    board[row][col] = player;
    const givesWin = legal.some((next) => next !== col && winsWith(next, other(player)))
      || winsWith(col, other(player)); // the square it just opened up
    board[row][col] = null;
    return !givesWin;
  });
  return pickFrom((safe.length > 0 ? safe : centreFirst).slice(0, 2), random);
}

export function createFourInARow(options) {
  const build = (cfg) => ({
    ...baseState('four-in-a-row', cfg),
    cols: FOUR_IN_A_ROW.cols,
    rows: FOUR_IN_A_ROW.rows,
    board: Array.from({ length: FOUR_IN_A_ROW.rows }, () => Array(FOUR_IN_A_ROW.cols).fill(null)),
    heights: Array(FOUR_IN_A_ROW.cols).fill(0),
    winningCells: null,
  });

  const drop = (get, cfg, col, byPet) => {
    const s = get();
    if (s.over || (byPet ? !petsTurn(s) : !childsTurn(s))) return null;
    const row = fourInARowDropRow(s.board, col);
    if (row < 0) return null;
    const player = s.turn;
    s.board[row][col] = player;
    s.heights[col] += 1;
    s.moves += 1;
    const line = fourInARowLine(s.board, row, col, player);
    const draw = !line && s.moves === FOUR_IN_A_ROW.cols * FOUR_IN_A_ROW.rows;
    s.winningCells = line;
    if (line) {
      s.scores[player] += 1;
      finish(s, player);
    } else if (draw) {
      finish(s, 'draw');
    } else {
      s.turn = other(player);
    }
    s.lastMove = { player, col, row, winner: s.winner, winningCells: line };
    return { ...s.lastMove, draw };
  };

  return makeGame('four-in-a-row', ['2p', 'pet'], options, build, {
    move: (get, cfg, col) => drop(get, cfg, col, false),
    drop: (get, cfg, col) => drop(get, cfg, col, false),
    legalMoves: (get) => {
      const s = get();
      if (s.over) return [];
      return s.heights.flatMap((h, col) => (h < FOUR_IN_A_ROW.rows ? [col] : []));
    },
    aiMove: (get, cfg) => {
      const s = get();
      if (!petsTurn(s)) return null;
      return drop(get, cfg, fourInARowAiColumn(s.board, 1, s.difficulty, cfg.random), true);
    },
  });
}

// ---------- Rock, paper, scissors ----------

export const RPS_CHOICES = ['rock', 'paper', 'scissors'];
const RPS_BEATS = { rock: 'scissors', paper: 'rock', scissors: 'paper' };
const RPS_COUNTER = { rock: 'paper', paper: 'scissors', scissors: 'rock' };

// 0 if the first pick wins, 1 if the second does, 'draw', null if invalid.
export function judgeRockPaperScissors(a, b) {
  if (!RPS_CHOICES.includes(a) || !RPS_CHOICES.includes(b)) return null;
  if (a === b) return 'draw';
  return RPS_BEATS[a] === b ? 0 : 1;
}

// The pet's pick. Easy: random. Medium: usually counters whatever the
// child has picked most often so far — vary your picks to beat it.
export function rockPaperScissorsAiPick(childHistory, difficulty = 'easy', random = Math.random) {
  random = safeRandom(random);
  const history = Array.isArray(childHistory)
    ? childHistory.filter((choice) => RPS_CHOICES.includes(choice))
    : [];
  if (difficulty === 'medium' && history.length > 0 && random() < 0.7) {
    const counts = { rock: 0, paper: 0, scissors: 0 };
    for (const choice of history) counts[choice] += 1;
    // Most frequent; ties go to the most recent of the tied picks.
    let favourite = history[history.length - 1];
    for (const choice of history) {
      if (counts[choice] >= counts[favourite]) favourite = choice;
    }
    return RPS_COUNTER[favourite];
  }
  return pickFrom(RPS_CHOICES, random);
}

export function createRockPaperScissors(options) {
  // The first pass-and-play pick lives here, never in state, until reveal.
  let pending = null;
  const targetOf = (cfg) => clampInt(cfg.raw.target, 1, 10, 3);

  const build = (cfg) => ({
    ...baseState('rock-paper-scissors', cfg),
    labels: cfg.mode === '2p' ? labelsFor('2p') : labelsFor('pet'), // solo = vs pet
    target: targetOf(cfg),
    round: 0,
    picks: [null, null], // revealed picks of the last finished round
    awaiting: cfg.mode === 'solo' ? 0 : cfg.first, // who picks next
    history: [], // [{ picks: [a, b], winner: 0 | 1 | 'draw' }]
    lastRound: null,
  });

  const resolveRound = (s, picks) => {
    const winner = judgeRockPaperScissors(picks[0], picks[1]);
    s.round += 1;
    s.moves += 1;
    s.picks = [...picks];
    if (winner !== 'draw') s.scores[winner] += 1;
    s.history.push({ picks: [...picks], winner });
    s.lastRound = { picks: [...picks], winner, scores: [...s.scores] };
    s.lastMove = s.lastRound;
    if (winner !== 'draw' && s.scores[winner] >= s.target) {
      finish(s, winner);
    } else if (s.mode === '2p') {
      // Take turns picking first, so neither player always waits.
      s.first = other(s.first);
      s.turn = s.first;
      s.awaiting = s.first;
    }
    return { event: 'reveal', picks: [...picks], winner, scores: [...s.scores], over: s.over, gameWinner: s.winner };
  };

  const pick = (get, cfg, choice) => {
    const s = get();
    if (s.over || !RPS_CHOICES.includes(choice)) return null;
    if (s.mode !== '2p') {
      // Vs the pet (solo means the same here): the pet picks at once.
      const petPick = rockPaperScissorsAiPick(
        s.history.map((round) => round.picks[0]), s.difficulty, cfg.random,
      );
      return resolveRound(s, [choice, petPick]);
    }
    if (pending === null) {
      pending = choice;
      s.picks = [null, null];
      s.awaiting = other(s.first);
      s.turn = s.awaiting;
      return { event: 'picked', player: s.first, awaiting: s.awaiting };
    }
    const picks = s.first === 0 ? [pending, choice] : [choice, pending];
    pending = null;
    return resolveRound(s, picks);
  };

  return makeGame('rock-paper-scissors', ['2p', 'pet', 'solo'], options, build, {
    move: pick,
    pick,
    legalMoves: (get) => (get().over ? [] : [...RPS_CHOICES]),
    onReset: () => {
      pending = null;
    },
  });
}

// ---------- Reaction tap race ----------

export const REACTION = {
  minDelayMs: 1200, // wait for the signal…
  maxDelayMs: 3500, // …but never so long a child gives up
  petEasyMs: [650, 1000], // pet reaction window on easy (slow, beatable)
  petMediumMs: [380, 600], // …and on medium (quick, still human-ish)
};

// How fast the pet taps this round. Kept out of state until the round
// ends, so the UI cannot accidentally show the target in advance.
export function reactionPetMs(difficulty = 'easy', random = Math.random) {
  random = safeRandom(random);
  const [low, high] = difficulty === 'medium' ? REACTION.petMediumMs : REACTION.petEasyMs;
  return Math.round(low + random() * (high - low));
}

// Solo points for a reaction time: always at least one — finishing counts.
export function reactionPoints(ms) {
  if (!Number.isFinite(ms) || ms < 0) return 0;
  if (ms <= 250) return 3;
  if (ms <= 450) return 2;
  return 1;
}

export function createReactionRace(options) {
  // Signal delay and the pet's target for the live round: closure-only,
  // revealed in lastRound once the round is over.
  let delayMs = 0;
  let petMs = null;
  const targetOf = (cfg) => clampInt(cfg.raw.target, 1, 10, 3);

  const build = (cfg) => ({
    ...baseState('reaction-race', cfg),
    target: targetOf(cfg), // round wins needed (solo: rounds to play)
    phase: 'ready', // 'ready' | 'waiting' | 'go' | 'round-over' | 'over'
    round: 0,
    waitingMs: 0,
    goMs: 0, // ms since the signal, while phase is 'go'
    reactionMs: [null, null], // this round's taps
    falseStarts: [0, 0],
    bestMs: null, // player 0's fastest tap
    lastRound: null,
  });

  const endRound = (s, winner, reason) => {
    s.round += 1;
    s.moves += 1;
    if (s.mode === 'solo') {
      // Solo scores points, not round wins; a false start just replays.
      if (reason === 'tap') {
        s.scores[0] += reactionPoints(s.reactionMs[0]);
        if (s.round >= s.target) finish(s, 0);
      } else {
        s.round -= 1; // false starts don't use up a round
      }
    } else {
      s.scores[winner] += 1;
      if (s.scores[winner] >= s.target) finish(s, winner);
    }
    s.phase = s.over ? 'over' : 'round-over';
    s.lastRound = {
      winner: s.mode === 'solo' ? 0 : winner,
      reason, // 'tap' | 'false-start' | 'pet-target'
      reactionMs: [...s.reactionMs],
      petReactionMs: petMs,
      scores: [...s.scores],
    };
    s.lastMove = s.lastRound;
    return { event: 'round', ...s.lastRound, over: s.over, gameWinner: s.winner };
  };

  const actions = {
    // Begin a round: wait for the signal, then tap as fast as you can.
    start: (get, cfg) => {
      const s = get();
      if (s.over || (s.phase !== 'ready' && s.phase !== 'round-over')) return false;
      delayMs = Math.round(
        REACTION.minDelayMs + cfg.random() * (REACTION.maxDelayMs - REACTION.minDelayMs),
      );
      petMs = s.mode === 'pet' ? reactionPetMs(s.difficulty, cfg.random) : null;
      s.phase = 'waiting';
      s.waitingMs = 0;
      s.goMs = 0;
      s.reactionMs = [null, null];
      return true;
    },
    // Advance time. Returns events: 'go' when the signal shows, 'round'
    // when the pet's target time passes and it wins the round by itself.
    tick: (get, cfg, dt) => {
      const s = get();
      const events = [];
      if (s.over || !Number.isFinite(dt) || dt <= 0) return events;
      let ms = Math.min(dt, 60) * 1000;
      if (s.phase === 'waiting') {
        s.waitingMs += ms;
        if (s.waitingMs >= delayMs) {
          ms = s.waitingMs - delayMs; // overshoot counts as reaction time
          s.phase = 'go';
          s.goMs = 0;
          events.push('go');
        } else {
          return events;
        }
      }
      if (s.phase === 'go') {
        s.goMs += ms;
        if (s.mode === 'pet' && petMs !== null && s.goMs >= petMs) {
          s.reactionMs[1] = petMs;
          endRound(s, 1, 'pet-target');
          events.push('round');
        }
      }
      return events;
    },
    // Player `player` tapped. Too soon is a false start and hands the
    // round to the other side; first tap after the signal wins it.
    tap: (get, cfg, player = 0) => {
      const s = get();
      if (s.over || !whole(player) || player < 0 || player > 1) return null;
      if (s.mode !== '2p' && player !== 0) return null; // the pet taps itself
      if (s.phase === 'waiting') {
        s.falseStarts[player] += 1;
        return endRound(s, other(player), 'false-start');
      }
      if (s.phase !== 'go') return null;
      s.reactionMs[player] = Math.round(s.goMs);
      if (player === 0 && (s.bestMs === null || s.reactionMs[0] < s.bestMs)) {
        s.bestMs = s.reactionMs[0];
      }
      return endRound(s, player, 'tap');
    },
    legalMoves: (get) => {
      const s = get();
      if (s.phase !== 'waiting' && s.phase !== 'go') return [];
      return s.mode === '2p' ? [0, 1] : [0];
    },
    onReset: () => {
      delayMs = 0;
      petMs = null;
    },
  };
  actions.move = actions.tap;
  actions.update = actions.tick;
  return makeGame('reaction-race', ['2p', 'pet', 'solo'], options, build, actions);
}

// ---------- Menu metadata for the UI ----------

// Everything the game picker needs: id, friendly title, icon, which modes
// to offer, and the factory. Solo tic-tac-toe/four-in-a-row would just be
// vs-pet, so they offer 'pet' instead of a separate 'solo'.
export const BOARD_GAMES = [
  { id: 'tic-tac-toe', title: 'Tic-Tac-Toe', icon: '⭕', modes: ['2p', 'pet'], create: createTicTacToe },
  { id: 'pair-match', title: 'Pair Match', icon: '🃏', modes: ['2p', 'pet', 'solo'], create: createPairMatch },
  { id: 'ladders-and-slides', title: 'Ladders & Slides', icon: '🛝', modes: ['2p', 'pet', 'solo'], create: createLaddersAndSlides },
  { id: 'four-in-a-row', title: 'Four in a Row', icon: '🔴', modes: ['2p', 'pet'], create: createFourInARow },
  { id: 'rock-paper-scissors', title: 'Rock, Paper, Scissors', icon: '✂️', modes: ['2p', 'pet'], create: createRockPaperScissors },
  { id: 'reaction-race', title: 'Reaction Race', icon: '⚡', modes: ['2p', 'pet', 'solo'], create: createReactionRace },
  { id: 'pet-race', title: 'Pet Race', icon: '🏁', modes: ['2p', 'pet', 'solo'], create: createPetRace },
];
