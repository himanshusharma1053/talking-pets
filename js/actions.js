// What the pet can do, how long each thing lasts, and what the pet says out loud.
// Pure data, shared by the app (sounds, timers) and the 3D view (animation).

// Moments inside an action, in seconds, where sound and animation must line up.
export const CUES = {
  burp: 2.6,
  bites: [0.9, 1.7, 2.5], // when each bite of food is taken
  gulp: 3.2,
  toot: 0.4,
  pieHit: 0.35,
  ballHit: 0.45,
  bounce: 0.9, // one trampoline bounce
};

// Things you start with a button. `say` lists lines the pet may speak; one is picked at random.
export const ACTIONS = {
  feed: { ms: 4200, say: ['Yum yum yum!', 'Mmm, delicious!', 'More please!'] },
  milk: { ms: 4000, say: ['Mmm, milk!', 'Glug glug glug!'] },
  ball: { ms: 2000, say: ['Ooh, a ball!', 'Catch!'] },
  pie: { ms: 3000, say: ['Uh oh!', 'Oh no, a pie!'] },
  dance: { ms: 5000, say: ['Dance party!', "Let's dance!"] },
  toot: { ms: 1900, say: ['Oops! Excuse me!', 'That was not me!'] },
  trampoline: { ms: 5400, say: ['Boing! Boing!', 'Jump! Jump! Jump!'] },
};

// What happens when you poke each part of the pet.
export const REACTIONS = {
  head: { ms: 1100, say: ['Ouch!', 'Hey!', 'Owie!'] },
  belly: { ms: 1200, say: ['Hee hee, that tickles!', 'Stop it, that tickles!'] },
  tail: { ms: 1000, say: ['Yeow!', 'My tail!'] },
  feet: { ms: 800, say: ['Boing!', 'Hop hop!'] },
  dizzy: { ms: 2800, say: ['Whoa, I am so dizzy!', 'Everything is spinning!'] },
  cheer: { ms: 3000, say: ['Hooray!'] }, // after a game; the app says the score instead
};

// Mini-games: what the pet says as each one starts.
export const GAMES = {
  boxing: { say: ['Tap the pads! Pow, pow, pow!', 'Hit the pads as fast as you can!'] },
  swing: { say: ['Push me! Ring the bell!', 'Push me higher!'] },
  catch: { say: ['Catch the food! No socks, please!', 'I am hungry! Help me catch it!'] },
  pop: { say: ['Pop the bubbles!', 'Bubbles! Pop them all!'] },
  penalty: { say: ['Try to score past me!', 'I am the goalkeeper! Shoot!'] },
  piano: { say: ['Play the shiny key!', "Let's make music!"] },
  hide: { say: ['Hide and seek! Find me!', 'I am going to hide!'] },
  'copy-me': { say: ['Watch me, then copy!', 'Copy what I do!'] },
  match: { say: ['Find the two that match!', 'Turn over the cards!'] },
  paint: { say: ['Paint me any colour you like!', 'Make me colourful!'] },
  dress: { say: ['Dress me up!', 'What shall I wear today?'] },
  bath: { say: ['Bath time! I am so muddy!', 'Scrub a dub dub!'] },
};

// Activities with no clock and no score: they go on until you stop.
export const FREE_PLAY = ['paint', 'dress', 'bath'];

// The scenery each game is played in. Anything not listed happens at home.
export const SCENES = { swing: 'park', catch: 'park', hide: 'park', pop: 'park', penalty: 'pitch', boxing: 'gym', piano: 'show', bath: 'bath' };

// The ribbon on the card at the end of a game.
export function ribbonText(score, record) {
  if (score === 0) return 'Have another go!';
  return record ? 'New best score!' : 'Well played!';
}

