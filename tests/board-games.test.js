import test from 'node:test';
import assert from 'node:assert/strict';
import {
  BOARD_GAMES, FOUR_IN_A_ROW, PAIR_MATCH, PET_RACE, REACTION, RPS_CHOICES, LADDERS_AND_SLIDES,
  createFourInARow, createPairMatch, createPetRace, createReactionRace,
  createRng, createRockPaperScissors, createLaddersAndSlides, createTicTacToe,
  fourInARowAiColumn, fourInARowDropRow, judgeRockPaperScissors, pairMatchAiFlip,
  memoryStars, petDieSides, reactionPetMs, reactionPoints,
  rockPaperScissorsAiPick, ticTacToeAiMove,
} from '../js/board-games.js';

// A random source that plays back queued values, then a fallback forever.
// Die rolls: value v rolls 1 + floor(v * sides), so 0 -> 1, 0.99 -> max.
const queue = (values, fallback = 0) => {
  let i = 0;
  return () => (i < values.length ? values[i++] : fallback);
};
// Queue values that roll exactly these faces on a six-sided die.
const dice = (...faces) => queue(faces.map((face) => (face - 0.5) / 6));

// ---------- Shared behaviour ----------

test('createRng is deterministic per seed and stays in [0, 1)', () => {
  const a = createRng('seed');
  const b = createRng('seed');
  const seqA = Array.from({ length: 20 }, a);
  assert.deepEqual(seqA, Array.from({ length: 20 }, b));
  assert.ok(seqA.every((v) => v >= 0 && v < 1));
  assert.notDeepEqual(seqA, Array.from({ length: 20 }, createRng('other')));
});

test('a misbehaving random source is clamped, never crashes a game', () => {
  for (const random of [() => NaN, () => 5, () => -3, () => Infinity, 'nope', null]) {
    const game = createLaddersAndSlides({ mode: 'solo', random });
    const result = game.roll();
    assert.ok(result.roll >= 1 && result.roll <= 6, String(result.roll));
  }
});

test('unknown mode/difficulty fall back to 2p/easy instead of crashing', () => {
  const game = createTicTacToe({ mode: 'online', difficulty: 'impossible' });
  assert.equal(game.state.mode, '2p');
  assert.equal(game.state.difficulty, 'easy');
  assert.deepEqual(game.state.labels, ['Player 1', 'Player 2']);
});

test('BOARD_GAMES lists all seven games with modes and factories', () => {
  assert.deepEqual(BOARD_GAMES.map((g) => g.id), [
    'tic-tac-toe', 'pair-match', 'ladders-and-slides', 'four-in-a-row',
    'rock-paper-scissors', 'reaction-race', 'pet-race',
  ]);
  for (const entry of BOARD_GAMES) {
    assert.ok(entry.title && entry.icon);
    assert.ok(entry.modes.includes('2p'));
    for (const mode of entry.modes) {
      const game = entry.create({ mode, random: createRng(7) });
      assert.equal(game.state.kind, entry.id);
      assert.equal(game.state.mode, mode);
      assert.equal(game.winner(), null);
      assert.equal(game.state.over, false);
    }
  }
});

test('reset keeps the wins tally, clears the board, swaps who starts', () => {
  const game = createTicTacToe();
  for (const cell of [0, 3, 1, 4, 2]) game.move(cell); // X takes the top row
  assert.equal(game.winner(), 0);
  game.reset();
  assert.deepEqual(game.state.board, Array(9).fill(null));
  assert.deepEqual(game.state.wins, [1, 0]);
  assert.equal(game.state.turn, 1, 'the other player starts the rematch');
  assert.equal(game.winner(), null);
  game.reset({ first: 0 });
  assert.equal(game.state.turn, 0, 'an explicit first player is honoured');
});

test('petDieSides: easy pet hops smaller, medium rolls fair', () => {
  assert.equal(petDieSides('easy'), 4);
  assert.equal(petDieSides('medium'), 6);
});

