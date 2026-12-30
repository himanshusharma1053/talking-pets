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

// Soft clamp: like a hard limit but with a rounded knee, so follow-through
// offsets ease into their ceiling instead of kinking against it.
export function softLimit(value, most) {
  if (!Number.isFinite(value) || !(most > 0)) return 0;
  return most * Math.tanh(value / most);
}

// A hop with the full cartoon-physics arc, kept plush-small:
//   anticipation — the crouch deepens and is HELD to liftoff (it does not
//     relax back to neutral before leaving the ground);
//   stretch follows speed, not height — long on launch and on the fall,
//     near-neutral in the hang at the apex where speed is zero;
//   follow-through — landing squashes past neutral, rebounds a little
//     tall, then settles, instead of one symmetric squash pulse.
// Returns { y, squash, air, land } for progress p in 0..1, scaled by
// `height`; squash is positive when squashed flat, negative when stretched,
// `air` is 0 on the ground and 1 through the airborne stretch (for ears /
// arms to trail with), `land` is the impact pulse right after touchdown.
export function hopPose(p, height = 1) {
  const x = clampUnit(p);
  const h = Number.isFinite(height) ? Math.max(0, height) : 1;
  if (x < 0.18) { // crouch: ease in, hold the deepest point to liftoff
    return { y: 0, squash: 0.16 * smoothstep(x / 0.18), air: 0, land: 0 };
  }
  if (x > 0.88) { // touchdown: squash, small tall rebound, settle to zero
    const q = (x - 0.88) / 0.12;
    const squash = 0.2 * Math.sin(Math.PI * Math.min(1, q * 1.12)) * (1 - q * 0.35)
      - 0.045 * Math.sin(Math.PI * clampUnit((q - 0.55) / 0.45)) ** 2
      - 0.09 * (1 - smoothstep(q / 0.3)); // fall-stretch hands over to impact
    return { y: 0, squash, air: 0, land: Math.exp(-q * 4) * (q < 0.85 ? 1 : (1 - q) / 0.15) };
  }
  const air = (x - 0.18) / 0.7;
  const s = Math.sin(air * Math.PI);
  // Slight apex hang: the arc flattens near the top, peak still `height`.
  const y = h * s * (1.06 - 0.06 * s * s);
  const speed = Math.abs(Math.cos(air * Math.PI)); // 1 at launch/fall, 0 at apex
  const stretch = -(0.015 + 0.075 * speed ** 1.5);
  // The held crouch releases into the launch stretch over the first moments
  // airborne, so squash is continuous across liftoff.
  const release = smoothstep(air / 0.16);
  return { y, squash: 0.16 * (1 - release) + stretch * release, air: s, land: 0 };
}

// Frame-rate independent smoothing with a fast attack and slower release:
// a mouth snaps open on a loud syllable but closes gently, so speech does
// not look like chattering teeth. Rates are per second.
export function smoothLevel(current, target, dt, attack = 30, release = 12) {
  if (!Number.isFinite(current)) return clampUnit(target);
  if (!(dt > 0)) return current;
  const goal = Number.isFinite(target) ? target : 0;
  const wanted = goal > current ? attack : release;
  const rate = Number.isFinite(wanted) && wanted > 0 ? wanted : 12;
  return current + (goal - current) * (1 - Math.exp(-rate * Math.min(dt, 1)));
}

// How closed the eyes are, `since` seconds after a blink starts (0 = open,
// 1 = shut). A real blink is asymmetric: lids snap down fast, rest shut for
// a beat, then reopen more slowly — a symmetric sine reads as a flutter.
export function blinkAmount(since, duration = 0.16) {
  const d = Number.isFinite(duration) && duration > 0 ? duration : 0.16;
  if (!(since >= 0) || since >= d) return 0;
  const p = since / d;
  if (p < 0.38) return smoothstep(p / 0.38); // fast close
  if (p < 0.58) return 1; // brief shut hold
  return 1 - smoothstep((p - 0.58) / 0.42); // slower reopen
}

