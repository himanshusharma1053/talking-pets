// Playtime UI: child-facing renderer for js/playtime-games.js (11 games).
//
// Self-contained: builds its own DOM with createElement/textContent only
// (never innerHTML) and injects one <style> whose every selector is a
// `play-` class, so styles.css needs no changes. Simple cute emoji/CSS
// scenes on one stage; every game is playable by tap/swipe, big buttons,
// sliders where aiming matters, and keyboard (arrows + space).
//
// API
// ---
//   import { mount } from './playtime-ui.js';
//   const ui = mount(el, {
//     say,    // (text) => void — pet speaks instructions/praise (optional)
//     onWin,  // (result) => void — called once per finished game that
//             // EARNED stars, with { id, title, score, stars (1-3),
//             // finishedEarly, inputs, state }. Not called for a
//             // no-play finish (Finish tapped at once, idle Pet Run):
//             // that celebrates on screen but pays no wallet stars,
//             // so Finish -> Play again cannot farm stars.
//     pet,    // chosen pet { id, name, kind, emoji } (or petName /
//             // petEmoji) — the runner/maze/race pet matches it
//     age,    // child's age; picks each game's difficulty band
//     seed, difficulty, // optional pass-throughs to the game creators
//   });
//   ui.root          // mounted <section class="play-ui">
//   ui.open(id)      // jump straight into a game ('stack', 'runner', ...)
//   ui.back()        // back to the games menu
//   ui.current()     // { id, state } of the open game, or null on the menu
//   ui.dispose()     // stop the loop, remove DOM + listeners; idempotent
//
// mount() clears the mount element (a dedicated mount point) and returns
// null if there is no element/document. Callbacks may throw or be absent;
// the games keep working regardless. Nothing is spoken on mount — the pet
// speaks when a game starts. Gentle by design, like the logic: no lives,
// scores never go down, finishing early still earns a celebration, and
// a finish with real play in it is worth at least one star.

import { PLAYTIME_GAMES, MATCH3, hoopTrajectory } from './playtime-games.js';

// ---------- Per-game copy / tuning (UI only) ----------

const META = Object.freeze({
  stack:    { how: 'Tap Drop when the block is over the tower!', stars: [10, 16] },
  runner:   { how: 'Swipe or tap the arrows to dodge, and jump the puddles!', stars: [25, 45] },
  slice:    { how: 'Swipe through the fruit to slice it!', stars: [15, 30] },
  maze:     { how: 'Help the puppy find the cheese!', stars: null },
  match3:   { how: 'Tap two treats side by side to swap them. Line up three!', stars: null },
  fishing:  { how: 'Cast, wait for the splash, then reel in fast!', stars: [40, 80] },
  race:     { how: 'Tap, tap, tap to run to the flag!', stars: null },
  bowling:  { how: 'Aim, pick your power, and roll the ball!', stars: null },
  hoops:    { how: 'Pick an angle and power, then throw the ball in the hoop!', stars: [10, 18] },
  rings:    { how: 'Aim and toss the rings onto the pegs!', stars: [40, 80] },
  balloons: { how: 'Pop only the colour I ask for. Golden ones are bonus!', stars: [16, 30] },
});

const TILE_NAMES = ['strawberry', 'lemon', 'grapes', 'blueberries', 'orange', 'apple'];
const BLOCK_COLOURS = ['#ff8a65', '#ffd54f', '#81c784', '#64b5f6', '#ba68c8', '#f06292', '#4db6ac'];
const PEG_COLOURS = {
  red: '#ef5350', blue: '#42a5f5', yellow: '#fdd835', green: '#66bb6a',
  rainbow: 'linear-gradient(135deg,#ef5350,#fdd835,#66bb6a,#42a5f5,#ab47bc)',
  purple: '#ab47bc', orange: '#ffa726', pink: '#ec407a', teal: '#26a69a',
};
const PRAISE = ['Well done!', 'Hooray, you did it!', 'Amazing playing!', 'What a star!'];

// 1-3 stars for a finished game; everyone earns at least one.
export function starsFor(id, state) {
  if (!state) return 1;
  if (Number.isFinite(state.stars) && state.stars > 0) return Math.min(3, state.stars);
  if (id === 'race') return state.medal === 'gold' ? 3 : state.medal === 'silver' ? 2 : 1;
  if (id === 'match3') return state.score >= (state.target ?? 0) * 1.4 ? 3 : state.score >= (state.target ?? 0) ? 2 : 1;
  const [two, three] = META[id]?.stars ?? [10, 20];
  return state.score >= three ? 3 : state.score >= two ? 2 : 1;
}

// Treat Match emoji size: capped in rem on big stages, but scaled to
// the stage width (cqw — the stage is a container) on small ones, so
// the emoji always fits inside its tile instead of overflowing a
// ~30px tile at a fixed 2.4rem. ~72% of the tile width.
export function tileFontSize(cols) {
  const n = Math.max(1, Number(cols) || 6);
  const cap = clamp(14.5 / n, 1.2, 2.6);
  return `min(${cap.toFixed(2)}rem, ${(72 / n).toFixed(1)}cqw)`;
}

// The pet drawn in the games must be the pet the child chose, not
// always a dog. Accepts the pets.js shape { id, name, kind, emoji } or
// flat petName/petEmoji options; unknown pets fall back by kind/id.
const PET_EMOJI_BY_ID = {
  cat: '🐱', tangelo: '😺', dog: '🐶', bunny: '🐰', panda: '🐼',
  fox: '🦊', monkey: '🐵', penguin: '🐧', unicorn: '🦄',
};
export function petInfoFor(options = {}) {
  const pet = options.pet && typeof options.pet === 'object' ? options.pet : {};
  const id = String(pet.id ?? options.petId ?? '').toLowerCase();
  const kind = String(pet.kind ?? '').toLowerCase();
  const name = String(pet.name ?? options.petName ?? '').trim().slice(0, 24) || 'your pet';
  const emoji = pet.emoji || options.petEmoji || PET_EMOJI_BY_ID[id]
    || PET_EMOJI_BY_ID[kind] || '🐶';
  // The race rival must never look like the player's own pet.
  const rivalEmoji = emoji === '🐱' || emoji === '😺' ? '🐶' : '🐱';
  return { id, name, emoji, rivalEmoji };
}

// Hoop starting aim. The old default (50deg, 55% power) basketed every
// single easy shot untouched — an auto-win. This start is a near miss
// on every band, so the child has to aim; the preview arc also stops
// short of the hoop (see the hoops scene) instead of solving the shot.
export const HOOP_DEFAULT_AIM = Object.freeze({ angle: 44, power: 47 });

// Score a child must reach before an early Finish earns wallet stars.
// Below it, Finish is just a way out (celebration, no stars), so
// Finish -> Play again -> Finish cannot farm the star wallet.
export function earlyFinishThreshold(id, state) {
  if (!state) return Infinity;
  if (id === 'match3') return Math.ceil((state.target ?? 120) * 0.35);
  if (id === 'race') return 10; // half the track (score = progress x20)
  if (id === 'maze') return 10; // only solving scores at all
  if (id === 'bowling') return 7;
  if (id === 'hoops') return 4; // two baskets
  const [two] = META[id]?.stars ?? [10, 20];
  return Math.ceil(two / 2);
}

// Stars actually earned (0-3) for the wallet / menu cards. A rating
// (starsFor) is only paid when the child really played: some score on
// the board, enough of it before an early Finish, and — for Pet Run,
// which runs and scores by itself — actual steering/jumping input, so
// leaving it idle earns nothing.
export function earnedStarsFor(id, state, { finishedEarly = false, inputs = 0 } = {}) {
  if (!state) return 0;
  if (id === 'runner' && inputs < 3) return 0;
  if (!(state.score > 0)) return 0;
  if (finishedEarly && state.score < earlyFinishThreshold(id, state)) return 0;
  return starsFor(id, state);
}

// ---------- Styles (injected; every selector is play-*) ----------