// ---------- Tic-tac-toe ----------

test('tic-tac-toe: turns alternate, occupied/invalid cells are rejected', () => {
  const game = createTicTacToe();
  assert.equal(game.move(4).player, 0);
  assert.equal(game.state.turn, 1);
  assert.equal(game.move(4), null, 'occupied');
  assert.equal(game.move(9), null);
  assert.equal(game.move(-1), null);
  assert.equal(game.move(1.5), null);
  assert.equal(game.move('0'), null);
  assert.equal(game.state.turn, 1, 'rejected moves do not pass the turn');
  assert.deepEqual(game.legalMoves(), [0, 1, 2, 3, 5, 6, 7, 8]);
});

test('tic-tac-toe: row, column and diagonal wins end the game', () => {
  const sequences = [
    [0, 3, 1, 4, 2], // top row
    [0, 1, 3, 2, 6], // left column
    [0, 1, 4, 2, 8], // diagonal
    [0, 2, 1, 4, 3, 6], // player 1 diagonal
  ];
  for (const seq of sequences) {
    const game = createTicTacToe();
    let result;
    for (const cell of seq) result = game.move(cell);
    assert.equal(game.state.over, true);
    assert.equal(result.winner, seq.length % 2 === 1 ? 0 : 1);
    assert.equal(game.state.winningLine.length, 3);
    assert.equal(game.move(8), null, 'no moves after the end');
    assert.deepEqual(game.legalMoves(), []);
  }
});

test('tic-tac-toe: a full board with no line is a draw', () => {
  const game = createTicTacToe();
  // X O X / X O O / O X X
  let result;
  for (const cell of [0, 1, 2, 4, 3, 5, 7, 6, 8]) result = game.move(cell);
  assert.equal(result.draw, true);
  assert.equal(game.winner(), 'draw');
  assert.equal(game.state.draws, 1);
});

test('tic-tac-toe AI medium takes the win and blocks the loss', () => {
  const winBoard = [1, 1, null, 0, null, null, 0, null, null];
  assert.equal(ticTacToeAiMove(winBoard, 1, 'medium', createRng(1)), 2);
  const blockBoard = [0, 0, null, null, 1, null, null, null, null];
  assert.equal(ticTacToeAiMove(blockBoard, 1, 'medium', createRng(1)), 2);
  const empty = Array(9).fill(null);
  assert.equal(ticTacToeAiMove(empty, 1, 'medium', createRng(1)), 4, 'centre first');
});

test('tic-tac-toe AI easy makes mistakes, sometimes plays well', () => {
  const blockBoard = [0, 0, null, null, 1, null, null, null, null];
  // First random < 0.65: random square (picks from empties [2,3,5,6,7,8]).
  assert.equal(ticTacToeAiMove([...blockBoard], 1, 'easy', queue([0.1, 0.99])), 8,
    'easy pet fails to block');
  // First random >= 0.65: plays the smart move and blocks.
  assert.equal(ticTacToeAiMove([...blockBoard], 1, 'easy', queue([0.9])), 2);
});

test('tic-tac-toe vs pet: move() cannot play the pet turn, aiMove can', () => {
  const game = createTicTacToe({ mode: 'pet', difficulty: 'medium', random: createRng(3) });
  assert.deepEqual(game.state.labels, ['You', 'Pet']);
  assert.equal(game.aiMove(), null, 'not the pet turn yet');
  game.move(0);
  assert.equal(game.move(1), null, 'child cannot move for the pet');
  const pet = game.aiMove();
  assert.equal(pet.player, 1);
  assert.equal(game.state.board[pet.cell], 1);
  assert.equal(game.state.turn, 0);
});

// ---------- Pair match ----------

