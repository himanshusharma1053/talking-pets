// Board games UI: the child-facing screen for the pure logic in
// board-games.js. Self-contained — it builds its own DOM inside the
// element it is mounted on and injects its own <style> (every class is
// prefixed `board-`), so no styles.css changes are needed. No network,
// no storage, no names collected: pass-and-play on one device, play
// against the pet, or solo where the game supports it.
//
// API
// ---
//   import { mount } from './board-ui.js';
//   const ui = mount(el, {
//     petName,   // display name for the pet (default 'Pet')
//     say,       // optional (text) => void — pet speaks a line
//     onWin,     // optional ({ gameId, title, mode, difficulty, winner,
//                //   winnerLabel, scores, wins }) => void. Fired once
//                //   per finished game when a human wins: the child in
//                //   pet/solo mode, or either player in 2p mode. Not
//                //   fired for a draw or when the pet wins.
//     aiDelayMs, // optional pause before the pet moves (default 750)
//     random,    // optional () => [0,1) passed to the game factories
//     document,  // optional document override (tests)
//   });
//   ui.destroy();  // stop timers/tick loop, empty the element
//   ui.showMenu(); // back to the game picker
//
// Flow: menu of the 7 BOARD_GAMES -> mode picker (2 players pass-and-
// play / vs pet easy / vs pet medium / solo, only where the game offers
// it) -> board. Rock-paper-scissors 2p gets a privacy pass screen
// between picks; other 2p games show a "pass the device" turn banner.
// The pet moves via aiMove() after aiDelayMs (chaining for memory
// matches and Pet Race sixes); pair-match/reaction run a requestAnimation-
// Frame tick loop (setInterval fallback). Rematch uses game.reset(),
// so the wins tally survives and the starting player swaps — including
// the pet starting a rematch, which is scheduled automatically.

import { BOARD_GAMES, LADDERS_AND_SLIDES, PET_RACE } from './board-games.js';

// ---------- Pure helpers (exported for tests) ----------

export function cleanPetName(petName) {
  const name = typeof petName === 'string' ? petName.trim().slice(0, 24) : '';
  return name || 'Pet';
}

// Mode choices to offer for a BOARD_GAMES entry, in picker order.
export function modeChoicesFor(def, petName) {
  const pet = cleanPetName(petName);
  const modes = def && Array.isArray(def.modes) ? def.modes : [];
  const choices = [];
  if (modes.includes('2p')) {
    choices.push({ id: '2p', mode: '2p', difficulty: 'easy', icon: '👥', label: '2 players', hint: 'Pass and play' });
  }
  if (modes.includes('pet')) {
    choices.push({ id: 'pet-easy', mode: 'pet', difficulty: 'easy', icon: '🐾', label: `Play with ${pet}`, hint: 'Easy' });
    choices.push({ id: 'pet-medium', mode: 'pet', difficulty: 'medium', icon: '⭐', label: `Play with ${pet}`, hint: 'Medium' });
  }
  if (modes.includes('solo')) {
    choices.push({ id: 'solo', mode: 'solo', difficulty: 'easy', icon: '🎈', label: 'Just me', hint: 'Solo' });
  }
  return choices;
}

// Who player 0/1 is, with the pet's real name swapped in.
export function playerLabel(state, player, petName) {
  const labels = state && Array.isArray(state.labels) ? state.labels : [];
  const label = labels[player] || `Player ${player + 1}`;
  return label === 'Pet' ? cleanPetName(petName) : label;
}

// Verb agreement for player labels: "You win / You are", never
// "You wins / You is" (QA 30 Dec 2026). Names and Player 1/2 take -s.
export function winVerb(label) { return label === 'You' ? 'win' : 'wins'; }
export function isVerb(label) { return label === 'You' ? 'are' : 'is'; }

// Pair Match faces as shown to the child. The logic deck contains both
// 🐱 and 😺 — two near-identical cats a child cannot tell apart — so the
// second cat is drawn as a lion, and every face gets a name label and
// its own tint on the card, so pairs match by picture AND word.
const PAIR_FACE_INFO = {
  '🐱': { icon: '🐱', label: 'Cat', tone: 'cat' },
  '😺': { icon: '🦁', label: 'Lion', tone: 'lion' },
  '🐶': { icon: '🐶', label: 'Dog', tone: 'dog' },
  '🐰': { icon: '🐰', label: 'Bunny', tone: 'bunny' },
  '🐼': { icon: '🐼', label: 'Panda', tone: 'panda' },
  '🦊': { icon: '🦊', label: 'Fox', tone: 'fox' },
  '🐵': { icon: '🐵', label: 'Monkey', tone: 'monkey' },
  '🐧': { icon: '🐧', label: 'Penguin', tone: 'penguin' },
  '🦄': { icon: '🦄', label: 'Unicorn', tone: 'unicorn' },
};
export function pairFaceInfo(face) {
  return PAIR_FACE_INFO[face] || { icon: face || '❓', label: 'Friend', tone: 'friend' };
}
export function displayFace(face) { return pairFaceInfo(face).icon; }

// A tap zone acts on pointerdown (two children tapping at once must not
// wait for click, which fires on release and can be lost when the first
// tap re-renders the zones away). The click that follows that same tap
// must then be ignored, or it would tap again into the next state.
export function shouldIgnoreReactionClick(lastPointerTapAt, nowMs) {
  return Number.isFinite(lastPointerTapAt) && nowMs - lastPointerTapAt < 700;
}

export function diceFace(value) {
  return ['⚀', '⚁', '⚂', '⚃', '⚄', '⚅'][value - 1] || '🎲';
}

export function starsText(stars) {
  const n = Math.max(0, Math.min(3, Number(stars) || 0));
  return '⭐'.repeat(n) + '☆'.repeat(3 - n);
}

// Squares of a dice-race track in visual (top row first) boustrophedon
// order: bottom row runs 1..cols left-to-right, the row above runs
// back the other way, and so on up to the finish square.
export function trackCells(size, cols) {
  const rows = Math.ceil(size / cols);
  const cells = [];
  for (let row = rows - 1; row >= 0; row--) {
    const squares = [];
    for (let n = row * cols + 1; n <= Math.min((row + 1) * cols, size); n++) squares.push(n);
    if (row % 2 === 1) squares.reverse();
    cells.push(...squares);
  }
  return cells;
}