// Short things the pet says inside the games.
export const GAME_LINES = {
  hidden: ['Where am I?', 'Find me!', 'Yoo hoo!'],
  found: ['You found me!', 'Here I am!', 'Peekaboo!'],
  round: ['Well done!', 'Clever you!', 'Yes!'],
  wrong: ['Oops! Watch again.', 'Not quite. Watch me!'],
  parts: { head: 'Head!', tummy: 'Tummy!', feet: 'Feet!' },
  match: ['A match!', 'You got it!', 'Yes!'],
  painted: ['Ooh, pretty!', 'I love it!', 'That tickles!', 'So colourful!'],
  dressed: ['Ta-da!', 'How do I look?', 'So fancy!', 'I love it!'],
  clean: ['All clean! Thank you!', 'Squeaky clean!'],
};

// What the pet says when a game ends.
export function scoreLine(score, record) {
  if (score === 0) return "Let's try again!";
  const stars = score === 1 ? '1 star' : `${score} stars`;
  return record ? `${stars}! A new record!` : `You got ${stars}! Great job!`;
}

// Spoken when the pet goes to sleep and wakes up.
export const GREETINGS = {
  sleep: ['Good night!', 'I am so sleepy.'],
  wake: ['Good morning!', 'I am awake!'],
  hello: ['Hello!', 'Hi there!', "Let's play!"],
};

// Poke the head this many times in a row and the pet gets dizzy.
export const DIZZY_TAPS = 3;
export const DIZZY_WINDOW_MS = 2500;

// Given the times of recent head pokes, decide whether this one makes the pet dizzy.
// Returns the pokes to remember for next time and the reaction to play.
export function headPoke(recent, now) {
  const taps = [...recent.filter((time) => now - time < DIZZY_WINDOW_MS), now];
  if (taps.length >= DIZZY_TAPS) return { taps: [], zone: 'dizzy' };
  return { taps, zone: 'head' };
}

// Pick one of the lines. `random` is a number from 0 up to (not including) 1.
export function pickLine(lines, random = Math.random()) {
  return lines[Math.min(lines.length - 1, Math.floor(random * lines.length))];
}

// ---------- Animation helpers (pure, shared by the 3D view) ----------
// Kept here, with no browser or three.js dependency, so they can be unit
// tested directly and reused by any future 2D fallback.

export const clampUnit = (v) => (Number.isFinite(v) ? Math.min(1, Math.max(0, v)) : 0);

const smoothstep = (p) => { const x = clampUnit(p); return x * x * (3 - 2 * x); };

// Rise smoothly, hold, then fall smoothly. `p` is progress from 0 to 1.
export function envelope(p, attack = 0.15, release = 0.35) {
  const x = clampUnit(p);
  const up = attack > 0 ? smoothstep(x / attack) : 1;
  const down = release > 0 ? smoothstep((1 - x) / release) : 1;
  return Math.min(up, down);
}

// Overshoot easing: shoots past 1, then settles back. The backbone of
// pop-ins and happy reactions. easeOutBack(0) = 0, easeOutBack(1) = 1.
export function easeOutBack(p, overshoot = 1.70158) {
  const x = clampUnit(p) - 1;
  return 1 + (overshoot + 1) * x * x * x + overshoot * x * x;
}

export function easeInOut(p) {
  const x = clampUnit(p);
  return x < 0.5 ? 4 * x * x * x : 1 - ((-2 * x + 2) ** 3) / 2;
}

// A hop that crouches first (anticipation), leaves the ground, then lands
// with a squash. Returns { y, squash } for progress p in 0..1, scaled by
// `height`; squash is positive when squashed flat, negative when stretched.
export function hopPose(p, height = 1) {
  const x = clampUnit(p);
  if (x < 0.18) { // crouch
    const k = Math.sin((x / 0.18) * Math.PI);
    return { y: 0, squash: 0.16 * k };
  }
  if (x > 0.88) { // landing squash
    const k = Math.sin(((x - 0.88) / 0.12) * Math.PI);
    return { y: 0, squash: 0.18 * k };
  }
  const air = (x - 0.18) / 0.7;
  return { y: Math.sin(air * Math.PI) * height, squash: -0.07 * Math.sin(air * Math.PI) };
}

