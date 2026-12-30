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
  simon: { say: ['Watch me, then copy!', 'Copy what I do!'] },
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
