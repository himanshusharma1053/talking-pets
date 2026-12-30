// Daily routine care: wake up, wash, eat, play, bath, story, sleep.
// Pure logic + data, no browser APIs. The app owns storage, timers, speech
// and rendering; this module answers "what lovely thing could we do next?".
//
// Kindness rules, baked in rather than left to callers:
//   * every activity is an invitation — nothing is overdue, lost or spoiled;
//   * passing on something ("maybe later") never counts against the child;
//   * optional and either/or activities (pancakes, bath *or* shower, a
//     vitamin with a grown-up) never block a "complete" day;
//   * streaks only ever celebrate days that happened — a quiet day, a
//     holiday or a busy week simply pauses the count, it never shames;
//   * effects only ever add. Playing does not make the pet dirty, and no
//     routine step takes points away.
//
// Needs vocabulary: `effects` uses hunger/clean/energy/happy (100 = best).
// `needsEffects` is the same gift translated for js/needs.js, whose meters
// are hunger/clean/sleepy/fun, so integration is a straight hand-off.
//
// Animation: `animation.state`/`animation.detail` only use states and
// details the existing hero rig (js/hero-pet.js heroPose) already knows:
//   states  idle, talking, singing, listening, sleeping, reacting,
//           acting, playing
//   details head, belly, feet, tail, cheer, dizzy (reacting);
//           dance, trampoline, feed, milk, ball, pie, toot (acting)
// `animation.cue` is a forward-looking prop/scene name for the UI layer
// (bubbles, toothbrush, book...) — safe to ignore until art exists.
// Sound: `sound.cue` names an existing js/sounds.js recording/method
// (pop, star, bell, tune, win, goal, appear, catch); `sound.songId`, when
// set, is an existing js/songs.js id the UI may offer as a sing-along.

export const ROUTINE_VERSION = 1;
export const ROUTINE_STORAGE_KEY = 'talking-pets:routine:v1';

export const PHASES = Object.freeze(['morning', 'afternoon', 'evening', 'night']);

// Phase windows in local minutes-from-midnight. Night wraps past midnight.
export const PHASE_META = Object.freeze({
  morning: Object.freeze({
    label: 'Morning', icon: '🌅', startMin: 5 * 60, endMin: 12 * 60,
    greeting: 'Good morning! What a bright new day.',
  }),
  afternoon: Object.freeze({
    label: 'Afternoon', icon: '☀️', startMin: 12 * 60, endMin: 17 * 60,
    greeting: 'Hello, afternoon! Time for lunch, play and snacks.',
  }),
  evening: Object.freeze({
    label: 'Evening', icon: '🌇', startMin: 17 * 60, endMin: 20 * 60,
    greeting: 'Good evening. Let us wind down together.',
  }),
  night: Object.freeze({
    label: 'Night', icon: '🌙', startMin: 20 * 60, endMin: 5 * 60,
    greeting: 'It is night-time. Cosy, quiet and sleepy.',
  }),
});

export const EFFECT_KEYS = Object.freeze(['hunger', 'clean', 'energy', 'happy']);
// routine effect key -> js/needs.js meter key
export const NEEDS_KEY_FOR_EFFECT = Object.freeze({
  hunger: 'hunger', clean: 'clean', energy: 'sleepy', happy: 'fun',
});

export const HERO_STATES = Object.freeze([
  'idle', 'talking', 'singing', 'listening', 'sleeping', 'reacting', 'acting', 'playing',
]);
export const HERO_DETAILS = Object.freeze([
  'head', 'belly', 'feet', 'tail', 'cheer', 'dizzy',
  'dance', 'trampoline', 'feed', 'milk', 'ball', 'pie', 'toot',
]);

const deepFreeze = (value) => {
  if (value && typeof value === 'object') {
    for (const child of Object.values(value)) deepFreeze(child);
    Object.freeze(value);
  }
  return value;
};

const mins = (hhmm) => {
  const [h, m] = hhmm.split(':').map(Number);
  return h * 60 + m;
};

// One activity, plain frozen data:
//   id, title, icon            for cards/buttons
//   phase, order               where it sits in the day (order is global)
//   suggestedTime, window      'HH:MM' local; window {start,end} inclusive-ish
//   durationMin                real-life minutes it usually takes
//   playDurationSec            how long the in-app animation may run
//   optional                   true = a bonus, never needed for a full day
//   choiceGroup                completing any one member satisfies the group
//   grownUp                    true = a grown-up joins in / leads this one
//   steps                      gentle little steps the UI can show in turn
//   invite                     the pet's spoken invitation
//   praise                     lines for afterwards (pick with praiseFor)
//   effects / needsEffects     points added, never subtracted
//   animation {state, detail, cue}
//   sound {cue, songId}        songId may be null
function activity(spec) {
  const effects = Object.freeze({ hunger: 0, clean: 0, energy: 0, happy: 0, ...spec.effects });
  const needsEffects = {};
  for (const key of EFFECT_KEYS) {
    if (effects[key]) needsEffects[NEEDS_KEY_FOR_EFFECT[key]] = effects[key];
  }
  return deepFreeze({
    optional: false, choiceGroup: null, grownUp: false,
    ...spec,
    window: { start: spec.window[0], end: spec.window[1] },
    suggestedMin: mins(spec.suggestedTime),
    windowMin: { start: mins(spec.window[0]), end: mins(spec.window[1]) },
    effects,
    needsEffects: Object.freeze(needsEffects),
  });
}