export const PLAYTIME_UI_CSS = `
.play-ui{box-sizing:border-box;font:inherit;color:#263238;display:block;text-align:left;max-width:680px;margin:0 auto}
.play-ui *{box-sizing:border-box}
.play-menu-title,.play-title{margin:.2rem 0 .6rem;font-size:1.35rem}
.play-menu-sub{margin:0 0 .8rem;opacity:.85}
.play-menu{display:grid;grid-template-columns:repeat(auto-fill,minmax(min(150px,100%),1fr));gap:.6rem}
.play-card{min-height:104px;padding:.7rem .5rem;border:3px solid rgba(38,50,56,.18);border-radius:20px;background:#fff8e1;color:#263238;font:inherit;font-weight:700;cursor:pointer}
.play-card:active{transform:scale(.97)}
.play-card-icon{display:block;font-size:2.4rem;line-height:1.15}
.play-card-ages{display:block;font-size:.82rem;font-weight:400;opacity:.75}
.play-card-stars{display:block;font-size:.95rem;min-height:1.2em}
.play-topbar{display:flex;align-items:center;gap:.6rem;flex-wrap:wrap}
.play-title{flex:1 1 auto;margin:0}
.play-score{font-weight:800;font-size:1.1rem;background:#fff3c4;border-radius:999px;padding:.3rem .8rem;white-space:nowrap}
.play-progress{margin:.35rem 0 .5rem;font-weight:700;min-height:1.3em}
.play-stage{position:relative;width:100%;aspect-ratio:4/3;max-height:62vh;overflow:hidden;border-radius:22px;border:3px solid rgba(38,50,56,.15);background:linear-gradient(#b3e5fc,#e1f5fe 70%,#c8e6c9);touch-action:none;user-select:none;-webkit-user-select:none;container-type:inline-size}
.play-stage--slice,.play-stage--balloons{background:linear-gradient(#81d4fa,#e1f5fe)}
.play-stage--fishing{background:linear-gradient(#b3e5fc 0 34%,#4fc3f7 34%,#0288d1)}
.play-stage--maze,.play-stage--match3{background:#fff8e1}
/* Treat Match: a taller (near-square) stage so tiles are bigger and
   longer instead of wide, short strips in a 4/3 stage. */
.play-stage--match3{aspect-ratio:1/1;max-height:68dvh;margin-inline:auto}
.play-stage--bowling,.play-stage--rings{background:linear-gradient(#ffe0b2,#ffcc80)}
.play-stage--race{background:linear-gradient(#b3e5fc 0 45%,#a5d6a7 45%)}
.play-emoji{position:absolute;line-height:1;pointer-events:none;transform:translate(-50%,-50%)}
.play-block{position:absolute;border-radius:8px;border:2px solid rgba(38,50,56,.25);display:flex;align-items:center;justify-content:center;font-size:1.1rem;pointer-events:none}
.play-lane{position:absolute;top:0;height:100%;pointer-events:none}
.play-track{position:absolute;left:3%;width:94%;height:19%;border-radius:14px;background:rgba(255,255,255,.55);pointer-events:none}
.play-cell{position:absolute;pointer-events:none}
.play-tile{position:absolute;border:2px solid rgba(38,50,56,.14);border-radius:14px;background:#fff;color:inherit;font:inherit;cursor:pointer;padding:0;line-height:1;display:flex;align-items:center;justify-content:center;overflow:hidden}
.play-tile-selected{outline:4px solid #fb8c00;outline-offset:-4px;background:#fff3c4}
.play-tile-hint{outline:4px dashed #43a047;outline-offset:-4px}
.play-balloon{position:absolute;border:2px solid rgba(38,50,56,.2);border-radius:50% 50% 50% 50%/55% 55% 45% 45%;cursor:pointer;padding:0;font-size:1.2rem;line-height:1;transform:translate(-50%,-50%)}
.play-balloon::after{content:"";position:absolute;left:50%;top:100%;width:2px;height:26px;background:rgba(38,50,56,.45)}
.play-target-chip{position:absolute;left:10px;top:10px;padding:.3rem .7rem;border-radius:999px;border:2px solid rgba(38,50,56,.3);font-weight:800;text-transform:capitalize;pointer-events:none}
.play-peg{position:absolute;border-radius:50%;border:3px solid rgba(255,255,255,.85);display:flex;align-items:center;justify-content:center;font-weight:800;color:#263238;transform:translate(-50%,-50%);pointer-events:none}
.play-target-marker{position:absolute;width:13%;height:17%;border:3px dashed rgba(38,50,56,.55);border-radius:50%;transform:translate(-50%,-50%);pointer-events:none}
.play-rim{position:absolute;height:7px;border-radius:4px;background:#e65100;transform:translate(-50%,-50%);pointer-events:none}
.play-board{position:absolute;background:#fff;border:3px solid #e65100;border-radius:6px;pointer-events:none}
.play-net{position:absolute;border-left:3px dashed rgba(38,50,56,.4);border-right:3px dashed rgba(38,50,56,.4);border-bottom:3px dashed rgba(38,50,56,.4);transform:translateX(-50%);pointer-events:none}
.play-feedback{margin:.55rem 0;min-height:1.4em;font-size:1.12rem;font-weight:800;text-align:center}
.play-controls{display:flex;flex-wrap:wrap;gap:.55rem;align-items:stretch;justify-content:center}
.play-btn{min-height:58px;min-width:58px;padding:.55rem 1.15rem;border-radius:999px;border:3px solid rgba(38,50,56,.3);background:#fff;color:#263238;font:inherit;font-size:1.12rem;font-weight:800;cursor:pointer}
.play-btn:active{transform:scale(.96)}
.play-btn-primary{background:#43a047;border-color:#2e7d32;color:#fff;font-size:1.25rem;padding:.6rem 1.6rem}
.play-btn-big{flex:1 1 220px;min-height:72px;font-size:1.4rem}
.play-btn-quiet{min-height:48px;font-size:1rem;font-weight:700}
.play-btn[disabled]{opacity:.45;cursor:default}
.play-dpad{display:grid;grid-template-columns:repeat(3,64px);grid-template-rows:repeat(2,58px);gap:.4rem;justify-content:center}
.play-dpad .play-btn{min-width:0;padding:0}
.play-slider{display:flex;align-items:center;gap:.6rem;flex:1 1 240px;background:rgba(255,255,255,.75);border-radius:16px;padding:.45rem .8rem;font-weight:700}
.play-slider input{flex:1 1 auto;height:44px;accent-color:#fb8c00}
.play-slider-value{min-width:3.2em;text-align:right}
.play-note{flex:1 1 100%;text-align:center;margin:0;opacity:.85}
.play-finish{margin-top:.7rem;padding:1rem;border-radius:22px;background:#fff3c4;border:3px solid #f2a900;text-align:center}
.play-finish-stars{font-size:2.6rem;line-height:1.1;letter-spacing:.15em}
.play-finish-msg{font-size:1.25rem;font-weight:800;margin:.3rem 0}
.play-finish .play-controls{margin-top:.6rem}
.play-card:focus-visible,.play-btn:focus-visible,.play-tile:focus-visible,.play-balloon:focus-visible,.play-stage:focus-visible{outline:3px solid #005fcc;outline-offset:2px}
@keyframes play-bounce{0%,100%{margin-top:0}50%{margin-top:-14px}}
@keyframes play-wobble{0%,100%{rotate:0deg}25%{rotate:-9deg}75%{rotate:9deg}}
@keyframes play-pulse{0%,100%{scale:1}50%{scale:1.18}}
.play-bobber-bite{animation:play-bounce .45s ease-in-out infinite}
.play-wobble{animation:play-wobble .4s ease-in-out 2}
.play-pulse{animation:play-pulse .6s ease-in-out infinite}
/* Small portrait (360x640): compact chrome and cap the stage by the
   height left after the controls that game actually has — slider
   games (Hoop/Bowling/Rings) and the maze d-pad need ~150px of
   controls, Treat Match a near-square stage — so stage + controls
   fit the sheet (96dvh for playtime, styles.css) without scrolling. */
@media (max-width:420px){
  .play-menu{grid-template-columns:repeat(3,minmax(0,1fr));gap:.45rem}
  .play-card{min-height:82px;padding:.5rem .25rem;font-size:.92rem}
  .play-card-icon{font-size:1.8rem}
  .play-menu-title,.play-title{font-size:1.2rem}
  .play-topbar{gap:.4rem;flex-wrap:nowrap}
  .play-score{font-size:.95rem;padding:.25rem .6rem}
  .play-progress{margin:.2rem 0 .3rem;min-height:1.15em}
  .play-feedback{margin:.3rem 0;min-height:1.2em;font-size:1.05rem}
  .play-btn{min-height:48px;padding:.4rem .85rem}
  .play-btn-big{min-height:56px}
  .play-controls{gap:.45rem}
  .play-slider{flex:1 1 100%;padding:.2rem .6rem}
  .play-slider input{height:38px}
  .play-note{font-size:.92rem}
  .play-stage{margin-inline:auto}
  .play-game-view:has(.play-slider) .play-stage{width:min(100%,calc((100dvh - 360px)*4/3))}
  .play-game-view:has(.play-dpad) .play-stage{width:min(100%,calc((100dvh - 368px)*4/3))}
  /* -360, not -340: at 360x640 the -340 cap made a 300px stage and
     pushed Finish to bottom 650, past the 640 viewport (QA P1,
     30 Dec 2026). 280px stage (~47px tiles) lands Finish ~630. */
  .play-stage--match3{width:min(100%,calc(100dvh - 360px));max-height:none}
  .play-finish{margin-top:.4rem;padding:.7rem}
  .play-finish-stars{font-size:2.1rem}
}
/* Sideways phones (844x390): the sheet goes full width (styles.css)
   and the game splits in two — title/score/feedback/controls in a
   side column, the stage beside them at full height. Stage width is
   capped by 100dvh (keeping aspect) so nothing scrolls mid-game:
   at 390px tall the stage is ~408x306 (Treat Match 306 square,
   ~51px tiles) instead of the old ~259x194 / 194 square. */
@media (orientation:landscape) and (max-height:540px){
  .play-ui{max-width:860px}
  .play-game-view{
    display:grid;align-items:start;column-gap:16px;
    grid-template-columns:minmax(280px,350px) minmax(0,1fr);
    grid-template-rows:repeat(5,min-content) minmax(0,1fr);
  }
  .play-game-view>*{grid-column:1;min-width:0}
  .play-game-view>.play-stage{grid-column:2;grid-row:1/-1;justify-self:center}
  .play-menu-title,.play-title{font-size:1.15rem}
  .play-menu-sub{margin-bottom:.4rem}
  .play-menu{grid-template-columns:repeat(auto-fill,minmax(140px,1fr));gap:.5rem}
  .play-card{min-height:76px;padding:.5rem .35rem}
  .play-card-icon{font-size:1.7rem}
  .play-topbar{gap:.45rem;flex-wrap:nowrap}
  .play-score{font-size:.95rem;padding:.25rem .6rem}
  .play-progress{margin:.15rem 0 .1rem;min-height:1.15em}
  .play-stage{width:min(100%,calc((100dvh - 84px)*4/3));margin-inline:auto;max-height:none}
  .play-stage--match3{width:min(100%,calc(100dvh - 84px))}
  .play-feedback{margin:.2rem 0;min-height:1.2em;font-size:1rem;text-align:left}
  .play-controls{justify-content:flex-start;gap:.4rem}
  .play-btn{min-height:48px;padding:.4rem .85rem}
  .play-btn-big{flex:1 1 100%;min-height:56px}
  .play-slider{flex:1 1 100%;padding:.15rem .6rem}
  .play-slider input{height:34px}
  .play-note{text-align:left;font-size:.92rem}
  .play-dpad{grid-template-columns:repeat(3,56px);grid-template-rows:repeat(2,48px);justify-content:start}
  .play-finish{margin-top:.4rem;padding:.6rem}
  .play-finish-stars{font-size:2rem}
  .play-finish-msg{font-size:1.1rem}
}
@media (prefers-reduced-motion:reduce){.play-bobber-bite,.play-wobble,.play-pulse{animation:none}.play-card:active,.play-btn:active{transform:none}}
`.trim();

