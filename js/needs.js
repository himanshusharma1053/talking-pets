// The pet's needs and mood: hunger, cleanliness, rest and fun.
// Pure logic, no browser APIs. The app owns storage, timers and speech;
// this module only answers "how is the pet, given what happened and when?".
//
// Every meter runs 0..100 with 100 as the best end, so a HUD bar always
// drains and refills the same way:
//   hunger 100 = tummy comfortably full, low = ready for a snack
//   clean  100 = squeaky clean,          low = a bit muddy
//   sleepy 100 = well rested,            low = eyelids getting heavy
//   fun    100 = having a lovely time,   low = would love to play
//
// Kindness rules, baked in rather than left to callers:
//   * decay is slow, counts at most MAX_DECAY_MS of absence, and can
//     never push a meter below its floor — a holiday, a lost tablet or
//     a busy week can never produce a miserable pet;
//   * there is no death, illness, punishment or guilt anywhere here,
//     and every line the pet can say about a need is an invitation.

export const NEEDS_VERSION = 1;
export const NEEDS_STORAGE_KEY = 'talking-pets:needs';

export const NEED_KEYS = Object.freeze(['hunger', 'clean', 'sleepy', 'fun']);

// How each meter presents itself: HUD label/icon, the mood it causes
// when low, and the gentle line that goes with that mood.
export const NEED_META = Object.freeze({
  hunger: Object.freeze({ label: 'Tummy', icon: '🍎', mood: 'hungry' }),
  clean: Object.freeze({ label: 'Clean', icon: '🫧', mood: 'dirty' }),
  sleepy: Object.freeze({ label: 'Rest', icon: '🌙', mood: 'sleepy' }),
  fun: Object.freeze({ label: 'Fun', icon: '🎈', mood: 'bored' }),
});

export const MOODS = Object.freeze(['happy', 'content', 'hungry', 'dirty', 'sleepy', 'bored']);

// When several needs are low at once, the pet mentions them in this
// order: tummy first, then rest, then a wash, then play.
export const MOOD_PRIORITY = Object.freeze(['hunger', 'sleepy', 'clean', 'fun']);

// A meter at or below NEED_THRESHOLD is worth mentioning; at or below
// URGENT_THRESHOLD it outranks a merely-low need higher in the priority
// list, so a very sleepy pet says so even if it is also a bit peckish.
export const NEED_THRESHOLD = 55;
export const URGENT_THRESHOLD = 38;

// A new pet starts bright but not stuffed full, so the first feed,
// bath and game visibly do something.
export const DEFAULT_NEEDS = Object.freeze({ hunger: 82, clean: 85, sleepy: 80, fun: 78 });

// Decay alone can never take a meter below its floor. The floors sit
// under NEED_THRESHOLD, so a returning child still sees a need to meet
// (and gets the pleasure of meeting it) — just never a sorry sight.
export const NEED_FLOORS = Object.freeze({ hunger: 35, clean: 40, sleepy: 35, fun: 40 });

// Points lost per hour of absence. Deliberately slow: an hour away is
// barely noticeable, a school day makes the pet peckish, and the cap
// below means anything longer than overnight counts the same.
export const DECAY_PER_HOUR = Object.freeze({ hunger: 3, clean: 1.5, sleepy: 2.5, fun: 2 });
export const MAX_DECAY_MS = 12 * 60 * 60 * 1000; // holiday-safe cap

// What each caring action gives back. Nothing ever takes points away:
// playing does not make the pet dirty, and a bath is not a chore with
// a downside. Aliases below map the app's existing buttons and games
// onto these, so integration is mostly "pass the action you already have".
export const RESTORE_DELTAS = Object.freeze({
  feed: Object.freeze({ hunger: 38, fun: 4 }),
  milk: Object.freeze({ hunger: 20, fun: 3 }),
  bath: Object.freeze({ clean: 45, fun: 6 }),
  sleep: Object.freeze({ sleepy: 50, fun: 2 }),
  play: Object.freeze({ fun: 32 }),
  talk: Object.freeze({ fun: 8 }),
  poke: Object.freeze({ fun: 4 }),
});
export const NEED_ACTIONS = Object.freeze(Object.keys(RESTORE_DELTAS));
export const ACTION_ALIASES = Object.freeze({
  ball: 'play', dance: 'play', trampoline: 'play', game: 'play', games: 'play',
  tap: 'poke', heard: 'talk', chat: 'talk', wake: 'sleep', clean: 'bath', wash: 'bath',
});