// Special squares for the dice races: { square: { icon, label, to } }.
export function specialMarks(gameId) {
  const marks = {};
  const add = (map, icon, label) => {
    for (const [from, to] of Object.entries(map)) marks[from] = { icon, label, to };
  };
  if (gameId === 'ladders-and-slides') {
    add(LADDERS_AND_SLIDES.ladders, '🪜', 'Ladder up');
    add(LADDERS_AND_SLIDES.slides, '🛝', 'Slide down');
  } else if (gameId === 'pet-race') {
    add(PET_RACE.boosts, '💨', 'Tailwind boost');
    add(PET_RACE.puddles, '💧', 'Muddy puddle');
  }
  return marks;
}

// Plain-words list of the special squares, shown under the track: the
// icons inside small squares are not readable enough on their own.
export function specialLegend(gameId) {
  const marks = specialMarks(gameId);
  const parts = Object.entries(marks)
    .sort((a, b) => Number(a[0]) - Number(b[0]))
    .map(([from, mark]) => `${mark.icon} ${from}→${mark.to}`);
  return parts.join('  •  ');
}

export function resultText(state, petName) {
  if (!state || !state.over) return '';
  if (state.winner === 'draw') return "It's a draw! Good game, both of you! 🤝";
  if (state.mode === 'solo') {
    if (state.kind === 'pair-match') return `You did it! ${starsText(state.stars)}`;
    if (state.kind === 'reaction-race') {
      const best = state.bestMs === null ? '' : ` Fastest tap: ${state.bestMs} ms.`;
      return `Finished! You scored ${state.scores[0]} points.${best} ⚡`;
    }
    return `You reached the finish in ${state.rolls[0]} rolls! 🏁`;
  }
  const winner = playerLabel(state, state.winner, petName);
  if (state.mode === 'pet' && state.winner === 0) return 'You win! Well done! 🎉';
  if (state.mode === 'pet') return `${winner} ${winVerb(winner)}! Good game! 🎉`;
  return `${winner} ${winVerb(winner)}! 🎉`;
}

// Should onWin fire for this finished game? A human won: the child in
// pet/solo mode, either player in 2p. Never for a draw or a pet win.
export function shouldCallOnWin(state) {
  if (!state || !state.over || state.winner === 'draw') return false;
  return state.mode === '2p' || state.winner === 0;
}

export function turnPrompt(state, petName) {
  if (!state) return '';
  if (state.over) return resultText(state, petName);
  if (state.kind === 'reaction-race') {
    if (state.phase === 'waiting') return 'Wait for green… 👀';
    if (state.phase === 'go') return 'TAP! ⚡';
    if (state.phase === 'round-over') return 'Round over!';
    return 'Ready? Tap Start, then wait for green.';
  }
  if (state.kind === 'pair-match' && state.phase === 'reveal') return 'Look carefully… 👀';
  if (state.kind === 'rock-paper-scissors') {
    const who = playerLabel(state, state.awaiting, petName);
    return state.mode === '2p' ? `${who}, pick one!` : 'Pick one!';
  }
  if (state.mode === 'pet' && state.turn === 1) return `${cleanPetName(petName)} is thinking… 🐾`;
  if (state.mode === 'solo') return 'Your turn!';
  if (state.mode === '2p') return `${playerLabel(state, state.turn, petName)}'s turn — pass the device!`;
  return 'Your turn!';
}

// One friendly line describing a move result from board-games.js.
export function moveMessage(gameId, result, state, petName) {
  if (!result || !state) return '';
  const who = playerLabel(state, result.player ?? 0, petName);
  if (result.roll !== undefined) {
    const base = `${who} rolled ${result.roll} ${diceFace(result.roll)}`;
    if (result.event === 'win') return `${base} and reached the finish! 🏁`;
    if (result.event === 'ladder') return `${base} — up the ladder to ${result.to}! 🪜`;
    if (result.event === 'slide') return `${base} — down the slide to ${result.to}! 🛝`;
    if (result.event === 'boost') return `${base} — tailwind boost to ${result.to}! 💨`;
    if (result.event === 'puddle') return `${base} — splash! Back to ${result.to}. 💧`;
    return result.extraTurn ? `${base} — a six! Roll again!` : `${base}, now on ${result.to}.`;
  }
  if (result.event === 'match') return `${who} found a pair! ${displayFace(result.face)} Go again!`;
  if (result.event === 'miss') return 'Not a match — remember those cards!';
  if (result.event === 'flip') return `${who} turned over ${displayFace(result.face)}.`;
  if (result.event === 'picked') return 'Picked! No peeking! 🙈';
  if (result.event === 'reveal') {
    const icons = { rock: '✊ Rock', paper: '✋ Paper', scissors: '✌️ Scissors' };
    const [a, b] = result.picks;
    const versus = `${playerLabel(state, 0, petName)}: ${icons[a]}  •  ${playerLabel(state, 1, petName)}: ${icons[b]}`;
    if (result.winner === 'draw') return `${versus} — a draw!`;
    const roundWinner = playerLabel(state, result.winner, petName);
    return `${versus} — ${roundWinner} ${winVerb(roundWinner)} the round!`;
  }
  if (result.event === 'round') {
    if (result.reason === 'false-start') {
      return state.mode === 'solo'
        ? 'Too soon! Wait for green, then tap. Try again!'
        : `Too soon! ${playerLabel(state, result.winner, petName)} ${winVerb(playerLabel(state, result.winner, petName))} the round.`;
    }
    const ms = result.reactionMs[result.winner];
    if (state.mode === 'solo') return `You tapped in ${ms} ms! ⚡`;
    if (result.reason === 'pet-target') {
      return `${cleanPetName(petName)} tapped in ${result.petReactionMs} ms and wins the round!`;
    }
    return `${playerLabel(state, result.winner, petName)} tapped first in ${ms} ms! ⚡`;
  }
  if (result.cell !== undefined || result.col !== undefined) {
    return state.over ? resultText(state, petName) : `${who} played.`;
  }
  return '';
}

// Score/position line shown above the board.
export function scoreText(state, petName) {
  if (!state) return '';
  const label = (p) => playerLabel(state, p, petName);
  switch (state.kind) {
    case 'pair-match': {
      const pairs = `${state.matchedPairs}/${state.pairs} pairs`;
      if (state.mode === 'solo') return `${pairs} • ${state.moves} tries`;
      return `${label(0)} ${state.scores[0]} • ${label(1)} ${state.scores[1]} • ${pairs}`;
    }
    case 'ladders-and-slides':
    case 'pet-race': {
      const at = (p) => (state.positions[p] === 0 ? 'Start' : `square ${state.positions[p]}`);
      if (state.mode === 'solo') return `You are on ${at(0)} of ${state.size} • ${state.rolls[0]} rolls`;
      return `${label(0)}: ${at(0)} • ${label(1)}: ${at(1)} • finish is ${state.size}`;
    }
    case 'rock-paper-scissors':
    case 'reaction-race': {
      if (state.mode === 'solo') {
        return `Round ${Math.min(state.round + (state.over ? 0 : 1), state.target)} of ${state.target} • ${state.scores[0]} points`;
      }
      return `${label(0)} ${state.scores[0]} • ${label(1)} ${state.scores[1]} • first to ${state.target}`;
    }
    default: {
      const tally = `${label(0)} ${state.wins[0]} • ${label(1)} ${state.wins[1]}`;
      return state.draws ? `${tally} • draws ${state.draws}` : tally;
    }
  }
}

