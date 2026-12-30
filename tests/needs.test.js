import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  NEEDS_VERSION, NEEDS_STORAGE_KEY, NEED_KEYS, DEFAULT_NEEDS, NEED_FLOORS,
  DECAY_PER_HOUR, MAX_DECAY_MS, RESTORE_DELTAS, MOODS, MOOD_LINES, GREETING_LINES,
  SURPRISES, SURPRISE_META, SURPRISE_MIN_MS, SURPRISE_MAX_MS,
  createNeeds, sanitiseNeeds, parseNeeds, serialiseNeeds, readNeeds, writeNeeds,
  applyDecay, restoreNeeds, touchNeeds, moodFor, moodInfo, hudNeeds,
  returnGreeting, greetOnLoad, createSurpriseScheduler, sanitiseSurpriseScheduler,
  nextSurpriseDelay, pickSurprise, scheduleSurprise, dueSurprise,
} from '../js/needs.js';

const HOUR = 3600000;
const DAY = 24 * HOUR;
const T0 = 1767225600000; // a fixed "now" so every test is deterministic

const stateAt = (meters = {}, at = T0) => ({
  version: NEEDS_VERSION, ...DEFAULT_NEEDS, ...meters, updatedAt: at, lastSeenAt: at,
});

// ---------- Decay: slow, capped, holiday-safe ----------

test('a new pet starts bright, versioned and stamped', () => {
  const state = createNeeds(T0);
  assert.equal(state.version, NEEDS_VERSION);
  assert.deepEqual(
    Object.fromEntries(NEED_KEYS.map((key) => [key, state[key]])),
    DEFAULT_NEEDS,
  );
  assert.equal(state.updatedAt, T0);
  assert.equal(state.lastSeenAt, T0);
  assert.equal(moodFor(state), 'happy');
});

test('decay is slow: an hour away is barely noticeable', () => {
  const after = applyDecay(stateAt(), T0 + HOUR);
  for (const key of NEED_KEYS) {
    assert.equal(after[key], DEFAULT_NEEDS[key] - DECAY_PER_HOUR[key], key);
  }
  assert.equal(after.updatedAt, T0 + HOUR);
  assert.equal(after.lastSeenAt, T0, 'lastSeenAt survives for the greeting');
});

test('decay is capped: a month away counts the same as the cap', () => {
  const capped = applyDecay(stateAt(), T0 + MAX_DECAY_MS);
  const holiday = applyDecay(stateAt(), T0 + 30 * DAY);
  for (const key of NEED_KEYS) assert.equal(holiday[key], capped[key], key);
  // The cap leaves a visible need to meet, not a miserable pet.
  assert.equal(capped.hunger, 46);
  assert.equal(moodFor(capped), 'hungry');
});

test('decay never pushes a meter below its floor, however long or low', () => {
  const low = stateAt({ hunger: 40, clean: 42, sleepy: 36, fun: 41 });
  const after = applyDecay(low, T0 + 365 * DAY);
  for (const key of NEED_KEYS) assert.equal(after[key], NEED_FLOORS[key], key);
  // Already below the floor (hand-edited save): decay makes nothing worse.
  const below = applyDecay(stateAt({ hunger: 5 }), T0 + 7 * DAY);
  assert.equal(below.hunger, 5);
});

test('clock skew charges nothing and does not rewind the clock', () => {
  const before = stateAt();
  const after = applyDecay(before, T0 - DAY);
  assert.deepEqual(after, before);
  assert.deepEqual(applyDecay(before, NaN), before);
});

test('decay does not mutate its input', () => {
  const before = stateAt();
  applyDecay(before, T0 + DAY);
  assert.deepEqual(before, stateAt());
});

// ---------- Restore ----------