export const ACTIVITIES = deepFreeze([
  activity({
    id: 'wake-up', title: 'Wake Up', icon: '🌞', phase: 'morning', order: 1,
    suggestedTime: '07:00', window: ['06:00', '09:00'],
    durationMin: 5, playDurationSec: 6,
    steps: ['Open your eyes slowly', 'Have a big stretch', 'Say good morning'],
    invite: 'Good morning! I had the cosiest sleep. Shall we stretch together?',
    praise: ['What a sunny wake-up!', 'Stretchy arms, happy heart. Good morning!'],
    effects: { energy: 18, happy: 8 },
    animation: { state: 'reacting', detail: 'cheer', cue: 'sunrise-stretch' },
    sound: { cue: 'appear', songId: null },
  }),
  activity({
    id: 'potty-time', title: 'Potty Time', icon: '🚽', phase: 'morning', order: 2,
    suggestedTime: '07:05', window: ['06:00', '09:30'],
    durationMin: 5, playDurationSec: 8,
    steps: ['Sit and relax for a little while', 'Flush — whoosh!', 'Wash your hands with soap'],
    invite: 'Potty time! A quick sit, a whooshy flush, then soapy hands.',
    praise: ['Whoosh! All done, and lovely clean hands.', 'Great job listening to your body!'],
    effects: { clean: 10, happy: 6 },
    animation: { state: 'reacting', detail: 'belly', cue: 'flush-whoosh' },
    sound: { cue: 'pop', songId: null },
  }),
  activity({
    id: 'wash-hands-face', title: 'Wash Hands & Face', icon: '🧼', phase: 'morning', order: 3,
    suggestedTime: '07:15', window: ['06:00', '10:00'],
    durationMin: 3, playDurationSec: 8,
    steps: ['Splash some warm water', 'Rub soap into bubbly foam', 'Rinse and pat dry'],
    invite: 'Let us make bubbles! Splash, rub, rinse — squeaky clean.',
    praise: ['Sparkly hands and a fresh face!', 'Those bubbles did a brilliant job.'],
    effects: { clean: 22, happy: 5 },
    animation: { state: 'acting', detail: 'dance', cue: 'soap-bubbles' },
    sound: { cue: 'pop', songId: 'itsy-bitsy-spider' },
  }),
  activity({
    id: 'brush-teeth', title: 'Brush Teeth', icon: '🪥', phase: 'morning', order: 4,
    suggestedTime: '07:25', window: ['06:00', '10:30'],
    durationMin: 2, playDurationSec: 10,
    steps: ['A pea-sized blob of toothpaste', 'Little circles, top and bottom', 'Spit, rinse, and smile'],
    invite: 'Brush, brush, brush! Little circles make teeth sparkle. Again before bed is lovely too.',
    praise: ['What a sparkly smile!', 'Your teeth are shining like stars.'],
    effects: { clean: 18, happy: 6 },
    animation: { state: 'talking', detail: null, cue: 'toothbrush' },
    sound: { cue: 'tune', songId: 'head-shoulders-knees-and-toes' },
  }),
  activity({
    id: 'breakfast', title: 'Breakfast', icon: '🥣', phase: 'morning', order: 5,
    suggestedTime: '07:40', window: ['06:30', '10:00'],
    durationMin: 15, playDurationSec: 10,
    steps: ['Choose something yummy', 'Sit down together', 'Yum, yum, yum'],
    invite: 'My tummy is ready for breakfast. What shall we have today?',
    praise: ['Yummy breakfast — tummy happy!', 'That will give us lots of play energy.'],
    effects: { hunger: 34, energy: 8, happy: 8 },
    animation: { state: 'acting', detail: 'feed', cue: 'breakfast-bowl' },
    sound: { cue: 'pop', songId: 'old-macdonald' },
  }),
  activity({
    id: 'pancakes', title: 'Pancake Special', icon: '🥞', phase: 'morning', order: 6,
    suggestedTime: '08:00', window: ['07:00', '11:00'],
    durationMin: 20, playDurationSec: 12, optional: true, grownUp: true,
    steps: ['Stir the batter with a grown-up', 'Watch for little bubbles', 'Flip! Then add yummy toppings'],
    invite: 'Pancake day! A grown-up can help with the warm pan, and we can choose toppings.',
    praise: ['Fluffy, golden and delicious!', 'What a special breakfast treat!'],
    effects: { hunger: 36, energy: 8, happy: 16 },
    animation: { state: 'acting', detail: 'pie', cue: 'pancake-flip' },
    sound: { cue: 'win', songId: null },
  }),
  activity({
    id: 'vitamin', title: 'Vitamin with a Grown-Up', icon: '🍓', phase: 'morning', order: 7,
    suggestedTime: '08:05', window: ['07:00', '12:00'],
    durationMin: 2, playDurationSec: 6, optional: true, grownUp: true,
    steps: ['Ask a grown-up first', 'Only have what your grown-up gives you', 'Have a drink of water'],
    invite: 'If your grown-up says it is vitamin time, they can give it to you. Grown-ups are in charge of this one.',
    praise: ['Thank you for asking your grown-up.', 'All done — water makes it extra good.'],
    effects: { energy: 5, happy: 4 },
    animation: { state: 'listening', detail: null, cue: 'grown-up-helper' },
    sound: { cue: 'bell', songId: null },
  }),
  activity({
    id: 'dress-up', title: 'Get Dressed', icon: '👕', phase: 'morning', order: 8,
    suggestedTime: '08:15', window: ['06:30', '11:00'],
    durationMin: 10, playDurationSec: 10,
    steps: ['Pick clothes you love', 'Arms in, legs in, wiggle!', 'Shoes on — ready to go'],
    invite: 'Time to get dressed! What colours shall we wear today?',
    praise: ['You look wonderful!', 'Ready for the day, looking great.'],
    effects: { happy: 10, energy: 4 },
    animation: { state: 'acting', detail: 'dance', cue: 'outfit-twirl' },
    sound: { cue: 'star', songId: 'head-shoulders-knees-and-toes' },
  }),
  activity({
    id: 'school', title: 'School Time', icon: '🎒', phase: 'morning', order: 9,
    suggestedTime: '08:45', window: ['08:00', '09:30'],
    durationMin: 300, playDurationSec: 8,
    steps: ['Bag on your back', 'Wave goodbye', 'Learn, play and be kind'],
    invite: 'Off to school we go! I will be here, thinking of you and your friends.',
    praise: ['Welcome back! I missed you.', 'What a busy, brilliant school day.'],
    effects: { happy: 12, energy: 6 },
    animation: { state: 'reacting', detail: 'feet', cue: 'school-bag-wave' },
    sound: { cue: 'bell', songId: 'mary-had-a-little-lamb' },
  }),
  activity({
    id: 'lunch', title: 'Lunch', icon: '🥪', phase: 'afternoon', order: 10,
    suggestedTime: '12:30', window: ['11:30', '14:30'],
    durationMin: 20, playDurationSec: 10,
    steps: ['Wash your hands', 'Sit and enjoy', 'Have a drink too'],
    invite: 'Lunch time! Sandwiches, fruit, something crunchy — yum.',
    praise: ['A lovely lunch. Tummy full, heart happy.', 'Delicious! Now we have energy to play.'],
    effects: { hunger: 34, energy: 8, happy: 8 },
    animation: { state: 'acting', detail: 'feed', cue: 'lunch-plate' },
    sound: { cue: 'pop', songId: null },
  }),
  activity({
    id: 'park-playtime', title: 'Park & Playtime', icon: '🛝', phase: 'afternoon', order: 11,
    suggestedTime: '15:30', window: ['13:00', '18:00'],
    durationMin: 45, playDurationSec: 14,
    steps: ['Run, swing and slide', 'Look for birds and bugs', 'Have a drink of water'],
    invite: 'Playtime! Shall we run, swing, slide and explore?',
    praise: ['What brilliant playing!', 'Fresh air and giggles — my favourite.'],
    effects: { happy: 22, energy: 6 },
    animation: { state: 'acting', detail: 'ball', cue: 'park-play' },
    sound: { cue: 'goal', songId: 'row-row-row-your-boat' },
  }),
  activity({
    id: 'snack', title: 'Snack Time', icon: '🍎', phase: 'afternoon', order: 12,
    suggestedTime: '16:30', window: ['14:30', '17:30'],
    durationMin: 10, playDurationSec: 8,
    steps: ['Wash your hands', 'Pick a crunchy or juicy snack', 'Crunch, munch, yum'],
    invite: 'A little snack sounds perfect. Apple slices? Something crunchy?',
    praise: ['Crunchy, juicy, yummy!', 'A perfect little top-up.'],
    effects: { hunger: 20, energy: 6, happy: 8 },
    animation: { state: 'acting', detail: 'feed', cue: 'snack-crunch' },
    sound: { cue: 'pop', songId: null },
  }),
  activity({
    id: 'dinner', title: 'Dinner', icon: '🍽️', phase: 'evening', order: 13,
    suggestedTime: '18:00', window: ['17:00', '19:30'],
    durationMin: 25, playDurationSec: 10,
    steps: ['Wash your hands', 'Sit together and chat', 'Yum — thank you, cooks!'],
    invite: 'Dinner time! Let us sit together and tell each other about our day.',
    praise: ['What a cosy dinner.', 'Yummy food and lovely company.'],
    effects: { hunger: 36, happy: 10 },
    animation: { state: 'acting', detail: 'feed', cue: 'dinner-table' },
    sound: { cue: 'tune', songId: null },
  }),
  activity({
    id: 'bath-time', title: 'Bath Time', icon: '🛁', phase: 'evening', order: 14,
    suggestedTime: '18:45', window: ['17:30', '20:00'],
    durationMin: 20, playDurationSec: 14, choiceGroup: 'evening-wash',
    steps: ['Warm water and bubbles', 'Splash and wash everywhere', 'Wrap up in a fluffy towel'],
    invite: 'Bath time! Bubbles, splashes and squeaky-clean toes.',
    praise: ['Squeaky clean and cosy warm!', 'Those bubbles were brilliant.'],
    effects: { clean: 40, happy: 12 },
    animation: { state: 'playing', detail: null, cue: 'bath-bubbles' },
    sound: { cue: 'pop', songId: 'row-row-row-your-boat' },
  }),
  activity({
    id: 'shower', title: 'Shower Time', icon: '🚿', phase: 'evening', order: 15,
    suggestedTime: '18:45', window: ['17:30', '20:00'],
    durationMin: 10, playDurationSec: 12, choiceGroup: 'evening-wash',
    steps: ['Warm rain from the shower', 'Soap, rinse, all over', 'Fluffy towel hug'],
    invite: 'Shower time! Warm rain, soapy bubbles, then a towel hug.',
    praise: ['Fresh, clean and warm!', 'What a lovely warm shower.'],
    effects: { clean: 38, happy: 10 },
    animation: { state: 'playing', detail: null, cue: 'shower-rain' },
    sound: { cue: 'pop', songId: 'itsy-bitsy-spider' },
  }),
  activity({
    id: 'pyjamas', title: 'Pyjamas On', icon: '🌜', phase: 'evening', order: 16,
    suggestedTime: '19:15', window: ['18:00', '21:00'],
    durationMin: 5, playDurationSec: 8,
    steps: ['Pick your cosiest pyjamas', 'Wiggle in — arms and legs', 'Soft, snug and ready'],
    invite: 'Pyjama time! The cosiest clothes of the whole day.',
    praise: ['So cosy and snug!', 'Pyjamas on means story time is near.'],
    effects: { happy: 8, energy: 4 },
    animation: { state: 'reacting', detail: 'belly', cue: 'pyjama-wiggle' },
    sound: { cue: 'star', songId: null },
  }),
  activity({
    id: 'story-time', title: 'Story Time', icon: '📖', phase: 'evening', order: 17,
    suggestedTime: '19:30', window: ['18:30', '21:00'],
    durationMin: 15, playDurationSec: 16,
    steps: ['Choose a favourite book', 'Snuggle up close', 'Listen, look and imagine'],
    invite: 'Story time! Snuggle up and let us go on an adventure together.',
    praise: ['What a wonderful story.', 'I loved snuggling and listening with you.'],
    effects: { happy: 14, energy: 6 },
    animation: { state: 'listening', detail: null, cue: 'story-book' },
    sound: { cue: 'tune', songId: 'twinkle-twinkle' },
  }),
  activity({
    id: 'bedtime', title: 'Bedtime & Sleep', icon: '🛏️', phase: 'night', order: 18,
    suggestedTime: '19:45', window: ['19:00', '21:30'],
    durationMin: 480, playDurationSec: 12,
    steps: ['Cuddle your favourite toy', 'Lights low, blanket cosy', 'Close your eyes and dream'],
    invite: 'Bedtime, sleepyhead. Cosy blanket, sweet dreams, and I will see you in the morning.',
    praise: ['Sleep tight, lovely one.', 'Sweet dreams. What a wonderful day we had.'],
    effects: { energy: 40, happy: 10 },
    animation: { state: 'sleeping', detail: null, cue: 'cosy-bed' },
    sound: { cue: 'bell', songId: 'baa-baa-black-sheep' },
  }),
]);