// ---------- Styles (injected; every selector is board- prefixed) ----------

export const BOARD_CSS = `
.board-ui{box-sizing:border-box;max-width:640px;margin:0 auto;padding:16px;font-family:inherit;color:#263238;text-align:center}
.board-title{font-size:1.7rem;margin:8px 0}
.board-subtitle{font-size:1.1rem;margin:4px 0 12px}
.board-status{font-size:1.25rem;font-weight:700;min-height:1.6em;margin:10px 0 4px}
.board-message{font-size:1.05rem;min-height:1.5em;margin:4px 0 10px}
.board-score{font-size:1rem;margin:2px 0 10px;opacity:.85}
.board-btn{box-sizing:border-box;min-height:56px;min-width:56px;padding:12px 20px;margin:6px;border:3px solid #263238;border-radius:18px;background:#fff8e1;color:#263238;font-size:1.15rem;font-weight:700;cursor:pointer;touch-action:manipulation}
.board-btn:hover:not(:disabled){background:#ffecb3}
.board-btn:disabled{opacity:.45;cursor:default}
.board-btn:focus-visible,.board-cell:focus-visible,.board-card:focus-visible,.board-choice:focus-visible,.board-tapzone:focus-visible{outline:4px solid #1565c0;outline-offset:2px}
.board-btn-primary{background:#a5d6a7}
.board-btn-primary:hover:not(:disabled){background:#81c784}
.board-menu{display:grid;grid-template-columns:repeat(auto-fit,minmax(150px,1fr));gap:10px}
.board-menu-btn{display:flex;flex-direction:column;align-items:center;gap:6px;min-height:104px;font-size:1.1rem}
.board-menu-icon{font-size:2.2rem;line-height:1}
.board-modes{display:flex;flex-direction:column;align-items:stretch;gap:4px;max-width:380px;margin:0 auto}
.board-mode-btn{display:flex;align-items:center;gap:12px;text-align:left}
.board-mode-icon{font-size:1.8rem}
.board-mode-hint{display:block;font-size:.95rem;font-weight:400;opacity:.8}
.board-topbar{display:flex;justify-content:space-between;align-items:center;gap:8px}
.board-grid-ttt{display:grid;grid-template-columns:repeat(3,1fr);gap:8px;max-width:360px;margin:12px auto}
.board-cell{aspect-ratio:1;min-height:72px;border:3px solid #263238;border-radius:16px;background:#e3f2fd;font-size:2.4rem;font-weight:800;cursor:pointer;touch-action:manipulation;color:#263238}
.board-cell-p0{color:#c62828}
.board-cell-p1{color:#1565c0}
.board-cell-win{background:#c8e6c9}
.board-cards{display:grid;grid-template-columns:repeat(4,1fr);gap:8px;max-width:440px;margin:12px auto;container-type:inline-size}
.board-card{aspect-ratio:3/4;min-height:64px;border:3px solid #263238;border-radius:14px;background:#7e57c2;font-size:2rem;cursor:pointer;touch-action:manipulation;color:#fff;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:2px}
.board-card-up{background:#fff8e1;color:#263238}
.board-card-matched{background:#c8e6c9;opacity:.75}
.board-card-icon{font-size:min(2.2rem,9.5cqw);line-height:1.1}
.board-card-label{font-size:.82rem;font-weight:800;line-height:1.1}
.board-card-tone-cat{background:#ffe0b2}.board-card-tone-lion{background:#fff9c4}
.board-card-tone-dog{background:#d7ccc8}.board-card-tone-bunny{background:#f8bbd0}
.board-card-tone-panda{background:#eceff1}.board-card-tone-fox{background:#ffccbc}
.board-card-tone-monkey{background:#dcedc8}.board-card-tone-penguin{background:#bbdefb}
.board-card-tone-unicorn{background:#e1bee7}.board-card-tone-friend{background:#fff8e1}
.board-card-matched[class*="board-card-tone-"]{background:#c8e6c9}
.board-track{display:grid;gap:4px;margin:10px auto;max-width:520px;container-type:inline-size}
.board-square{position:relative;aspect-ratio:1;border:2px solid #607d8b;border-radius:10px;background:#e3f2fd;font-size:.95rem;padding:2px;overflow:hidden;display:flex;flex-direction:column;align-items:center;justify-content:center;line-height:1.15}
.board-square-alt{background:#fff3c4}
.board-square-finish{background:#a5d6a7;font-weight:800}
/* Number in the corner, ladder/slide mark centred, token pill along the
   bottom: stacked in flow they overflowed (and clipped) any square
   under ~66px, which is every phone size. Sizes scale with the track
   width (cqw) so they stay readable as the board grows/shrinks. */
.board-square-num{position:absolute;top:1px;left:4px;display:block;font-size:min(1rem,4.4cqw);font-weight:800;color:#263238;line-height:1.1}
.board-square-mark{font-size:min(1.6rem,7.2cqw);line-height:1.1}
.board-token{position:absolute;left:50%;bottom:2px;transform:translateX(-50%);display:inline-block;min-width:1.7em;padding:1px 6px;border:2px solid #fff;border-radius:999px;font-size:min(.85rem,3.8cqw);font-weight:900;color:#fff;background:#c62828;line-height:1.25;white-space:nowrap}
.board-token-p1{background:#1565c0}
.board-dice{font-size:3rem;line-height:1.1}
/* minmax(0,1fr), not 1fr: a plain 1fr track floors at the drop
   button's min-content (~44px), so a height-capped 262-286px board
   kept 44px columns that overflowed the blue frame on the right and
   held the height at ~314px whatever the cap said. */
.board-four{display:grid;grid-template-columns:repeat(6,minmax(0,1fr));gap:6px;max-width:420px;margin:12px auto;background:#1565c0;padding:10px;border-radius:18px;container-type:inline-size}
.board-four-drop{min-height:52px;border:3px solid #263238;border-radius:14px;background:#fff8e1;font-size:1.3rem;font-weight:800;cursor:pointer;touch-action:manipulation;color:#263238}
.board-four-slot{aspect-ratio:1;border-radius:50%;background:#eceff1;border:2px solid #0d47a1;display:flex;align-items:center;justify-content:center;line-height:1;font-size:min(2.1rem,11cqw)}
.board-four-p0{background:#ef5350}
.board-four-p1{background:#ffee58}
.board-four-win{box-shadow:0 0 0 4px #2e7d32 inset}
.board-choices{display:flex;justify-content:center;flex-wrap:wrap;gap:8px;margin:12px auto}
.board-choice{display:flex;flex-direction:column;align-items:center;gap:4px;min-width:104px;min-height:104px;padding:14px;border:3px solid #263238;border-radius:20px;background:#fff8e1;font-size:1.1rem;font-weight:700;cursor:pointer;touch-action:manipulation;color:#263238}
.board-choice-icon{font-size:2.6rem;line-height:1}
.board-pass{padding:28px 16px;border:3px dashed #263238;border-radius:20px;background:#f3e5f5;margin:16px auto;max-width:440px}
.board-pass-text{font-size:1.5rem;font-weight:800;margin:8px 0}
.board-tapzone{display:block;width:100%;min-height:180px;margin:10px auto;border:4px solid #263238;border-radius:24px;font-size:1.8rem;font-weight:800;cursor:pointer;touch-action:manipulation;color:#263238;background:#eceff1}
.board-tapzone-wait{background:#ef9a9a}
.board-tapzone-go{background:#66bb6a;color:#fff}
.board-tapzone-half{min-height:130px}
.board-actions{display:flex;justify-content:center;flex-wrap:wrap;margin-top:12px}
.board-legend{font-size:1rem;font-weight:700;margin:6px 0}
/* Small portrait (360x640): compact chrome, dice + Roll share a row,
   and board widths are capped by the height actually available, so a
   game fits the sheet with no (or minimal) scrolling. The sheet gives
   board/playtime 96dvh here (styles.css). */
@media (max-width:420px){
  .board-ui{padding:2px}
  .board-body{display:grid;grid-template-columns:minmax(0,1fr) auto;align-items:center}
  .board-body>*{grid-column:1/-1;min-width:0}
  .board-body>.board-dice{grid-column:1;justify-self:end;padding-right:10px}
  .board-body>.board-roll{grid-column:2;justify-self:start}
  .board-body:not(:has(>.board-dice))>.board-roll{grid-column:1/-1;justify-self:center}
  .board-title{font-size:1.25rem;margin:2px 0}
  .board-subtitle{margin:2px 0 8px}
  .board-status{font-size:1.1rem;margin:4px 0 0;min-height:1.3em}
  .board-score{font-size:.95rem;margin:0}
  .board-message{font-size:.95rem;margin:0 0 4px;min-height:1.25em}
  .board-legend{font-size:.92rem;margin:3px 0}
  .board-btn{min-height:48px;padding:8px 12px;margin:3px;font-size:1.05rem}
  .board-menu{grid-template-columns:repeat(auto-fit,minmax(128px,1fr))}
  .board-menu-btn{min-height:92px}
  .board-track{width:min(520px,100%,calc(100dvh - 322px));margin:6px auto}
  .board-four{width:min(420px,100%);margin:6px auto;padding:8px}
  .board-cards{width:min(440px,100%);margin:6px auto}
  .board-grid-ttt{width:min(360px,100%);margin:6px auto}
  .board-choice{min-width:96px;min-height:96px;padding:10px}
  .board-tapzone{min-height:160px}
  .board-tapzone-half{min-height:124px}
  .board-dice{font-size:2.4rem}
  .board-actions{margin-top:6px}
}
/* Sideways phones (844x390): the sheet goes full width (styles.css)
   and the game splits in two — title/status/score/legends/Roll in a
   side column, the board itself beside them at full height. Board
   widths are capped by 100dvh so the whole board is visible with no
   scrolling: at 390px tall Four in a Row is ~286px wide (40px slots),
   Ladders ~353px (55px squares), instead of the old ~150/175px.
   The caps below MUST keep the .board-body> prefix: the board-column
   rule above sets width:100% at specificity (0,2,0), so a bare
   .board-four/.board-track cap (0,1,0) silently loses to it however
   late it comes — that shipped boards 406px wide with bottoms at
   481/425px in a 390px viewport (QA P1, 30 Dec 2026). Caps also
   leave room for the sheet chrome above the board (~87px at scroll
   top: Close header + panel intro), not just the board itself.
   Four's height is the drop row (48px) + five slot rows +
   gaps/padding (~294px at the -104 cap, bottom ~381). */
@media (orientation:landscape) and (max-height:540px){
  .board-ui{max-width:860px;padding:2px 4px;text-align:left}
  .board-body{
    display:grid;align-items:start;column-gap:18px;
    grid-template-columns:minmax(280px,360px) minmax(0,1fr);
    /* Trailing 1fr row absorbs the board's extra height so the side
       column items stay packed at the top instead of spreading out. */
    grid-template-rows:repeat(13,min-content) minmax(0,1fr);
  }
  .board-body>*{grid-column:1;min-width:0}
  .board-body>.board-menu,.board-body>.board-modes,.board-body>.board-four,
  .board-body>.board-track,.board-body>.board-cards,.board-body>.board-grid-ttt,
  .board-body>.board-choices,.board-body>.board-pass,.board-body>.board-tapzone{
    grid-column:2;grid-row:1/-1;justify-self:center;width:100%;
  }
  /* Two reaction tap zones stack in the board column, half each; a
     solo zone spans the full height like the other boards. */
  .board-body>.board-tapzone:has(+.board-tapzone){grid-row:1/span 7}
  .board-body>.board-tapzone+.board-tapzone{grid-row:8/-1}
  .board-body>.board-back{justify-self:start}
  .board-topbar{display:grid;grid-template-columns:auto minmax(0,1fr) auto;align-items:center;gap:6px}
  .board-topbar .board-title{text-align:center}
  .board-title{font-size:1.2rem;margin:2px 0}
  .board-subtitle{margin:2px 0 6px}
  .board-status{font-size:1.1rem;margin:4px 0 0;min-height:1.3em}
  .board-score{font-size:.93rem;margin:0}
  .board-message{font-size:.93rem;margin:0 0 3px;min-height:1.25em}
  .board-legend{font-size:.88rem;line-height:1.28;margin:2px 0}
  .board-timer{margin:2px 0;font-weight:700}
  .board-btn{min-height:48px;padding:8px 12px;margin:3px;font-size:1.05rem}
  .board-menu{grid-template-columns:repeat(3,minmax(0,1fr));gap:8px}
  .board-menu-btn{min-height:68px;margin:0;font-size:.98rem}
  .board-menu-icon{font-size:1.55rem}
  .board-modes{max-width:380px}
  .board-body>.board-track{width:min(520px,100%,calc((100dvh - 96px)*1.2));margin:0 auto}
  .board-body>.board-four{width:min(420px,100%,calc(100dvh - 104px));margin:0 auto;padding:8px}
  .board-four-drop{min-height:48px}
  .board-body>.board-cards{width:min(440px,100%,calc((100dvh - 96px)*1.04));margin:0 auto}
  .board-body>.board-grid-ttt{width:min(360px,100%,calc(100dvh - 96px));margin:0 auto}
  .board-cell{min-height:52px;font-size:1.9rem}
  .board-card{min-height:52px}
  .board-choice{min-width:104px;min-height:104px;padding:10px}
  .board-choice-icon{font-size:2.2rem}
  .board-choices{margin:24px auto}
  .board-tapzone{min-height:min(300px,calc(100dvh - 108px));font-size:1.5rem;margin:0 auto}
  .board-tapzone-half{min-height:min(148px,calc((100dvh - 124px)/2))}
  /* Dice sits beside the Roll button in the side column. */
  .board-dice{font-size:2rem;line-height:1.1;justify-self:start;margin:2px 0 2px 6px}
  .board-body:has(>.board-dice)>.board-roll{justify-self:end;margin-top:-40px}
  .board-roll{justify-self:start}
  .board-pass{padding:20px 16px;margin:24px auto}
  .board-actions{justify-content:flex-start;margin-top:6px}
}
@media (prefers-reduced-motion:reduce){.board-ui{scroll-behavior:auto}}
`;