// Deterministic blink spacing: uneven 1.9–5.1s gaps with the occasional
// quick double-blink, seeded so a row of pets never blinks in unison and
// no Math.random is needed in the frame loop.
export function blinkInterval(seed, index) {
  if (seededUnit(seed, index, 41) < 0.16) return 0.24; // double-blink
  return 1.9 + seededUnit(seed, index, 42) * 3.2;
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

// One dance beat. The drum lands every 0.5s (sounds.js dance cue), so the
// bounce is DOWN on the beat — landing squash on the drum — and hangs in
// the air between beats, peaking on the shaker. `t` is seconds; the default
// tempo is 2 beats/s of bounce, one full side-to-side sway per second.
// Both curves are shaped, not raw sines: the bounce flattens at the top
// (hang time) and leaves the floor snappily; the sway holds each extreme
// a moment (weight settled on one foot) and crosses centre faster.
export function groove(t, beatsPerSecond = 2) {
  const tempo = Number.isFinite(beatsPerSecond) && beatsPerSecond > 0 ? beatsPerSecond : 2;
  const phase = (Number.isFinite(t) ? t : 0) * tempo * Math.PI;
  const raw = Math.abs(Math.sin(phase));
  const swayRaw = Math.sin(phase / 2);
  return {
    bounce: raw * (1.14 - 0.14 * raw * raw),
    sway: swayRaw * (1.07 - 0.07 * swayRaw * swayRaw),
    lean: Math.cos(phase / 2),
  };
}

// Lip-sync mouth shape for an openness 0..1: quiet speech is a wide
// smile-open, mid is a plain open mouth, loud rounds into an "O".
// Every channel is continuous in `open` (no step where the shape family
// changes), and the jaw follows an envelope — quiet syllables barely drop
// it, loud ones drop it fully — instead of flapping in proportion.
// Also reports tongue/teeth/round amounts 0..1 so they can scale in
// smoothly rather than popping at a threshold.
export function mouthShape(open, out = {}) {
  const o = clampUnit(open);
  const round = smoothstep((o - 0.5) / 0.5);
  out.wide = (0.88 + 0.25 * smoothstep(o / 0.45)) * (1 - round) + 0.8 * round;
  out.tall = Math.max(0.12, o * (1 + 0.12 * smoothstep((o - 0.55) / 0.45)));
  out.jaw = 0.075 * o ** 1.2;
  out.round = round;
  out.tongue = smoothstep((o - 0.14) / 0.45);
  out.teeth = smoothstep((o - 0.22) / 0.5);
  return out;
}


// ---------- Procedural morphs, visemes & secondary motion (pure) ----------
// The sculpt skin has no blendshapes: its only face inputs are the jaw /
// mouth / eyelid channels sculpt.js reads from the springs, plus the
// head/ear/arm/tail joints and their scales. So every "morph" below is a
// small, bounded joint/scale offset the view can apply to ANY pet —
// sculpted or primitive — with per-pet gains so a bunny's ears, a fox's
// tail and a panda's round cheeks do not all move like a dog's.
// Gains are multipliers around 1; stiffness is rad/s, damping a ratio
// (<1 overshoots and settles, which is what reads as soft tissue).
export const PET_ANIMATION_PROFILES = Object.freeze({
  dog:     { earFlop: 1.35, earStiffness: 7.5,  earDamping: 0.42, tailWag: 1.3,  tailLag: 0.55, armLag: 1.05, cheek: 1.05, jaw: 1.0,  brow: 1.1,  smile: 1.1,  squash: 1.0 },
  cat:     { earFlop: 0.55, earStiffness: 16,   earDamping: 0.62, tailWag: 0.8,  tailLag: 0.9,  armLag: 0.85, cheek: 1.0,  jaw: 1.0, brow: 0.8,  smile: 0.9,  squash: 0.9 },
  bunny:   { earFlop: 1.6,  earStiffness: 5.5,  earDamping: 0.38, tailWag: 0.35, tailLag: 0.4,  armLag: 0.9,  cheek: 1.15, jaw: 1.0,  brow: 0.9,  smile: 1.05, squash: 1.1 },
  panda:   { earFlop: 0.3,  earStiffness: 18,   earDamping: 0.7,  tailWag: 0.3,  tailLag: 0.35, armLag: 0.75, cheek: 1.3,  jaw: 1.0,  brow: 0.7,  smile: 1.0,  squash: 1.25 },
  fox:     { earFlop: 0.8,  earStiffness: 12,   earDamping: 0.52, tailWag: 1.45, tailLag: 1.15, armLag: 0.95, cheek: 1.2,  jaw: 1.0, brow: 1.0,  smile: 1.05, squash: 0.95 },
  tangelo: { earFlop: 0.6,  earStiffness: 15,   earDamping: 0.6,  tailWag: 0.9,  tailLag: 0.95, armLag: 0.9,  cheek: 1.1,  jaw: 1.0, brow: 0.85, smile: 1.0,  squash: 0.95 },
});
export const SCULPT_ANIMATION_PETS = Object.freeze(Object.keys(PET_ANIMATION_PROFILES));
const DEFAULT_PROFILE = Object.freeze({
  earFlop: 0.9, earStiffness: 11, earDamping: 0.55, tailWag: 1, tailLag: 0.7,
  armLag: 1, cheek: 1, jaw: 1, brow: 1, smile: 1, squash: 1,
});
export const animationProfile = (petId) => PET_ANIMATION_PROFILES[petId] ?? DEFAULT_PROFILE;

// Talk envelope: fast attack / slower release (smoothLevel) plus an
// onset accent and a decaying peak, so a syllable that STARTS lifts the
// brows/cheeks once instead of the face tracking raw loudness like a
// VU meter. `state` is caller-owned scratch, mutated in place; the
// viseme phase only advances while there is voice, so silence never
// cycles mouth shapes on its own.
export function createTalkEnvelope() {
  return { level: 0, peak: 0, onset: 0, phase: 0, talking: 0 };
}
export function talkEnvelope(state, level, dt) {
  const s = state ?? createTalkEnvelope();
  const step = Number.isFinite(dt) ? Math.min(0.1, Math.max(0, dt)) : 0;
  const raw = clampUnit(level);
  const before = s.level;
  s.level = smoothLevel(s.level, raw, step, 34, 11);
  // Onset = how much louder this frame got, decaying over ~180ms.
  s.onset = Math.max(s.onset * Math.exp(-step * 5.5), clampUnit((s.level - before) * 6));
  s.peak = Math.max(s.level, s.peak * Math.exp(-step * 1.8));
  s.talking = smoothLevel(s.talking, raw > 0.04 ? 1 : 0, step, 18, 6);
  if (step > 0) s.phase += step * (3.2 + s.level * 7.5) * s.talking;
  return s;
}

// Pseudo-visemes from the envelope alone (no phoneme stream exists):
// three shape families — wide (ee/eh), open (ah), round (oo/oh) —
// cross-faded on incommensurate rhythms while talking, with loudness
// biasing toward open/round and quiet speech staying wide. Every
// channel is continuous in level and phase; at level 0 the jaw is shut
// and only the resting smile remains. `phase` comes from talkEnvelope
// (or age in seconds for a stateless caller).
export function visemePose(level, phase = 0, { petId = null, smile = 0.25 } = {}, out = {}) {
  const profile = animationProfile(petId);
  const o = clampUnit(level);
  const t = Number.isFinite(phase) ? phase : 0;
  const restSmile = clampUnit(smile);
  // Family weights: two slow rhythms so the sequence never visibly loops.
  const swing = Math.sin(t * 1.45) * 0.62 + Math.sin(t * 2.85 + 1.3) * 0.38; // -1..1
  const roundW = smoothstep((swing - 0.05) / 0.9) * smoothstep((o - 0.18) / 0.55);
  const wideW = smoothstep((-swing - 0.05) / 0.9) * (1 - o * 0.45);
  const openW = Math.max(0, 1 - roundW - wideW);
  const shape = mouthShape(o, out.shape ?? (out.shape = {}));
  out.open = o;
  out.wideWeight = wideW; out.openWeight = openW; out.roundWeight = roundW;
  // Jaw is the sculpt's real joint: quiet syllables barely drop it,
  // round shapes drop it less than open ones at the same loudness.
  // Narrow family factor (0.88..1.0): round shapes drop the jaw a
  // little less than open ones, but opening stays consistent pet to
  // pet and syllable to syllable — the jaw joint really deforms the
  // chin/muzzle skin, it is not a mouth decal scaling on its own.
  out.jaw = clampUnit((o ** 1.15) * (0.88 + 0.12 * openW + 0.05 * wideW) * profile.jaw);
  out.wide = Math.max(0.55, shape.wide * (1 + wideW * 0.22 - roundW * 0.3));
  out.tall = Math.max(0.1, shape.tall * (1 + openW * 0.16 - wideW * 0.28));
  out.round = clampUnit(shape.round * 0.55 + roundW * 0.65);
  // Smile survives quiet speech, is pulled open (not erased) when loud;
  // cheeks and brows ride the smile + loudness, lids squint a touch.
  out.smile = clampUnit(restSmile * (1 - o * 0.55) + wideW * o * 0.35) * profile.smile;
  out.cheek = 1 + (out.smile * 0.16 + o * 0.1) * profile.cheek;
  out.cheekLift = (out.smile * 0.035 + o * 0.012) * profile.cheek;
  out.brow = (o * 0.4 + wideW * o * 0.18) * profile.brow;
  out.browTilt = -roundW * o * 0.22 * profile.brow;
  out.squint = clampUnit(out.smile * 0.32 + o * 0.08);
  out.nose = 1 + roundW * o * 0.07; // nose wrinkles into round shapes
  return out;
}

// One expression-morph frame from the view's smoothed channels. This is
// the single place blink, lid heaviness, smile-squint, cheek puff and
// brow lift are combined, and it also derives the three values the
// sculpt face can actually receive (sculptOpen / sculptEyes /
// sculptEyeSize): sculpt.js reads only mouth/eyes/eyeSize/pupils, so
// jaw, blink+lid+squint and brow-lid-retraction are encoded into those
// channels instead of being silently dropped on sculpted pets.
export function morphPose(channels = {}, out = {}) {
  const profile = animationProfile(channels.petId);
  const mouth = clampUnit(channels.mouth);
  const smile = clampUnit(channels.smile) * profile.smile;
  const blink = clampUnit(channels.blink); // 1 = shut
  const lid = clampUnit(channels.lid);
  const cheekIn = Number.isFinite(channels.cheek) ? channels.cheek : 1;
  const brow = Number.isFinite(channels.brow) ? channels.brow : 0;
  const jaw = clampUnit(Number.isFinite(channels.jaw) ? channels.jaw : mouth ** 1.25 * profile.jaw);
  out.jaw = jaw;
  out.smile = smile;
  out.blink = blink;
  // Lids: blink wins outright; mood lid and smile-squint layer under it.
  out.lidClose = clamp01Morph(Math.max(blink, lid * 0.85, smile * 0.3, clampUnit(channels.squint) * 0.55));
  out.eyeSquint = clamp01Morph(Math.max(blink * 0.9, smile * 0.38, lid * 0.5));
  out.cheekScale = Math.min(1.6, Math.max(0.8, cheekIn)) * (1 + smile * 0.05 * profile.cheek);
  out.cheekLift = (smile * 0.04 + mouth * 0.015) * profile.cheek;
  out.cheekOut = smile * 0.035 * profile.cheek; // smile pushes cheeks out
  out.browLift = brow * 0.075 * profile.brow;
  out.browTilt = (Number.isFinite(channels.browTilt) ? channels.browTilt : 0) * profile.brow;
  // Head-joint scale morph: cheeks puff the whole head a percent or two
  // (the only cheek geometry a sculpt exposes), wide visemes widen it,
  // round visemes narrow/lengthen it. Kept tiny — past ~3% it reads as
  // the skull deforming, not expression.
  const wide = clampUnit(channels.wideWeight);
  const round = clampUnit(channels.roundWeight);
  out.headScaleX = 1 + Math.min(0.04, (smile * 0.024 + wide * mouth * 0.02 + jaw * 0.012) * profile.cheek) - round * mouth * 0.012;
  out.headScaleY = 1 - smile * 0.01 + round * mouth * 0.012 - jaw * 0.01;
  // Muzzle travel with the jaw: the whole lower face drops and pushes
  // a touch forward as the jaw opens (head-joint offset, so sculpt
  // chin skin, mouth and cheeks all move together, not just a decal).
  out.muzzleY = -jaw * 0.035;
  out.muzzleZ = jaw * 0.02 + round * mouth * 0.015;
  out.noseScale = Number.isFinite(channels.nose) ? Math.min(1.15, Math.max(0.9, channels.nose)) : 1;
  // Sculpt encodings (see header): jaw drives mouth/jaw joint, but a
  // resting smile must stay a smile, so a shut jaw stays under the
  // sculpt's open-mouth threshold no matter the smile.
  out.sculptOpen = jaw <= 0.02 ? Math.min(mouth, 0.07) : clampUnit(0.08 + jaw * 0.92);
  out.sculptEyes = clamp01Morph((1 - blink) * (1 - Math.max(lid * 0.8, smile * 0.26)));
  const eyeSize = Number.isFinite(channels.eyeSize) ? channels.eyeSize : 1;
  out.sculptEyeSize = Math.min(1.35, Math.max(0.8,
    eyeSize + Math.max(0, brow) * 0.07 * profile.brow - smile * 0.025));
  return out;
}
const clamp01Morph = (v) => (Number.isFinite(v) ? Math.min(1, Math.max(0, v)) : 0);

// Volume-preserving squash scales. squash > 0 = squashed flat (poke /
// landing / dance beat), < 0 = stretched tall (launch / hang). The
// sideways bulge is the square-root reciprocal of the height change so
// the pet neither gains nor loses volume; head and torso counter-scale
// a beat smaller so the squash travels through the body instead of the
// whole pet scaling as one rigid jelly block.
export function squashScales(squash, { petId = null } = {}, out = {}) {
  const profile = animationProfile(petId);
  const s = Math.max(-0.22, Math.min(0.3, (Number.isFinite(squash) ? squash : 0) * profile.squash));
  out.y = 1 - s;
  out.x = 1 / Math.sqrt(out.y);
  out.z = out.x;
  out.headX = 1 + (out.x - 1) * 0.45;
  out.headY = 1 - s * 0.45;
  out.torsoX = 1 + (out.x - 1) * 1.25;
  out.torsoY = 1 - s * 0.7;
  out.earY = 1 - s * 0.35; // ears stretch/squash with the body, less
  return out;
}

// Secondary motion: ears, tail and arms as damped springs chasing
// velocity-derived targets, per pet. This is the follow-through layer —
// parts trail the motion that caused them, overshoot a little, and
// settle — replacing a purely proportional lag, which can never
// overshoot or ring after a landing. State is caller-owned scratch.
const SECONDARY_CHANNELS = ['earLx', 'earLz', 'earRx', 'earRz', 'tailRx', 'tailRz', 'armLx', 'armLz', 'armRx', 'armRz', 'cheekY'];
export function createSecondaryState() {
  const state = {};
  for (const key of SECONDARY_CHANNELS) state[key] = { x: 0, v: 0 };
  state.out = {};
  return state;
}
function springStep(spring, target, dt, stiffness, damping, limit) {
  const steps = Math.max(1, Math.ceil(dt / 0.008));
  const h = dt / steps;
  for (let i = 0; i < steps; i++) {
    spring.v += (stiffness * stiffness * (target - spring.x)
      - 2 * damping * stiffness * spring.v) * h;
    spring.x += spring.v * h;
  }
  if (!Number.isFinite(spring.x) || !Number.isFinite(spring.v)) { spring.x = 0; spring.v = 0; }
  spring.x = Math.max(-limit, Math.min(limit, spring.x));
  return spring.x;
}
// drive: { rise, slide, headRzVel, headRyVel, squashVel, wagPhase, wag,
//          armLVel, armRVel, reducedMotion } — velocities of the primary
// pose springs. Returns state.out with one offset per channel.
export function stepSecondary(state, drive = {}, dt, petId = null) {
  const s = state ?? createSecondaryState();
  const profile = animationProfile(petId);
  const step = Number.isFinite(dt) ? Math.min(0.05, Math.max(0, dt)) : 0;
  const amp = drive.reducedMotion ? 0.35 : 1;
  const num = (v) => (Number.isFinite(v) ? v : 0);
  const rise = num(drive.rise); const slide = num(drive.slide);
  const headRzVel = num(drive.headRzVel); const headRyVel = num(drive.headRyVel);
  const wag = Math.max(0, Math.min(6, num(drive.wag)));
  const wagPhase = num(drive.wagPhase);
  const flop = profile.earFlop * amp;
  // Ears trail vertical + head motion; left/right targets differ a
  // touch (phase + gain) so they never move as a stamped pair.
  const earBaseX = softLimit(rise * 0.05, 0.42) * flop;
  const earBaseZ = softLimit(-(headRzVel * 0.09 + slide * 0.045), 0.4) * flop;
  const earYaw = softLimit(-headRyVel * 0.05, 0.25) * flop;
  // Tail: wag sine delayed by the pet's tailLag (a fox tail arrives
  // late), plus velocity trail. Amplitude follows wag enthusiasm.
  const tailSwing = Math.sin(wagPhase - profile.tailLag) * 0.16
    * Math.min(1.6, wag * 0.55) * profile.tailWag * amp;
  const targets = {
    earLx: earBaseX + earYaw,
    earLz: earBaseZ - Math.sin(wagPhase * 0.5) * 0.012 * flop,
    earRx: (earBaseX - earYaw) * 0.92,
    earRz: earBaseZ * 0.92 + Math.cos(wagPhase * 0.5) * 0.012 * flop,
    tailRx: softLimit(-rise * 0.055, 0.42) * amp + Math.cos(wagPhase - profile.tailLag) * 0.05 * profile.tailWag * amp,
    tailRz: tailSwing + softLimit(-slide * 0.05, 0.28) * amp,
    armLx: softLimit(-rise * 0.045 - num(drive.armLVel) * 0.02, 0.38) * profile.armLag * amp,
    armLz: softLimit(slide * 0.04 + rise * 0.02, 0.3) * profile.armLag * amp,
    armRx: softLimit(-rise * 0.045 - num(drive.armRVel) * 0.02, 0.38) * profile.armLag * amp,
    armRz: softLimit(-slide * 0.04 - rise * 0.02, 0.3) * profile.armLag * amp,
    cheekY: softLimit(-rise * 0.018 - num(drive.squashVel) * 0.01, 0.06) * profile.cheek * amp,
  };
  const earK = profile.earStiffness; const earD = profile.earDamping;
  const tailK = Math.max(4.5, 10 - profile.tailLag * 4);
  const limits = { earLx: 0.5, earLz: 0.48, earRx: 0.5, earRz: 0.48, tailRx: 0.5, tailRz: 0.55, armLx: 0.45, armLz: 0.38, armRx: 0.45, armRz: 0.38, cheekY: 0.07 };
  for (const key of SECONDARY_CHANNELS) {
    const isEar = key.startsWith('ear');
    const isTail = key.startsWith('tail');
    s.out[key] = step > 0
      ? springStep(s[key], targets[key], step,
        isEar ? earK : isTail ? tailK : key === 'cheekY' ? 13 : 10.5,
        isEar ? earD : isTail ? 0.5 : 0.55, limits[key])
      : s[key].x;
  }
  // Ear stretch from its own spring velocity (secondary squash).
  s.out.earStretchL = 1 + Math.max(-0.06, Math.min(0.09, Math.abs(s.earLx.v) * 0.02 * flop));
  s.out.earStretchR = 1 + Math.max(-0.06, Math.min(0.09, Math.abs(s.earRx.v) * 0.02 * flop));
  return s.out;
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
// offsets (never absolute pose) so it layers over mood + idle. `ear` and
// `tail` are secondary-motion offsets (lag/wag boosts) for the view to add
// to its ear/tail springs; every kind starts and ends at all-zero so it can
// interrupt idle without a pop.
export const SURPRISES = { peekaboo: 1.6, sneeze: 1.15, hiccup: 1.2, yawn: 1.9, wiggle: 1.4, stretch: 1.8 };
export function surprisePose(kind, age, out = {}) {
  out.armCover = 0; out.headPitch = 0; out.headTilt = 0; out.squash = 0;
  out.mouth = 0; out.lid = 0; out.brow = 0; out.y = 0; out.eyeSize = 0;
  out.ear = 0; out.tail = 0;
  const duration = SURPRISES[kind];
  if (!duration || !(age >= 0) || age >= duration) return out;
  const p = age / duration;
  if (kind === 'peekaboo') { // paws cover the eyes, crouch gathers, then — boo
    const cover = p < 0.42 ? envelope(p / 0.42, 0.55, 0.05) : Math.max(0, 1 - (p - 0.42) / 0.14);
    const boo = p >= 0.42 ? envelope((p - 0.42) / 0.58, 0.18, 0.55) : 0;
    out.armCover = cover;
    out.lid = cover * 0.9;
    out.brow = boo * 0.9;
    out.eyeSize = boo * 0.16;
    out.mouth = boo * 0.55;
    out.y = boo * 0.12;
    // Anticipation crouch while hidden, stretch as it springs up, then a
    // damped head wobble (follow-through) instead of one smooth tilt.
    out.squash = cover * 0.05 - boo * 0.04;
    out.headTilt = p < 0.42
      ? Math.sin(p * Math.PI) * 0.06
      : Math.sin((p - 0.42) * 16) * 0.07 * Math.exp(-(p - 0.42) * 5);
    out.ear = -boo * 0.2; // ears fly back on the reveal
    out.tail = boo * 0.8; // wag burst
  } else if (kind === 'sneeze') { // long inhale (anticipation), sharp sneeze, settle
    if (p < 0.48) {
      const k = envelope(p / 0.48, 0.7, 0.02);
      out.headPitch = -0.24 * k; out.squash = -0.035 * k; out.lid = 0.75 * k; out.brow = 0.4 * k; out.mouth = 0.18 * k;
      out.ear = 0.12 * k; // ears creep up with the inhale
    } else {
      const u = p - 0.48;
      const k = Math.exp(-u * 7) * envelope(p, 0.02, 0.12); // fade fully out by the end
      // Head overshoots forward, rocks back past neutral once, settles.
      out.headPitch = 0.34 * k * Math.cos(u * 9);
      out.squash = 0.07 * k; out.lid = k; out.mouth = 0.75 * k; out.y = 0.05 * k;
      out.ear = -0.3 * k; // ears blown back, trailing the head
      out.tail = 0.4 * k;
    }
  } else if (kind === 'hiccup') { // two small involuntary hops, second weaker
    for (const [at, strength] of [[0.18, 1], [0.58, 0.7]]) {
      const k = Math.exp(-Math.abs(p - at) * 16) * strength * envelope(p, 0.05, 0.06);
      out.y += 0.09 * k; out.squash += 0.05 * k; out.mouth = Math.max(out.mouth, 0.4 * k);
      out.brow = Math.max(out.brow, 0.55 * k); out.eyeSize = Math.max(out.eyeSize, 0.1 * k);
      out.ear = Math.max(out.ear, 0.18 * k); // ears pop up with each hic
    }
    out.headPitch = -0.05 * envelope(p, 0.2, 0.3);
    out.tail = 0.3 * envelope(p, 0.25, 0.4);
  } else if (kind === 'yawn') { // slow wide mouth, heavy lids, one paw rises
    const k = envelope(p, 0.38, 0.38);
    out.mouth = 0.92 * k; out.lid = 0.8 * k; out.headPitch = -0.13 * k;
    out.armCover = 0.45 * k; out.squash = -0.03 * k; out.brow = -0.25 * k;
    out.headTilt = 0.05 * k * Math.sin(p * Math.PI * 2); // sleepy sway
    out.ear = 0.15 * k; // ears droop with the yawn
  } else if (kind === 'wiggle') { // happy bottom-wiggle: gathers, shakes, hops
    const gather = envelope(p, 0.3, 0.45);
    const shake = Math.sin(p * Math.PI * 10) * gather;
    out.headTilt = shake * 0.09;
    out.squash = 0.045 * gather + Math.abs(Math.sin(p * Math.PI * 5)) * 0.02 * gather;
    out.y = p > 0.68 ? Math.sin(((p - 0.68) / 0.32) * Math.PI) * 0.1 : 0; // release hop
    out.mouth = 0.45 * gather; out.brow = 0.4 * gather; out.eyeSize = 0.06 * gather;
    out.lid = 0.35 * gather; // happy squeezed eyes
    out.tail = 0.95 * gather; // the tail does most of the wiggling
    out.ear = shake * 0.12;
  } else if (kind === 'stretch') { // big slow stretch tall, then melt back down
    const k = envelope(p, 0.42, 0.42);
    out.squash = -0.09 * k; // stretched tall
    out.y = 0.05 * k;
    out.headPitch = -0.16 * k; out.headTilt = 0.07 * k;
    out.lid = 0.65 * k; out.mouth = 0.3 * k; out.brow = 0.2 * k;
    out.ear = -0.18 * k; // ears reach up too
    out.tail = 0.25 * k;
  }
  return out;
}

// ---------- Whole-body poses (pure; field names mirror the view's pose
// targets so the 3D view can adopt them field-for-field) ----------
// Reduced motion never freezes the pet: breathing, blinking and expression
// stay, decorative travel/spin/shake turn right down ("calm-alive").
export const motionScale = (reducedMotion) => (reducedMotion ? 0.22 : 1);

// Idle life: breathing (quicker inhale, slower settle), weight shifting,
// a wandering gaze/head on incommensurate rhythms so it never visibly
// loops, arms swaying out of phase, tail enthusiasm coming and going, and
// an occasional one-ear twitch on a seeded schedule. `seed` offsets every
// rhythm per pet. Additive/absolute fields match the view's idle targets.
export function idlePose(time, { seed = 0, reducedMotion = false, wag = 1 } = {}, out = {}) {
  const t = Number.isFinite(time) ? time : 0;
  const motion = motionScale(reducedMotion);
  const s = Number.isFinite(seed) ? seed : 0;
  const breath = (Math.sin(t * 2.1 + s) + 0.35 * Math.sin(t * 4.2 + 0.7 + s)) / 1.35;
  out.breath = breath;
  // Breathing survives reduced motion at a little over half strength.
  out.squash = breath * 0.011 * (reducedMotion ? 0.6 : 1);
  out.x = Math.sin(t * 0.45 + s * 1.7) * 0.035 * motion; // shifting its weight
  out.rz = Math.sin(t * 0.7 + s) * 0.02 * motion;
  out.headRy = (Math.sin(t * 0.53 + s * 2.3) * 0.06 + Math.sin(t * 1.31 + s) * 0.025) * motion;
  out.headRz = Math.sin(t * 0.41 + s * 3.1) * 0.035 * motion;
  out.headRx = Math.sin(t * 0.37 + s * 1.3) * 0.02 * motion;
  out.headY = breath * 0.012 * (reducedMotion ? 0.6 : 1);
  out.armL = -0.35 + Math.sin(t * 1.05 + s) * 0.05 * motion;
  out.armR = 0.35 + Math.sin(t * 1.05 + Math.PI + s) * 0.05 * motion;
  out.ears = Math.sin(t * 1.7 + s * 2.9) * 0.03 * motion;
  // One-ear twitch: seeded period, alternating ear, none under reduced motion.
  const period = 6 + seededUnit(s, 7, 43) * 3;
  const cycle = Math.floor((t + s * 2.7) / period);
  const phase = (t + s * 2.7) % period;
  out.earTwitch = !reducedMotion && phase < 0.38 ? Math.sin((phase / 0.38) * Math.PI) * 0.16 : 0;
  out.earSide = cycle % 2 === 0 ? 0 : 1;
  out.pupilX = (Math.sin(t * 0.61 + s * 4.1) * 0.02 + Math.sin(t * 1.73 + s) * 0.008) * motion;
  out.pupilY = Math.sin(t * 0.83 + s * 2.2) * 0.012 * motion;
  const wagBase = Number.isFinite(wag) && wag > 0 ? wag : 1;
  out.wag = wagBase * (0.85 + 0.35 * Math.sin(t * 0.37 + s)) * (reducedMotion ? 0.55 : 1);
  return out;
}

// Follow-through from body velocity: ears, tail, cheeks, arms and head all
// trail the motion that caused them, soft-limited so a hard landing bends
// them to a ceiling instead of snapping against a hard clamp.
export function lagPose(rise = 0, slide = 0, out = {}) {
  const r = Number.isFinite(rise) ? rise : 0;
  const v = Number.isFinite(slide) ? slide : 0;
  out.earX = softLimit(r * 0.045, 0.4);
  out.tailRx = softLimit(-r * 0.05, 0.4);
  out.tailRz = softLimit(-v * 0.05, 0.25);
  out.tailX = softLimit(-v * 0.04, 0.12);
  out.cheekY = softLimit(-r * 0.02, 0.06);
  out.armLift = softLimit(-r * 0.05, 0.4);
  out.headRx = softLimit(r * 0.03, 0.15);
  out.headRz = softLimit(-v * 0.05, 0.2);
  return out;
}

// Poke reactions as pure poses (durations from REACTIONS): a duck/shake for
// the head, a wriggling giggle for the belly, hopPose leaps for tail/feet,
// a decaying spiral for dizzy, repeated hops for cheer. Expression channels
// (mouth/eyes) are not motion-scaled; travel and shake are.
export function pokePose(zone, age, { reducedMotion = false } = {}, out = {}) {
  out.y = 0; out.x = 0; out.rz = 0; out.squash = 0;
  out.headRx = 0; out.headRy = 0; out.headRz = 0; out.headY = 0;
  out.armL = -0.35; out.armR = 0.35; out.mouth = 0; out.eyeSize = 1;
  out.eyes = 1; out.wag = 1; out.ears = 0; out.tail = 0; out.brow = 0; out.lid = 0;
  out.smile = 0; out.cheek = 1; out.jaw = 0;
  const reaction = REACTIONS[zone];
  const duration = reaction ? reaction.ms / 1000 : 0;
  if (!duration || !(age >= 0) || age >= duration) return out;
  const t = age;
  const motion = motionScale(reducedMotion);
  const amp = 0.3 + 0.7 * motion; // reduced pokes still read, just smaller
  if (zone === 'head') {
    const duck = t < 0.1 ? Math.sin((t / 0.1) * Math.PI) : 0;
    const shakeAge = Math.max(0, t - 0.06);
    const shake = Math.sin(shakeAge * 26) * Math.exp(-shakeAge * 3.2);
    out.squash = duck * 0.12;
    out.headY = -duck * 0.08;
    out.headRx = duck * 0.18;
    out.headRy = shake * 0.62 * amp;
    out.ears = -shake * 0.22 * amp; // ears trail the shake, opposite phase
    out.eyeSize = 1 + duck * 0.25;
    out.eyes = t < 0.45 ? 0.08 : 1;
    out.mouth = 0.6; out.brow = 0.5 * duck; out.jaw = 0.55; out.cheek = 1.08;
    out.armL = -1.15; out.armR = 1.15;
  } else if (zone === 'belly') {
    const k = envelope(t / duration, 0.08, 0.35);
    out.eyes = 0.08; out.mouth = 0.8 * k; out.lid = 0.5 * k;
    out.smile = 0.9 * k; out.cheek = 1 + 0.28 * k; out.jaw = 0.6 * k; out.brow = 0.3 * k;
    out.squash = Math.sin(t * 30) * 0.05 * k * amp;
    out.headRz = Math.sin(t * 15) * 0.05 * k * amp;
    out.rz = Math.sin(t * 13) * 0.07 * k * motion;
    out.x = Math.sin(t * 9) * 0.05 * k * motion;
    out.armL = -1.1 + Math.sin(t * 18) * 0.3 * k * motion;
    out.armR = 1.1 + Math.sin(t * 18 + Math.PI) * 0.3 * k * motion;
    out.wag = 1 + 2.5 * k; out.tail = 0.7 * k; out.ears = Math.sin(t * 18 - 1) * 0.1 * k * motion;
  } else if (zone === 'tail' || zone === 'feet' || zone === 'cheer') {
    const hop = zone === 'tail'
      ? hopPose(t / 0.95, 0.95 * amp)
      : hopPose((t % (zone === 'feet' ? 0.4 : 0.55)) / (zone === 'feet' ? 0.4 : 0.55), (zone === 'feet' ? 0.5 : 0.42) * amp);
    out.y = hop.y; out.squash = hop.squash;
    out.ears = -hop.air * 0.25 * amp + hop.land * 0.18; // trail up, flop on landing
    out.tail = hop.air * 0.5;
    out.armL = -(zone === 'tail' ? 2.4 : 1.5) - hop.y * 0.5;
    out.armR = (zone === 'tail' ? 2.4 : 1.5) + hop.y * 0.5;
    out.mouth = zone === 'cheer' ? 0.9 : zone === 'tail' ? 1 : 0.55;
    out.smile = zone === 'cheer' ? 1 : zone === 'feet' ? 0.7 : 0.15;
    out.cheek = zone === 'tail' ? 1.05 : 1.25; out.jaw = out.mouth * 0.85;
    out.brow = zone === 'tail' ? 0.7 : 0.35; out.lid = zone === 'cheer' ? 0.45 : 0.1;
    out.eyeSize = zone === 'tail' ? 1.35 : 1.1;
    out.eyes = zone === 'cheer' || hop.y > 0.3 ? 0.08 : 1;
    out.headRx = zone === 'tail' ? -0.18 * envelope(t / 0.95, 0.3, 0.4) : 0;
    out.headRz = zone === 'feet' ? Math.sin(t * 8) * 0.08 * motion : 0;
    out.wag = zone === 'feet' ? 3 : 5;
  } else if (zone === 'dizzy') {
    const spin = amp * envelope(t / duration, 0.12, 0.45);
    const a = t * (3 + 5 * spin);
    out.headRx = Math.sin(a) * 0.24 * spin;
    out.headRz = Math.cos(a) * 0.3 * spin;
    out.headRy = Math.sin(a * 0.5) * 0.25 * spin;
    out.headY = Math.sin(a * 2) * 0.03 * spin;
    out.rz = Math.sin(t * 3.1) * 0.1 * spin;
    out.x = Math.sin(t * 2.2) * 0.09 * spin;
    out.eyes = 0.45 + 0.55 * Math.abs(Math.sin(t * 2.6));
    out.eyeSize = 1.12; out.mouth = 0.35; out.lid = 0.4 * spin;
    out.smile = 0.25; out.cheek = 1.08; out.jaw = 0.3; out.brow = 0.45 * spin;
    out.armL = -0.9 + Math.sin(a) * 0.35 * spin;
    out.armR = 0.9 + Math.cos(a) * 0.35 * spin;
    out.ears = Math.sin(a - 1.2) * 0.2 * spin; // ears lag the spiral
    out.wag = 0.4;
  }
  return out;
}

// Dance pose on the groove: landing squash pulses on the drum beat (with a
// gather just before it), stretch in the hang, arms/head/ears lagging the
// bounce by a fraction of a beat, and the final eased spin in the last
// second (never under reduced motion, where the groove itself shrinks).
export function dancePose(age, { reducedMotion = false } = {}, out = {}) {
  const t = Number.isFinite(age) && age > 0 ? age : 0;
  const motion = motionScale(reducedMotion);
  const amp = 0.25 + 0.75 * motion;
  const g = groove(t);
  const beat = (t * 2) % 1; // 0 on the drum
  const landPulse = (0.5 + 0.5 * Math.cos(beat * Math.PI * 2)) ** 3;
  out.y = g.bounce * 0.3 * amp;
  out.x = g.sway * 0.22 * amp;
  out.rz = g.lean * 0.1 * amp;
  out.squash = (0.1 * landPulse - 0.035 * g.bounce) * amp;
  out.ry = t > 4 && !reducedMotion ? easeInOut(t - 4) * Math.PI * 2 : g.sway * 0.55 * amp;
  out.headRz = Math.sin(t * Math.PI * 2 - 0.5) * 0.2 * amp; // head lags the sway
  out.headY = g.bounce * 0.05 * amp;
  out.headRx = -0.08 + g.bounce * 0.1;
  out.armL = -2.2 + Math.sin(t * Math.PI * 4 - 0.6) * 0.55 * amp;
  out.armR = 2.2 + Math.sin(t * Math.PI * 4 + Math.PI - 0.6) * 0.55 * amp;
  out.ears = Math.sin(t * Math.PI * 4 - 1.3) * 0.16 * amp; // ears flop last
  out.tail = 0.6 * amp;
  out.wag = reducedMotion ? 1.6 : 4;
  out.eyesClosed = smoothstep((g.bounce - 0.82) / 0.18); // bliss at the hang
  out.mouth = 0.55;
  // Face joins the groove: smile/cheeks swell in the hang, brows lift
  // on the landing, jaw bounces a fraction behind the body.
  out.smile = 0.55 + g.bounce * 0.4;
  out.cheek = 1.12 + g.bounce * 0.14;
  out.brow = 0.25 + landPulse * 0.35;
  out.lid = out.eyesClosed * 0.5;
  out.jaw = 0.3 + Math.sin(t * Math.PI * 4 - 0.9) * 0.12 * amp;
  return out;
}

// Trampoline pose, one CUES.bounce cycle per boing: contact (squash + mat
// dip) lands exactly on the cue, launch/fall stretch, apex hang, arms and
// ears trailing, a full spin on every other bounce. `y` is height above the
// mat's rest surface and dips slightly negative while the mat is loaded;
// `mat` is the dip amount 0..1 for the view to sink the mat by.
export function trampolinePose(age, { reducedMotion = false } = {}, out = {}) {
  const t = Number.isFinite(age) && age > 0 ? age : 0;
  const count = Math.floor(t / CUES.bounce);
  const p = (t / CUES.bounce) % 1;
  const amp = reducedMotion ? 0.45 : 1;
  const s = Math.sin(p * Math.PI);
  const mat = (0.5 + 0.5 * Math.cos(p * Math.PI * 2)) ** 8; // narrow contact pulse
  const speed = Math.abs(Math.cos(p * Math.PI));
  out.mat = mat;
  out.y = 0.75 * amp * s * (1.06 - 0.06 * s * s) - 0.12 * mat * amp;
  out.squash = (0.17 * mat - 0.07 * speed ** 1.5 * (1 - mat)) * (reducedMotion ? 0.6 : 1);
  out.ry = reducedMotion ? 0 : (Math.floor(count / 2) + (count % 2 ? easeInOut(p) : 0)) * Math.PI * 2;
  out.armL = -2.3 + Math.sin(p * Math.PI * 2 - 1.1) * 0.35 * amp;
  out.armR = 2.3 - Math.sin(p * Math.PI * 2 - 1.1) * 0.35 * amp;
  out.headRx = -0.12 * s + 0.1 * mat; // looks up in the hang, tucks on contact
  out.ears = Math.sin(p * Math.PI * 2 - 1.4) * 0.22 * amp;
  out.tail = s * 0.5;
  out.wag = reducedMotion ? 1.4 : 3.5;
  out.mouth = 0.7;
  out.smile = 0.5 + s * 0.45; out.cheek = 1.1 + s * 0.15;
  out.brow = 0.3 + mat * 0.4; out.jaw = 0.45 + s * 0.25; out.lid = mat * 0.3;
  out.eyeSize = 1.1;
  return out;
}

// Talking pose from a smoothed voice level 0..1: jaw/mouth shape plus the
// body joining in — nods into loud syllables, stretches up to project,
// cheeks lift, arms gesture in proportion. Quiet speech stays mostly face.
export function talkPose(level, age = 0, out = {}, options = {}) {
  const loud = clampUnit(level);
  const t = Number.isFinite(age) ? age : 0;
  const shape = mouthShape(loud, out.shape ?? (out.shape = {}));
  // Viseme layer: jaw/wide/round/smile/cheek/brow/squint for this
  // syllable. `options.phase` is the talk-envelope phase (advances only
  // while voiced); without it, age drives the family cross-fade.
  const viseme = visemePose(loud, options.phase ?? t * 2.6,
    { petId: options.petId ?? null, smile: options.smile ?? 0.3 },
    out.viseme ?? (out.viseme = {}));
  const onset = clampUnit(options.onset);
  out.mouth = loud;
  out.jaw = viseme.jaw;
  out.jawDrop = shape.jaw; // primitive mouth drop, in model units
  out.wide = viseme.wide; out.tall = viseme.tall; out.round = viseme.round;
  out.smile = viseme.smile;
  out.squint = viseme.squint;
  out.headRx = Math.sin(t * 9) * 0.03 * (0.4 + loud) + loud * 0.07 + onset * 0.03;
  out.headY = loud * 0.03;
  out.squash = -loud * 0.02;
  out.cheek = viseme.cheek + onset * 0.05;
  out.brow = viseme.brow + onset * 0.3;
  out.browTilt = viseme.browTilt;
  out.gesture = 0.12 + loud * 0.25; // arm-swing amplitude for the view
  out.armL = -0.6 + Math.sin(t * 5) * out.gesture;
  out.armR = 0.6 + Math.sin(t * 5 + 1) * out.gesture;
  out.ears = -loud * 0.08; // ears prick as it projects
  out.wag = 1 + loud * 1.2;
  return out;
}

// One confetti particle, analytically (no stored velocity): seeded
// launch, drag, gravity, flutter. age in seconds; writes into `out`.
// PO blocker: the old centre launch (x≈0, y≈2.9, z in front of the
// muzzle) rained straight over the pet's eyes on arrival/dance. Pieces
// now launch as two side curtains — |x| stays ≥0.95 (eyes sit at
// |x|≈0.43) for the whole flight, drifting further out as they fall
// beside the pet to the rug. Smaller, and faded sooner.
export function particlePose(seed, index, age, out = {}) {
  const life = 1.15 + seededUnit(seed, index, 1) * 0.85;
  const p = age / life;
  out.life = life; out.p = p;
  if (!(age >= 0) || p >= 1) { out.opacity = 0; out.scale = 0; out.x = out.y = out.z = 0; out.rotX = out.rotY = out.rotZ = 0; return out; }
  const side = index % 2 ? -1 : 1;
  const drag = 1 - Math.exp(-age * 1.7); // outward travel eases out
  out.x = side * (1.08 + seededUnit(seed, index, 2) * 0.85 + drag * (0.35 + seededUnit(seed, index, 3) * 0.45))
    + Math.sin(age * (3 + seededUnit(seed, index, 6) * 4) + index) * 0.07 * p;
  out.z = 0.3 + seededUnit(seed, index, 8) * 0.55;
  out.y = 3.35 + (1.5 + seededUnit(seed, index, 4) * 1.5) * age - 2.35 * age * age;
  if (out.y < 0.06) out.y = 0.06; // settles on the floor/rug, then fades
  const spin = (seededUnit(seed, index, 5) - 0.5) * 11;
  out.rotX = age * spin; out.rotY = age * spin * 0.7 + index; out.rotZ = age * spin * 0.45;
  out.scale = (0.07 + seededUnit(seed, index, 7) * 0.07) * Math.min(1, p * 7);
  out.opacity = envelope(p, 0.06, 0.3);
  return out;
}

// One heart/star burst sprite, analytically. PO blocker: the burst used
// to spawn at face centre (y≈2.7, z in front of the muzzle) at up to
// 0.64 scale, so arrival/dance opened with a cluster over both eyes.
// Sprites now fountain up BESIDE the head: |x| ≥ 1.0 always (eyes at
// |x|≈0.43, head half-width ≈1.14), scale ≤0.34, gone within ~1s.
export function burstPose(seed, index, age, motion = 1, out = {}) {
  const life = 0.65 + seededUnit(seed, index, 1) * 0.35;
  const p = age / life;
  out.life = life; out.p = p;
  if (!(age >= 0) || p >= 1) { out.opacity = 0; out.scale = 0; out.x = out.y = out.z = 0; out.rot = 0; return out; }
  const side = index % 2 ? -1 : 1;
  const m = 0.35 + 0.65 * Math.min(1, Math.max(0, motion));
  out.x = side * (1.04 + seededUnit(seed, index, 2) * 0.34 + age * (0.5 + seededUnit(seed, index, 3) * 0.55) * m);
  out.y = 2.6 + seededUnit(seed, index, 4) * 0.55 + age * 1.25 * m - age * age * 0.8;
  out.z = 0.8;
  out.scale = (0.2 + seededUnit(seed, index, 5) * 0.14) * Math.min(1, p * 6) * (1 - p * 0.3);
  out.opacity = envelope(p, 0.1, 0.38);
  out.rot = (seededUnit(seed, index, 6) - 0.5) * age * 4 * m;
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
  day:     { key: '#fff1dc', keyIntensity: 2.35, rim: '#bcd9ff', rimIntensity: 1.55, fillIntensity: 0.45,  hemiIntensity: 0.42,  envIntensity: 0.52, exposure: 1.0, fog: '#dfe9e4', lampIntensity: 0,   shaft: 0.16 },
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