test('memory: same seed deals the same deck, each face exactly twice', () => {
  const a = createPairMatch({ random: createRng(42) });
  const b = createPairMatch({ random: createRng(42) });
  assert.deepEqual(a.state.cards, b.state.cards);
  assert.equal(a.state.cards.length, PAIR_MATCH.defaultPairs * 2);
  const counts = {};
  for (const card of a.state.cards) counts[card.face] = (counts[card.face] ?? 0) + 1;
  assert.ok(Object.values(counts).every((n) => n === 2));
  const small = createPairMatch({ pairs: 99, random: createRng(1) });
  assert.equal(small.state.pairs, PAIR_MATCH.maxPairs, 'pairs are clamped');
});

const pairIndices = (game) => {
  const byFace = new Map();
  game.state.cards.forEach((card, i) => {
    if (!byFace.has(card.face)) byFace.set(card.face, []);
    byFace.get(card.face).push(i);
  });
  return [...byFace.values()];
};

test('memory 2p: a match scores and keeps the turn, a miss passes it', () => {
  const game = createPairMatch({ pairs: 3, random: createRng(5) });
  const pairs = pairIndices(game);
  assert.equal(game.flip(pairs[0][0]).event, 'flip');
  assert.equal(game.flip(pairs[0][0]), null, 'same card twice');
  assert.equal(game.flip(pairs[0][1]).event, 'match');
  assert.deepEqual(game.state.scores, [1, 0]);
  assert.equal(game.state.turn, 0, 'match earns another turn');
  assert.equal(game.flip(pairs[0][0]), null, 'matched cards stay put');

  game.flip(pairs[1][0]);
  assert.equal(game.flip(pairs[2][0]).event, 'miss');
  assert.equal(game.state.phase, 'reveal');
  assert.equal(game.flip(pairs[1][1]), null, 'no flipping while two show');
  assert.deepEqual(game.tick(PAIR_MATCH.showTime), ['turn-back']);
  assert.equal(game.state.phase, 'pick');
  assert.equal(game.state.turn, 1, 'miss passes the turn');
  assert.ok(game.state.cards.every((c) => c.matched || !c.up));
  assert.deepEqual(game.state.movesBy, [2, 0]);
});

test('memory: resolve() turns a missed pair back immediately', () => {
  const game = createPairMatch({ pairs: 2, random: createRng(9) });
  const pairs = pairIndices(game);
  game.flip(pairs[0][0]);
  game.flip(pairs[1][0]);
  assert.equal(game.resolve(), true);
  assert.equal(game.state.turn, 1);
  assert.equal(game.resolve(), false, 'nothing to resolve now');
});

test('memory 2p: most pairs wins, equal pairs draw', () => {
  const game = createPairMatch({ pairs: 3, random: createRng(11) });
  for (const [a, b] of pairIndices(game)) { game.flip(a); game.flip(b); }
  assert.equal(game.winner(), 0);
  assert.equal(game.state.over, true);

  const drawn = createPairMatch({ pairs: 4, random: createRng(11) });
  const pairs = pairIndices(drawn);
  drawn.flip(pairs[0][0]); drawn.flip(pairs[0][1]); // P1 pair, keeps turn
  drawn.flip(pairs[1][0]); drawn.flip(pairs[1][1]); // P1 pair again
  drawn.flip(pairs[2][0]); drawn.flip(pairs[3][0]); // P1 misses, turn passes
  drawn.resolve();
  drawn.flip(pairs[2][0]); drawn.flip(pairs[2][1]); // P2 pair
  drawn.flip(pairs[3][0]); drawn.flip(pairs[3][1]); // P2 pair: 2-2
  assert.deepEqual(drawn.state.scores, [2, 2]);
  assert.equal(drawn.winner(), 'draw');
});