// Frame-rate independent smoothing with a fast attack and slower release:
// a mouth snaps open on a loud syllable but closes gently, so speech does
// not look like chattering teeth. Rates are per second.
export function smoothLevel(current, target, dt, attack = 30, release = 12) {
  if (!Number.isFinite(current)) return clampUnit(target);
  if (!(dt > 0)) return current;
  const goal = Number.isFinite(target) ? target : 0;
  const rate = goal > current ? attack : release;
  return current + (goal - current) * (1 - Math.exp(-rate * dt));
}

// How closed the eyes are, `since` seconds after a blink starts (0 = open,
// 1 = shut). Smooth both ways instead of snapping.
export function blinkAmount(since, duration = 0.16) {
  if (!(since >= 0) || since >= duration) return 0;
  return Math.sin((since / duration) * Math.PI);
}

// Clamp a look direction to the unit circle with a small dead zone, so a
// pointer resting near the middle does not make the pet stare off-centre
// and corners do not twist its head further than edges do.
export function lookTarget(x, y, deadZone = 0.04) {
  let lx = Number.isFinite(x) ? x : 0;
  let ly = Number.isFinite(y) ? y : 0;
  const mag = Math.hypot(lx, ly);
  if (mag <= deadZone) return { x: 0, y: 0 };
  const scaled = Math.min(1, (mag - deadZone) / (1 - deadZone)) / mag;
  lx *= scaled; ly *= scaled;
  return { x: lx, y: ly };
}

// Deterministic 0..1 pseudo-random from integers: particle bursts look
// scattered but need no stored state and no Math.random in the frame loop.
export function seededUnit(seed, index, salt = 0) {
  let h = (seed * 374761393 + index * 668265263 + salt * 2246822519) >>> 0;
  h = (h ^ (h >> 13)) >>> 0;
  h = Math.imul(h, 1274126177) >>> 0;
  return ((h ^ (h >> 16)) >>> 0) / 4294967296;
}

// One dance beat: bounce peaks on the beat, sway crosses zero on it.
// `t` is seconds; the default tempo matches the dance music cue (2 beats/s
// of bounce, one full side-to-side sway per second).
export function groove(t, beatsPerSecond = 2) {
  const phase = t * beatsPerSecond * Math.PI;
  return { bounce: Math.abs(Math.sin(phase)), sway: Math.sin(phase / 2), lean: Math.cos(phase / 2) };
}

// Lip-sync mouth shape for an openness 0..1: quiet speech is a wide
// smile-open, mid is a plain open mouth, loud rounds into an "O".
// Returns width/height multipliers and how far the jaw drops.
export function mouthShape(open, out = {}) {
  const o = clampUnit(open);
  out.wide = o < 0.45 ? 0.88 + o * 0.55 : 1.13 - (o - 0.45) * 0.6;
  out.tall = Math.max(0.12, o * (o > 0.7 ? 1.12 : 1));
  out.jaw = o * 0.075;
  return out;
}