// Original lines for each mood. Invitations only — never blame.
export const MOOD_LINES = Object.freeze({
  happy: Object.freeze(['I feel bouncy and bright!', 'What a lovely day to play!']),
  content: Object.freeze(['I am feeling cosy and calm.', 'Shall we play a game or have a chat?']),
  hungry: Object.freeze([
    'My tummy would love a little snack.',
    'I can hear my tummy rumbling a tiny tune. Snack time?',
  ]),
  dirty: Object.freeze([
    'I feel a bit muddy. Bath bubbles sound fun!',
    'Ooh, I have muddy patches. Shall we splash them away?',
  ]),
  sleepy: Object.freeze([
    'My eyelids feel heavy. A little rest would be cosy.',
    'I keep doing big soft yawns. Nap time soon?',
  ]),
  bored: Object.freeze([
    'I would love to play with you.',
    'Shall we find a game to play together?',
  ]),
});

const round2 = (value) => Math.round(value * 100) / 100;
const clampMeter = (value) => round2(Math.min(100, Math.max(0, value)));

// A believable meter value, or null. Numeric strings are forgiven
// (an older save, a hand-edited file); booleans and null are not
// numbers here, however JavaScript feels about them.
function meterValue(value) {
  if (typeof value === 'number') return Number.isFinite(value) ? clampMeter(value) : null;
  if (typeof value === 'string' && value.trim() !== '') {
    const parsed = Number(value);
    return Number.isFinite(parsed) ? clampMeter(parsed) : null;
  }
  return null;
}

function timestampValue(value) {
  const parsed = typeof value === 'string' && value.trim() !== '' ? Number(value) : value;
  return typeof parsed === 'number' && Number.isFinite(parsed) && parsed > 0 ? parsed : null;
}

// Deterministic 0..1 from integers, so greetings and surprises can be
// seeded (stable across re-renders, reproducible in tests) with no
// stored random state.
function hashUnit(seed, count = 0, salt = 0) {
  let h = Math.imul((Math.floor(seed) || 0) ^ 0x9e3779b9, 374761393);
  h = Math.imul(h ^ (Math.floor(count) || 0), 668265263);
  h = Math.imul(h ^ (Math.floor(salt) || 0), 2246822519);
  h ^= h >>> 13;
  h = Math.imul(h, 1274126177);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}

function pickSeeded(lines, seed, salt = 0) {
  return lines[Math.min(lines.length - 1, Math.floor(hashUnit(seed, salt) * lines.length))];
}

// ---------- State: create, sanitise, parse, persist ----------
// State shape (flat, JSON-friendly, versioned):
//   { version, hunger, clean, sleepy, fun, updatedAt, lastSeenAt }
// updatedAt is when decay was last applied; lastSeenAt is when the
// child last saw the pet, which is what the return greeting measures.

export function createNeeds(now = Date.now()) {
  const at = timestampValue(now) ?? Date.now();
  return { version: NEEDS_VERSION, ...DEFAULT_NEEDS, updatedAt: at, lastSeenAt: at };
}