test('memory solo: timer runs from first flip, moves counted, stars given', () => {
  const game = createPairMatch({ mode: 'solo', pairs: 2, random: createRng(4) });
  game.tick(5);
  assert.equal(game.state.elapsed, 0, 'timer waits for the first flip');
  const pairs = pairIndices(game);
  game.flip(pairs[0][0]);
  game.tick(2.5);
  assert.equal(game.state.elapsed, 2.5);
  game.flip(pairs[1][0]); // miss
  game.resolve();
  assert.equal(game.state.turn, 0, 'solo never passes the turn');
  for (const [a, b] of pairs) { game.flip(a); game.flip(b); }
  assert.equal(game.winner(), 0);
  assert.equal(game.state.moves, 3);
  assert.equal(game.state.stars, 3);
  assert.equal(memoryStars(6, 20), 1, 'slow finish still earns a star');
  assert.equal(memoryStars(6, 9), 3);
  assert.equal(memoryStars(6, 15), 2);
});

test('memory AI: medium remembers a seen pair, easy forgets it', () => {
  const cards = ['a', 'b', 'a', 'b'].map((face) => ({ face, up: false, matched: false }));
  const seen = ['a', 'b', 'a', null]; // pet has seen both a's and one b
  // Medium: recall roll passes, flips one of the known a pair.
  const medium = pairMatchAiFlip(cards, [], seen, 'medium', queue([0.1, 0]));
  assert.ok([0, 2].includes(medium));
  // Easy: recall roll fails, avoids the known pair.
  const easy = pairMatchAiFlip(cards, [], seen, 'easy', queue([0.9, 0]));
  assert.ok([1, 3].includes(easy), 'easy pet forgets the pair it saw');
  // With one card up, medium flips its known mate.
  cards[0].up = true;
  assert.equal(pairMatchAiFlip(cards, [0], seen, 'medium', queue([0.1])), 2);
});

test('memory vs pet: pet watches flips, aiTurn plays its whole turn', () => {
  const game = createPairMatch({ mode: 'pet', difficulty: 'medium', pairs: 3, random: createRng(6) });
  const pairs = pairIndices(game);
  game.flip(pairs[0][0]);
  assert.equal(game.state.seenFaces[pairs[0][0]], game.state.cards[pairs[0][0]].face);
  game.flip(pairs[1][0]); // miss
  game.resolve();
  assert.equal(game.state.turn, 1);
  assert.equal(game.flip(pairs[2][0]), null, 'child cannot flip for the pet');
  const results = game.aiTurn();
  assert.ok(results.length >= 2);
  assert.ok(game.state.turn === 0 || game.state.over, 'turn comes back to the child');
  assert.equal(game.state.phase, 'pick', 'aiTurn resolves its own miss');
});

// ---------- Ladders & slides ----------

test('ladders & slides: ladders climb, slides slip, reaching 30 wins', () => {
  // P1 rolls 3 (ladder 3->16), P2 rolls 1, P1 rolls 1 (17, slide -> 6),
  // P2 rolls 1, then P1 rolls sixes home: 6->12 ladder->25, then 5 -> 30.
  const game = createLaddersAndSlides({ random: dice(3, 1, 1, 1, 6, 1, 5) });
  assert.equal(game.state.size, LADDERS_AND_SLIDES.size);
  let result = game.roll();
  assert.deepEqual([result.event, result.landed, result.to], ['ladder', 3, 16]);
  assert.equal(game.state.turn, 1);
  game.roll();
  result = game.roll();
  assert.deepEqual([result.event, result.to], ['slide', 6]);
  game.roll();
  result = game.roll();
  assert.deepEqual([result.event, result.to], ['ladder', 25]);
  game.roll();
  result = game.roll();
  assert.equal(result.event, 'win');
  assert.equal(game.winner(), 0);
  assert.equal(game.roll(), null, 'no rolls after the end');
  assert.deepEqual(game.legalMoves(), []);
});

test('ladders & slides: overshooting the finish still wins (no exact-roll rule)', () => {
  const game = createLaddersAndSlides({ mode: 'solo', random: dice(6, 6, 6, 6, 6) });
  // 6, 12->25 ladder, 31 -> clamped to 30 and wins on the third roll.
  game.roll(); game.roll();
  const result = game.roll();
  assert.equal(result.to, 30);
  assert.equal(game.winner(), 0);
  assert.deepEqual(game.state.positions, [30]);
  assert.equal(game.state.rolls[0], 3);
});

