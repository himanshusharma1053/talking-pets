import test from 'node:test';
import assert from 'node:assert/strict';
import {
  mount, modeChoicesFor, playerLabel, winVerb, isVerb, diceFace, starsText, trackCells,
  specialMarks, resultText, shouldCallOnWin, turnPrompt, moveMessage,
  scoreText, cleanPetName, pairFaceInfo, displayFace, specialLegend,
  shouldIgnoreReactionClick,
} from '../js/board-ui.js';
import { BOARD_GAMES, createTicTacToe, createPairMatch } from '../js/board-games.js';

// ---------- Pure helpers ----------

test('mode choices follow each game, pet modes split easy/medium', () => {
  const byId = Object.fromEntries(BOARD_GAMES.map((g) => [g.id, g]));
  assert.deepEqual(modeChoicesFor(byId['tic-tac-toe'], 'Milo').map((c) => c.id),
    ['2p', 'pet-easy', 'pet-medium']);
  assert.deepEqual(modeChoicesFor(byId['pair-match'], 'Milo').map((c) => c.id),
    ['2p', 'pet-easy', 'pet-medium', 'solo']);
  assert.deepEqual(modeChoicesFor(byId['rock-paper-scissors'], 'Milo').map((c) => c.id),
    ['2p', 'pet-easy', 'pet-medium']);
  const pet = modeChoicesFor(byId['pet-race'], 'Milo')[1];
  assert.equal(pet.label, 'Play with Milo');
  assert.equal(pet.mode, 'pet');
  assert.equal(pet.difficulty, 'easy');
  assert.deepEqual(modeChoicesFor(null, 'Milo'), []);
  assert.equal(cleanPetName('  '), 'Pet');
  assert.equal(cleanPetName('  Milo  '), 'Milo');
});