test('each caring action restores its meters and clamps at 100', () => {
  const low = stateAt({ hunger: 30, clean: 30, sleepy: 30, fun: 30 });
  assert.equal(restoreNeeds(low, 'feed', T0).hunger, 68);
  assert.equal(restoreNeeds(low, 'milk', T0).hunger, 50);
  assert.equal(restoreNeeds(low, 'bath', T0).clean, 75);
  assert.equal(restoreNeeds(low, 'sleep', T0).sleepy, 80);
  assert.equal(restoreNeeds(low, 'play', T0).fun, 62);
  assert.equal(restoreNeeds(low, 'talk', T0).fun, 38);
  assert.equal(restoreNeeds(low, 'poke', T0).fun, 34);
  assert.equal(restoreNeeds(stateAt({ hunger: 90 }), 'feed', T0).hunger, 100);
  for (const deltas of Object.values(RESTORE_DELTAS)) {
    for (const delta of Object.values(deltas)) assert.ok(delta > 0, 'care never punishes');
  }
});

test('restore settles decay first and stamps the visit', () => {
  const fed = restoreNeeds(stateAt(), 'feed', T0 + MAX_DECAY_MS);
  assert.equal(fed.hunger, 46 + RESTORE_DELTAS.feed.hunger);
  assert.equal(fed.updatedAt, T0 + MAX_DECAY_MS);
  assert.equal(fed.lastSeenAt, T0 + MAX_DECAY_MS);
});

test('app action names alias onto care actions; unknown actions are safe', () => {
  const low = stateAt({ fun: 30, clean: 30, sleepy: 30 });
  for (const alias of ['ball', 'dance', 'trampoline', 'game']) {
    assert.equal(restoreNeeds(low, alias, T0).fun, 62, alias);
  }
  assert.equal(restoreNeeds(low, 'tap', T0).fun, 34);
  assert.equal(restoreNeeds(low, 'heard', T0).fun, 38);
  assert.equal(restoreNeeds(low, 'wake', T0).sleepy, 80);
  assert.deepEqual(restoreNeeds(low, 'explode', T0), low);
  assert.deepEqual(restoreNeeds(low, undefined, T0), low);
});

test('partial care scales, and scale is clamped', () => {
  const dirty = stateAt({ clean: 30, fun: 30 });
  assert.equal(restoreNeeds(dirty, 'bath', T0, { scale: 0.5 }).clean, 52.5);
  assert.equal(restoreNeeds(dirty, 'bath', T0, { scale: 0 }).clean, 30);
  assert.equal(restoreNeeds(dirty, 'bath', T0, { scale: 9 }).clean, 75);
  assert.equal(restoreNeeds(dirty, 'bath', { scale: 0.5 }).clean, 52.5);
});

// ---------- Mood ----------

test('mood is happy when bright, content when merely fine', () => {
  assert.equal(moodFor(stateAt()), 'happy');
  assert.equal(moodFor(stateAt({ hunger: 70, clean: 70, sleepy: 70, fun: 70 })), 'content');
  assert.equal(moodFor(stateAt({ hunger: 56, clean: 90, sleepy: 90, fun: 90 })), 'content');
});

test('each low meter names its mood', () => {
  assert.equal(moodFor(stateAt({ hunger: 50 })), 'hungry');
  assert.equal(moodFor(stateAt({ clean: 50 })), 'dirty');
  assert.equal(moodFor(stateAt({ sleepy: 50 })), 'sleepy');
  assert.equal(moodFor(stateAt({ fun: 50 })), 'bored');
  // A bare meters object works too.
  assert.equal(moodFor({ hunger: 10, clean: 90, sleepy: 90, fun: 90 }), 'hungry');
});

test('mood priority: tummy, rest, wash, play within a band', () => {
  assert.equal(moodFor(stateAt({ hunger: 50, sleepy: 50, clean: 50, fun: 50 })), 'hungry');
  assert.equal(moodFor(stateAt({ sleepy: 50, clean: 50, fun: 50 })), 'sleepy');
  assert.equal(moodFor(stateAt({ clean: 50, fun: 50 })), 'dirty');
});

test('an urgent need outranks a merely-low higher-priority one', () => {
  assert.equal(moodFor(stateAt({ hunger: 50, sleepy: 30 })), 'sleepy');
  assert.equal(moodFor(stateAt({ hunger: 55, fun: 20 })), 'bored');
  // Within the urgent band, priority decides again.
  assert.equal(moodFor(stateAt({ hunger: 30, clean: 20 })), 'hungry');
});