test('ladders & slides vs pet: easy pet rolls 1-4, medium rolls 1-6', () => {
  const easy = createLaddersAndSlides({ mode: 'pet', difficulty: 'easy', random: queue([0, 0.999]) });
  easy.roll(); // child rolls 1
  assert.equal(easy.roll(), null, 'child cannot roll for the pet');
  const petRoll = easy.aiMove();
  assert.equal(petRoll.sides, 4);
  assert.equal(petRoll.roll, 4, 'best easy roll is 4');
  assert.equal(easy.state.turn, 0);

  const medium = createLaddersAndSlides({ mode: 'pet', difficulty: 'medium', random: queue([0, 0.999]) });
  medium.roll();
  assert.equal(medium.aiMove().roll, 6);
});

// ---------- Four in a Row ----------

test('four in a row: counters fall to the bottom and stack', () => {
  const game = createFourInARow();
  assert.equal(game.drop(2).row, FOUR_IN_A_ROW.rows - 1);
  assert.equal(game.drop(2).row, FOUR_IN_A_ROW.rows - 2);
  assert.equal(game.state.board[4][2], 0);
  assert.equal(game.state.board[3][2], 1);
  assert.equal(game.drop(6), null);
  assert.equal(game.drop(-1), null);
  assert.equal(fourInARowDropRow(game.state.board, 2), 2);
});

test('four in a row: horizontal, vertical and diagonal wins', () => {
  const horizontal = createFourInARow();
  let result;
  for (const col of [0, 0, 1, 1, 2, 2, 3]) result = horizontal.drop(col);
  assert.equal(result.winner, 0);
  assert.equal(horizontal.state.winningCells.length, 4);

  const vertical = createFourInARow();
  for (const col of [0, 1, 0, 1, 0, 1, 0]) result = vertical.drop(col);
  assert.equal(result.winner, 0);

  const diagonal = createFourInARow();
  // Build a rising diagonal for player 0: (4,0) (3,1) (2,2) (1,3).
  for (const col of [0, 1, 1, 2, 3, 2, 2, 3, 4, 3, 3]) result = diagonal.drop(col);
  assert.equal(result.winner, 0);
  assert.equal(diagonal.state.over, true);
  assert.equal(diagonal.drop(5), null);
});

test('four in a row: a full column rejects drops, full board draws', () => {
  const game = createFourInARow();
  for (let i = 0; i < FOUR_IN_A_ROW.rows; i++) game.drop(0);
  assert.equal(game.drop(0), null, 'column full');
  assert.ok(!game.legalMoves().includes(0));

  // Poke a nearly-full drawn board, then drop the last counter.
  const drawn = createFourInARow();
  drawn.state.board = [
    [0, 0, 1, 1, 0, null],
    [1, 1, 0, 0, 1, 1],
    [0, 0, 1, 1, 0, 0],
    [1, 1, 0, 0, 1, 1],
    [0, 0, 1, 1, 0, 0],
  ];
  drawn.state.heights = [5, 5, 5, 5, 5, 4];
  drawn.state.moves = 29;
  drawn.state.turn = 1;
  const result = drawn.drop(5);
  assert.equal(result.draw, true);
  assert.equal(drawn.winner(), 'draw');
});

test('four in a row AI medium wins, blocks, and plays the middle', () => {
  const empty = () => Array.from({ length: 5 }, () => Array(6).fill(null));
  const win = empty();
  win[4] = [1, 1, 1, null, 0, 0];
  assert.equal(fourInARowAiColumn(win, 1, 'medium', createRng(1)), 3);
  const block = empty();
  block[4] = [0, 0, 0, null, 1, null];
  assert.equal(fourInARowAiColumn(block, 1, 'medium', createRng(1)), 3);
  assert.ok([2, 3].includes(fourInARowAiColumn(empty(), 1, 'medium', createRng(1))));
});