// ---------- Moods, micro-surprises, particles, scene (pure) ----------
// A mood is a slow layer under the action pose: brow height/tilt, ear droop,
// eyelid heaviness, resting mouth, cheek lift, head tilt/pitch, tail wag and
// eye size. Values are small on purpose — natural, not cartoon. `asym` lifts
// one brow/cheek more than the other so expressions never look stamped on.
export const MOODS = {
  neutral:   { brow: 0,     browTilt: 0,     earDroop: 0.08, lid: 0.06, mouth: 0.04, cheek: 1,    headTilt: 0,     headPitch: 0,     wag: 1,    eyeSize: 1,    asym: 0.15 },
  happy:     { brow: 0.5,   browTilt: -0.25, earDroop: 0,    lid: 0.22, mouth: 0.3,  cheek: 1.16, headTilt: 0.05,  headPitch: -0.03, wag: 1.9,  eyeSize: 1.03, asym: 0.3 },
  excited:   { brow: 0.9,   browTilt: -0.35, earDroop: 0,    lid: 0,    mouth: 0.55, cheek: 1.22, headTilt: 0.08,  headPitch: -0.06, wag: 3.2,  eyeSize: 1.12, asym: 0.45 },
  curious:   { brow: 0.65,  browTilt: 0.1,   earDroop: 0.02, lid: 0.02, mouth: 0.14, cheek: 1.04, headTilt: 0.16,  headPitch: -0.04, wag: 1.3,  eyeSize: 1.08, asym: 0.85 },
  proud:     { brow: 0.25,  browTilt: -0.1,  earDroop: 0,    lid: 0.18, mouth: 0.22, cheek: 1.1,  headTilt: -0.04, headPitch: -0.1,  wag: 1.5,  eyeSize: 1,    asym: 0.35 },
  shy:       { brow: 0.55,  browTilt: 0.45,  earDroop: 0.45, lid: 0.35, mouth: 0.1,  cheek: 1.18, headTilt: 0.12,  headPitch: 0.12,  wag: 0.55, eyeSize: 1.05, asym: 0.4 },
  sleepy:    { brow: -0.15, browTilt: 0.15,  earDroop: 0.55, lid: 0.62, mouth: 0.12, cheek: 1.02, headTilt: 0.09,  headPitch: 0.16,  wag: 0.25, eyeSize: 0.96, asym: 0.2 },
  sad:       { brow: 0.35,  browTilt: 0.8,   earDroop: 0.85, lid: 0.42, mouth: 0.02, cheek: 0.94, headTilt: -0.06, headPitch: 0.2,   wag: 0.12, eyeSize: 0.97, asym: 0.25 },
  grumpy:    { brow: -0.7,  browTilt: -0.85, earDroop: 0.35, lid: 0.3,  mouth: 0.03, cheek: 0.97, headTilt: -0.03, headPitch: 0.08,  wag: 0.35, eyeSize: 0.98, asym: 0.55 },
  surprised: { brow: 1,     browTilt: -0.2,  earDroop: 0,    lid: 0,    mouth: 0.6,  cheek: 1.06, headTilt: 0,     headPitch: -0.08, wag: 1.6,  eyeSize: 1.18, asym: 0.3 },
  love:      { brow: 0.45,  browTilt: 0.3,   earDroop: 0.18, lid: 0.48, mouth: 0.34, cheek: 1.24, headTilt: 0.13,  headPitch: 0.02,  wag: 2.1,  eyeSize: 1.04, asym: 0.35 },
};
export const MOOD_KEYS = Object.keys(MOODS.neutral);
export function moodPose(mood, out = {}) {
  const pose = MOODS[mood] ?? MOODS.neutral;
  for (const key of MOOD_KEYS) out[key] = pose[key];
  return out;
}