test('moodInfo and hudNeeds carry what the HUD and voice need', () => {
  const info = moodInfo(stateAt({ hunger: 30 }), 5);
  assert.equal(info.mood, 'hungry');
  assert.equal(info.need, 'hunger');
  assert.equal(info.urgent, true);
  assert.ok(MOOD_LINES.hungry.includes(info.line));

  const rows = hudNeeds(stateAt(), T0 + MAX_DECAY_MS);
  assert.deepEqual(rows.map((row) => row.key), [...NEED_KEYS]);
  assert.deepEqual(rows.map((row) => row.label), ['Tummy', 'Clean', 'Rest', 'Fun']);
  const tummy = rows[0];
  assert.equal(tummy.value, 46);
  assert.equal(tummy.fraction, 0.46);
  assert.equal(tummy.status, 'low');
  assert.equal(tummy.isLow, true);
  assert.equal(rows[1].status, 'ok');
  for (const row of rows) assert.ok(row.icon && row.mood);
});

// ---------- Return greeting ----------

test('first visit greets without measuring an absence', () => {
  for (const input of [null, undefined, {}, 'corrupt']) {
    const greeting = returnGreeting(input, T0, { seed: 4 });
    assert.equal(greeting.kind, 'first');
    assert.equal(greeting.absenceMs, 0);
    assert.ok(GREETING_LINES.first.includes(greeting.lines[0]));
    assert.equal(greeting.state.lastSeenAt, T0);
  }
});

test('quick returns are light; longer ones say missed-you', () => {
  const quick = returnGreeting(stateAt(), T0 + 5 * 60000, { seed: 4 });
  assert.equal(quick.kind, 'quick');
  assert.ok(GREETING_LINES.quick.includes(quick.lines[0]));

  const missed = returnGreeting(stateAt(), T0 + 6 * HOUR, { seed: 4 });
  assert.equal(missed.kind, 'missed');
  assert.equal(missed.absenceMs, 6 * HOUR);
  assert.ok(GREETING_LINES.missed.includes(missed.lines[0]));

  const long = returnGreeting(stateAt(), T0 + 14 * DAY, { seed: 4 });
  assert.equal(long.kind, 'long');
  assert.ok(GREETING_LINES.long.includes(long.lines[0]));
});

test('the greeting names the visible need after decay, warmly', () => {
  const greeting = returnGreeting(stateAt(), T0 + DAY, { seed: 4 });
  assert.equal(greeting.mood, 'hungry');
  assert.equal(greeting.need, 'hunger');
  assert.ok(MOOD_LINES.hungry.includes(greeting.lines[1]));
  assert.equal(greeting.text, greeting.lines.join(' '));
  // The handed-back state is settled and seen: decay is charged once.
  assert.equal(greeting.state.hunger, 46);
  assert.equal(greeting.state.lastSeenAt, T0 + DAY);
  assert.deepEqual(applyDecay(greeting.state, T0 + DAY), greeting.state);
});

test('a contented pet greets with play, not a need', () => {
  const greeting = returnGreeting(stateAt(), T0 + HOUR, { seed: 4 });
  assert.equal(greeting.need, null);
  assert.ok(MOOD_LINES[greeting.mood].includes(greeting.lines[1]));
});

test('greetOnLoad measures absence before stamping the visit', () => {
  const data = {};
  const storage = { getItem: (k) => data[k] ?? null, setItem: (k, v) => (data[k] = v) };
  assert.equal(greetOnLoad(storage, T0, { seed: 4 }).kind, 'first');

  writeNeeds(storage, stateAt());
  const back = greetOnLoad(storage, T0 + DAY, { seed: 4 });
  assert.equal(back.kind, 'long');
  assert.equal(back.need, 'hunger');
  assert.equal(back.state.lastSeenAt, T0 + DAY);

  data[NEEDS_STORAGE_KEY] = '{corrupt';
  assert.equal(greetOnLoad(storage, T0, { seed: 4 }).kind, 'first');
  const broken = { getItem() { throw new Error('blocked'); } };
  assert.equal(greetOnLoad(broken, T0, { seed: 4 }).kind, 'first');
});

test('greetings are seeded and repeatable', () => {
  const a = returnGreeting(stateAt(), T0 + DAY, { seed: 99 });
  const b = returnGreeting(stateAt(), T0 + DAY, { seed: 99 });
  assert.equal(a.text, b.text);
});