test('four in a row AI easy misses the block; vs-pet turn rules hold', () => {
  const block = Array.from({ length: 5 }, () => Array(6).fill(null));
  block[4] = [0, 0, 0, null, 1, null];
  // Easy: random column (first random < 0.6, second picks column 0's slot
  // in the legal list — full columns excluded, all are legal here).
  assert.notEqual(fourInARowAiColumn(block, 1, 'easy', queue([0.1, 0])), 3);

  const game = createFourInARow({ mode: 'pet', difficulty: 'medium', random: createRng(2) });
  assert.equal(game.aiMove(), null);
  game.drop(0);
  assert.equal(game.drop(1), null, 'child cannot drop for the pet');
  assert.equal(game.aiMove().player, 1);
  assert.equal(game.state.turn, 0);
});

// ---------- Rock, paper, scissors ----------

test('rps judge: every combination', () => {
  assert.equal(judgeRockPaperScissors('rock', 'scissors'), 0);
  assert.equal(judgeRockPaperScissors('scissors', 'paper'), 0);
  assert.equal(judgeRockPaperScissors('paper', 'rock'), 0);
  assert.equal(judgeRockPaperScissors('rock', 'paper'), 1);
  assert.equal(judgeRockPaperScissors('paper', 'paper'), 'draw');
  assert.equal(judgeRockPaperScissors('rock', 'lizard'), null);
  assert.deepEqual(RPS_CHOICES, ['rock', 'paper', 'scissors']);
});

test('rps 2p: first pick stays hidden until both have picked', () => {
  const game = createRockPaperScissors({ target: 2 });
  const first = game.pick('rock');
  assert.equal(first.event, 'picked');
  assert.deepEqual(game.state.picks, [null, null], 'nothing to peek at');
  assert.equal(game.state.awaiting, 1);
  const reveal = game.pick('scissors');
  assert.equal(reveal.event, 'reveal');
  assert.deepEqual(reveal.picks, ['rock', 'scissors']);
  assert.equal(reveal.winner, 0);
  assert.deepEqual(game.state.scores, [1, 0]);
  assert.equal(game.state.awaiting, 1, 'player 2 picks first next round');
  assert.equal(game.pick('lizard'), null, 'invalid pick changes nothing');
  assert.equal(game.state.awaiting, 1);
});

test('rps 2p: draws score nothing, first to target wins the game', () => {
  const game = createRockPaperScissors({ target: 2 });
  game.pick('rock'); game.pick('rock'); // draw, P2 to pick first
  assert.deepEqual(game.state.scores, [0, 0]);
  game.pick('paper'); game.pick('rock'); // P2 paper beats P1 rock
  assert.deepEqual(game.state.scores, [0, 1]);
  game.pick('scissors'); const end = game.pick('paper'); // P1 scissors wins
  assert.deepEqual(game.state.scores, [1, 1]);
  assert.equal(end.over, false);
  game.pick('rock'); game.pick('paper'); // P2 paper... P1 picked first? see below
  assert.equal(game.state.over, true);
  assert.equal(game.pick('rock'), null, 'no picks after the end');
});

test('rps AI: easy is random, medium counters the favourite pick', () => {
  assert.equal(rockPaperScissorsAiPick([], 'medium', queue([0])), 'rock');
  // Child keeps picking rock: medium usually answers paper.
  assert.equal(
    rockPaperScissorsAiPick(['rock', 'rock', 'paper'], 'medium', queue([0.1])), 'paper');
  // …but sometimes just picks at random, so it can be beaten.
  assert.equal(
    rockPaperScissorsAiPick(['rock', 'rock'], 'medium', queue([0.9, 0])), 'rock');
  assert.equal(rockPaperScissorsAiPick(['rock', 'rock'], 'easy', queue([0.99])), 'scissors');
});