// Idle micro-surprises. Durations in seconds; surprisePose returns additive
// offsets (never absolute pose) so it layers over mood + idle.
export const SURPRISES = { peekaboo: 1.6, sneeze: 1.15, hiccup: 1.2, yawn: 1.9 };
export function surprisePose(kind, age, out = {}) {
  out.armCover = 0; out.headPitch = 0; out.headTilt = 0; out.squash = 0;
  out.mouth = 0; out.lid = 0; out.brow = 0; out.y = 0; out.eyeSize = 0;
  const duration = SURPRISES[kind];
  if (!duration || !(age >= 0) || age >= duration) return out;
  const p = age / duration;
  if (kind === 'peekaboo') { // paws cover the eyes, then — boo — they fly open
    const cover = p < 0.42 ? envelope(p / 0.42, 0.55, 0.05) : Math.max(0, 1 - (p - 0.42) / 0.14);
    const boo = p >= 0.42 ? envelope((p - 0.42) / 0.58, 0.18, 0.55) : 0;
    out.armCover = cover;
    out.lid = cover * 0.9;
    out.brow = boo * 0.9;
    out.eyeSize = boo * 0.16;
    out.mouth = boo * 0.55;
    out.y = boo * 0.12;
    out.headTilt = Math.sin(p * Math.PI) * 0.08;
  } else if (kind === 'sneeze') { // long inhale (anticipation), sharp sneeze, settle
    if (p < 0.48) {
      const k = envelope(p / 0.48, 0.7, 0.02);
      out.headPitch = -0.24 * k; out.squash = -0.035 * k; out.lid = 0.75 * k; out.brow = 0.4 * k; out.mouth = 0.18 * k;
    } else {
      const k = Math.exp(-(p - 0.48) * 7);
      out.headPitch = 0.34 * k; out.squash = 0.07 * k; out.lid = k; out.mouth = 0.75 * k; out.y = 0.05 * k;
    }
  } else if (kind === 'hiccup') { // two small involuntary hops
    for (const at of [0.18, 0.58]) {
      const k = Math.exp(-Math.abs(p - at) * 16);
      out.y += 0.09 * k; out.squash += 0.05 * k; out.mouth = Math.max(out.mouth, 0.4 * k);
      out.brow = Math.max(out.brow, 0.55 * k); out.eyeSize = Math.max(out.eyeSize, 0.1 * k);
    }
    out.headPitch = -0.05 * envelope(p, 0.2, 0.3);
  } else if (kind === 'yawn') { // slow wide mouth, heavy lids, one paw rises
    const k = envelope(p, 0.38, 0.38);
    out.mouth = 0.92 * k; out.lid = 0.8 * k; out.headPitch = -0.13 * k;
    out.armCover = 0.45 * k; out.squash = -0.03 * k; out.brow = -0.25 * k;
  }
  return out;
}

// One confetti/heart particle, analytically (no stored velocity): seeded
// launch, drag, gravity, flutter. age in seconds; writes into `out`.
export function particlePose(seed, index, age, out = {}) {
  const life = 1.15 + seededUnit(seed, index, 1) * 0.85;
  const p = age / life;
  out.life = life; out.p = p;
  if (!(age >= 0) || p >= 1) { out.opacity = 0; out.scale = 0; out.x = out.y = out.z = 0; out.rotX = out.rotY = out.rotZ = 0; return out; }
  const angle = seededUnit(seed, index, 2) * Math.PI * 2;
  const speed = 0.9 + seededUnit(seed, index, 3) * 1.9;
  const drag = 1 - Math.exp(-age * 1.7); // horizontal travel eases out
  out.x = Math.cos(angle) * speed * drag * 0.85 + Math.sin(age * (3 + seededUnit(seed, index, 6) * 4) + index) * 0.09 * p;
  out.z = 0.55 + Math.sin(angle) * speed * drag * 0.45;
  out.y = 2.9 + (2.1 + seededUnit(seed, index, 4) * 1.9) * age - 2.35 * age * age;
  if (out.y < 0.06) out.y = 0.06; // settles on the floor/rug, then fades
  const spin = (seededUnit(seed, index, 5) - 0.5) * 11;
  out.rotX = age * spin; out.rotY = age * spin * 0.7 + index; out.rotZ = age * spin * 0.45;
  out.scale = (0.09 + seededUnit(seed, index, 7) * 0.09) * Math.min(1, p * 7);
  out.opacity = envelope(p, 0.06, 0.32);
  return out;
}

// Scene variants the 3D room knows how to dress, and the light each wants.
export const ROOM_SCENES = {
  room: { variant: 'room', lighting: 'day' },
  park: { variant: 'park', lighting: 'day' },
  pitch: { variant: 'park', lighting: 'day' },
  bath: { variant: 'bath', lighting: 'day' },
  night: { variant: 'room', lighting: 'night' },
  gym: { variant: 'room', lighting: 'day' },
  show: { variant: 'room', lighting: 'evening' },
};
export function roomScene(scene) {
  return ROOM_SCENES[scene] ?? ROOM_SCENES.room;
}