let instanceCount = 0;
const clamp = (n, lo, hi) => Math.min(hi, Math.max(lo, n));
const pct = (n) => `${clamp(n, -10, 110).toFixed(2)}%`;

// ---------- Mount ----------

export function mount(container, options = {}) {
  const doc = options.document ?? container?.ownerDocument ?? globalThis.document;
  if (!container || !doc?.createElement) return null;

  const uid = `play-${++instanceCount}`;
  let pet = petInfoFor(options);
  const say = typeof options.say === 'function' ? options.say : () => {};
  const onWin = typeof options.onWin === 'function' ? options.onWin : () => {};
  const speak = (text) => { if (text) { try { say(text); } catch { /* speech is a flourish */ } } };

  if (!doc.getElementById?.('play-ui-style')) {
    const style = doc.createElement('style');
    style.id = 'play-ui-style';
    style.textContent = PLAYTIME_UI_CSS;
    (doc.head ?? container).appendChild(style);
  }

  const h = (tag, cls, text) => {
    const el = doc.createElement(tag);
    if (cls) el.className = cls;
    if (text != null) el.textContent = text;
    return el;
  };
  const button = (label, cls, fn, aria) => {
    const el = h('button', cls, label);
    el.type = 'button';
    if (aria) el.setAttribute('aria-label', aria);
    el.addEventListener('click', fn);
    return el;
  };
  const clear = (el) => { while (el.firstChild) el.removeChild(el.firstChild); };

  // ----- DOM skeleton: menu view + game view -----
  const root = h('section', 'play-ui');
  root.id = uid;

  const menuView = h('div', 'play-menu-view');
  const menuTitle = h('h2', 'play-menu-title', '🎮 Playtime games');
  menuTitle.tabIndex = -1;
  menuView.appendChild(menuTitle);
  menuView.appendChild(h('p', 'play-menu-sub', 'Pick a game to play!'));
  const menuGrid = h('div', 'play-menu');
  menuView.appendChild(menuGrid);
  const menuCards = new Map();
  for (const meta of PLAYTIME_GAMES) {
    const card = button('', 'play-card', () => open(meta.id), `${meta.title}, ages ${meta.ages}`);
    card.appendChild(h('span', 'play-card-icon', meta.icon));
    card.appendChild(h('span', 'play-card-name', meta.title));
    card.appendChild(h('span', 'play-card-ages', `Ages ${meta.ages}`));
    const stars = h('span', 'play-card-stars', '');
    stars.setAttribute('aria-hidden', 'true');
    card.appendChild(stars);
    menuCards.set(meta.id, stars);
    menuGrid.appendChild(card);
  }
  root.appendChild(menuView);

  const gameView = h('div', 'play-game-view');
  gameView.style.display = 'none';
  const topbar = h('div', 'play-topbar');
  topbar.appendChild(button('⬅ Games', 'play-btn play-btn-quiet', () => back(), 'Back to all games'));
  const titleEl = h('h2', 'play-title', '');
  titleEl.tabIndex = -1;
  topbar.appendChild(titleEl);
  const scoreEl = h('span', 'play-score', '⭐ 0');
  topbar.appendChild(scoreEl);
  gameView.appendChild(topbar);
  const progressEl = h('p', 'play-progress', '');
  gameView.appendChild(progressEl);
  const stage = h('div', 'play-stage');
  stage.tabIndex = 0;
  stage.setAttribute('role', 'group');
  gameView.appendChild(stage);
  const feedbackEl = h('p', 'play-feedback', '');
  feedbackEl.setAttribute('aria-live', 'polite');
  gameView.appendChild(feedbackEl);
  const controlsEl = h('div', 'play-controls');
  gameView.appendChild(controlsEl);
  const finishEl = h('div', 'play-finish');
  finishEl.style.display = 'none';
  gameView.appendChild(finishEl);
  root.appendChild(gameView);

  clear(container);
  container.appendChild(root);

  // ----- State -----
  let meta = null;          // catalogue entry of the open game
  let game = null;          // logic instance from playtime-games.js
  let vars = {};            // UI-only aim/power/selection per game
  let finished = false;
  let disposed = false;
  let raf = null;
  let lastTs = null;
  let controlsKey = '';
  const bestStars = {};     // session best per game, shown on menu cards
  const pool = new Map();   // stage node pool, keyed so nodes persist

  const state = () => game?.state;
  const setFeedback = (text, speakIt = false) => {
    feedbackEl.textContent = text ?? '';
    if (speakIt) speak(text);
  };

  // ----- Stage node pool: descriptors in, persistent nodes out -----
  // { key, tag, cls, text, label, data, disabled, style } — positions are
  // % left/top; emoji items centre themselves via .play-emoji.
  function syncStage(items) {
    const seen = new Set();
    for (const item of items) {
      seen.add(item.key);
      let el = pool.get(item.key);
      if (!el || el.tagName !== (item.tag ?? 'div').toUpperCase()) {
        if (el) { stage.removeChild(el); }
        el = h(item.tag ?? 'div');
        if (item.tag === 'button') el.type = 'button';
        pool.set(item.key, el);
        stage.appendChild(el);
      }
      if (el.className !== item.cls) el.className = item.cls;
      const text = item.text ?? '';
      if (el.textContent !== text) el.textContent = text;
      if (item.label) el.setAttribute('aria-label', item.label);
      if (item.data) for (const [k, v] of Object.entries(item.data)) el.dataset[k] = String(v);
      if ('disabled' in item) el.disabled = !!item.disabled;
      const style = item.style ?? {};
      for (const prop of el._playStyleKeys ?? []) if (!(prop in style)) el.style[prop] = '';
      for (const [prop, value] of Object.entries(style)) if (el.style[prop] !== value) el.style[prop] = value;
      el._playStyleKeys = Object.keys(style);
    }
    for (const [key, el] of pool) {
      if (!seen.has(key)) { stage.removeChild(el); pool.delete(key); }
    }
  }
  const emoji = (key, text, left, top, size = 2.4, extra = {}) => ({
    key, cls: `play-emoji${extra.cls ? ` ${extra.cls}` : ''}`, text,
    style: {
      left: pct(left), top: pct(top), fontSize: `${size}rem`,
      ...(extra.rotate ? { transform: `translate(-50%,-50%) rotate(${extra.rotate}deg)` } : {}),
      ...(extra.opacity != null ? { opacity: String(extra.opacity) } : {}),
      ...(extra.zIndex != null ? { zIndex: String(extra.zIndex) } : {}),
    },
  });

  // ----- Scene renderers: state -> stage descriptors -----
  const scenes = {
    stack(s) {
      const items = [emoji('sun', '☀️', 90, 10, 2), emoji('flag', '🏁', 88, 16, 1.8)];
      const blockH = 84 / (s.target + 2);
      const block = (key, layer, row, moving) => ({
        key, cls: 'play-block', text: moving ? '😊' : '',
        style: {
          left: pct(50 + layer.x * 25), top: pct(100 - (row + 1) * blockH),
          width: pct(Math.max(7, layer.width * 25)), height: pct(blockH * 0.9),
          transform: 'translateX(-50%)',
          background: BLOCK_COLOURS[row % BLOCK_COLOURS.length],
        },
      });
      s.layers.forEach((layer, i) => items.push(block(`layer-${i}`, layer, i, false)));
      if (s.moving) items.push(block('moving', s.moving, s.layers.length, true));
      return items;
    },
    runner(s) {
      const items = [emoji('sun', '☀️', 8, 8, 2), emoji('rainbow', '🌈', 90, 9, 2.2)];
      for (let lane = 0; lane < s.lanes; lane++) {
        items.push({
          key: `lane-${lane}`, cls: 'play-lane',
          style: {
            left: pct((lane / s.lanes) * 100), width: pct(100 / s.lanes),
            background: lane % 2 ? 'rgba(255,255,255,.16)' : 'rgba(46,125,50,.12)',
          },
        });
      }
      const laneX = (lane) => ((lane + 0.5) / s.lanes) * 100;
      const icons = { star: '⭐', bush: '🌳', puddle: '💧' };
      for (const e of [...s.entities].sort((a, b) => b.z - a.z)) {
        const near = clamp(1 - e.z / 30, 0, 1);
        items.push(emoji(`ent-${e.id}`, icons[e.type] ?? '⭐', laneX(e.lane),
          14 + near * 70, 1.1 + near * 2.1, { opacity: e.z < 0 ? 0.4 : 1 }));
      }
      items.push(emoji('pet', pet.emoji, laneX(s.lane), 88 - s.jumpHeight * 15, 3.2, { zIndex: 5 }));
      return items;
    },
    slice(s) {
      const items = [emoji('sun', '☀️', 8, 9, 2)];
      for (const it of s.items) {
        items.push(emoji(`fruit-${it.id}`, it.icon, 50 + it.x * 22,
          clamp(94 - (it.y / 2.6) * 86, 5, 98), 3,
          { rotate: Math.round(s.time * it.spin * 57) % 360 }));
      }
      return items;
    },
    maze(s) {
      const { cols, rows, cells } = s.maze;
      const w = 100 / cols, ht = 100 / rows;
      const trail = new Set(s.trail.map((p) => `${p.x},${p.y}`));
      const items = [];
      const wall = (on) => on ? '3px solid #7c4dff' : '3px solid transparent';
      for (let y = 0; y < rows; y++) for (let x = 0; x < cols; x++) {
        const c = cells[y][x];
        const hinted = vars.hintCell && vars.hintCell.x === x && vars.hintCell.y === y
          && s.time < (vars.hintUntil ?? 0);
        items.push({
          key: `cell-${x}-${y}`, cls: 'play-cell',
          style: {
            left: pct(x * w), top: pct(y * ht), width: pct(w), height: pct(ht),
            borderTop: wall(c.n), borderRight: wall(c.e),
            borderBottom: wall(c.s), borderLeft: wall(c.w),
            background: hinted ? '#ffe082' : trail.has(`${x},${y}`) ? 'rgba(255,213,79,.4)' : 'transparent',
          },
        });
      }
      const size = clamp(13 / cols, 1.1, 2.3);
      if (!(s.player.x === s.goal.x && s.player.y === s.goal.y)) {
        items.push(emoji('goal', '🧀', (s.goal.x + 0.5) * w, (s.goal.y + 0.5) * ht, size));
      }
      items.push(emoji('pet', pet.emoji, (s.player.x + 0.5) * w, (s.player.y + 0.5) * ht, size, { zIndex: 5 }));
      return items;
    },
    match3(s) {
      const w = 100 / s.cols, ht = 100 / s.rows;
      return s.board.map((tile, i) => {
        const x = i % s.cols, y = Math.floor(i / s.cols);
        const cls = 'play-tile'
          + (vars.selected === i ? ' play-tile-selected' : '')
          + (vars.hintPair?.includes(i) ? ' play-tile-hint' : '');
        return {
          key: `tile-${i}`, tag: 'button', cls, text: MATCH3.icons[tile] ?? '🍓',
          label: `${TILE_NAMES[tile] ?? 'treat'}, row ${y + 1}, column ${x + 1}`
            + (vars.selected === i ? ', picked — tap a neighbour to swap' : ''),
          data: { action: 'match', index: i },
          style: {
            left: pct(x * w + 0.35), top: pct(y * ht + 0.35),
            width: pct(w - 0.7), height: pct(ht - 0.7), fontSize: tileFontSize(s.cols),
          },
        };
      });
    },
    fishing(s) {
      const items = [
        emoji('sun', '☀️', 88, 11, 2), emoji('tree', '🌳', 8, 18, 2.4),
        emoji('pet', pet.emoji, 16, 26, 3), emoji('rod', '🎣', 27, 24, 2.4),
        emoji('fish1', '🐟', 30 + Math.sin(s.time * 0.9) * 8, 82, 1.8, { opacity: 0.75 }),
        emoji('fish2', '🐠', 72 + Math.cos(s.time * 0.7) * 8, 90, 1.8, { opacity: 0.75 }),
      ];
      if (s.phase === 'waiting' || s.phase === 'bite') {
        const bite = s.phase === 'bite';
        items.push(emoji('bobber', '🔴', 50 + s.bobberX * 22, bite ? 63 : 58, bite ? 2.2 : 1.7,
          { cls: bite ? 'play-bobber-bite' : '' }));
        if (bite) items.push(emoji('splash', '💦❗', 50 + s.bobberX * 22, 46, 2.4, { cls: 'play-pulse' }));
      } else if (s.phase === 'caught' && s.lastCatch) {
        items.push(emoji('catch', s.lastCatch.icon, 55, 42, 4, { cls: 'play-pulse' }));
        items.push(emoji('catch-pts', `+${s.lastCatch.points}`, 55, 60, 1.6));
      } else if (s.phase === 'slipped') {
        items.push(emoji('slipped', '💨', 55, 55, 2.6));
      }
      return items;
    },
    race(s) {
      const items = [
        { key: 'track-you', cls: 'play-track', style: { top: '24%' } },
        { key: 'track-rival', cls: 'play-track', style: { top: '58%' } },
        emoji('flag', '🏁', 94, 50, 2.6),
        emoji('label-you', 'You', 8, 20, 1.05),
        emoji('label-rival', 'Pip', 8, 54, 1.05),
        emoji('pet', pet.emoji, 7 + s.player * 82, 33.5, 3.1, { zIndex: 5 }),
        emoji('rival', pet.rivalEmoji, 7 + s.rival * 82, 67.5, 3.1),
      ];
      if (s.medal) items.push(emoji('medal', s.medal === 'gold' ? '🥇' : s.medal === 'silver' ? '🥈' : '🌈', 50, 14, 3));
      return items;
    },
    bowling(s) {
      const items = [{
        key: 'lane', cls: 'play-lane',
        style: { left: '22%', width: '56%', background: 'rgba(255,255,255,.45)' },
      }];
      for (const pin of s.pins) {
        items.push(emoji(`pin-${pin.id}`, '⚪', 50 + pin.x * 26, 11 + pin.z * 13, 1.55,
          pin.standing ? {} : { opacity: 0.3, rotate: 80 }));
      }
      if (s.ball) {
        items.push(emoji('ball', '🔵', 50 + s.ball.x * 26,
          clamp(96 - ((s.ball.z + 6) / 10.2) * 86, 4, 97), 2.3, { zIndex: 5 }));
      } else if (s.phase === 'ready' && !s.over) {
        items.push(emoji('aim', '⬆️', 50 + (vars.aim / 100) * 0.9 * 26, 90, 2, { cls: 'play-pulse' }));
        items.push(emoji('ball-ready', '🔵', 50 + (vars.aim / 100) * 0.9 * 26, 97, 2.3));
      }
      return items;
    },
    hoops(s) {
      const X = (x) => 8 + (x / 5.6) * 84;
      const Y = (y) => 92 - (y / 4.6) * 84;
      const items = [
        emoji('sun', '☀️', 8, 9, 1.9),
        emoji('pet', pet.emoji, X(0), Y(0.45), 2.8),
        {
          key: 'board', cls: 'play-board',
          style: {
            left: pct(X(s.hoop.x + s.hoop.rim + 0.18)), top: pct(Y(s.hoop.y + 1.1)),
            width: '2.2%', height: pct((1.3 / 4.6) * 84),
          },
        },
        {
          key: 'rim', cls: 'play-rim',
          style: { left: pct(X(s.hoop.x)), top: pct(Y(s.hoop.y)), width: pct((s.hoop.rim * 2 / 5.6) * 84) },
        },
        {
          key: 'net', cls: 'play-net',
          style: {
            left: pct(X(s.hoop.x)), top: pct(Y(s.hoop.y) + 1),
            width: pct((s.hoop.rim * 1.5 / 5.6) * 84), height: '9%',
          },
        },
      ];
      if (s.phase === 'ready' && !s.over) {
        hoopTrajectory(vars.angle, vars.power / 100, 16)
          .filter((p) => p.y >= 0.1 && p.x < s.hoop.x - 1.1)
          .forEach((p, i) => items.push(emoji(`dot-${i}`, '•', X(p.x), Y(p.y), 1.5, { opacity: 0.65 })));
        items.push(emoji('ball', '🏀', X(0.35), Y(1), 2.2, { zIndex: 5 }));
      } else if (s.ball) {
        items.push(emoji('ball', '🏀', X(s.ball.x), Y(Math.max(0.18, s.ball.y)), 2.2, { zIndex: 5 }));
      }
      return items;
    },
    rings(s) {
      const X = (x) => 50 + x * 30;
      const Y = (z) => 84 - z * 15.5;
      const items = [emoji('pet', pet.emoji, 50, 96, 2.4)];
      for (const [i, peg] of s.pegs.entries()) {
        items.push({
          key: `peg-${i}`, cls: 'play-peg', text: String(peg.value),
          style: {
            left: pct(X(peg.x)), top: pct(Y(peg.z)), width: '12%', height: '16%',
            background: PEG_COLOURS[peg.colour] ?? '#bdbdbd', fontSize: '1.05rem',
          },
        });
        if (peg.rings) items.push(emoji(`peg-rings-${i}`, `⭕×${peg.rings}`, X(peg.x), Y(peg.z) - 11, 1.05, { zIndex: 4 }));
      }
      if (s.phase === 'ready' && !s.over) {
        items.push({
          key: 'target', cls: 'play-target-marker',
          style: { left: pct(clamp(50 + vars.aim * 0.6, 4, 96)), top: pct(Y((vars.power / 100) * 4.4)) },
        });
        items.push(emoji('ring-ready', '⭕', 50, 88, 2.2));
      } else if (s.ring) {
        items.push(emoji('ring', '⭕', X(s.ring.x), Y(s.ring.z), 1.8 + s.ring.height * 1.6, { zIndex: 6 }));
      }
      return items;
    },
    balloons(s) {
      const items = [{
        key: 'target-chip', cls: 'play-target-chip', text: `Pop ${s.target.id}!`,
        style: { background: s.target.hex, color: s.target.id === 'yellow' ? '#263238' : '#fff' },
      }];
      for (const b of s.balloons) {
        const wobbling = vars.wobbleId === b.id && s.time < (vars.wobbleUntil ?? 0);
        items.push({
          key: `balloon-${b.id}`, tag: 'button',
          cls: `play-balloon${wobbling ? ' play-wobble' : ''}${b.golden ? ' play-pulse' : ''}`,
          text: b.golden ? '⭐' : '',
          label: b.golden ? 'golden balloon, bonus!' : `${b.colour} balloon`,
          data: { action: 'balloon', id: b.id },
          style: {
            left: pct(50 + b.x * 26), top: pct(clamp(100 - ((b.y + 0.4) / 4.8) * 100, 2, 104)),
            width: '13%', height: '19%', background: b.hex,
          },
        });
      }
      return items;
    },
  };

  function progressText(s) {
    const time = Number.isFinite(s.left) ? `⏰ ${Math.ceil(s.left)}s  •  ` : '';
    const streak = s.streak >= 2 ? `  •  🔥 ${s.streak} in a row!` : '';
    const body = ({
      stack: () => `🧱 Tower ${s.height} of ${s.target} blocks`,
      runner: () => `⭐ ${s.stars} stars collected`,
      slice: () => `🍉 ${s.sliced} sliced`,
      maze: () => `🐾 ${s.moves} steps — find the 🧀`,
      match3: () => `🎯 ${s.score} of ${s.target} points`,
      fishing: () => `🐟 ${s.caught} fish caught`,
      race: () => `🏁 You ${Math.round(s.player * 100)}% • Pip ${Math.round(s.rival * 100)}%`,
      bowling: () => `🎳 Frame ${s.frame} of ${s.frames}${s.rolls.length ? ` • Rolls: ${s.rolls.join(' ')}` : ''}`,
      hoops: () => `🏀 Shot ${Math.min(s.taken + (s.phase === 'ready' ? 1 : 0), s.shots)} of ${s.shots} • ${s.baskets} baskets`,
      rings: () => `⭕ Ring ${Math.min(s.thrown + (s.phase === 'ready' ? 1 : 0), s.rings)} of ${s.rings} • ${s.landed} landed`,
      balloons: () => `🎈 Pop the ${s.target.id} ones! ${s.popped} popped`,
    })[meta.id]?.() ?? '';
    return time + body + streak;
  }

  function render() {
    if (!game || !meta) return;
    const s = state();
    syncStage(scenes[meta.id](s));
    const score = `⭐ ${s.score}`;
    if (scoreEl.textContent !== score) scoreEl.textContent = score;
    const progress = progressText(s);
    if (progressEl.textContent !== progress) progressEl.textContent = progress;
    syncControls();
  }

  // ----- Actions (buttons / taps / swipes / keys all funnel here) -----
  const ready = () => !!game && !finished && !disposed;
  const noteInput = () => { vars.inputs = (vars.inputs ?? 0) + 1; };
  const afterAction = () => { render(); if (state()?.over) finish(false); };

  const actions = {
    drop() {
      if (!ready()) return;
      noteInput();
      const r = game.drop();
      if (r === 'perfect') setFeedback('🌟 Perfect drop!', true);
      else if (r === 'placed') setFeedback('🧱 Nice and steady!');
      else if (r === 'wobble') setFeedback('🌀 Wobble! Try again!');
      afterAction();
    },
    runnerMove(dir) { if (ready()) { noteInput(); if (game.move(dir)) render(); } },
    runnerJump() { if (ready()) { noteInput(); if (game.jump()) render(); } },
    sliceSegment(x1, y1, x2, y2) {
      if (!ready()) return;
      noteInput();
      const r = game.slice(x1, y1, x2, y2);
      if (r?.sliced) setFeedback(r.sliced > 1 ? `🍉 Combo! +${r.points}` : `🍉 Sliced! +${r.points}`);
      else if (r?.yucks) setFeedback('🧦 Yuck, a sock!');
      render();
    },
    sliceAssist() {
      if (!ready()) return;
      const fruit = state().items.find((it) => !it.yuck);
      if (!fruit) { setFeedback('🍎 Wait for the fruit…'); return; }
      actions.sliceSegment(fruit.x - 0.5, fruit.y, fruit.x + 0.5, fruit.y);
    },
    mazeMove(dir) {
      if (!ready()) return;
      noteInput();
      const r = game.move(dir);
      if (r === 'bump') setFeedback('🧱 Bonk! That way is walled.');
      else if (r === 'step') setFeedback('🐾 Trot trot…');
      afterAction();
    },
    mazeHint() {
      if (!ready()) return;
      const dir = game.hint();
      if (!dir) return;
      const delta = { up: [0, -1], down: [0, 1], left: [-1, 0], right: [1, 0] }[dir];
      vars.hintCell = { x: state().player.x + delta[0], y: state().player.y + delta[1] };
      vars.hintUntil = state().time + 2.5;
      setFeedback(`💡 Try going ${dir}!`, true);
      render();
    },
    matchTap(i) {
      if (!ready()) return;
      noteInput();
      vars.hintPair = null;
      if (vars.selected == null) { vars.selected = i; setFeedback('👆 Now tap a neighbour to swap!'); render(); return; }
      if (vars.selected === i) { vars.selected = null; render(); return; }
      const r = game.swap(vars.selected, i);
      if (!r) { vars.selected = i; render(); return; } // not neighbours: pick this one
      vars.selected = null;
      if (r.result === 'wiggle') setFeedback('🌀 No match — try another swap!');
      else setFeedback(`🍓 Pop! +${r.points}${r.cascades > 1 ? ` (${r.cascades} chains!)` : ''}${r.reshuffled ? ' Shuffled for you!' : ''}`);
      afterAction();
    },
    matchSwipe(i, dir) {
      if (!ready()) return;
      const s = state();
      const x = i % s.cols, y = Math.floor(i / s.cols);
      const j = dir === 'left' && x > 0 ? i - 1
        : dir === 'right' && x < s.cols - 1 ? i + 1
        : dir === 'up' && y > 0 ? i - s.cols
        : dir === 'down' && y < s.rows - 1 ? i + s.cols : null;
      vars.selected = i;
      if (j == null) { render(); return; }
      actions.matchTap(j);
    },
    matchHint() {
      if (!ready()) return;
      vars.hintPair = game.hint();
      setFeedback(vars.hintPair ? '💡 Swap the glowing treats!' : '💡 Keep looking…', !!vars.hintPair);
      render();
    },
    fishing() {
      if (!ready()) return;
      noteInput();
      const s = state();
      if (s.phase === 'waiting' || s.phase === 'bite') {
        const r = game.reel();
        if (r === 'perfect') setFeedback(`🌟 Perfect catch! ${s.lastCatch.icon} +${s.lastCatch.points}`, true);
        else if (r === 'good') setFeedback(`🐟 Caught one! ${s.lastCatch.icon} +${s.lastCatch.points}`);
        else if (r === 'splash') setFeedback('💦 Splash! Too soon — cast again!');
      } else if (game.cast()) {
        setFeedback('🎣 Cast! Wait for the splash…');
      }
      afterAction();
    },
    raceTap() {
      if (!ready()) return;
      noteInput();
      if (game.tap() === 'step' && state().taps % 10 === 0) setFeedback('🏃 Go go go!');
      afterAction();
    },
    roll() {
      if (!ready()) return;
      noteInput();
      if (game.roll(vars.aim / 100, vars.power / 100)) setFeedback('🎳 Rolling…');
      render();
    },
    throwBall() {
      if (!ready()) return;
      noteInput();
      if (game.throwBall(vars.angle, vars.power / 100)) setFeedback('🏀 Up it goes…');
      render();
    },
    toss() {
      if (!ready()) return;
      noteInput();
      if (game.toss(vars.aim / 100, vars.power / 100)) setFeedback('⭕ Flying…');
      render();
    },
    pop(id) {
      if (!ready()) return;
      noteInput();
      const before = state().target.id;
      const r = game.pop(id);
      if (r === 'pop') {
        setFeedback(state().target.id !== before
          ? `🎈 Now pop the ${state().target.id} ones!` : '🎈 Pop! Well done!',
          state().target.id !== before);
      } else if (r === 'gold') setFeedback('⭐ Golden balloon! +5', true);
      else if (r === 'wobble') {
        vars.wobbleId = id;
        vars.wobbleUntil = state().time + 0.8;
        setFeedback(`🎈 That one wobbles — pop ${state().target.id}!`);
      }
      render();
    },
    popAssist() {
      if (!ready()) return;
      const s = state();
      const target = s.balloons.find((b) => b.golden || b.colour === s.target.id);
      if (!target) { setFeedback(`🎈 Wait for a ${s.target.id} balloon…`); return; }
      actions.pop(target.id);
    },
  };

  function primary() {
    if (!ready()) return;
    ({
      stack: actions.drop, runner: actions.runnerJump, slice: actions.sliceAssist,
      maze: actions.mazeHint, match3: actions.matchHint, fishing: actions.fishing,
      race: actions.raceTap, bowling: actions.roll, hoops: actions.throwBall,
      rings: actions.toss, balloons: actions.popAssist,
    })[meta.id]?.();
  }

  // ----- Events from update() -----
  function handleEvents(events) {
    for (const event of events ?? []) {
      if (event === 'end') vars.endReason = 'time';
      else if (event === 'star') setFeedback('⭐ Got a star!');
      else if (event === 'bump') setFeedback('🌳 Bump! Keep running!');
      else if (event === 'jumped') setFeedback('💧 Splashed over the puddle!');
      else if (event === 'bite') setFeedback('💦 A bite! Reel now!', true);
      else if (event === 'slipped') setFeedback('🐟 It slipped away — cast again!');
      else if (event === 'strike') setFeedback('🎳 STRIKE!', true);
      else if (event === 'spare') setFeedback('🎳 Spare! Lovely!');
      else if (event === 'gutter') setFeedback('🎳 Down the side — next roll!');
      else if (event === 'frame') setFeedback(`🎳 Frame ${state().frame} — fresh pins!`);
      else if (event === 'basket') setFeedback('🏀 Basket! +2');
      else if (event === 'swish') setFeedback('🏀 Swish! Nothing but net!', true);
      else if (event === 'rim') setFeedback('🏀 Bounce… so close!');
      else if (event === 'miss' && meta.id === 'hoops') setFeedback('🏀 Missed — try again!');
      else if (event === 'landed') setFeedback(`⭕ On the ${state().lastToss.peg} peg! +${state().lastToss.points}`);
      else if (event === 'lean') setFeedback('⭕ Leaning on a peg! +1');
      else if (event === 'miss' && meta.id === 'rings') setFeedback('⭕ Missed the pegs — next ring!');
      else if (event === 'rainbow') setFeedback('🌈 Every colour! Rainbow bonus +30!', true);
      else if (event === 'rival-finished') setFeedback('🐱 Pip finished — keep going for your medal!');
    }
  }

  // ----- Controls (rebuilt only when the spec actually changes) -----
  let sliderEls = [];
  const aimText = (v) => v === 0 ? 'middle' : v < 0 ? `◀ ${-v}` : `${v} ▶`;
  function controlSpec(s) {
    const btn = (label, fn, cls = 'play-btn', disabled = false, aria) =>
      ({ type: 'btn', label, fn, cls, disabled, aria });
    const slider = (label, min, max, get, set, format) =>
      ({ type: 'slider', label, min, max, get, set, format });
    const note = (text) => ({ type: 'note', label: text });
    const spec = ({
      stack: () => [btn('🧱 Drop!', actions.drop, 'play-btn play-btn-primary play-btn-big')],
      runner: () => [
        btn('◀', () => actions.runnerMove(-1), 'play-btn play-btn-primary', false, 'Move left'),
        btn('⬆ Jump', actions.runnerJump, 'play-btn play-btn-primary'),
        btn('▶', () => actions.runnerMove(1), 'play-btn play-btn-primary', false, 'Move right'),
      ],
      slice: () => [btn('🍉 Slice!', actions.sliceAssist, 'play-btn play-btn-primary'),
        note('Or swipe through the fruit with your finger!')],
      maze: () => [{ type: 'dpad', label: 'dpad' }, btn('💡 Hint', actions.mazeHint)],
      match3: () => [btn('💡 Hint', actions.matchHint),
        note('Tap a treat, then a neighbour — or swipe a treat.')],
      fishing: () => [btn(
        s.phase === 'bite' ? '💦 REEL NOW!' : s.phase === 'waiting' ? '🎣 Reel in!' : '🎣 Cast!',
        actions.fishing, 'play-btn play-btn-primary play-btn-big')],
      race: () => [btn('🏃 TAP TO RUN!', actions.raceTap, 'play-btn play-btn-primary play-btn-big')],
      bowling: () => [
        slider('Aim', -100, 100, () => vars.aim, (v) => { vars.aim = v; }, aimText),
        slider('Power', 10, 100, () => vars.power, (v) => { vars.power = v; }, (v) => `${v}%`),
        btn('🎳 Roll!', actions.roll, 'play-btn play-btn-primary', s.phase !== 'ready'),
      ],
      hoops: () => [
        slider('Angle', 20, 75, () => vars.angle, (v) => { vars.angle = v; }, (v) => `${v}°`),
        slider('Power', 10, 100, () => vars.power, (v) => { vars.power = v; }, (v) => `${v}%`),
        btn('🏀 Throw!', actions.throwBall, 'play-btn play-btn-primary', s.phase !== 'ready'),
      ],
      rings: () => [
        slider('Aim', -100, 100, () => vars.aim, (v) => { vars.aim = v; }, aimText),
        slider('Power', 10, 100, () => vars.power, (v) => { vars.power = v; }, (v) => `${v}%`),
        btn('⭕ Toss!', actions.toss, 'play-btn play-btn-primary', s.phase !== 'ready'),
      ],
      balloons: () => [btn(`🎈 Pop a ${s.target.id} one`, actions.popAssist, 'play-btn play-btn-primary'),
        note('Or tap the balloons yourself — golden ones are bonus!')],
    })[meta.id]?.() ?? [];
    spec.push(btn('🏁 Finish', () => finish(true), 'play-btn play-btn-quiet', false,
      'Finish this game and celebrate'));
    return spec;
  }

  function syncControls() {
    if (!game || finished) return;
    const spec = controlSpec(state());
    const key = spec.map((c) => `${c.type}:${c.label}:${c.disabled ? 1 : 0}`).join('|');
    if (key === controlsKey) { // keep slider positions in step with keys
      for (const { input, valueEl, item } of sliderEls) {
        if (Number(input.value) !== item.get()) {
          input.value = String(item.get());
          valueEl.textContent = item.format(item.get());
        }
      }
      return;
    }
    controlsKey = key;
    sliderEls = [];
    clear(controlsEl);
    for (const item of spec) {
      if (item.type === 'btn') {
        const el = button(item.label, item.cls, item.fn, item.aria);
        el.disabled = !!item.disabled;
        controlsEl.appendChild(el);
      } else if (item.type === 'note') {
        controlsEl.appendChild(h('p', 'play-note', item.label));
      } else if (item.type === 'dpad') {
        const pad = h('div', 'play-dpad');
        const cell = (label, dir, col, row) => {
          const el = button(label, 'play-btn play-btn-primary', () => actions.mazeMove(dir), `Move ${dir}`);
          el.style.gridColumn = String(col);
          el.style.gridRow = String(row);
          pad.appendChild(el);
        };
        cell('⬆', 'up', 2, 1); cell('◀', 'left', 1, 2);
        cell('⬇', 'down', 2, 2); cell('▶', 'right', 3, 2);
        controlsEl.appendChild(pad);
      } else if (item.type === 'slider') {
        const row = h('label', 'play-slider');
        row.appendChild(h('span', 'play-slider-label', item.label));
        const input = doc.createElement('input');
        input.type = 'range';
        input.min = String(item.min);
        input.max = String(item.max);
        input.step = '1';
        input.value = String(item.get());
        input.setAttribute('aria-label', item.label);
        const valueEl = h('span', 'play-slider-value', item.format(item.get()));
        input.addEventListener('input', () => {
          item.set(Number(input.value));
          valueEl.textContent = item.format(item.get());
          render();
        });
        row.appendChild(input);
        row.appendChild(valueEl);
        controlsEl.appendChild(row);
        sliderEls.push({ input, valueEl, item });
      }
    }
  }

  // ----- Pointer: taps and swipes on the stage -----
  let pointer = null;
  const stagePos = (e) => {
    const rect = stage.getBoundingClientRect?.();
    if (!rect?.width) return null;
    return { x: e.clientX - rect.left, y: e.clientY - rect.top, w: rect.width, h: rect.height };
  };
  const sliceWorld = (p) => ({ x: (p.x / p.w - 0.5) / 0.22, y: ((94 - (p.y / p.h) * 100) / 86) * 2.6 });
  const swipeDir = (dx, dy) => Math.abs(dx) > Math.abs(dy) ? (dx < 0 ? 'left' : 'right') : (dy < 0 ? 'up' : 'down');

  function onPointerDown(e) {
    if (!ready()) return;
    const p = stagePos(e);
    if (!p) return;
    const actionEl = e.target?.closest?.('[data-action]');
    if (actionEl?.dataset.action === 'balloon') {
      vars.lastPopId = Number(actionEl.dataset.id);
      vars.lastPopAt = Date.now();
      actions.pop(vars.lastPopId);
      return;
    }
    pointer = {
      x: p.x, y: p.y, lastX: p.x, lastY: p.y, swiped: false,
      cell: actionEl?.dataset.action === 'match' ? Number(actionEl.dataset.index) : null,
    };
    if (meta.id === 'slice') {
      const w = sliceWorld(p);
      actions.sliceSegment(w.x - 0.05, w.y, w.x + 0.05, w.y);
    } else if (!actionEl && meta.id === 'stack') actions.drop();
    else if (!actionEl && meta.id === 'race') actions.raceTap();
    else if (!actionEl && meta.id === 'fishing') actions.fishing();
  }
  function onPointerMove(e) {
    if (!ready() || !pointer) return;
    const p = stagePos(e);
    if (!p) return;
    if (meta.id === 'slice') {
      if (Math.hypot(p.x - pointer.lastX, p.y - pointer.lastY) < 8) return;
      const a = sliceWorld({ ...p, x: pointer.lastX, y: pointer.lastY });
      const b = sliceWorld(p);
      pointer.lastX = p.x; pointer.lastY = p.y;
      actions.sliceSegment(a.x, a.y, b.x, b.y);
      return;
    }
    if (pointer.swiped || Math.hypot(p.x - pointer.x, p.y - pointer.y) < 28) return;
    const dir = swipeDir(p.x - pointer.x, p.y - pointer.y);
    if (meta.id === 'runner') {
      pointer.swiped = true;
      if (dir === 'left') actions.runnerMove(-1);
      else if (dir === 'right') actions.runnerMove(1);
      else if (dir === 'up') actions.runnerJump();
    } else if (meta.id === 'maze') {
      pointer.swiped = true;
      actions.mazeMove(dir);
    }
  }
  function onPointerUp(e) {
    if (!pointer) return;
    const start = pointer;
    pointer = null;
    if (!ready() || start.cell == null || meta.id !== 'match3') return;
    const p = stagePos(e);
    if (!p || Math.hypot(p.x - start.x, p.y - start.y) < 24) return;
    vars.suppressClickUntil = Date.now() + 400; // the click after a swipe
    actions.matchSwipe(start.cell, swipeDir(p.x - start.x, p.y - start.y));
  }
  function onStageClick(e) {
    if (!ready()) return;
    const actionEl = e.target?.closest?.('[data-action]');
    if (!actionEl) return;
    if (actionEl.dataset.action === 'balloon') {
      const id = Number(actionEl.dataset.id);
      if (id === vars.lastPopId && Date.now() - (vars.lastPopAt ?? 0) < 600) return;
      actions.pop(id); // keyboard Enter/Space on a focused balloon
    } else if (actionEl.dataset.action === 'match') {
      if (Date.now() < (vars.suppressClickUntil ?? 0)) return;
      actions.matchTap(Number(actionEl.dataset.index));
    }
  }
  stage.addEventListener('pointerdown', onPointerDown);
  stage.addEventListener('pointermove', onPointerMove);
  stage.addEventListener('pointerup', onPointerUp);
  stage.addEventListener('pointercancel', onPointerUp);
  stage.addEventListener('click', onStageClick);

  // ----- Keyboard: arrows steer/aim, space is the big button -----
  function onKeyDown(e) {
    if (!game || disposed) return;
    if (e.key === 'Escape') { back(); return; }
    if (finished || e.target?.tagName === 'INPUT') return;
    if ((e.key === ' ' || e.key === 'Enter') && e.target?.closest?.('button')) return;
    const arrows = { ArrowLeft: 'left', ArrowRight: 'right', ArrowUp: 'up', ArrowDown: 'down' };
    if (arrows[e.key]) {
      const dir = arrows[e.key];
      if (meta.id === 'runner') {
        e.preventDefault();
        if (dir === 'left') actions.runnerMove(-1);
        else if (dir === 'right') actions.runnerMove(1);
        else if (dir === 'up') actions.runnerJump();
      } else if (meta.id === 'maze') {
        e.preventDefault();
        actions.mazeMove(dir);
      } else if (['bowling', 'hoops', 'rings'].includes(meta.id)) {
        e.preventDefault();
        const step = dir === 'left' ? -5 : dir === 'right' ? 5 : 0;
        const lift = dir === 'up' ? 5 : dir === 'down' ? -5 : 0;
        if (meta.id === 'hoops') {
          vars.angle = clamp(vars.angle + step, 20, 75);
          vars.power = clamp(vars.power + lift, 10, 100);
        } else {
          vars.aim = clamp(vars.aim + step, -100, 100);
          vars.power = clamp(vars.power + lift, 10, 100);
        }
        render();
      }
    } else if (e.key === ' ') {
      e.preventDefault();
      if (!e.repeat || meta.id === 'race') primary();
    } else if (e.key === 'h' || e.key === 'H') {
      if (meta.id === 'maze') actions.mazeHint();
      else if (meta.id === 'match3') actions.matchHint();
    }
  }
  root.addEventListener('keydown', onKeyDown);

  // ----- Game flow -----
  const rafFn = typeof globalThis.requestAnimationFrame === 'function'
    ? globalThis.requestAnimationFrame.bind(globalThis)
    : (cb) => setTimeout(() => cb(Date.now()), 50);
  const cancelFn = typeof globalThis.cancelAnimationFrame === 'function'
    ? globalThis.cancelAnimationFrame.bind(globalThis) : clearTimeout;

  function frame(ts) {
    raf = null;
    if (disposed || !game || finished) return;
    const dt = lastTs == null ? 0.016 : clamp((ts - lastTs) / 1000, 0, 0.05);
    lastTs = ts;
    handleEvents(game.update(dt));
    if (meta.id === 'runner' && !vars.inputs && !vars.idlePrompted && state().time > 4) {
      vars.idlePrompted = true;
      setFeedback(`👆 Swipe or tap Jump to help ${pet.name}!`, true);
    }
    render();
    if (state().over) { finish(false); return; }
    raf = rafFn(frame);
  }
  function startLoop() {
    if (raf == null && !disposed) { lastTs = null; raf = rafFn(frame); }
  }
  function stopLoop() {
    if (raf != null) { cancelFn(raf); raf = null; }
    lastTs = null;
  }

  function open(id) {
    const entry = PLAYTIME_GAMES.find((g) => g.id === id);
    if (!entry || disposed) return false;
    stopLoop();
    meta = entry;
    game = entry.create({ age: options.age, seed: options.seed, difficulty: options.difficulty });
    vars = {
      aim: 0, angle: HOOP_DEFAULT_AIM.angle, selected: null, hintPair: null,
      hintCell: null, hintUntil: 0, wobbleId: null, wobbleUntil: 0,
      endReason: null, inputs: 0, idlePrompted: false,
      power: id === 'bowling' ? 65 : id === 'hoops' ? HOOP_DEFAULT_AIM.power : 55,
    };
    finished = false;
    controlsKey = '';
    sliderEls = [];
    for (const el of pool.values()) stage.removeChild(el);
    pool.clear();
    menuView.style.display = 'none';
    gameView.style.display = '';
    finishEl.style.display = 'none';
    controlsEl.style.display = '';
    titleEl.textContent = `${entry.icon} ${entry.title}`;
    stage.className = `play-stage play-stage--${entry.id}`;
    stage.setAttribute('aria-label', `${entry.title}. ${META[entry.id].how}`);
    setFeedback(entry.id === 'maze'
      ? `Help ${pet.name} find the cheese!` : META[entry.id].how, true);
    render();
    startLoop();
    if (typeof root.scrollIntoView === 'function') {
      root.scrollIntoView({ block: 'start', behavior: 'auto' });
    }
    titleEl.focus?.();
    return true;
  }

  function back() {
    stopLoop();
    game = null;
    meta = null;
    finished = false;
    pointer = null;
    for (const [id, starsEl] of menuCards) {
      const best = bestStars[id] ?? 0;
      starsEl.textContent = best ? '⭐'.repeat(best) + '☆'.repeat(3 - best) : '';
    }
    gameView.style.display = 'none';
    menuView.style.display = '';
    menuTitle.focus?.();
  }

  function finish(early) {
    if (!game || finished || disposed) return;
    finished = true;
    render(); // final scene + score before the loop stops
    stopLoop();
    const s = state();
    const stars = earnedStarsFor(meta.id, s,
      { finishedEarly: !!early, inputs: vars.inputs ?? 0 });
    if (stars > 0) bestStars[meta.id] = Math.max(bestStars[meta.id] ?? 0, stars);
    const praise = PRAISE[Math.floor(Math.random() * PRAISE.length)];
    const lead = vars.endReason === 'time' ? "⏰ Time's up! " : '';
    const medal = meta.id === 'race' && s.medal
      ? ` You won a ${s.medal === 'rainbow' ? 'rainbow' : s.medal} medal!` : '';
    const message = stars > 0
      ? `${lead}${praise}${medal}`
      : `${lead}Good try! Play a little longer to earn stars ⭐`;
    setFeedback(message, true);
    clear(finishEl);
    const starsEl = h('div', 'play-finish-stars', '⭐'.repeat(stars) + '☆'.repeat(3 - stars));
    starsEl.setAttribute('aria-label', `${stars} of 3 stars`);
    finishEl.appendChild(starsEl);
    finishEl.appendChild(h('p', 'play-finish-msg', message));
    finishEl.appendChild(h('p', 'play-finish-score', `Score: ${s.score} ⭐`));
    const row = h('div', 'play-controls');
    const again = button('🔁 Play again', 'play-btn play-btn-primary', () => open(meta.id));
    row.appendChild(again);
    row.appendChild(button('🎮 More games', 'play-btn', () => back()));
    finishEl.appendChild(row);
    controlsEl.style.display = 'none';
    finishEl.style.display = '';
    again.focus?.();
    if (stars > 0) {
      try {
        onWin({
          id: meta.id, title: meta.title, score: s.score, stars,
          finishedEarly: !!early, inputs: vars.inputs ?? 0, state: s,
        });
      } catch { /* a broken callback must not break the celebration */ }
    }
  }

  function dispose() {
    if (disposed) return;
    disposed = true;
    stopLoop();
    root.removeEventListener('keydown', onKeyDown);
    stage.removeEventListener('pointerdown', onPointerDown);
    stage.removeEventListener('pointermove', onPointerMove);
    stage.removeEventListener('pointerup', onPointerUp);
    stage.removeEventListener('pointercancel', onPointerUp);
    stage.removeEventListener('click', onStageClick);
    root.parentNode?.removeChild(root);
  }

  return {
    root, open, back, dispose,
    get pet() { return pet; },
    // Chosen pet changed: redraw the open game with the new pet.
    setPet(next) { pet = petInfoFor({ pet: next }); if (game) render(); return pet; },
    current: () => (game && meta ? { id: meta.id, state: state() } : null),
  };
}

export const mountPlaytime = mount;
export const createPlaytimeUI = mount;
export default mount;