test('rps vs pet: one pick resolves the round, target ends the game', () => {
  const game = createRockPaperScissors({
    mode: 'pet', difficulty: 'easy', target: 1, random: queue([0.99]), // pet: scissors
  });
  assert.deepEqual(game.state.labels, ['You', 'Pet']);
  const result = game.pick('rock');
  assert.deepEqual(result.picks, ['rock', 'scissors']);
  assert.equal(result.gameWinner, 0);
  assert.equal(game.winner(), 0);

  const solo = createRockPaperScissors({ mode: 'solo', random: queue([0]) });
  assert.deepEqual(solo.state.labels, ['You', 'Pet'], 'solo rps is vs the pet');
  assert.deepEqual(solo.pick('paper').picks, ['paper', 'rock']);
});

// ---------- Reaction race ----------

test('reaction 2p: false start hands the round over, first tap wins', () => {
  const game = createReactionRace({ target: 2, random: queue([0, 0]) }); // 1.2s delay
  assert.equal(game.tap(0), null, 'not started');
  assert.equal(game.start(), true);
  assert.equal(game.start(), false, 'already waiting');
  const falseStart = game.tap(1);
  assert.equal(falseStart.reason, 'false-start');
  assert.equal(falseStart.winner, 0);
  assert.deepEqual(game.state.scores, [1, 0]);
  assert.equal(game.state.falseStarts[1], 1);

  game.start();
  assert.deepEqual(game.tick(1.0), [], 'signal not yet');
  assert.deepEqual(game.tick(0.2), ['go']);
  game.tick(0.3);
  const tap = game.tap(1);
  assert.equal(tap.winner, 1);
  assert.equal(tap.reactionMs[1], 300);
  assert.equal(game.tap(0), null, 'round already over');
  assert.deepEqual(game.state.scores, [1, 1]);
});

test('reaction: reaching the target ends the game, reset replays', () => {
  const game = createReactionRace({ target: 1, random: queue([0]) });
  game.start();
  game.tick(2); // past the delay; overshoot is reaction time
  assert.equal(game.state.phase, 'go');
  const result = game.tap(0);
  assert.equal(result.over, true);
  assert.equal(game.winner(), 0);
  assert.equal(game.start(), false);
  game.reset();
  assert.equal(game.state.phase, 'ready');
  assert.deepEqual(game.state.wins, [1, 0]);
});

test('reaction vs pet: beat the pet target, or it wins by itself', () => {
  // Delay 1.2s (random 0), easy pet target 650ms (random 0).
  const game = createReactionRace({ mode: 'pet', difficulty: 'easy', target: 2, random: queue([0, 0, 0, 0]) });
  game.start();
  game.tick(1.2);
  game.tick(0.3); // child taps at 300ms, pet would tap at 650ms
  const win = game.tap(0);
  assert.equal(win.winner, 0);
  assert.equal(win.petReactionMs, 650);

  game.start();
  const events = game.tick(2); // child never taps: pet target passes
  assert.deepEqual(events, ['go', 'round']);
  assert.equal(game.state.lastRound.winner, 1);
  assert.equal(game.state.lastRound.reason, 'pet-target');
  assert.deepEqual(game.state.scores, [1, 1]);
  assert.equal(game.tap(1), null, 'the pet taps itself');
});

test('reaction pet target: medium is faster than easy', () => {
  assert.equal(reactionPetMs('easy', () => 0), REACTION.petEasyMs[0]);
  assert.equal(reactionPetMs('medium', () => 0), REACTION.petMediumMs[0]);
  assert.ok(reactionPetMs('medium', () => 0.999) < reactionPetMs('easy', () => 0.999));
});