// ---------- Mount ----------

export function mountBoardGames(el, options = {}) {
  if (!el || typeof el.appendChild !== 'function') {
    throw new TypeError('mount(el, options): el must be a DOM element');
  }
  const doc = options.document || el.ownerDocument || globalThis.document;
  const petName = cleanPetName(options.petName);
  const say = typeof options.say === 'function' ? options.say : null;
  const onWin = typeof options.onWin === 'function' ? options.onWin : null;
  const aiDelayMs = Number.isFinite(options.aiDelayMs) ? Math.max(0, options.aiDelayMs) : 750;

  let view = 'menu'; // 'menu' | 'mode' | 'game'
  let def = null; // selected BOARD_GAMES entry
  let game = null;
  let message = '';
  let passGate = null; // player index who must tap Ready (RPS privacy)
  let rpsRevealShown = false; // 2p RPS: reveal up, waiting for Next round
  let aiTimer = null;
  let generation = 0; // invalidates pending AI/tick work on navigation
  let winFired = false;
  let lastReactionPointerTapAt = null; // suppress the click after pointerdown
  let rafId = null;
  let intervalId = null;
  let lastTickAt = null;
  let timerEl = null; // memory elapsed readout, updated without re-render
  let destroyed = false;

  const root = doc.createElement('section');
  root.className = 'board-ui';
  const style = doc.createElement('style');
  style.className = 'board-style';
  style.textContent = BOARD_CSS;
  const body = doc.createElement('div');
  body.className = 'board-body';
  root.appendChild(style);
  root.appendChild(body);
  el.appendChild(root);

  // ----- small DOM helpers -----
  function node(tag, className, text) {
    const n = doc.createElement(tag);
    n.className = className;
    if (text !== undefined) n.textContent = text;
    return n;
  }
  function button(className, text, onClick, ariaLabel) {
    const b = node('button', className, text);
    b.type = 'button';
    if (ariaLabel) b.setAttribute('aria-label', ariaLabel);
    b.addEventListener('click', onClick);
    return b;
  }
  function speak(text) {
    if (!say || !text) return;
    try { say(text); } catch { /* pet voice must never break the game */ }
  }
  // The panel lives inside a scrolling sheet: bring the game to the top
  // of it when it opens/starts instead of leaving it below the fold.
  function scrollIntoView() {
    if (typeof root.scrollIntoView === 'function') {
      root.scrollIntoView({ block: 'start', behavior: 'auto' });
    }
  }

  // Rebuild the body, restoring keyboard focus to the same control
  // (matched by data-board-focus) so re-renders don't strand anyone.
  function render() {
    if (destroyed) return;
    const active = doc.activeElement;
    const focusKey = active && body.contains && body.contains(active)
      ? active.getAttribute && active.getAttribute('data-board-focus')
      : null;
    body.textContent = '';
    // View/kind classes let the CSS lay each screen out (side column
    // beside the board in landscape) without guessing from children.
    body.className = `board-body board-body--${view}`
      + (view === 'game' && game ? ` board-body--${game.state.kind}` : '');
    timerEl = null;
    if (view === 'menu') renderMenu();
    else if (view === 'mode') renderModes();
    else renderGame();
    if (focusKey) {
      const next = findByFocusKey(body, focusKey);
      if (next && !next.disabled && typeof next.focus === 'function') next.focus();
    }
  }
  function findByFocusKey(parent, key) {
    for (const child of parent.children || []) {
      if (child.getAttribute && child.getAttribute('data-board-focus') === key) return child;
      const found = findByFocusKey(child, key);
      if (found) return found;
    }
    return null;
  }

  // ----- navigation -----
  function showMenu() {
    generation += 1;
    stopTimers();
    view = 'menu';
    def = null;
    game = null;
    message = '';
    passGate = null;
    render();
  }
  function chooseGame(nextDef) {
    def = nextDef;
    view = 'mode';
    message = '';
    render();
  }
  function startGame(choice) {
    generation += 1;
    stopTimers();
    game = def.create({
      mode: choice.mode,
      difficulty: choice.difficulty,
      random: options.random,
    });
    view = 'game';
    winFired = false;
    rpsRevealShown = false;
    passGate = game.state.kind === 'rock-paper-scissors' && game.state.mode === '2p'
      ? game.state.awaiting
      : null;
    message = choice.mode === 'pet'
      ? `You are playing with ${petName}. Good luck!`
      : choice.mode === 'solo' ? 'Good luck!' : 'Take turns — pass the device each turn!';
    speak(`Let's play ${def.title}!`);
    render();
    scrollIntoView();
    startTickLoop();
    scheduleAi();
  }
  function rematch() {
    if (!game) return;
    generation += 1;
    stopTimers();
    game.reset(); // tally kept, starting player swaps (pet may start)
    winFired = false;
    rpsRevealShown = false;
    passGate = game.state.kind === 'rock-paper-scissors' && game.state.mode === '2p'
      ? game.state.awaiting
      : null;
    message = 'Rematch! Good luck!';
    speak('Rematch! Good luck!');
    render();
    startTickLoop();
    scheduleAi();
  }

  // ----- timers: AI delay + tick loop -----
  function stopTimers() {
    if (aiTimer !== null) { clearTimeout(aiTimer); aiTimer = null; }
    if (rafId !== null && typeof cancelAnimationFrame === 'function') cancelAnimationFrame(rafId);
    rafId = null;
    if (intervalId !== null) { clearInterval(intervalId); intervalId = null; }
    lastTickAt = null;
  }
  const aiPending = () => aiTimer !== null;

  function scheduleAi() {
    if (!game || destroyed || aiPending()) return;
    const s = game.state;
    if (s.mode !== 'pet' || s.over || s.turn !== 1 || typeof game.aiMove !== 'function') return;
    if (s.kind === 'pair-match' && s.phase !== 'pick') return; // tick resolves first
    const gen = generation;
    aiTimer = setTimeout(() => {
      aiTimer = null;
      if (destroyed || gen !== generation || !game) return;
      const result = game.aiMove();
      if (result) message = moveMessage(def.id, result, game.state, petName);
      render();
      checkFinish();
      scheduleAi(); // chains: pair match / second flip, Pet Race six
    }, aiDelayMs);
  }

  function startTickLoop() {
    if (!game || typeof game.tick !== 'function' || game.state.over) return;
    if (rafId !== null || intervalId !== null) return;
    const gen = generation;
    const step = (nowMs) => {
      if (destroyed || gen !== generation || !game) return;
      const dt = lastTickAt === null ? 0 : Math.min(0.25, Math.max(0, (nowMs - lastTickAt) / 1000));
      lastTickAt = nowMs;
      if (dt > 0) {
        const events = game.tick(dt) || [];
        if (timerEl && game.state.kind === 'pair-match') {
          timerEl.textContent = `⏱️ ${Math.floor(game.state.elapsed)}s`;
        }
        if (events.length > 0) {
          if (events.includes('turn-back')) message = 'Cards turned back. Next turn!';
          if (events.includes('round') && game.state.lastRound) {
            message = moveMessage(def.id, { event: 'round', ...game.state.lastRound }, game.state, petName);
          }
          render();
          checkFinish();
          scheduleAi();
        }
      }
      if (game.state.over) { stopTickOnly(); return; }
      queueNext();
    };
    const queueNext = () => {
      if (typeof requestAnimationFrame === 'function') {
        rafId = requestAnimationFrame(step);
      }
    };
    if (typeof requestAnimationFrame === 'function') {
      queueNext();
    } else {
      intervalId = setInterval(() => step(Date.now()), 50);
    }
  }
  function stopTickOnly() {
    if (rafId !== null && typeof cancelAnimationFrame === 'function') cancelAnimationFrame(rafId);
    rafId = null;
    if (intervalId !== null) { clearInterval(intervalId); intervalId = null; }
    lastTickAt = null;
  }

  // ----- finishing / human moves -----
  function checkFinish() {
    if (!game || !game.state.over || winFired) return;
    winFired = true;
    const s = game.state;
    message = resultText(s, petName);
    speak(s.winner === 'draw'
      ? "It's a draw! Good game!"
      : s.mode === 'pet' && s.winner === 1
        ? 'I win! Good game!'
        : s.mode === '2p'
          ? `${playerLabel(s, s.winner, petName)} ${winVerb(playerLabel(s, s.winner, petName))}! Well done!`
          : 'You win! Well done!');
    render();
    if (onWin && shouldCallOnWin(s)) {
      try {
        onWin({
          gameId: def.id,
          title: def.title,
          mode: s.mode,
          difficulty: s.difficulty,
          winner: s.winner,
          winnerLabel: playerLabel(s, s.winner, petName),
          scores: [...s.scores],
          wins: [...s.wins],
        });
      } catch { /* celebration callback must never break the game */ }
    }
  }

  // Run a human move; ignore taps while the pet is about to move or a
  // pass screen is up. Invalid moves (null) change nothing.
  function humanMove(fn) {
    if (!game || aiPending() || passGate !== null) return null;
    const result = fn();
    if (!result) return null;
    message = moveMessage(def.id, result, game.state, petName) || message;
    render();
    checkFinish();
    scheduleAi();
    return result;
  }

  // ----- screens -----
  function renderMenu() {
    body.appendChild(node('h2', 'board-title', '🎲 Board Games'));
    body.appendChild(node('p', 'board-subtitle', 'Pick a game!'));
    const menu = node('div', 'board-menu');
    for (const entry of BOARD_GAMES) {
      const b = button('board-btn board-menu-btn', '', () => chooseGame(entry),
        `Play ${entry.title}`);
      b.appendChild(node('span', 'board-menu-icon', entry.icon));
      b.appendChild(node('span', 'board-menu-label', entry.title));
      menu.appendChild(b);
    }
    body.appendChild(menu);
  }

  function renderModes() {
    const back = button('board-btn board-back', '⬅️ Games', showMenu, 'Back to games');
    body.appendChild(back);
    body.appendChild(node('h2', 'board-title', `${def.icon} ${def.title}`));
    body.appendChild(node('p', 'board-subtitle', 'Who is playing?'));
    const modes = node('div', 'board-modes');
    for (const choice of modeChoicesFor(def, petName)) {
      const b = button('board-btn board-mode-btn', '', () => startGame(choice),
        `${choice.label}, ${choice.hint}`);
      b.appendChild(node('span', 'board-mode-icon', choice.icon));
      const text = node('span', 'board-mode-text', choice.label);
      text.appendChild(node('span', 'board-mode-hint', choice.hint));
      b.appendChild(text);
      modes.appendChild(b);
    }
    body.appendChild(modes);
  }

  function renderGame() {
    const s = game.state;
    const top = node('div', 'board-topbar');
    top.appendChild(button('board-btn board-back', '⬅️ Games', showMenu, 'Back to games'));
    top.appendChild(node('h2', 'board-title', `${def.icon} ${def.title}`));
    top.appendChild(button('board-btn board-modes-back', '👥 Modes', () => {
      generation += 1;
      stopTimers();
      game = null;
      view = 'mode';
      render();
    }, 'Change who is playing'));
    body.appendChild(top);

    const status = node('p', 'board-status', turnPrompt(s, petName));
    status.setAttribute('role', 'status');
    status.setAttribute('aria-live', 'polite');
    body.appendChild(status);
    body.appendChild(node('p', 'board-score', scoreText(s, petName)));
    const msg = node('p', 'board-message', message);
    msg.setAttribute('aria-live', 'polite');
    body.appendChild(msg);
    if (s.kind === 'pair-match') {
      timerEl = node('p', 'board-timer', `⏱️ ${Math.floor(s.elapsed)}s`);
      body.appendChild(timerEl);
    }

    if (passGate !== null) {
      renderPassGate();
    } else {
      const builders = {
        'tic-tac-toe': renderTicTacToe,
        'pair-match': renderPairMatch,
        'ladders-and-slides': renderDiceRace,
        'pet-race': renderDiceRace,
        'four-in-a-row': renderFourInARow,
        'rock-paper-scissors': renderRps,
        'reaction-race': renderReaction,
      };
      builders[s.kind](s);
    }

    const actions = node('div', 'board-actions');
    if (s.over) {
      actions.appendChild(button('board-btn board-btn-primary board-rematch', '🔁 Play again', rematch));
    } else if (s.kind === 'pair-match' && s.phase === 'reveal') {
      actions.appendChild(button('board-btn board-continue', '👉 Continue', () => {
        if (game.resolve()) {
          message = 'Next turn!';
          render();
          scheduleAi();
        }
      }));
    }
    body.appendChild(actions);
  }

  function renderPassGate() {
    const who = playerLabel(game.state, passGate, petName);
    const box = node('div', 'board-pass');
    box.appendChild(node('p', 'board-pass-text', `📱 Pass to ${who}`));
    box.appendChild(node('p', 'board-pass-hint', 'No peeking at the last pick! 🙈'));
    const ready = button('board-btn board-btn-primary board-ready', `I'm ${who} — ready!`, () => {
      passGate = null;
      message = `${who}, pick one!`;
      render();
    });
    ready.setAttribute('data-board-focus', 'ready');
    box.appendChild(ready);
    body.appendChild(box);
  }

  const inputLocked = (s) => s.over || aiPending() || (s.mode === 'pet' && s.turn === 1);

  function renderTicTacToe(s) {
    const marks = ['❌', '⭕'];
    const grid = node('div', 'board-grid-ttt');
    grid.setAttribute('role', 'grid');
    grid.setAttribute('aria-label', 'Tic-tac-toe board');
    s.board.forEach((cell, i) => {
      const row = Math.floor(i / 3) + 1;
      const col = (i % 3) + 1;
      const label = cell === null
        ? `Row ${row}, column ${col}, empty`
        : `Row ${row}, column ${col}, ${playerLabel(s, cell, petName)}`;
      const b = button(
        `board-cell${cell === null ? '' : ` board-cell-p${cell}`}`
          + (s.winningLine && s.winningLine.includes(i) ? ' board-cell-win' : ''),
        cell === null ? '' : marks[cell],
        () => humanMove(() => game.move(i)),
        label,
      );
      b.setAttribute('data-board-focus', `ttt-${i}`);
      b.disabled = cell !== null || inputLocked(s);
      grid.appendChild(b);
    });
    body.appendChild(grid);
    body.appendChild(node('p', 'board-legend',
      `${playerLabel(s, 0, petName)} ${isVerb(playerLabel(s, 0, petName))} ❌ • ${playerLabel(s, 1, petName)} ${isVerb(playerLabel(s, 1, petName))} ⭕`));
  }

  function renderPairMatch(s) {
    const grid = node('div', 'board-cards');
    grid.setAttribute('role', 'grid');
    grid.setAttribute('aria-label', 'Memory cards');
    s.cards.forEach((card, i) => {
      const faceUp = card.up || card.matched;
      const info = pairFaceInfo(card.face);
      const b = button(
        `board-card${faceUp ? ` board-card-up board-card-tone-${info.tone}` : ''}${card.matched ? ' board-card-matched' : ''}`,
        '',
        () => humanMove(() => game.flip(i)),
        card.matched ? `Card ${i + 1}, matched ${info.label}`
          : faceUp ? `Card ${i + 1}, ${info.label}`
            : `Card ${i + 1}, face down`,
      );
      b.appendChild(node('span', 'board-card-icon', faceUp ? info.icon : '❓'));
      if (faceUp) b.appendChild(node('span', 'board-card-label', info.label));
      b.setAttribute('data-board-focus', `card-${i}`);
      b.disabled = faceUp || s.phase !== 'pick' || inputLocked(s);
      grid.appendChild(b);
    });
    body.appendChild(grid);
  }

  function renderDiceRace(s) {
    const cols = s.size === 30 ? 6 : 5;
    const marks = specialMarks(s.kind);
    const track = node('div', 'board-track');
    track.setAttribute('role', 'img');
    track.setAttribute('aria-label', scoreText(s, petName));
    track.style.gridTemplateColumns = `repeat(${cols}, 1fr)`;
    for (const square of trackCells(s.size, cols)) {
      const cell = node('div',
        `board-square${square % 2 ? ' board-square-alt' : ''}`
        + (square === s.size ? ' board-square-finish' : ''));
      cell.appendChild(node('span', 'board-square-num', square === s.size ? `${square} 🏁` : String(square)));
      if (marks[square]) {
        const mark = node('span', 'board-square-mark', marks[square].icon);
        mark.setAttribute('title', `${marks[square].label} to ${marks[square].to}`);
        cell.appendChild(mark);
      }
      s.positions.forEach((pos, p) => {
        if (pos === square) {
          cell.appendChild(node('span', `board-token board-token-p${p}`,
            s.mode === 'pet' && p === 1 ? '🐾' : `P${p + 1}`));
        }
      });
      track.appendChild(cell);
    }
    body.appendChild(track);

    const atStart = s.positions
      .map((pos, p) => (pos === 0 ? playerLabel(s, p, petName) : null))
      .filter(Boolean);
    if (atStart.length) {
      body.appendChild(node('p', 'board-legend', `At Start: ${atStart.join(', ')}`));
    }
    if (s.lastRoll !== null) {
      body.appendChild(node('div', 'board-dice', diceFace(s.lastRoll)));
    }
    const roll = button('board-btn board-btn-primary board-roll', '🎲 Roll the dice',
      () => humanMove(() => game.roll()));
    roll.setAttribute('data-board-focus', 'roll');
    roll.disabled = inputLocked(s);
    body.appendChild(roll);
    const tokenLegend = s.mode === 'solo'
      ? 'You are 🔴 P1.'
      : `🔴 ${s.mode === 'pet' ? 'You (P1)' : `${playerLabel(s, 0, petName)} (P1)`}`
        + `  •  🔵 ${s.mode === 'pet' ? `${petName} (🐾)` : `${playerLabel(s, 1, petName)} (P2)`}`;
    body.appendChild(node('p', 'board-legend', tokenLegend));
    if (s.kind === 'pet-race') {
      body.appendChild(node('p', 'board-legend',
        `Roll a 6 to go again! ${specialLegend(s.kind)}`));
    } else {
      body.appendChild(node('p', 'board-legend',
        `🪜 climb up, 🛝 slide down: ${specialLegend(s.kind)}`));
    }
  }

  function renderFourInARow(s) {
    const grid = node('div', 'board-four');
    grid.setAttribute('role', 'grid');
    grid.setAttribute('aria-label', 'Four in a Row board');
    for (let col = 0; col < s.cols; col++) {
      const full = s.heights[col] >= s.rows;
      const drop = button('board-four-drop', '⬇️',
        () => humanMove(() => game.drop(col)),
        full ? `Column ${col + 1} is full` : `Drop in column ${col + 1}`);
      drop.setAttribute('data-board-focus', `four-${col}`);
      drop.disabled = full || inputLocked(s);
      grid.appendChild(drop);
    }
    const winning = new Set((s.winningCells || []).map(([r, c]) => `${r},${c}`));
    s.board.forEach((rowCells, r) => {
      rowCells.forEach((cell, c) => {
        const slot = node('div',
          `board-four-slot${cell === null ? '' : ` board-four-p${cell}`}`
          + (winning.has(`${r},${c}`) ? ' board-four-win' : ''),
          cell === null ? '' : cell === 0 ? '🔴' : '🟡');
        slot.setAttribute('aria-hidden', 'true');
        grid.appendChild(slot);
      });
    });
    body.appendChild(grid);
    body.appendChild(node('p', 'board-legend',
      `${playerLabel(s, 0, petName)} ${isVerb(playerLabel(s, 0, petName))} 🔴 • ${playerLabel(s, 1, petName)} ${isVerb(playerLabel(s, 1, petName))} 🟡 • Get 4 in a row!`));
  }

  function renderRps(s) {
    if (s.picks[0] && s.picks[1]) {
      const icons = { rock: '✊', paper: '✋', scissors: '✌️' };
      body.appendChild(node('p', 'board-rps-reveal',
        `${playerLabel(s, 0, petName)} ${icons[s.picks[0]]}  vs  ${icons[s.picks[1]]} ${playerLabel(s, 1, petName)}`));
    }
    if (s.over) return;
    if (s.mode === '2p' && rpsRevealShown) {
      const next = button('board-btn board-btn-primary board-next-round', '👉 Next round', () => {
        rpsRevealShown = false;
        passGate = s.awaiting;
        render();
      });
      next.setAttribute('data-board-focus', 'next-round');
      body.appendChild(next);
      return;
    }
    const choices = node('div', 'board-choices');
    for (const [choice, icon, label] of [
      ['rock', '✊', 'Rock'], ['paper', '✋', 'Paper'], ['scissors', '✌️', 'Scissors'],
    ]) {
      const b = button('board-choice', '', () => {
        const result = humanMove(() => game.pick(choice));
        if (!result) return;
        if (result.event === 'picked') {
          passGate = result.awaiting; // hide choices until the pass is done
          message = 'Picked! No peeking! 🙈';
          render();
        } else if (result.event === 'reveal' && s.mode === '2p' && !game.state.over) {
          rpsRevealShown = true;
          render();
        }
      }, `Pick ${label}`);
      b.setAttribute('data-board-focus', `rps-${choice}`);
      b.appendChild(node('span', 'board-choice-icon', icon));
      b.appendChild(node('span', 'board-choice-label', label));
      choices.appendChild(b);
    }
    body.appendChild(choices);
    body.appendChild(node('p', 'board-legend', 'Rock beats scissors, scissors beat paper, paper beats rock.'));
  }

  function renderReaction(s) {
    if (s.bestMs !== null && s.mode !== '2p') {
      body.appendChild(node('p', 'board-legend', `Your fastest tap: ${s.bestMs} ms ⚡`));
    }
    if (s.phase === 'ready' || s.phase === 'round-over') {
      const start = button('board-btn board-btn-primary board-start-round',
        s.phase === 'ready' ? '▶️ Start' : '▶️ Next round',
        () => {
          if (game.start()) {
            message = 'Wait for green… 👀';
            render();
            startTickLoop();
          }
        });
      start.setAttribute('data-board-focus', 'start-round');
      body.appendChild(start);
      return;
    }
    if (s.phase === 'over') return;
    const go = s.phase === 'go';
    const zoneClass = `board-tapzone${go ? ' board-tapzone-go' : ' board-tapzone-wait'}`;
    const zoneText = go ? 'TAP! ⚡' : 'Wait… 👀';
    // Act on pointerdown, not click: two children tapping at the same
    // moment (overlapping taps) must both register instantly — click
    // waits for release, by which time the first tap has re-rendered
    // and the second zone may be gone. Keyboard/switch users still get
    // the click path; the click trailing a pointer tap is ignored.
    const tapZone = (className, text, player, aria) => {
      const zone = button(className, text, () => {
        if (shouldIgnoreReactionClick(lastReactionPointerTapAt, Date.now())) return;
        humanMove(() => game.tap(player));
      }, aria);
      zone.addEventListener('pointerdown', (event) => {
        if (event && typeof event.preventDefault === 'function') event.preventDefault();
        lastReactionPointerTapAt = Date.now();
        humanMove(() => game.tap(player));
      });
      zone.setAttribute('data-board-focus', `tap-${player}`);
      body.appendChild(zone);
    };
    if (s.mode === '2p') {
      for (const p of [0, 1]) {
        tapZone(`${zoneClass} board-tapzone-half`,
          `${playerLabel(s, p, petName)} — ${zoneText}`, p,
          `${playerLabel(s, p, petName)} tap zone`);
      }
    } else {
      tapZone(zoneClass, zoneText, 0, 'Tap zone');
    }
  }

  render();
  scrollIntoView();

  return {
    root,
    showMenu,
    destroy() {
      destroyed = true;
      generation += 1;
      stopTimers();
      root.textContent = '';
      if (root.parentNode && typeof root.parentNode.removeChild === 'function') {
        root.parentNode.removeChild(root);
      } else if (typeof root.remove === 'function') {
        root.remove();
      }
    },
  };
}

export const mount = mountBoardGames;
export default mountBoardGames;