test('labels swap in the pet name, prompts cover pass-and-play and pet thinking', () => {
  const petGame = createTicTacToe({ mode: 'pet' });
  assert.equal(playerLabel(petGame.state, 1, 'Milo'), 'Milo');
  assert.equal(playerLabel(petGame.state, 0, 'Milo'), 'You');
  petGame.move(0);
  assert.match(turnPrompt(petGame.state, 'Milo'), /Milo is thinking/);
  const twoPlayer = createTicTacToe({ mode: '2p' });
  assert.match(turnPrompt(twoPlayer.state, 'Milo'), /Player 1's turn — pass the device/);
});

test('track cells run boustrophedon from the bottom row to the finish', () => {
  assert.deepEqual(trackCells(30, 6).slice(0, 6), [25, 26, 27, 28, 29, 30]);
  assert.deepEqual(trackCells(30, 6).slice(-6), [1, 2, 3, 4, 5, 6]);
  assert.deepEqual(trackCells(20, 5), [
    20, 19, 18, 17, 16, 11, 12, 13, 14, 15, 10, 9, 8, 7, 6, 1, 2, 3, 4, 5,
  ]);
  assert.equal(specialMarks('ladders-and-slides')[3].to, 16);
  assert.equal(specialMarks('ladders-and-slides')[17].icon, '🛝');
  assert.equal(specialMarks('pet-race')[7].to, 4);
  assert.deepEqual(specialMarks('tic-tac-toe'), {});
});

test('dice, stars, result and onWin rules', () => {
  assert.equal(diceFace(6), '⚅');
  assert.equal(diceFace(9), '🎲');
  assert.equal(starsText(2), '⭐⭐☆');
  assert.equal(resultText({ over: false }, 'Milo'), '');
  assert.match(resultText(
    { over: true, winner: 'draw', mode: '2p', kind: 'tic-tac-toe' }, 'Milo'), /draw/);
  assert.equal(shouldCallOnWin({ over: true, winner: 1, mode: 'pet' }), false);
  assert.equal(shouldCallOnWin({ over: true, winner: 0, mode: 'pet' }), true);
  assert.equal(shouldCallOnWin({ over: true, winner: 1, mode: '2p' }), true);
  assert.equal(shouldCallOnWin({ over: true, winner: 'draw', mode: '2p' }), false);
  assert.equal(shouldCallOnWin({ over: false, winner: null, mode: 'solo' }), false);
});

test('move messages describe rolls, matches and RPS reveals', () => {
  const race = { labels: ['You', 'Pet'], mode: 'pet', kind: 'ladders-and-slides' };
  assert.match(moveMessage('ladders-and-slides',
    { player: 0, roll: 3, event: 'ladder', to: 16 }, race, 'Milo'), /up the ladder to 16/);
  assert.match(moveMessage('pet-race',
    { player: 1, roll: 6, event: 'move', to: 9, extraTurn: true },
    { ...race, kind: 'pet-race' }, 'Milo'), /Milo rolled 6.*Roll again/);
  const pairMatch = createPairMatch({ mode: 'solo', pairs: 2 });
  assert.match(moveMessage('pair-match',
    { player: 0, event: 'match', face: '🐱' }, pairMatch.state, 'Milo'), /found a pair/);
  assert.match(moveMessage('rock-paper-scissors',
    { event: 'reveal', picks: ['rock', 'scissors'], winner: 0 },
    { labels: ['Player 1', 'Player 2'], mode: '2p' }, 'Milo'), /Player 1 wins the round/);
  assert.match(scoreText(pairMatch.state, 'Milo'), /0\/2 pairs/);
});

// ---------- Fake DOM mount smoke tests ----------

class FakeElement {
  constructor(tag) {
    this.tagName = tag.toUpperCase();
    this.children = [];
    this.parentNode = null;
    this.style = {};
    this.attributes = {};
    this.listeners = new Map();
    this.disabled = false;
    this.type = '';
    this.className = '';
    this._text = '';
  }
  set textContent(value) { this._text = String(value); this.children = []; }
  get textContent() { return this._text + this.children.map((c) => c.textContent).join(''); }
  appendChild(node) { node.parentNode = this; this.children.push(node); return node; }
  removeChild(node) { this.children = this.children.filter((c) => c !== node); node.parentNode = null; }
  setAttribute(name, value) { this.attributes[name] = String(value); }
  getAttribute(name) { return this.attributes[name] ?? null; }
  addEventListener(type, fn) { this.listeners.set(type, fn); }
  contains(node) {
    return node === this || this.children.some((c) => c.contains && c.contains(node));
  }
  click() { if (!this.disabled && this.listeners.has('click')) this.listeners.get('click')(); }
  focus() {}
}

function findAll(root, className, out = []) {
  for (const child of root.children) {
    if (String(child.className).split(/\s+/).includes(className)) out.push(child);
    findAll(child, className, out);
  }
  return out;
}

function mountFake(options = {}) {
  const document = { createElement: (tag) => new FakeElement(tag), activeElement: null };
  const host = new FakeElement('div');
  host.ownerDocument = document;
  const ui = mount(host, { document, petName: 'Milo', aiDelayMs: 1, ...options });
  return { host, ui };
}

test('mount shows 7 games, mode picker hides solo for tic-tac-toe, pet replies', async () => {
  const said = [];
  const { host, ui } = mountFake({ say: (t) => said.push(t) });
  assert.equal(findAll(host, 'board-menu-btn').length, 7);
  findAll(host, 'board-menu-btn')[0].click(); // Tic-Tac-Toe
  const modes = findAll(host, 'board-mode-btn');
  assert.equal(modes.length, 3);
  assert.match(modes[1].textContent, /Play with Milo/);
  modes[1].click(); // vs pet, easy
  const cells = findAll(host, 'board-cell');
  assert.equal(cells.length, 9);
  cells[4].click();
  await new Promise((r) => setTimeout(r, 30)); // AI delay
  const marks = findAll(host, 'board-cell').filter((c) => c.textContent !== '');
  assert.equal(marks.length, 2, 'child move plus pet reply');
  assert.ok(said.some((t) => t.includes('Tic-Tac-Toe')));
  ui.destroy();
  assert.equal(host.children.length, 0);
});

test('rock-paper-scissors 2p hides choices behind a pass screen', () => {
  const { host, ui } = mountFake();
  findAll(host, 'board-menu-btn')
    .find((b) => b.textContent.includes('Rock, Paper, Scissors')).click();
  findAll(host, 'board-mode-btn')[0].click(); // 2 players
  assert.match(host.textContent, /Pass to Player 1/);
  assert.equal(findAll(host, 'board-choice').length, 0);
  findAll(host, 'board-ready')[0].click();
  findAll(host, 'board-choice')[0].click(); // Player 1: rock
  assert.match(host.textContent, /Pass to Player 2/);
  assert.equal(findAll(host, 'board-choice').length, 0, 'pick stays hidden');
  findAll(host, 'board-ready')[0].click();
  findAll(host, 'board-choice')[2].click(); // Player 2: scissors
  assert.match(host.textContent, /Player 1 wins the round/);
  ui.destroy();
});

test('memory solo renders cards and destroy stops the tick loop', () => {
  const { host, ui } = mountFake();
  findAll(host, 'board-menu-btn')
    .find((b) => b.textContent.includes('Pair Match')).click();
  const modes = findAll(host, 'board-mode-btn');
  assert.equal(modes.length, 4, 'solo offered for memory');
  modes[3].click();
  assert.equal(findAll(host, 'board-card').length, 12);
  findAll(host, 'board-card')[0].click();
  assert.equal(findAll(host, 'board-card').filter((c) => !c.disabled).length, 11);
  ui.destroy();
  assert.equal(host.children.length, 0);
});

test('grammar: You win / You are, never You wins / You is (QA 30 Dec)', () => {
  assert.equal(winVerb('You'), 'win');
  assert.equal(winVerb('Milo'), 'wins');
  assert.equal(winVerb('Player 1'), 'wins');
  assert.equal(isVerb('You'), 'are');
  assert.equal(isVerb('Milo'), 'is');
  const petState = { labels: ['You', 'Pet'], mode: 'pet' };
  assert.match(moveMessage('rock-paper-scissors',
    { event: 'reveal', picks: ['rock', 'scissors'], winner: 0 }, petState, 'Milo'),
    /You win the round/);
  assert.match(moveMessage('reaction-race',
    { event: 'round', reason: 'false-start', winner: 0, reactionMs: [0, 0] },
    { ...petState, kind: 'reaction-race' }, 'Milo'), /You win the round/);
  assert.doesNotMatch(moveMessage('rock-paper-scissors',
    { event: 'reveal', picks: ['rock', 'paper'], winner: 1 }, petState, 'Milo'),
    /You wins|You is/);
});

test('pair match cats are distinct: second cat drawn as a named lion', () => {
  assert.equal(displayFace('🐱'), '🐱');
  assert.equal(displayFace('😺'), '🦁');
  assert.notEqual(pairFaceInfo('🐱').label, pairFaceInfo('😺').label);
  assert.notEqual(pairFaceInfo('🐱').tone, pairFaceInfo('😺').tone);
  const pairMatch = createPairMatch({ mode: 'solo', pairs: 2 });
  assert.match(moveMessage('pair-match',
    { player: 0, event: 'match', face: '😺' }, pairMatch.state, 'Milo'), /🦁/);
});

test('ladders legend lists every special square in words', () => {
  const legend = specialLegend('ladders-and-slides');
  assert.match(legend, /🪜 3→16/);
  assert.match(legend, /🛝 17→6/);
  assert.match(specialLegend('pet-race'), /💨/);
  assert.equal(specialLegend('tic-tac-toe'), '');
});

test('reaction race: click trailing a pointerdown tap is ignored', () => {
  assert.equal(shouldIgnoreReactionClick(1000, 1100), true);
  assert.equal(shouldIgnoreReactionClick(1000, 2000), false);
  assert.equal(shouldIgnoreReactionClick(null, 1100), false);
});

// ---------- Sideways / small-portrait layout (Builder A, 30 Dec 2026) ----------
// CSS-string pins: the Chromium screenshot pass verifies pixels; these
// stop a future edit silently reverting to the squeezed 430px column
// layout (Four ~150px, Ladders squares ~26px at 844x390).

import { readFileSync } from 'node:fs';
import { BOARD_CSS } from '../js/board-ui.js';

test('landscape: board beside a side column, sized by viewport height', () => {
  assert.match(BOARD_CSS, /grid-template-columns:minmax\(280px,360px\) minmax\(0,1fr\)/);
  assert.match(BOARD_CSS, /\.board-body>\.board-four[\s\S]*?grid-column:2;grid-row:1\/-1/);
  // Four in a Row: ~286px wide at 390px tall (40px slots), not ~150px.
  // Caps MUST carry the .board-body> prefix: the board-column rule sets
  // width:100% at (0,2,0), so a bare-class cap (0,1,0) loses to it and
  // the board renders 406px wide, bottom past the viewport (QA P1).
  assert.match(BOARD_CSS, /\.board-body>\.board-four\{width:min\(420px,100%,calc\(100dvh - 104px\)\)/);
  // Ladders/Pet Race track: ~353px (55px squares), Roll in side column.
  assert.match(BOARD_CSS, /\.board-body>\.board-track\{width:min\(520px,100%,calc\(\(100dvh - 96px\)\*1\.2\)\)/);
  assert.match(BOARD_CSS, /\.board-body>\.board-cards\{width:min\(440px,100%,calc\(\(100dvh - 96px\)\*1\.04\)\)/);
  assert.match(BOARD_CSS, /\.board-body>\.board-grid-ttt\{width:min\(360px,100%,calc\(100dvh - 96px\)\)/);
  // Columns must be minmax(0,1fr): plain 1fr floors at the drop
  // button's ~44px min-content, overflowing a height-capped board.
  assert.match(BOARD_CSS, /\.board-four\{[^}]*grid-template-columns:repeat\(6,minmax\(0,1fr\)\)/);
  // No bare-class width cap may reappear in the landscape block.
  const landscape = BOARD_CSS.slice(BOARD_CSS.indexOf('orientation:landscape'));
  assert.doesNotMatch(landscape, /(^|[\s}])\.board-(four|track|cards|grid-ttt)\{width:/m);
  assert.match(BOARD_CSS, /\.board-body:has\(>\.board-dice\)>\.board-roll/);
  assert.doesNotMatch(BOARD_CSS, /100dvh - 215px/);
});

test('ladders squares: number/mark/token layered, never clipped in flow', () => {
  assert.match(BOARD_CSS, /\.board-square-num\{position:absolute/);
  assert.match(BOARD_CSS, /\.board-token\{position:absolute/);
  assert.match(BOARD_CSS, /\.board-square-mark\{font-size:min\(1\.6rem,7\.2cqw\);/);
  assert.match(BOARD_CSS, /\.board-four-slot\{[^}]*font-size:min\(2\.1rem,11cqw\)/);
});

test('small portrait: dice and Roll share a row, track capped by height', () => {
  assert.match(BOARD_CSS, /\.board-body>\.board-dice\{grid-column:1/);
  assert.match(BOARD_CSS, /\.board-body>\.board-roll\{grid-column:2/);
  assert.match(BOARD_CSS, /\.board-track\{width:min\(520px,100%,calc\(100dvh - 322px\)\)/);
});

test('sheet goes full width sideways and 96dvh in small portrait', () => {
  const css = readFileSync(new URL('../styles.css', import.meta.url), 'utf8');
  const tail = css.slice(css.indexOf('Board/playtime sideways'));
  assert.match(tail, /orientation:landscape[\s\S]*?width:100vw/);
  assert.match(tail, /orientation:portrait[\s\S]*?max-height:min\(96dvh,760px\)/);
});

test('body carries view/kind classes for layout', () => {
  const { host, ui } = mountFake();
  const body = findAll(host, 'board-body')[0];
  assert.match(body.className, /board-body--menu/);
  findAll(host, 'board-menu-btn')
    .find((b) => b.textContent.includes('Four in a Row')).click();
  assert.match(findAll(host, 'board-body')[0].className, /board-body--mode/);
  findAll(host, 'board-mode-btn')[0].click();
  assert.match(findAll(host, 'board-body')[0].className, /board-body--four-in-a-row/);
  assert.equal(findAll(host, 'board-four-slot').length, 30);
  ui.destroy();
});