test('reaction solo: points, best time, false starts replay the round', () => {
  const game = createReactionRace({ mode: 'solo', target: 2, random: queue([0, 0, 0]) });
  game.start();
  const falseStart = game.tap(0);
  assert.equal(falseStart.reason, 'false-start');
  assert.equal(game.state.round, 0, 'false start does not use a round');
  game.start();
  game.tick(1.2);
  game.tick(0.2); // 200ms -> 3 points
  game.tap(0);
  assert.equal(game.state.scores[0], 3);
  assert.equal(game.state.bestMs, 200);
  game.start();
  game.tick(1.2);
  game.tick(0.5); // 500ms -> 1 point, second round finishes the game
  const end = game.tap(0);
  assert.equal(end.over, true);
  assert.equal(game.state.scores[0], 4);
  assert.equal(game.winner(), 0);
  assert.equal(reactionPoints(250), 3);
  assert.equal(reactionPoints(450), 2);
  assert.equal(reactionPoints(5000), 1);
});

// ---------- Pet race ----------

test('pet race: boosts, puddles, rolling a 6 goes again, finish wins', () => {
  // P1: 3 -> boost to 6, P2: 1, P1: 1 -> puddle 7->4, P2: 1,
  // P1: 6 -> 10 and again, 1 -> boost 11->15, P2: 1, P1: 5 -> 20 wins.
  const game = createPetRace({ random: dice(3, 1, 1, 1, 6, 1, 1, 5) });
  assert.equal(game.state.size, PET_RACE.size);
  let result = game.roll();
  assert.deepEqual([result.event, result.to], ['boost', 6]);
  game.roll();
  result = game.roll();
  assert.deepEqual([result.event, result.to], ['puddle', 4]);
  game.roll();
  result = game.roll();
  assert.equal(result.extraTurn, true);
  assert.equal(game.state.turn, 0, 'a 6 keeps the turn');
  result = game.roll();
  assert.deepEqual([result.event, result.to], ['boost', 15]);
  assert.equal(game.state.turn, 1);
  game.roll();
  result = game.roll();
  assert.equal(result.event, 'win');
  assert.equal(game.winner(), 0);
});

test('pet race vs pet: aiTurn chains extra turns, easy die is smaller', () => {
  // Child rolls 1; medium pet rolls 6 (again) then 2.
  const game = createPetRace({ mode: 'pet', difficulty: 'medium', random: dice(1, 6, 2) });
  game.roll();
  const results = game.aiTurn();
  assert.equal(results.length, 2, 'pet rolled a 6 and went again');
  assert.equal(game.state.positions[1], 8);
  assert.equal(game.state.turn, 0);

  const easy = createPetRace({ mode: 'pet', difficulty: 'easy', random: queue([0, 0.999]) });
  easy.roll();
  assert.equal(easy.aiMove().roll, 4);
});

test('pet race solo: roll to the finish, rolls counted', () => {
  const game = createPetRace({ mode: 'solo', random: dice(6, 6, 6, 6) });
  game.roll(); // 6
  game.roll(); // 12
  game.roll(); // 18 -> puddle to 13
  assert.equal(game.state.positions[0], 13);
  const result = game.roll(); // 19
  assert.equal(result.event, 'move');
  assert.equal(game.state.over, false);
  assert.equal(game.state.rolls[0], 4);
});

// ---------- Reset across games ----------

test('every game resets to a fresh, playable state keeping its mode', () => {
  for (const entry of BOARD_GAMES) {
    const game = entry.create({ mode: 'pet', difficulty: 'medium', random: createRng(8) });
    game.reset();
    assert.equal(game.state.mode, 'pet', entry.id);
    assert.equal(game.state.difficulty, 'medium', entry.id);
    assert.equal(game.state.over, false, entry.id);
    assert.equal(game.state.moves, 0, entry.id);
    assert.deepEqual(game.state.scores, [0, 0], entry.id);
  }
  const solo = createPairMatch({ mode: 'solo', pairs: 4, random: createRng(8) });
  solo.reset({ pairs: 2 });
  assert.equal(solo.state.pairs, 2, 'reset can change the board size');
  assert.equal(solo.state.turn, 0, 'solo always starts with the child');
});