// Heal anything into a valid state: corrupt JSON, missing fields,
// out-of-range meters, a nested { meters: {...} } save from another
// version, timestamps from the future. Unknown fields are dropped.
// Never throws, never mutates its input.
export function sanitiseNeeds(input, now) {
  let saved = input;
  if (typeof saved === 'string') {
    try { saved = JSON.parse(saved); } catch { saved = null; }
  }
  if (!saved || typeof saved !== 'object' || Array.isArray(saved)) {
    return createNeeds(timestampValue(now) ?? Date.now());
  }
  const nested = [saved.meters, saved.needs].find(
    (value) => value && typeof value === 'object' && !Array.isArray(value),
  ) ?? {};
  const state = { version: NEEDS_VERSION };
  for (const key of NEED_KEYS) {
    state[key] = meterValue(saved[key]) ?? meterValue(nested[key]) ?? DEFAULT_NEEDS[key];
  }
  const reference = timestampValue(now);
  const fallback = reference ?? Date.now();
  // A timestamp ahead of `now` means the clock moved; clamp it so the
  // pet is never owed negative decay or a greeting from the future.
  const healTime = (value) => {
    const parsed = timestampValue(value);
    if (parsed === null) return fallback;
    return reference !== null && parsed > reference ? reference : parsed;
  };
  state.updatedAt = healTime(saved.updatedAt);
  state.lastSeenAt = healTime(saved.lastSeenAt ?? saved.updatedAt);
  return state;
}
export const sanitizeNeeds = sanitiseNeeds;

// Parse a persisted string. Anything unreadable becomes a fresh,
// cheerful pet rather than an error a child has to look at.
export function parseNeeds(raw, now) {
  if (typeof raw !== 'string' || raw.trim() === '') {
    return createNeeds(timestampValue(now) ?? Date.now());
  }
  return sanitiseNeeds(raw, now);
}

export function serialiseNeeds(state) {
  const clean = sanitiseNeeds(state);
  // Sanitise against the state's own clock so serialising never
  // rewrites honest timestamps just because the wall clock differs.
  return JSON.stringify(sanitiseNeeds(clean, Math.max(clean.updatedAt, clean.lastSeenAt)));
}
export const serializeNeeds = serialiseNeeds;

// Storage helpers in the settings.js mould: injected storage, and a
// full or blocked store never throws into the app.
export function readNeeds(storage, now) {
  let raw = null;
  try { raw = storage?.getItem(NEEDS_STORAGE_KEY); } catch { /* start fresh */ }
  return parseNeeds(raw, now);
}

export function writeNeeds(storage, state) {
  try {
    storage?.setItem(NEEDS_STORAGE_KEY, serialiseNeeds(state));
  } catch {
    // Storage full or blocked: the pet still works until the app closes.
  }
}

// Sanitise without clamping timestamps to a reference clock: decay
// and greetings must preserve an honest future timestamp (the device
// clock was set back) rather than rewinding it and charging the same
// absence twice when the clock is corrected. Missing timestamps fall
// back to `fallbackAt`. Load-time parsing still clamps, via
// sanitiseNeeds(state, now).
function sanitisePreserving(input, fallbackAt) {
  let raw = input;
  if (typeof raw === 'string') {
    try { raw = JSON.parse(raw); } catch { raw = null; }
  }
  const clean = sanitiseNeeds(input);
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return { ...clean, updatedAt: fallbackAt, lastSeenAt: fallbackAt };
  }
  return {
    ...clean,
    updatedAt: timestampValue(raw.updatedAt) ?? fallbackAt,
    lastSeenAt: timestampValue(raw.lastSeenAt ?? raw.updatedAt) ?? fallbackAt,
  };
}

// ---------- Decay and restore ----------

// Apply absence decay up to `now`. Elapsed time is capped at
// MAX_DECAY_MS and each meter stops at its floor, so a fortnight away
// looks exactly like one long night. A meter already below its floor
// (only possible from a hand-edited save) is left exactly as found —
// decay never makes things worse. Clock skew (now before updatedAt)
// changes nothing and does not rewind updatedAt, so correcting the
// clock cannot charge the same absence twice.
// lastSeenAt is preserved: the return greeting still needs it.
export function applyDecay(state, now = Date.now()) {
  const at = timestampValue(now);
  const clean = sanitisePreserving(state, at ?? Date.now());
  if (at === null || at <= clean.updatedAt) return clean;
  const hours = Math.min(at - clean.updatedAt, MAX_DECAY_MS) / 3600000;
  const next = { ...clean, updatedAt: at };
  for (const key of NEED_KEYS) {
    if (clean[key] > NEED_FLOORS[key]) {
      next[key] = clampMeter(Math.max(NEED_FLOORS[key], clean[key] - DECAY_PER_HOUR[key] * hours));
    }
  }
  return next;
}