// Lighting rigs per time of day, with a seasonal tint hook. Colours are hex
// strings; intensities are for the three.js rig in pet3d.js.
export const SCENE_LIGHTING = {
  day:     { key: '#fff1dc', keyIntensity: 2.7, rim: '#bcd9ff', rimIntensity: 1.7, fillIntensity: 0.5,  hemiIntensity: 0.5,  envIntensity: 0.62, exposure: 1.04, fog: '#dfe9e4', lampIntensity: 0,   shaft: 0.16 },
  evening: { key: '#ffb37a', keyIntensity: 1.9, rim: '#8fb0e8', rimIntensity: 1.1, fillIntensity: 0.34, hemiIntensity: 0.34, envIntensity: 0.42, exposure: 1.0,  fog: '#e8c9ae', lampIntensity: 14,  shaft: 0.2 },
  night:   { key: '#93a8d8', keyIntensity: 0.75, rim: '#6f87c4', rimIntensity: 0.9, fillIntensity: 0.16, hemiIntensity: 0.2,  envIntensity: 0.26, exposure: 0.96, fog: '#2c3350', lampIntensity: 20,  shaft: 0.04 },
};
export const SEASON_TINTS = {
  spring: { key: '#fff6e2', fog: '#e2efe2', exposure: 1.02 },
  summer: { key: '#fff3d4', fog: '#e6f0e0', exposure: 1.06 },
  autumn: { key: '#ffd9a8', fog: '#ecd9bd', exposure: 1.0 },
  winter: { key: '#e8eefc', fog: '#dbe4ef', exposure: 0.98 },
};
export function sceneLighting(mode, season, out = {}) {
  Object.assign(out, SCENE_LIGHTING[mode] ?? SCENE_LIGHTING.day);
  const tint = SEASON_TINTS[season];
  if (tint && mode !== 'night') { out.key = tint.key; out.fog = tint.fog; out.exposure = tint.exposure; }
  return out;
}

// Adaptive resolution with hysteresis: step down fast when frames run long,
// step back up only after sustained headroom (caller counts good windows).
// A really struggling device (>34ms/frame, under ~30fps) drops two steps at
// once, so it reaches a playable resolution in 1-2 windows, not five.
export function adaptiveDpr(current, avgFrameMs, { min = 0.85, max = 2 } = {}) {
  if (!Number.isFinite(current) || !Number.isFinite(avgFrameMs)) return Math.min(max, Math.max(min, current || 1));
  if (avgFrameMs > 34) return Math.max(min, current - 0.5);
  if (avgFrameMs > 21) return Math.max(min, current - 0.25);
  if (avgFrameMs < 13) return Math.min(max, current + 0.25);
  return current;
}

// Where adaptive quality STARTS. Nobody starts at full DPR + 1024 shadow:
// the first seconds are when a slow phone would jank hardest (scene build,
// shader compile, pop-in), and many slow phones report plenty of cores, so
// the signals below only lower the start further. The frame loop steps
// back up to maxDpr / full shadow after sustained headroom, so a fast
// device is only briefly softer. shadowTier: 2 = 1024, 1 = 512, 0 = off
// (the painted contact shadow always remains).
export function initialQuality({ dpr = 1, cores = null, memory = null } = {}) {
  const maxDpr = Math.min(2, Math.max(0.85, Number.isFinite(dpr) && dpr > 0 ? dpr : 1));
  const verySlow = (cores !== null && cores <= 2) || (memory !== null && memory <= 2);
  const slow = verySlow || (cores !== null && cores <= 4) || (memory !== null && memory <= 4);
  return {
    dpr: Math.min(maxDpr, verySlow ? 1 : slow ? 1.25 : 1.5),
    maxDpr,
    shadowTier: verySlow ? 0 : 1,
    slow,
  };
}
