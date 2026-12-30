import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, statSync } from 'node:fs';
import {
  heroPose, pickZone, isHeroPet, HERO_ASSETS, HERO_ASPECT, HERO_FACE, HERO_BG, petThumb,
  layerOpacities, singOpacity, copyPickZone, worldToStage, stageToWorld, pickBubble,
  heroGamePose, heroProps, PAD_SLOTS, HIDE_SPOT_X,
} from '../js/hero-pet.js';

test('hero pets are puppy, kitten, bunny, panda, fox and tangelo with 3 variants', () => {
  for (const id of ['dog', 'cat', 'bunny', 'panda', 'fox', 'tangelo']) assert.ok(isHeroPet({id}), id);
  for (const id of ['monkey', 'penguin', 'unicorn']) assert.ok(!isHeroPet({id}), id);
  assert.deepEqual(Object.keys(HERO_ASSETS).sort(), ['bunny', 'cat', 'dog', 'fox', 'panda', 'tangelo']);
  for (const [id, a] of Object.entries(HERO_ASSETS)) {
    assert.deepEqual(Object.keys(a).sort(), ['blink','idle','sing'], id);
    // Source WebP files; shipped embedded per pet (see loadHeroArt test).
    for (const src of Object.values(a)) {
      assert.match(src, /^assets\/pets\/[a-z]+-(idle|sing|blink)\.webp$/, `${id}: ${src}`);
      // Source WebPs are local-only (binaries cannot be pushed); the
      // shipped embedded copies are validated below either way.
    }
    assert.equal(new Set(Object.values(a)).size, 3, `${id} variants differ`);
  }
  // Every pet carries an aspect matching its cutout canvas (consistent
  // sizing: the CSS width cap divides by this, Tangelo included).
  for (const id of Object.keys(HERO_ASSETS)) {
    assert.ok(HERO_ASPECT[id] > 0.3 && HERO_ASPECT[id] < 1, id);
  }
  // Every hero has measured face landmarks for sunglasses + mouth clip.
  for (const id of Object.keys(HERO_ASSETS)) {
    const f = HERO_FACE[id];
    assert.ok(f && f.eyeX > 30 && f.eyeX < 65 && f.eyeY > 15 && f.eyeY < 50, id);
    assert.ok(f.eyeW >= 36 && f.eyeW <= 62, `${id} glasses span both eyes`);
    const [mx, my, mrx, mry] = f.mouth;
    assert.ok(mx - mrx > 15 && mx + mrx < 85 && my > f.eyeY, `${id} mouth clip below eyes`);
    assert.ok(f.fill?.every(c => /^#[0-9a-f]{6}$/.test(c)), `${id} opaque mouth fill colours`);
  }
});

test('picker thumbs are small embedded data URLs for every pet; garden source exists', () => {
  for (const id of ['cat','dog','bunny','panda','fox','tangelo','monkey','penguin','unicorn']) {
    const thumb = petThumb({ id });
    assert.match(thumb, /^data:image\/webp;base64,/, id);
    // Embedded bytes are exactly the source thumbnail file, still small.
    const bytes = Buffer.from(thumb.split(',')[1], 'base64');
    assert.equal(bytes.subarray(0, 4).toString(), 'RIFF', `${id} thumb is WebP`);
    const source = `assets/pets/thumbs/${id}.webp`;
    if (existsSync(source)) assert.ok(bytes.equals(readFileSync(source)), `${id} thumb matches source`);
    assert.ok(bytes.length < 25_000, `${id} stays a thumbnail`);
  }
  assert.equal(HERO_BG, 'assets/pets/garden.webp');
});

test('embedded hero art modules match the source WebP files byte for byte', async () => {
  const { loadHeroArt, loadHeroBg } = await import('../js/hero-pet.js');
  for (const [id, variants] of Object.entries(HERO_ASSETS)) {
    const art = await loadHeroArt(id);
    for (const [variant, src] of Object.entries(variants)) {
      assert.match(art[variant], /^data:image\/webp;base64,/, `${id} ${variant}`);
      const bytes = Buffer.from(art[variant].split(',')[1], 'base64');
      assert.equal(bytes.subarray(0, 4).toString(), 'RIFF', `${id} ${variant} is WebP`);
      assert.ok(bytes.length > 20_000, `${id} ${variant} is full-size art`);
      if (existsSync(src)) assert.ok(bytes.equals(readFileSync(src)), `${id} ${variant} matches ${src}`);
    }
  }
  const bg = Buffer.from((await loadHeroBg()).split(',')[1], 'base64');
  assert.equal(bg.subarray(0, 4).toString(), 'RIFF', 'garden is WebP');
  if (existsSync(HERO_BG)) assert.ok(bg.equals(readFileSync(HERO_BG)), 'garden matches source');
  await assert.rejects(loadHeroArt('monkey'), /not a hero pet/);
});

test('mouth drives sing layer, dance bounces, reduced motion calmer', () => {
  assert.equal(heroPose({mouth:0}).sing, 0); assert.ok(heroPose({mouth:1}).sing > 0.9);
  const dance = Math.min(...[0.1,0.3,0.5].map(t=>heroPose({state:'acting',detail:'dance',t,time:t}).y));
  assert.ok(dance < -10);
  const calm = heroPose({state:'acting',detail:'dance',t:0.3,time:0.3,reduced:true});
  assert.ok(Math.abs(calm.y) < Math.abs(heroPose({state:'acting',detail:'dance',t:0.3,time:0.3}).y));
});

test('hero motion is big enough to see (stills must not read as photos)', () => {
  const span = (fn) => { const v=[0,0.4,0.8,1.2,1.6,2,2.6,3.2].map(fn); return Math.max(...v)-Math.min(...v); };
  // Idle bob/sway, feed nod and poke squash all clear visible thresholds.
  assert.ok(span(t=>heroPose({time:t}).y) > 8, 'idle bob');
  assert.ok(span(t=>heroPose({time:t}).rot) > 2, 'idle sway');
  assert.ok(span(t=>heroPose({state:'acting',detail:'feed',t,time:t}).y) > 8, 'feed nod');
  assert.ok(span(t=>heroPose({state:'acting',detail:'dance',t,time:t}).y) > 35, 'dance bounce');
  assert.ok(Math.max(...[0.1,0.2,0.3].map(t=>heroPose({state:'reacting',detail:'belly',t,time:t}).sx)) > 1.08, 'belly squash');
  // Reduced motion is calmer but still visibly moving, never frozen.
  assert.ok(span(t=>heroPose({state:'acting',detail:'dance',t,time:t,reduced:true}).y) > 12, 'reduced dance');
  assert.ok(span(t=>heroPose({time:t,reduced:true}).y) > 3, 'reduced idle');
});

test('no double-image: sing snaps opaque, blink hides idle (QA P1.2)', () => {
  for (const sing of [0, 0.25, 0.5, 0.75, 1]) {
    const talk = layerOpacities({ sing, blinking: false });
    assert.equal(talk.idle, 1, `idle opaque at sing=${sing}`);
    assert.equal(talk.blink, 0);
    // Blink is an opaque swap with idle HIDDEN, never a fade over it.
    assert.deepEqual(layerOpacities({ sing, blinking: true }), { idle: 0, sing: 0, blink: 1 });
  }
  assert.equal(layerOpacities({ sing: 0.5 }).sing, 1, 'sing fully opaque from 0.5');
  assert.equal(layerOpacities({ sing: 0.84 }).sing, 1);
  // Mouth curve reaches 1 quickly: QA talk levels (layer 0.41 old curve)
  // are now fully opaque; silence stays closed.
  assert.equal(singOpacity(0), 0); assert.equal(singOpacity(0.03), 0);
  assert.equal(singOpacity(0.16), 1); assert.equal(singOpacity(0.27), 1);
  assert.equal(heroPose({ mouth: 0.27 }).sing, 1);
  // Opaque matched fill element under the sing layer, same clip.
  const js = readFileSync(new URL('../js/hero-pet.js', import.meta.url), 'utf8');
  assert.ok(js.includes('hero-mouth-fill') && js.includes('mouthFill.style.clipPath = sing.style.clipPath'));
  assert.ok(js.includes('mouthFill.style.opacity = String(layers.sing)'));
  assert.ok(js.includes('maskImage = feather'), 'ellipse rim feathered, centre opaque');
});

test('no CSS tail egg: tails come from the artwork', () => {
  const css = readFileSync(new URL('../styles.css', import.meta.url), 'utf8');
  const js = readFileSync(new URL('../js/hero-pet.js', import.meta.url), 'utf8');
  assert.ok(!css.includes('.hero-tail'), 'styles.css has no .hero-tail');
  assert.ok(!js.includes('hero-tail'), 'hero-pet.js renders no tail element');
});

test('world mapping: draw, pick and aim share coordinates; spawns stay in view', () => {
  // Round trip world -> stage -> world.
  for (const [x, y] of [[0, 0], [-1.75, 6.6], [1.7, 7.5], [2.4, 3.6], [-2.4, 0]]) {
    const s = worldToStage(x, y);
    const w = stageToWorld(s.left / 100, s.top / 100);
    assert.ok(Math.abs(w.x - x) < 1e-9 && Math.abs(w.y - y) < 1e-9, `${x},${y}`);
  }
  // Bubble expiry (y=6.6), catch spawn (y=7.5, |x|<=1.7), hide spots: in view.
  for (const [x, y] of [[-1.75, 6.6], [1.75, 6.6], [-1.7, 7.5], [1.7, 7.5], ...HIDE_SPOT_X.map(x => [x, 1.9])]) {
    const { left, top } = worldToStage(x, y);
    assert.ok(left > 8 && left < 92 && top > 4 && top < 96, `${x},${y} -> ${left},${top}`);
  }
});

test('bubble tap needs distance AND height, at the drawn position', () => {
  const W = 390, H = 520;
  const bubbles = [
    { id: 1, x: -1, y: 3, size: 0.45, golden: false, age: 1 },
    { id: 2, x: -1, y: 5.5, size: 0.45, golden: false, age: 1 }, // same x, higher
    { id: 3, x: 1.2, y: 3, size: 0.5, golden: true, age: 1 },
  ];
  const at = (b) => { const s = worldToStage(b.x, b.y); return [s.left / 100, s.top / 100]; };
  assert.equal(pickBubble(bubbles, ...at(bubbles[0]), W, H).id, 1);
  assert.equal(pickBubble(bubbles, ...at(bubbles[1]), W, H).id, 2, 'height decides');
  assert.equal(pickBubble(bubbles, ...at(bubbles[2]), W, H).id, 3);
  // Same column as bubble 1 but well below it: no pop (old code popped it).
  const [rx] = at(bubbles[0]);
  assert.equal(pickBubble(bubbles, rx, 0.95, W, H), null);
  assert.equal(pickBubble([], 0.5, 0.5, W, H), null);
});

test('hide: pet sunk behind its spot, peek reveals, found jumps in front', () => {
  const hidden = heroGamePose({ kind: 'hide', phase: 'hidden', spot: 0, peek: 0 }, 0, 390, 520);
  const peeking = heroGamePose({ kind: 'hide', phase: 'hidden', spot: 0, peek: 1 }, 0, 390, 520);
  assert.ok(hidden.gx < -80, 'at the left spot, same scale as the trees');
  assert.ok(hidden.sx < 0.6 && Math.abs(hidden.gy) < 30, 'small, head behind the canopy');
  assert.ok(peeking.gy < hidden.gy - 70, 'peek lifts the head clear');
  assert.equal(heroGamePose({ kind: 'hide', phase: 'hiding', spot: 2, peek: 0 }, 0, 390, 520).opacity, 0);
  const found = heroGamePose({ kind: 'hide', phase: 'found', spot: 2, t: 0.3 }, 0, 390, 520);
  assert.equal(found.z, '4'); assert.ok(found.gy < 0 && found.gx > 80);
  const trees = heroProps({ kind: 'hide', phase: 'hidden', spot: 1, peek: 0, wrong: { spot: 0, t: 0.1 } }, 0, 390, 520);
  assert.equal((trees.match(/🌳/g) || []).length, 3);
  assert.ok(trees.includes('rotate('), 'wrong spot wobbles');
});

test('swing follows game.angle: translate along the arc and rotate', () => {
  const mid = heroGamePose({ kind: 'swing', angle: 0 }, 0, 390, 520);
  const right = heroGamePose({ kind: 'swing', angle: 0.9 }, 0, 390, 520);
  const left = heroGamePose({ kind: 'swing', angle: -0.9 }, 0, 390, 520);
  assert.ok(Math.abs(mid.gx) < 1 && mid.rot === 0);
  // Rise is the seat pendulum's own arc (long rig = gentle rise), so the
  // pet's feet stay on the seat bar instead of floating above it.
  assert.ok(right.gx > 45 && right.gx < 140 && right.gy < mid.gy - 2 && right.rot > 15, 'swung right and up, still in view');
  assert.ok(left.gx < -45 && left.rot < -15, 'swung left');
  const rig = heroProps({ kind: 'swing', angle: 0.9 }, 0, 390, 520);
  assert.ok(rig.includes('hero-swing-rig'), 'rig rendered');
  // Seat under the pet: CSS rotate is clockwise about the rig's top
  // centre, so swinging right (gx > 0) needs a NEGATIVE rotation, and its
  // size must put the seat centre at the pet's gx (rigH * sin(theta)).
  const theta = Number(rig.match(/rotate\(([-\d.]+)deg\)/)[1]);
  assert.ok(theta < -5, `rig rotation negated so the seat follows the pet, got ${theta}`);
  const seatX = 520 * 0.93 * Math.sin(-theta * Math.PI / 180);
  assert.ok(Math.abs(seatX - right.gx) < 1, `seat centre ${seatX.toFixed(1)}px under pet gx ${right.gx.toFixed(1)}px`);
  const rigLeft = heroProps({ kind: 'swing', angle: -0.9 }, 0, 390, 520);
  assert.ok(Number(rigLeft.match(/rotate\(([-\d.]+)deg\)/)[1]) > 5, 'swung left, seat follows left');
  assert.ok(heroProps({ kind: 'swing', angle: 0, fx: { kind: 'perfect', t: 0.1 } }, 0, 390, 520).includes('✨'));
});

test('swing top on a narrow phone: pet and seat stay in frame', () => {
  const widest = Math.max(...Object.values(HERO_ASPECT));
  for (const [stageW, stageH] of [[320, 480], [360, 480], [390, 520], [360, 640]]) {
    // CSS pet box height: min(86%, stageH-68, 90cqw/aspect).
    const petH = Math.min(stageH * 0.86, stageH - 68, stageW * 0.90 / 0.64);
    for (const angle of [-2, -1, -0.9, 0.9, 1, 2]) {
      const pose = heroGamePose({ kind: 'swing', angle }, 0, stageW, stageH);
      const petHalfW = petH * widest / 2 * pose.sx;
      assert.ok(Math.abs(pose.gx) + petHalfW <= stageW / 2,
        `${stageW}x${stageH} angle ${angle}: pet edge ${Math.abs(pose.gx) + petHalfW} within ${stageW / 2}`);
      assert.ok(Math.abs(pose.rot) <= 18, `tilt clamped, got ${pose.rot}`);
      const rig = heroProps({ kind: 'swing', angle }, 0, stageW, stageH);
      const seatW = Number(rig.match(/hero-swing-rig" style="height:\d+px;width:(\d+)px/)[1]);
      assert.ok(Math.abs(pose.gx) + seatW / 2 <= stageW / 2,
        `${stageW}x${stageH} angle ${angle}: seat end ${Math.abs(pose.gx) + seatW / 2} within ${stageW / 2}`);
      // Seat centre still exactly under the (clamped) pet.
      const theta = Number(rig.match(/rotate\(([-\d.]+)deg\)/)[1]);
      const seatX = stageH * 0.93 * Math.sin(-theta * Math.PI / 180);
      assert.ok(Math.abs(seatX - pose.gx) < 1, 'seat under pet at the clamp');
    }
  }
  // Wide stage: no clamp needed, the swing keeps its full travel.
  const wide = heroGamePose({ kind: 'swing', angle: 1 }, 0, 844, 390);
  assert.ok(wide.gx > 200, `landscape swing unclamped, gx ${wide.gx.toFixed(0)}`);
});

test('copy game: persistent instruction, clue held through the gap (QA P2.8)', () => {
  const seq = ['head', 'feet'];
  // Every phase carries the instruction pill.
  for (const phase of ['ready', 'show', 'copy', 'right', 'wrong']) {
    const html = heroProps({ kind: 'copy-me', phase, showing: null, sequence: seq, shown: -1, index: 0, t: 0.2 }, 0, 390, 520);
    assert.ok(html.includes('hero-copy-prompt'), `${phase} has persistent prompt`);
  }
  assert.ok(heroProps({ kind: 'copy-me', phase: 'ready', showing: null, sequence: seq, shown: -1 }, 0, 390, 520).includes('Watch me'));
  // Your turn: instruction + progress, but no clue icon revealing the answer.
  const turn = heroProps({ kind: 'copy-me', phase: 'copy', showing: null, sequence: seq, index: 1 }, 0, 390, 520);
  assert.ok(turn.includes('Your turn! Tap my head, tummy or feet') && turn.includes('● ○'));
  assert.ok(!/[👆🙌🦶]/u.test(turn), 'no answer clue on your turn');
  // Shown part: icon + label; the gap between moves keeps the last clue up.
  for (const [part, icon, label] of [['head', '👆', 'Head'], ['tummy', '🙌', 'Tummy'], ['feet', '🦶', 'Feet']]) {
    const html = heroProps({ kind: 'copy-me', phase: 'show', showing: part, sequence: [part], shown: 0 }, 0, 390, 520);
    assert.ok(html.includes(icon) && html.includes(`Watch: ${icon} ${label}!`), part);
  }
  const gap = heroProps({ kind: 'copy-me', phase: 'show', showing: null, sequence: seq, shown: 0 }, 0, 390, 520);
  assert.ok(gap.includes('Watch: 👆 Head!'), 'clue persists through the gap, no flash');
  assert.ok(heroGamePose({ kind: 'copy-me', phase: 'wrong', showing: null, t: 0.3 }, 0, 390, 520).rot !== 0);
  // Generous stage-band scoring: tail/side taps count, prompt pill is no move.
  assert.equal(copyPickZone(0.5, 0.2), 'head'); assert.equal(copyPickZone(0.5, 0.62), 'belly');
  assert.equal(copyPickZone(0.9, 0.65), 'belly', 'tail tap counts as tummy band');
  assert.equal(copyPickZone(0.5, 0.9), 'feet'); assert.equal(copyPickZone(0.05, 0.9), 'feet');
  assert.equal(copyPickZone(0.5, 0.05), null, 'instruction pill tap ignored');
});

test('hero sizing/confetti/landscape CSS invariants (QA P1.4/P2.9)', () => {
  const css = readFileSync(new URL('../styles.css', import.meta.url), 'utf8');
  const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
  // Width-capped by arena container units + per-pet aspect: no edge crop.
  assert.ok(css.includes('container-type:inline-size'));
  assert.ok(css.includes('calc(90cqw / var(--hero-aspect))'));
  // Confetti inside the arena element, not the stage.
  assert.ok(html.indexOf('id="confetti"') < html.indexOf('id="mic-notice"'), 'confetti in arena');
  assert.ok(css.includes('.arena .confetti{inset:0;overflow:hidden'));
  // Landscape: side dock, labels visible, hint clear of the name pill.
  // All landscape blocks (there are several; later ones add panel rules
  // without touching the stage grid), not just the last one.
  const land = css.slice(css.indexOf('@media (orientation:landscape) and (max-height:540px)'));
  assert.ok(land.includes('grid-template-columns:minmax(0,1fr) 300px'));
  assert.ok(land.includes('.stage .controls .label{display:block'));
  assert.ok(land.includes('hint-life-landscape'));
});

test('football: keeper dives to keeperX, ball flies to the shot, result shows', () => {
  const ready = heroProps({ kind: 'penalty', phase: 'ready', shot: null, keeperX: 0 }, 0, 390, 520);
  assert.ok(ready.includes('hero-goal-frame') && ready.includes('⚽'));
  const flying = { kind: 'penalty', phase: 'flying', shot: { x: 1.8, y: 2.6, t: 0.27 }, keeperX: 1.3, result: null };
  const pose = heroGamePose(flying, 0, 390, 520);
  assert.ok(pose.gx > 60 && pose.rot < -20, 'keeper dives towards keeperX');
  const ballAt = (g) => heroProps(g, 0, 390, 520).match(/left:([\d.]+)%;top:([\d.]+)%[^>]*>⚽/);
  const early = ballAt({ ...flying, shot: { ...flying.shot, t: 0.05 } });
  const late = ballAt({ ...flying, shot: { ...flying.shot, t: 0.54 } });
  assert.ok(Number(late[1]) > Number(early[1]) + 15, 'ball travels towards the shot x');
  assert.ok(Number(late[2]) < Number(early[2]), 'ball rises towards the shot y');
  const goal = heroProps({ kind: 'penalty', phase: 'result', shot: { x: 1.8, y: 2.6, t: 0.8 }, keeperX: -1, result: 'goal' }, 0, 390, 520);
  assert.ok(goal.includes('⭐'), 'goal celebrated in the net');
  const save = heroProps({ kind: 'penalty', phase: 'result', shot: { x: 0.5, y: 1, t: 0.8 }, keeperX: 0.5, result: 'save' }, 0, 390, 520);
  assert.ok(save.includes('🧤'), 'save shown at the keeper');
  const miss = heroProps({ kind: 'penalty', phase: 'result', shot: { x: 3, y: 2, t: 0.8 }, keeperX: 0, result: 'miss' }, 0, 390, 520);
  assert.ok(miss.includes('💨'), 'miss shown wide');
});

test('catch: basket follows petX at the same scale as pet and food', () => {
  const W = 390;
  for (const petX of [-1.5, 0, 1.5]) {
    const html = heroProps({ kind: 'catch', petX, targetX: petX, items: [{ x: petX, y: 5, icon: '🍎' }] }, 0, W, 520);
    const basket = html.match(/left:([\d.]+)%;top:([\d.]+)%[^>]*>🧺/);
    const food = html.match(/left:([\d.]+)%;top:([\d.]+)%[^>]*>🍎/);
    assert.equal(basket[1], food[1], `basket under food at petX=${petX}`);
    assert.equal(Number(basket[1]), worldToStage(petX, 0).left);
    const pose = heroGamePose({ kind: 'catch', petX, targetX: petX }, 0, W, 520);
    assert.ok(Math.abs(pose.gx - petX * W * 0.16) < 0.01, 'pet uses the same x scale');
  }
});

test('every game kind renders its state fields (audit)', () => {
  const W = 390, H = 520;
  // Boxing: pad at its slot, shrinking with age; hit/miss fx.
  const pad = heroProps({ kind: 'boxing', target: { slot: 4, age: 0.05, life: 1.2 } }, 0, W, H);
  assert.ok(pad.includes('🥊') && pad.includes(`left:${worldToStage(...PAD_SLOTS[4]).left.toFixed(2)}%`));
  assert.ok(heroProps({ kind: 'boxing', target: null, fx: { kind: 'hit', slot: 1, t: 0.1 } }, 0, W, H).includes('💥'));
  // Pop: bubbles at drawn size/place, golden distinct, pop fx at fx x/y.
  const pop = heroProps({ kind: 'pop', bubbles: [{ id: 0, x: 0.5, y: 4, size: 0.5, golden: true, age: 1 }], fx: { kind: 'pop', x: -0.5, y: 4, t: 0.1 } }, 0, W, H);
  assert.ok(pop.includes('🌟') && pop.includes('💥'));
  // Bath: dirt/foam/wet per zone, tool, tub, clean.
  const bath = heroProps({ kind: 'bath', tool: 'soap', next: 'soap', time: 1, clean: false,
    zones: { head: { dirt: 1, foam: 0, wet: 0 }, belly: { dirt: 0, foam: 0.8, wet: 1 } } }, 0, W, H);
  assert.ok(bath.includes('🛁') && bath.includes('🟤') && bath.includes('🫧') && bath.includes('🧼'));
  const clean = heroProps({ kind: 'bath', tool: 'towel', next: 'towel', time: 9, clean: true, t: 0.5,
    zones: { head: { dirt: 0, foam: 0, wet: 0 }, belly: { dirt: 0, foam: 0, wet: 0 } } }, 0, W, H);
  assert.ok(clean.includes('⭐') && !clean.includes('🟤'));
  // Match/piano/paint/dress fx, and no game -> no props, home pose.
  assert.ok(heroProps({ kind: 'match', fx: { kind: 'match', t: 0.1 } }, 0, W, H).includes('⭐'));
  assert.ok(heroProps({ kind: 'piano', fx: { kind: 'note', key: 7, right: true, t: 0.1 } }, 0, W, H).includes('🎵'));
  assert.ok(heroProps({ kind: 'paint', fx: { kind: 'paint', t: 0.1 } }, 0, W, H).includes('✨'));
  assert.ok(heroProps({ kind: 'dress', fx: { kind: 'wear', t: 0.2 } }, 0, W, H).includes('✨'));
  assert.equal(heroProps(null, 0, W, H), '');
  assert.deepEqual(heroGamePose(null, 0, W, H), { gx: 0, gy: 0, rot: 0, sx: 1, sy: 1, opacity: 1, z: '', shadow: 1 });
});

test('pick zones', () => {
  assert.equal(pickZone(.5,.2),'head'); assert.equal(pickZone(.5,.6),'belly');
  assert.equal(pickZone(.5,.92),'feet'); assert.equal(pickZone(.88,.65),'tail');
  assert.equal(pickZone(.01,.5),null);
});

test('fx opacity is clamped: an fx outliving its fade never goes negative', () => {
  const states = [
    { kind: 'boxing', target: null, fx: { kind: 'hit', slot: 1, t: 0.6 } },
    { kind: 'swing', angle: 0, fx: { kind: 'star', t: 0.6 } },
    { kind: 'catch', petX: 0, items: [], fx: { kind: 'catch', t: 0.6 } },
    { kind: 'pop', bubbles: [], fx: { kind: 'pop', x: 0, y: 4, t: 0.6 } },
    { kind: 'penalty', shot: { x: 1, y: 2, t: 2 }, keeperX: 0, result: 'goal' },
    { kind: 'match', fx: { kind: 'match', t: 0.6 } },
    { kind: 'piano', fx: { kind: 'note', key: 3, t: 0.6 } },
    { kind: 'bath', tool: 'soap', next: 'soap', time: 1, clean: false,
      zones: { head: { dirt: 2, foam: 2, wet: 2 }, belly: { dirt: 0, foam: 0, wet: 0 } } },
  ];
  for (const state of states) {
    const html = heroProps(state, 0, 390, 520);
    for (const m of html.matchAll(/opacity:(-?[\d.]+)/g)) {
      assert.ok(Number(m[1]) >= 0 && Number(m[1]) <= 1, `${state.kind}: opacity ${m[1]}`);
    }
  }
});

test('swing seat spans the pet and sits at its feet; bath tub spans the pet', () => {
  const rig = heroProps({ kind: 'swing', angle: 0 }, 0, 390, 520);
  const height = Number(rig.match(/hero-swing-rig" style="height:(\d+)px;width:(\d+)px/)[1]);
  const width = Number(rig.match(/hero-swing-rig" style="height:(\d+)px;width:(\d+)px/)[2]);
  assert.equal(height, Math.round(520 * 0.93), 'seat bar at 93% of stage height (the feet)');
  assert.ok(width >= 230, `seat ${width}px spans the scaled pet, ropes at its sides`);
  const mid = heroGamePose({ kind: 'swing', angle: 0 }, 0, 390, 520);
  assert.ok(Math.abs(mid.gy + 520 * 0.03) < 0.01, 'feet rest on the seat at rest');
  const bath = heroProps({ kind: 'bath', tool: 'soap', next: 'soap', time: 1, clean: false,
    zones: { head: { dirt: 0, foam: 0, wet: 0 }, belly: { dirt: 0, foam: 0, wet: 0 } } }, 0, 390, 520);
  const tub = bath.match(/font-size:(\d+)px[^>]*>🛁/);
  assert.ok(tub && Number(tub[1]) >= 260, `tub ${tub?.[1]}px spans the pet`);
});

test('penalty goal frame is grounded and the keeper stands on its line', () => {
  const html = heroProps({ kind: 'penalty', phase: 'ready', shot: null, keeperX: 0 }, 0, 390, 520);
  const frame = html.match(/hero-goal-frame" style="left:([\d.]+)%;top:([\d.]+)%;width:([\d.]+)%;height:([\d.]+)%/);
  assert.ok(frame, 'goal frame rendered');
  const [, left, top, width, height] = frame.map(Number);
  assert.ok(Math.abs(top + height - 95) < 0.01, 'posts reach the ground line, not floating');
  assert.ok(Math.abs(left - worldToStage(-2.4, 0).left) < 0.01, 'mouth still maps to the aim box');
  assert.ok(Math.abs(width - 4.8 * 16) < 0.01);
  const keeper = heroGamePose({ kind: 'penalty', shot: null, keeperX: 0 }, 0, 390, 520);
  assert.equal(keeper.sx, 0.5);
  assert.ok(Math.abs(keeper.gy + 520 * 0.07) < 0.01, 'keeper feet on the goal line');
});

test('landscape props size off min(stage w, h): hide trees, bath, football, swing bell', () => {
  const fontOf = (html, icon) => Number(html.match(new RegExp(`font-size:(\\d+)px[^>]*>${icon}`))[1]);
  // 844x390 landscape: sizes follow the 390 height, not the 844 width.
  const hide = heroProps({ kind: 'hide', phase: 'hidden', spot: 1, peek: 0 }, 0, 844, 390);
  assert.equal(fontOf(hide, '🌳'), Math.round(390 * 0.46), 'tree sized off the short side');
  const bush = hide.match(/hero-bush" style="left:[\d.]+%;width:(\d+)px;height:(\d+)px"/);
  assert.ok(bush, 'bush carries explicit px size');
  assert.ok(Number(bush[1]) < Number(bush[2]), `bush upright, not sideways (${bush[1]}x${bush[2]})`);
  const bath = heroProps({ kind: 'bath', tool: 'soap', next: 'soap', time: 1, clean: false,
    zones: { head: { dirt: 0, foam: 0, wet: 0 }, belly: { dirt: 0, foam: 0, wet: 0 } } }, 0, 844, 390);
  assert.equal(fontOf(bath, '🛁'), Math.round(390 * 0.72), 'tub sized off the short side');
  const football = heroProps({ kind: 'penalty', phase: 'ready', shot: null, keeperX: 0 }, 0, 844, 390);
  assert.equal(fontOf(football, '⚽'), Math.round(390 * 0.10), 'ball sized off the short side');
  const swing = heroProps({ kind: 'swing', angle: 0 }, 0, 844, 390);
  assert.equal(fontOf(swing, '🔔'), Math.round(390 * 0.11), 'bell sized off the short side');
  // Portrait unchanged: the width is already the smaller side.
  const portrait = heroProps({ kind: 'hide', phase: 'hidden', spot: 1, peek: 0 }, 0, 390, 520);
  assert.equal(fontOf(portrait, '🌳'), Math.round(390 * 0.46));
});

test('snapshot returns shipped art (thumbnail, then idle data URL), never the source path', () => {
  const js = readFileSync(new URL('../js/hero-pet.js', import.meta.url), 'utf8');
  assert.ok(!js.includes('snapshot(){return a.idle'), 'source .webp path is not shipped');
  assert.ok(js.includes('let snapshotSrc = thumb'), 'starts on the shipped thumbnail');
  assert.ok(js.includes('snapshotSrc = art.idle'), 'upgrades to the shipped idle data URL');
  assert.ok(js.includes('snapshot(){return snapshotSrc;}'));
});

test('PO blockers: mic primer overlays the dock, celebrations clear the face', () => {
  const css = readFileSync(new URL('../styles.css', import.meta.url), 'utf8');
  const app = readFileSync(new URL('../js/app.js', import.meta.url), 'utf8');
  const hero = readFileSync(new URL('../js/hero-pet.js', import.meta.url), 'utf8');
  const po = css.slice(css.indexOf('PO blockers (30 Dec 2026)'));
  assert.ok(po.length > 500, 'PO CSS block present');
  // Primer is an overlay sheet (arena/pet keep full height), plain
  // notice is one compact in-flow row (dock stays usable).
  assert.match(po, /\.stage \.mic-notice\.mic-primer\{\s*position:absolute/);
  assert.match(po, /\.stage \.mic-notice:not\(\.mic-primer\)\{\s*flex-direction:row/);
  // Landscape: primer over the controls column, plain notice narrow
  // enough to clear the More fun toggle.
  assert.match(po, /@media \(orientation:landscape\) and \(max-height:540px\)\{[\s\S]*\.mic-notice\.mic-primer\{\s*left:auto;right:10px/);
  assert.match(po, /width:clamp\(190px,calc\(100vw - 504px\),340px\)/);
  // DOM confetti falls in the side columns only, drifting outward.
  assert.match(app, /--x:\$\{left \? 2 \+ Math\.random\(\) \* 14 : 84 \+ Math\.random\(\) \* 14\}%/);
  assert.doesNotMatch(app, /--x:\$\{Math\.random\(\) \* 100\}%/);
  // Hero burst fountains beside the face, not radially from its centre.
  assert.match(hero, /--x:\$\{s\*\(66\+Math\.random\(\)\*44\)\}px/);
  assert.doesNotMatch(hero, /--a:\$\{i\*30\}deg/);
  assert.match(po, /@keyframes hero-burst-side/);
});