// The child is here now: settle decay and stamp the visit. Call this
// after returnGreeting has measured the absence (or use the state the
// greeting hands back), and again when the app hides, so lastSeenAt
// always means "last actually seen".
export function touchNeeds(state, now = Date.now()) {
  const at = timestampValue(now);
  const decayed = applyDecay(state, at ?? undefined);
  if (at === null || at < decayed.updatedAt) return decayed;
  return { ...decayed, updatedAt: at, lastSeenAt: at };
}
export const markSeen = touchNeeds;

// Give back what a caring action restores. Decay up to `now` is
// settled first, so feeding after a long absence starts from the
// decayed meter, not a stale full one. `options.scale` (0..1) is for
// partial care: bath scrub progress, or how much of a nap happened.
// Unknown actions are a no-op beyond settling decay — a stray button
// id should never crash the pet.
export function restoreNeeds(state, action, now = Date.now(), options = {}) {
  if (now && typeof now === 'object') { options = now; now = Date.now(); }
  const at = timestampValue(now);
  const base = at === null ? sanitiseNeeds(state) : touchNeeds(state, at);
  const canonical = RESTORE_DELTAS[action] ? action : ACTION_ALIASES[action];
  if (!canonical) return base;
  const rawScale = options && typeof options === 'object' ? Number(options.scale) : NaN;
  const scale = Number.isFinite(rawScale) ? Math.min(1, Math.max(0, rawScale)) : 1;
  const next = { ...base };
  for (const [key, delta] of Object.entries(RESTORE_DELTAS[canonical])) {
    next[key] = clampMeter(base[key] + delta * scale);
  }
  return next;
}

// ---------- Mood ----------

function metersOf(state) {
  const clean = sanitiseNeeds(state);
  return Object.fromEntries(NEED_KEYS.map((key) => [key, clean[key]]));
}

// The need the pet would mention, or null when it is fine. Urgent
// needs (<= URGENT_THRESHOLD) outrank merely-low ones; within a band,
// MOOD_PRIORITY decides.
function pressingNeed(meters) {
  for (const threshold of [URGENT_THRESHOLD, NEED_THRESHOLD]) {
    const found = MOOD_PRIORITY.find((key) => meters[key] <= threshold);
    if (found) return found;
  }
  return null;
}

// One of MOODS, from a state or a bare meters object.
export function moodFor(state) {
  const meters = metersOf(state);
  const need = pressingNeed(meters);
  if (need) return NEED_META[need].mood;
  const values = NEED_KEYS.map((key) => meters[key]);
  const average = values.reduce((sum, value) => sum + value, 0) / values.length;
  return Math.min(...values) >= 72 && average >= 78 ? 'happy' : 'content';
}

// Everything a HUD or a spoken line needs about the current mood.
export function moodInfo(state, seed = 1) {
  const meters = metersOf(state);
  const mood = moodFor(meters);
  const need = pressingNeed(meters);
  return {
    mood,
    need, // NEED_KEYS member, or null when happy/content
    value: need ? meters[need] : null,
    urgent: need !== null && meters[need] <= URGENT_THRESHOLD,
    label: need ? NEED_META[need].label : mood === 'happy' ? 'Happy' : 'Content',
    icon: need ? NEED_META[need].icon : mood === 'happy' ? '😊' : '🙂',
    line: pickSeeded(MOOD_LINES[mood], seed, 7),
  };
}

// HUD-ready rows, in display order. Pass `now` to see the meters as
// they stand after absence decay, without mutating anything.
export function hudNeeds(state, now) {
  const settled = now === undefined ? sanitiseNeeds(state) : applyDecay(state, now);
  return NEED_KEYS.map((key) => {
    const value = settled[key];
    return {
      key,
      label: NEED_META[key].label,
      icon: NEED_META[key].icon,
      mood: NEED_META[key].mood,
      value: Math.round(value),
      fraction: round2(value / 100),
      status: value <= NEED_THRESHOLD ? 'low' : value >= 75 ? 'great' : 'ok',
      isLow: value <= NEED_THRESHOLD,
    };
  });
}

// ---------- Return greeting ----------