test('no line anywhere blames, guilts or frightens the child', () => {
  const banned = /sad|starv|neglect|where were you|left me|alone|die|dead|miserable|guilt|angry|disappoint/i;
  const pools = [
    ...Object.values(MOOD_LINES).flat(),
    ...Object.values(GREETING_LINES).flat(),
    ...Object.values(SURPRISE_META).map((meta) => meta.line),
  ];
  for (const line of pools) assert.doesNotMatch(line, banned, line);
  for (const mood of MOODS) assert.ok(MOOD_LINES[mood].length > 0, mood);
});

// ---------- Idle surprise scheduler ----------

test('surprise delays are seeded and always within 20-40 seconds', () => {
  for (let seed = 0; seed < 50; seed++) {
    for (let count = 0; count < 20; count++) {
      const delay = nextSurpriseDelay(seed, count);
      assert.ok(delay >= SURPRISE_MIN_MS && delay <= SURPRISE_MAX_MS, `${seed}/${count}: ${delay}`);
      assert.equal(delay, nextSurpriseDelay(seed, count), 'same seed, same delay');
    }
  }
  const scheduler = createSurpriseScheduler(7, T0);
  assert.ok(scheduler.nextAt - T0 >= SURPRISE_MIN_MS);
  assert.ok(scheduler.nextAt - T0 <= SURPRISE_MAX_MS);
});

test('nothing is due early; exactly one surprise is due after any gap', () => {
  const scheduler = createSurpriseScheduler(7, T0);
  assert.equal(dueSurprise(scheduler, scheduler.nextAt - 1), null);

  const due = dueSurprise(scheduler, scheduler.nextAt);
  assert.ok(SURPRISES.includes(due.surprise));
  assert.equal(due.line, SURPRISE_META[due.surprise].line);
  assert.equal(due.gentle, true);
  assert.equal(due.scheduler.count, 1);
  assert.equal(due.scheduler.last, due.surprise);
  assert.ok(due.scheduler.nextAt - scheduler.nextAt >= SURPRISE_MIN_MS);

  // Tab asleep for a day: one surprise, next timed from now, no burst.
  const late = dueSurprise(scheduler, T0 + DAY);
  assert.equal(late.scheduler.count, 1);
  assert.ok(late.scheduler.nextAt - (T0 + DAY) >= SURPRISE_MIN_MS);
  assert.ok(late.scheduler.nextAt - (T0 + DAY) <= SURPRISE_MAX_MS);
});

test('surprises never repeat back-to-back and the sequence is seeded', () => {
  const run = (seed) => {
    let scheduler = createSurpriseScheduler(seed, T0);
    const seen = [];
    for (let i = 0; i < 60; i++) {
      const due = dueSurprise(scheduler, scheduler.nextAt);
      seen.push(due.surprise);
      scheduler = due.scheduler;
    }
    return seen;
  };
  const seen = run(42);
  for (let i = 1; i < seen.length; i++) assert.notEqual(seen[i], seen[i - 1]);
  assert.deepEqual(run(42), seen, 'same seed, same show');
  assert.ok(new Set(seen).size > 1, 'and it varies');
});

test('surprises fit the mood: yawns when sleepy, play when bored', () => {
  assert.equal(pickSurprise(3, 0, { mood: 'sleepy' }), 'yawn');
  assert.equal(pickSurprise(3, 0, { mood: 'dirty' }), 'sneeze');
  assert.equal(pickSurprise(3, 0, { mood: 'hungry' }), 'hiccup');
  assert.ok(['peekaboo', 'butterfly'].includes(pickSurprise(3, 0, { mood: 'bored' })));
  // The no-repeat rule beats the mood fit.
  assert.notEqual(pickSurprise(3, 0, { mood: 'sleepy', last: 'yawn' }), 'yawn');
  for (const id of SURPRISES) {
    assert.equal(SURPRISE_META[id].gentle, true, id);
    assert.ok(SURPRISE_META[id].durationMs > 0, id);
  }
});