export const ACTIVITY_IDS = Object.freeze(ACTIVITIES.map((a) => a.id));
export const CORE_ACTIVITIES = deepFreeze(ACTIVITIES.filter((a) => !a.optional));
export const OPTIONAL_ACTIVITIES = deepFreeze(ACTIVITIES.filter((a) => a.optional));

const BY_ID = new Map(ACTIVITIES.map((a) => [a.id, a]));
export const activityById = (id) => BY_ID.get(id) ?? null;
export const getActivity = activityById;
export const isActivityId = (id) => BY_ID.has(id);

export function activitiesForPhase(phase, { includeOptional = true } = {}) {
  return ACTIVITIES.filter(
    (a) => a.phase === phase && (includeOptional || !a.optional),
  );
}

// The whole day as UI-ready phase sections, in order.
export function routineTimeline({ includeOptional = true } = {}) {
  return PHASES.map((phase) => ({
    phase,
    ...PHASE_META[phase],
    activities: activitiesForPhase(phase, { includeOptional }),
  }));
}

// ---------- Time helpers (local, forgiving) ----------

const DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/;

// Local YYYY-MM-DD for a Date / timestamp / date string, else null.
export function routineDateKey(input = new Date()) {
  if (typeof input === 'string') {
    const m = DATE_RE.exec(input.trim());
    if (!m) return null;
    const probe = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
    return probe.getFullYear() === Number(m[1])
      && probe.getMonth() === Number(m[2]) - 1
      && probe.getDate() === Number(m[3]) ? input.trim() : null;
  }
  const date = input instanceof Date ? input : new Date(input);
  if (Number.isNaN(date.getTime())) return null;
  const pad = (n) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

const shiftDateKey = (key, days) => {
  const [y, m, d] = key.split('-').map(Number);
  return routineDateKey(new Date(y, m - 1, d + days));
};

// Minutes from local midnight for a Date, timestamp, 'HH:MM', or a plain
// minute count (0..1439). Null when nothing sensible can be made of it.
export function minutesOfDay(input) {
  if (typeof input === 'string') {
    const m = /^(\d{1,2}):(\d{2})$/.exec(input.trim());
    if (m) {
      const total = Number(m[1]) * 60 + Number(m[2]);
      return total >= 0 && total < 24 * 60 ? total : null;
    }
    const parsed = Date.parse(input);
    return Number.isNaN(parsed) ? null : minutesOfDay(new Date(parsed));
  }
  if (typeof input === 'number' && Number.isFinite(input)) {
    if (input >= 0 && input < 24 * 60) return Math.floor(input);
    return minutesOfDay(new Date(input)); // a timestamp
  }
  if (input instanceof Date && !Number.isNaN(input.getTime())) {
    return input.getHours() * 60 + input.getMinutes();
  }
  return null;
}

export function phaseForTime(input = new Date()) {
  const at = minutesOfDay(input) ?? minutesOfDay(new Date());
  for (const phase of PHASES) {
    const { startMin, endMin } = PHASE_META[phase];
    const inside = startMin <= endMin
      ? at >= startMin && at < endMin
      : at >= startMin || at < endMin; // night wraps
    if (inside) return phase;
  }
  return 'morning'; // unreachable; windows tile the day
}
export const phaseAt = phaseForTime;

// ---------- State: create, sanitise, persist ----------
// Shape (flat, JSON-friendly, versioned):
//   { version, date, done: {activityId: completedAtMs},
//     passed: [activityId],            // "maybe later" — never a penalty
//     history: { 'YYYY-MM-DD': { done: [ids], coreDone, coreTotal, complete } },
//     updatedAt }
// History is capped so storage stays tiny; it exists only to celebrate
// streaks, never to report what was not done.

export const HISTORY_LIMIT_DAYS = 60;

const timestampValue = (value) => {
  const parsed = typeof value === 'string' && value.trim() !== '' ? Number(value) : value;
  return typeof parsed === 'number' && Number.isFinite(parsed) && parsed > 0 ? parsed : null;
};

export function createRoutineState(now = new Date()) {
  const at = timestampValue(now) ?? (now instanceof Date ? now.getTime() : Date.now());
  return {
    version: ROUTINE_VERSION,
    date: routineDateKey(now) ?? routineDateKey(new Date()),
    done: {}, passed: [], history: {}, updatedAt: at,
  };
}

// Core "units": each standalone core activity is one unit; an either/or
// choice group (bath/shower) is one unit satisfied by any member.
const CORE_UNITS = (() => {
  const units = [];
  const seenGroups = new Set();
  for (const a of CORE_ACTIVITIES) {
    if (a.choiceGroup) {
      if (seenGroups.has(a.choiceGroup)) continue;
      seenGroups.add(a.choiceGroup);
      units.push(Object.freeze({
        id: a.choiceGroup, choiceGroup: a.choiceGroup,
        activityIds: Object.freeze(
          CORE_ACTIVITIES.filter((x) => x.choiceGroup === a.choiceGroup).map((x) => x.id),
        ),
      }));
    } else {
      units.push(Object.freeze({ id: a.id, choiceGroup: null, activityIds: Object.freeze([a.id]) }));
    }
  }
  return Object.freeze(units);
})();
export const CORE_UNIT_COUNT = CORE_UNITS.length;

const doneIdsOf = (state) => Object.keys(state?.done ?? {}).filter(isActivityId);

function coreProgressForIds(doneIds) {
  const done = new Set(doneIds);
  const satisfied = CORE_UNITS.filter((u) => u.activityIds.some((id) => done.has(id)));
  return {
    coreDone: satisfied.length,
    coreTotal: CORE_UNIT_COUNT,
    complete: satisfied.length === CORE_UNIT_COUNT,
  };
}

function historyEntry(doneIds) {
  const ids = [...new Set(doneIds.filter(isActivityId))]
    .sort((a, b) => BY_ID.get(a).order - BY_ID.get(b).order);
  return { done: ids, ...coreProgressForIds(ids) };
}

function sanitiseHistory(raw) {
  const history = {};
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return history;
  for (const key of Object.keys(raw).sort()) {
    if (!routineDateKey(key)) continue;
    const entry = raw[key];
    const ids = Array.isArray(entry) ? entry
      : Array.isArray(entry?.done) ? entry.done : [];
    // Recompute counts from the ids: a hand-edited or older save can
    // never claim a day was complete when it was not, or vice versa.
    history[key] = historyEntry(ids);
  }
  const keys = Object.keys(history).sort();
  for (const key of keys.slice(0, Math.max(0, keys.length - HISTORY_LIMIT_DAYS))) {
    delete history[key];
  }
  return history;
}

// Heal anything into a valid state. Never throws, never mutates input.
export function sanitiseRoutineState(input, now = new Date()) {
  let saved = input;
  if (typeof saved === 'string') {
    try { saved = JSON.parse(saved); } catch { saved = null; }
  }
  if (!saved || typeof saved !== 'object' || Array.isArray(saved)) {
    return createRoutineState(now);
  }
  const done = {};
  const rawDone = saved.done && typeof saved.done === 'object' && !Array.isArray(saved.done)
    ? saved.done : {};
  for (const [id, at] of Object.entries(rawDone)) {
    if (isActivityId(id)) done[id] = timestampValue(at) ?? 0;
  }
  // Also forgive a plain array of done ids from another version.
  if (Array.isArray(saved.done)) {
    for (const id of saved.done) if (isActivityId(id)) done[id] = 0;
  }
  const passed = [...new Set(
    (Array.isArray(saved.passed) ? saved.passed : []).filter(isActivityId),
  )].filter((id) => !(id in done));
  return {
    version: ROUTINE_VERSION,
    date: routineDateKey(saved.date) ?? routineDateKey(now) ?? routineDateKey(new Date()),
    done,
    passed,
    history: sanitiseHistory(saved.history),
    updatedAt: timestampValue(saved.updatedAt) ?? timestampValue(now) ?? Date.now(),
  };
}
export const sanitizeRoutineState = sanitiseRoutineState;

export function parseRoutineState(raw, now = new Date()) {
  if (typeof raw !== 'string' || raw.trim() === '') return createRoutineState(now);
  return sanitiseRoutineState(raw, now);
}

export function serialiseRoutineState(state) {
  return JSON.stringify(sanitiseRoutineState(state, state?.updatedAt ?? new Date()));
}
export const serializeRoutineState = serialiseRoutineState;

// Injected storage, settings.js/needs.js mould: blocked storage never throws.
export function readRoutineState(storage, now = new Date()) {
  let raw = null;
  try { raw = storage?.getItem(ROUTINE_STORAGE_KEY); } catch { /* start fresh */ }
  return ensureToday(parseRoutineState(raw, now), now);
}

export function writeRoutineState(storage, state) {
  try {
    storage?.setItem(ROUTINE_STORAGE_KEY, serialiseRoutineState(state));
  } catch { /* storage full/blocked: the day still works until close */ }
}

// Roll a saved state onto today. A saved day that is not today — yesterday,
// or a future date left behind when the clock was set ahead and then
// corrected — is tucked into history exactly as it was, and today starts
// fresh: a future-dated save must not leave the child looking at a day
// that has not happened yet, with everything already done, until that
// date arrives. History is kept whole, future entries included; if today
// itself is already in history (the clock visited today, jumped away and
// came back), its done activities are restored rather than asked for again.
export function ensureToday(input, now = new Date()) {
  const state = sanitiseRoutineState(input, now);
  const today = routineDateKey(now) ?? state.date;
  if (state.date === today) return state;
  const history = { ...state.history };
  const doneIds = doneIdsOf(state);
  if (doneIds.length) history[state.date] = historyEntry(doneIds);
  const keptHistory = sanitiseHistory(history);
  const done = {};
  for (const id of keptHistory[today]?.done ?? []) done[id] = 0;
  return {
    ...createRoutineState(now),
    done,
    history: keptHistory,
    updatedAt: timestampValue(now) ?? Date.now(),
  };
}

// ---------- Progress, praise, next ----------

export function isDone(state, activityId) {
  return Boolean(state?.done && activityId in state.done);
}

// Satisfied = done, or a sibling in its either/or group is done.
export function isSatisfied(state, activityId) {
  const a = activityById(activityId);
  if (!a) return false;
  if (isDone(state, activityId)) return true;
  if (!a.choiceGroup) return false;
  return ACTIVITIES.some(
    (x) => x.choiceGroup === a.choiceGroup && isDone(state, x.id),
  );
}

export function progressFor(input) {
  const state = sanitiseRoutineState(input);
  const doneIds = doneIdsOf(state);
  const core = coreProgressForIds(doneIds);
  const byPhase = {};
  for (const phase of PHASES) {
    const inPhase = CORE_UNITS.filter((u) =>
      u.activityIds.some((id) => BY_ID.get(id).phase === phase));
    byPhase[phase] = {
      done: inPhase.filter((u) => u.activityIds.some((id) => doneIds.includes(id))).length,
      total: inPhase.length,
    };
  }
  return {
    date: state.date,
    doneCount: doneIds.length,
    doneIds: [...doneIds].sort((a, b) => BY_ID.get(a).order - BY_ID.get(b).order),
    optionalDone: doneIds.filter((id) => BY_ID.get(id).optional).length,
    ...core,
    percent: core.coreTotal ? Math.round((core.coreDone / core.coreTotal) * 100) : 100,
    byPhase,
    message: core.complete
      ? 'What a wonderful day — everything done!'
      : core.coreDone === 0
        ? 'A brand-new day, ready when you are.'
        : 'Lovely going. Every little thing counts.',
  };
}

// Deterministic pick so praise is stable across re-renders and tests.
function hashUnit(seed, salt = 0) {
  let h = Math.imul((Math.floor(seed) || 0) ^ 0x9e3779b9, 374761393);
  h = Math.imul(h ^ (Math.floor(salt) || 0), 668265263);
  h ^= h >>> 13;
  h = Math.imul(h, 1274126177);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}

export function praiseFor(activityId, seed = 1) {
  const a = activityById(activityId);
  if (!a) return 'Lovely job!';
  return a.praise[Math.min(a.praise.length - 1, Math.floor(hashUnit(seed, a.order) * a.praise.length))];
}

export function inviteFor(activityId) {
  return activityById(activityId)?.invite ?? 'Shall we do something lovely together?';
}

// The next gentle suggestion. Order of preference, all penalty-free:
//   1. a core activity whose window contains now ('now');
//   2. the next upcoming core activity today ('upcoming');
//   3. an earlier core activity, offered as a friendly catch-up with no
//      comment on the time ('catch-up') — skipped if the child passed;
//   4. an optional treat, only when every core unit is satisfied
//      ('optional'); otherwise { activity: null, reason: 'all-done' }.
// Passed activities are only re-offered once nothing else remains, and
// then as 'maybe-later' so the UI can phrase it extra softly.
export function nextActivity(input, { now = new Date(), includeOptional = true } = {}) {
  const state = ensureToday(input, now);
  const at = minutesOfDay(now) ?? minutesOfDay(new Date());
  const passed = new Set(state.passed);
  const open = CORE_ACTIVITIES.filter((a) => !isSatisfied(state, a.id));
  // At night a morning activity is tomorrow's first thing, never "up next"
  // right now: at 03:00 the panel said "It is night-time" and then pushed
  // "Up next: Wake Up" with a "Good morning!" invite. The pick stays the
  // same; the reason lets the UI phrase it as in-the-morning instead.
  const wrap = (activity, reason) => ({
    activity,
    activityId: activity?.id ?? null,
    reason: phaseForTime(now) === 'night' && activity?.phase === 'morning'
      && ['upcoming', 'catch-up', 'maybe-later'].includes(reason)
      ? 'in-the-morning' : reason,
    state,
  });

  const pick = (list) => list.find((a) => !passed.has(a.id)) ?? null;
  const inWindow = open.filter((a) => at >= a.windowMin.start && at <= a.windowMin.end)
    .sort((a, b) => a.order - b.order);
  const nowPick = pick(inWindow);
  if (nowPick) return wrap(nowPick, 'now');

  const upcoming = open.filter((a) => a.suggestedMin > at)
    .sort((a, b) => a.suggestedMin - b.suggestedMin || a.order - b.order);
  const upcomingPick = pick(upcoming);
  if (upcomingPick) return wrap(upcomingPick, 'upcoming');

  const earlier = [...open].sort((a, b) => a.order - b.order);
  const earlierPick = pick(earlier);
  if (earlierPick) return wrap(earlierPick, 'catch-up');

  if (open.length) return wrap(earlier[0], 'maybe-later'); // all passed

  if (includeOptional) {
    const treat = OPTIONAL_ACTIVITIES.find((a) => !isDone(state, a.id) && !passed.has(a.id));
    if (treat) return wrap(treat, 'optional');
  }
  return wrap(null, 'all-done');
}
export const nextActivityId = (state, options) => nextActivity(state, options).activityId;

// ---------- Completing / passing (immutable, celebration-first) ----------

function withHistoryForToday(state) {
  const doneIds = doneIdsOf(state);
  const history = { ...state.history };
  if (doneIds.length) history[state.date] = historyEntry(doneIds);
  else delete history[state.date];
  return { ...state, history: sanitiseHistory(history) };
}

// Mark an activity done. Returns everything the UI needs to celebrate:
// { state, activity, alreadyDone, praise, effects, needsEffects,
//   animation, sound, progress, next, streak }
// Unknown ids are a gentle no-op (activity: null), never a throw.
export function completeActivity(input, activityId, { now = new Date(), seed } = {}) {
  const activity = activityById(activityId);
  const base = ensureToday(input, now);
  if (!activity) {
    return {
      state: base, activity: null, alreadyDone: false, praise: null,
      effects: null, needsEffects: null, animation: null, sound: null,
      progress: progressFor(base), next: nextActivity(base, { now }),
      streak: streakFor(base, now),
    };
  }
  const alreadyDone = isDone(base, activityId);
  const at = timestampValue(now) ?? (now instanceof Date ? now.getTime() : Date.now());
  const state = withHistoryForToday({
    ...base,
    done: alreadyDone ? base.done : { ...base.done, [activityId]: at },
    passed: base.passed.filter((id) => id !== activityId),
    updatedAt: at,
  });
  return {
    state, activity, alreadyDone,
    praise: praiseFor(activityId, seed ?? at),
    effects: activity.effects, needsEffects: activity.needsEffects,
    animation: activity.animation, sound: activity.sound,
    progress: progressFor(state),
    next: nextActivity(state, { now }),
    streak: streakFor(state, now),
  };
}

// Undo, for fat-finger taps. No questions, no penalty.
export function undoActivity(input, activityId, { now = new Date() } = {}) {
  const base = ensureToday(input, now);
  if (!isActivityId(activityId) || !isDone(base, activityId)) return base;
  const done = { ...base.done };
  delete done[activityId];
  return withHistoryForToday({
    ...base, done,
    updatedAt: timestampValue(now) ?? (now instanceof Date ? now.getTime() : Date.now()),
  });
}

// "Maybe later": tuck an activity away for today. It stops being
// suggested ahead of other things and never affects progress or streaks.
export function passActivity(input, activityId, { now = new Date() } = {}) {
  const base = ensureToday(input, now);
  if (!isActivityId(activityId) || isDone(base, activityId)) return base;
  if (base.passed.includes(activityId)) return base;
  return { ...base, passed: [...base.passed, activityId] };
}

export function clearPass(input, activityId, { now = new Date() } = {}) {
  const base = sanitiseRoutineState(input, now);
  return { ...base, passed: base.passed.filter((id) => id !== activityId) };
}

// ---------- Streaks: celebrate, never punish ----------
// A streak counts consecutive *complete* days ending today, or ending
// yesterday when today is still in progress — an unfinished today and a
// quiet day in the past never produce a "lost" message, only a smaller
// celebration. totalCompleteDays/bestStreak remember every good day.
export function streakFor(input, now = new Date()) {
  const state = ensureToday(input, now);
  const today = state.date;
  const completeOn = (key) => {
    if (key === today) return progressFor(state).complete;
    return Boolean(state.history[key]?.complete);
  };
  let cursor = completeOn(today) ? today : shiftDateKey(today, -1);
  let current = 0;
  while (cursor && completeOn(cursor)) {
    current += 1;
    cursor = shiftDateKey(cursor, -1);
  }
  // Future history entries (a clock that ran ahead) are kept, but a day
  // that has not happened yet does not count towards streaks until it does.
  const completeDays = new Set(
    Object.entries(state.history)
      .filter(([k, e]) => e.complete && k <= today).map(([k]) => k),
  );
  if (progressFor(state).complete) completeDays.add(today);
  let best = 0;
  for (const key of completeDays) {
    if (!completeDays.has(shiftDateKey(key, -1))) {
      let run = 0;
      let k = key;
      while (completeDays.has(k)) { run += 1; k = shiftDateKey(k, 1); }
      best = Math.max(best, run);
    }
  }
  return {
    current,
    best: Math.max(best, current),
    totalCompleteDays: completeDays.size,
    todayComplete: progressFor(state).complete,
    message: current >= 2
      ? `${current} wonderful days in a row!`
      : current === 1
        ? 'A whole wonderful day — well done!'
        : completeDays.size
          ? 'Every lovely day counts, whenever it happens.'
          : 'Your first full day will be something to celebrate.',
  };
}

// UI-ready day: phase sections with per-activity status.
export function daySummary(input, { now = new Date() } = {}) {
  const state = ensureToday(input, now);
  const next = nextActivity(state, { now });
  const phase = phaseForTime(now);
  return {
    state,
    date: state.date,
    phase,
    greeting: PHASE_META[phase].greeting,
    // progressFor has no clock; at night "a brand-new day" contradicts the
    // night greeting (the date rolls over at midnight, the child does not).
    progress: (() => {
      const progress = progressFor(state);
      if (phase === 'night' && !progress.complete && progress.coreDone === 0) {
        progress.message = 'Sleepy time — the day starts in the morning.';
      }
      return progress;
    })(),
    streak: streakFor(state, now),
    next,
    phases: routineTimeline().map((section) => ({
      ...section,
      isCurrentPhase: section.phase === phase,
      activities: section.activities.map((a) => ({
        ...a,
        status: isDone(state, a.id) ? 'done'
          : isSatisfied(state, a.id) ? 'satisfied'
            : state.passed.includes(a.id) ? 'passed'
              : next.activityId === a.id ? 'next' : 'todo',
      })),
    })),
  };
}