export const GREETING_LINES = Object.freeze({
  first: Object.freeze([
    'Hello! I am so happy to meet you.',
    'Hi hi! Shall we be friends and play?',
  ]),
  quick: Object.freeze([
    'Hello again!',
    'Hi hi! Ready to play?',
    'There you are — I kept your spot warm.',
  ]),
  missed: Object.freeze([
    'I missed you! Hooray, you are back.',
    'You are back! I kept a smile ready for you.',
    'I missed you. Shall we play?',
  ]),
  long: Object.freeze([
    'You are back! I had cosy dreams while you were away.',
    'Hooray! I saved you a big hello.',
    'I missed you! I had a lovely rest, and now I am ready to play.',
  ]),
});

const QUICK_RETURN_MS = 10 * 60 * 1000;
const LONG_ABSENCE_MS = 24 * 60 * 60 * 1000;

// How the pet greets a returning child: a missed-you line scaled to
// the absence, plus one visible-need line when a meter is low (or a
// play invitation when all is well). Long absences get warmth, never
// reproach. Returns the settled, touched state to persist, so the
// absence is measured once and decay is not charged twice.
// `options.seed` makes the choice deterministic; by default the last
// visit time seeds it, so re-rendering cannot re-roll the greeting.
export function returnGreeting(state, now = Date.now(), options = {}) {
  const at = timestampValue(now) ?? Date.now();
  const isFirst = !state || typeof state !== 'object' || Array.isArray(state)
    || (timestampValue(state.lastSeenAt) === null && timestampValue(state.updatedAt) === null);
  const clean = sanitisePreserving(state, at);
  const absenceMs = isFirst ? 0 : Math.max(0, at - clean.lastSeenAt);
  const kind = isFirst ? 'first'
    : absenceMs < QUICK_RETURN_MS ? 'quick'
      : absenceMs < LONG_ABSENCE_MS ? 'missed' : 'long';
  const settled = touchNeeds(clean, at);
  const seed = Number.isFinite(options?.seed) ? options.seed : clean.lastSeenAt;
  const info = moodInfo(settled, seed);
  const hello = pickSeeded(GREETING_LINES[kind], seed, 3);
  const lines = [hello, info.line];
  return {
    kind,
    absenceMs,
    mood: info.mood,
    need: info.need,
    lines,
    text: lines.join(' '),
    state: settled,
  };
}

// The whole load path in one call, so integration cannot stamp
// lastSeenAt before the absence is measured: read the save (missing
// or corrupt heals to a first hello), greet, and hand back the state
// to keep and persist with writeNeeds.
export function greetOnLoad(storage, now = Date.now(), options = {}) {
  let raw = null;
  try { raw = storage?.getItem(NEEDS_STORAGE_KEY); } catch { /* first hello */ }
  let saved = null;
  if (typeof raw === 'string' && raw.trim() !== '') {
    try { saved = JSON.parse(raw); } catch { saved = null; }
  }
  return returnGreeting(saved, now, options);
}

// ---------- Idle surprises ----------
// Little gentle moments while the pet is idle and being watched:
// every 20-40 seconds, never the same one twice in a row, never a
// jump scare, and never a catch-up burst after the tab was asleep —
// one surprise, then the next is scheduled from now.

export const SURPRISE_MIN_MS = 20000;
export const SURPRISE_MAX_MS = 40000;

export const SURPRISE_META = Object.freeze({
  peekaboo: Object.freeze({ label: 'Peekaboo', line: 'Peekaboo! I was hiding behind my smile.', durationMs: 1800, gentle: true }),
  sneeze: Object.freeze({ label: 'Sneeze', line: 'Achoo! Ooh, that tickled my nose.', durationMs: 1400, gentle: true }),
  hiccup: Object.freeze({ label: 'Hiccup', line: 'Hic! Excuse me, a tiny hiccup popped out.', durationMs: 1600, gentle: true }),
  butterfly: Object.freeze({ label: 'Butterfly', line: 'Look, a butterfly came to say hello.', durationMs: 3200, gentle: true }),
  yawn: Object.freeze({ label: 'Yawn', line: 'A big soft yawn... I feel cosy.', durationMs: 2200, gentle: true }),
});
export const SURPRISES = Object.freeze(Object.keys(SURPRISE_META));