test('re-arming on activity pushes the surprise out again', () => {
  const scheduler = createSurpriseScheduler(7, T0);
  const rearmed = scheduleSurprise(scheduler, T0 + 15000);
  assert.ok(rearmed.nextAt - (T0 + 15000) >= SURPRISE_MIN_MS);
  assert.equal(dueSurprise(rearmed, scheduler.nextAt), null);
});

test('a corrupt scheduler heals instead of firing immediately', () => {
  for (const input of [null, 'junk', [], { seed: 'x', count: -3, last: 'nope', nextAt: 'soon' }]) {
    const healed = sanitiseSurpriseScheduler(input, T0);
    assert.equal(healed.version, NEEDS_VERSION);
    assert.ok(healed.nextAt - T0 >= SURPRISE_MIN_MS);
    assert.equal(dueSurprise(healed, T0), null);
  }
});

// ---------- Sanitise / parse / persist ----------

test('corrupt saves heal to a fresh cheerful pet', () => {
  for (const raw of [null, undefined, '', '{not json', '42', '"hi"', '[1,2]']) {
    const state = parseNeeds(raw, T0);
    assert.equal(state.version, NEEDS_VERSION);
    assert.equal(state.hunger, DEFAULT_NEEDS.hunger);
    assert.equal(state.updatedAt, T0);
  }
  assert.deepEqual(sanitiseNeeds(null, T0), createNeeds(T0));
});

test('out-of-range and wrong-typed meters are healed per-field', () => {
  const state = sanitiseNeeds(
    { hunger: 250, clean: -5, sleepy: '64', fun: true, updatedAt: T0, lastSeenAt: T0 },
    T0,
  );
  assert.equal(state.hunger, 100);
  assert.equal(state.clean, 0);
  assert.equal(state.sleepy, 64);
  assert.equal(state.fun, DEFAULT_NEEDS.fun, 'a boolean is not a meter');
});

test('nested and older-version saves migrate; extra fields drop', () => {
  const state = sanitiseNeeds(
    { version: 0, meters: { hunger: 60, clean: 61 }, updatedAt: T0, cheat: 999 },
    T0,
  );
  assert.equal(state.version, NEEDS_VERSION);
  assert.equal(state.hunger, 60);
  assert.equal(state.clean, 61);
  assert.equal(state.sleepy, DEFAULT_NEEDS.sleepy);
  assert.equal('cheat' in state, false);
  assert.equal(state.lastSeenAt, T0, 'lastSeenAt falls back to updatedAt');
});

test('future timestamps clamp to now', () => {
  const state = sanitiseNeeds(stateAt({}, T0 + 7 * DAY), T0);
  assert.equal(state.updatedAt, T0);
  assert.equal(state.lastSeenAt, T0);
});

test('state survives a serialise/parse round trip', () => {
  const before = restoreNeeds(stateAt({ hunger: 41.25 }), 'milk', T0 + HOUR);
  assert.deepEqual(parseNeeds(serialiseNeeds(before), T0 + HOUR), before);
});

test('storage helpers round-trip and survive a broken store', () => {
  const data = {};
  const storage = { getItem: (k) => data[k] ?? null, setItem: (k, v) => (data[k] = v) };
  writeNeeds(storage, stateAt({ fun: 44 }));
  assert.ok(NEEDS_STORAGE_KEY in data);
  assert.equal(readNeeds(storage, T0).fun, 44);

  data[NEEDS_STORAGE_KEY] = '{corrupt';
  assert.equal(readNeeds(storage, T0).fun, DEFAULT_NEEDS.fun);

  const broken = {
    getItem() { throw new Error('blocked'); },
    setItem() { throw new Error('full'); },
  };
  assert.equal(readNeeds(broken, T0).hunger, DEFAULT_NEEDS.hunger);
  writeNeeds(broken, stateAt()); // does not throw
  writeNeeds(null, stateAt());
});

test('touchNeeds settles decay and stamps the visit', () => {
  const touched = touchNeeds(stateAt(), T0 + 2 * HOUR);
  assert.equal(touched.hunger, DEFAULT_NEEDS.hunger - 2 * DECAY_PER_HOUR.hunger);
  assert.equal(touched.lastSeenAt, T0 + 2 * HOUR);
  assert.equal(touched.updatedAt, T0 + 2 * HOUR);
});