// A surprise that fits the mood feels alive rather than random; the
// no-repeat rule still applies, so a sleepy pet yawns, does something
// else, then may yawn again.
const MOOD_SURPRISES = Object.freeze({
  sleepy: Object.freeze(['yawn']),
  dirty: Object.freeze(['sneeze']),
  hungry: Object.freeze(['hiccup']),
  bored: Object.freeze(['peekaboo', 'butterfly']),
});

export function nextSurpriseDelay(seed = 1, count = 0) {
  const span = SURPRISE_MAX_MS - SURPRISE_MIN_MS;
  return SURPRISE_MIN_MS + Math.floor(hashUnit(seed, count, 11) * (span + 1));
}

export function pickSurprise(seed = 1, count = 0, context = {}) {
  const last = SURPRISES.includes(context?.last) ? context.last : null;
  const preferred = MOOD_SURPRISES[context?.mood] ?? SURPRISES;
  let candidates = preferred.filter((id) => id !== last);
  if (candidates.length === 0) candidates = SURPRISES.filter((id) => id !== last);
  const index = Math.min(
    candidates.length - 1,
    Math.floor(hashUnit(seed, count, 23) * candidates.length),
  );
  return candidates[index];
}

// Scheduler shape: { version, seed, count, last, nextAt }. Persist
// seed/count/last if the sequence should continue across visits, but
// always re-arm nextAt on load (createSurpriseScheduler/scheduleSurprise)
// so a surprise never fires the instant the app opens.
export function createSurpriseScheduler(seed = 1, now = Date.now()) {
  const at = timestampValue(now) ?? Date.now();
  const cleanSeed = Number.isFinite(seed) ? Math.floor(seed) : 1;
  return {
    version: NEEDS_VERSION,
    seed: cleanSeed,
    count: 0,
    last: null,
    nextAt: at + nextSurpriseDelay(cleanSeed, 0),
  };
}

export function sanitiseSurpriseScheduler(input, now = Date.now()) {
  const at = timestampValue(now) ?? Date.now();
  if (!input || typeof input !== 'object' || Array.isArray(input)) {
    return createSurpriseScheduler(1, at);
  }
  const seed = Number.isFinite(input.seed) ? Math.floor(input.seed) : 1;
  const count = Number.isFinite(input.count) ? Math.max(0, Math.floor(input.count)) : 0;
  const last = SURPRISES.includes(input.last) ? input.last : null;
  const nextAt = timestampValue(input.nextAt) ?? (at + nextSurpriseDelay(seed, count));
  return { version: NEEDS_VERSION, seed, count, last, nextAt };
}
export const sanitizeSurpriseScheduler = sanitiseSurpriseScheduler;

// Re-arm from `now`: on entering idle, and on any activity, so a
// surprise only ever arrives after 20-40s of genuine idleness.
export function scheduleSurprise(scheduler, now = Date.now()) {
  const at = timestampValue(now) ?? Date.now();
  const clean = sanitiseSurpriseScheduler(scheduler, at);
  return { ...clean, nextAt: at + nextSurpriseDelay(clean.seed, clean.count) };
}

// Null while the pet should just be idle. When due, returns the
// surprise to play plus the next scheduler to keep. However long the
// gap was, exactly one surprise is due — the next is timed from now.
// Context: { mood } from moodFor, so the moment fits how the pet feels.
export function dueSurprise(scheduler, now = Date.now(), context = {}) {
  const at = timestampValue(now);
  if (at === null) return null;
  const clean = sanitiseSurpriseScheduler(scheduler, at);
  if (at < clean.nextAt) return null;
  const id = pickSurprise(clean.seed, clean.count, { ...context, last: clean.last });
  const meta = SURPRISE_META[id];
  return {
    surprise: id,
    label: meta.label,
    line: meta.line,
    durationMs: meta.durationMs,
    gentle: meta.gentle,
    scheduler: {
      ...clean,
      count: clean.count + 1,
      last: id,
      nextAt: at + nextSurpriseDelay(clean.seed, clean.count + 1),
    },
  };
}
