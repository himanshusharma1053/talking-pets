import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  ROUTINE_VERSION, ROUTINE_STORAGE_KEY, PHASES, PHASE_META, EFFECT_KEYS,
  NEEDS_KEY_FOR_EFFECT, PET_STATES, PET_DETAILS, ACTIVITIES, ACTIVITY_IDS,
  CORE_ACTIVITIES, OPTIONAL_ACTIVITIES, CORE_UNIT_COUNT, HISTORY_LIMIT_DAYS,
  activityById, getActivity, isActivityId, activitiesForPhase, routineTimeline,
  routineDateKey, minutesOfDay, phaseForTime, phaseAt, createRoutineState,
  sanitiseRoutineState, sanitizeRoutineState, parseRoutineState,
  serialiseRoutineState, serializeRoutineState, readRoutineState,
  writeRoutineState, ensureToday, isDone, isSatisfied, progressFor,
  praiseFor, inviteFor, nextActivity, nextActivityId, completeActivity,
  undoActivity, passActivity, clearPass, streakFor, daySummary,
} from '../js/routine.js';
import { SONG_IDS } from '../js/songs.js';
import { RECORDINGS } from '../js/sounds.js';

// Local-time dates so the suite passes in every timezone.
const at = (day, h, m = 0) => new Date(2026, 11, day, h, m); // Dec 2026
const MORNING = at(30, 7, 10);

const completeAllCore = (state, now = MORNING) => {
  let s = state;
  for (const a of CORE_ACTIVITIES) s = completeActivity(s, a.id, { now }).state;
  return s;
};

// ---------- Catalogue ----------

test('catalogue covers the whole requested day, once each, in order', () => {
  assert.deepEqual(ACTIVITY_IDS, [
    'wake-up', 'potty-time', 'wash-hands-face', 'brush-teeth', 'breakfast',
    'pancakes', 'vitamin', 'dress-up', 'school', 'lunch', 'park-playtime',
    'snack', 'dinner', 'bath-time', 'shower', 'pyjamas', 'story-time', 'bedtime',
  ]);
  assert.equal(new Set(ACTIVITY_IDS).size, ACTIVITIES.length);
  assert.deepEqual(ACTIVITIES.map((a) => a.order),
    ACTIVITIES.map((_, i) => i + 1), 'orders are 1..n with no gaps');
  const suggested = ACTIVITIES.map((a) => a.suggestedMin);
  assert.deepEqual([...suggested].sort((a, b) => a - b), suggested,
    'suggested times run forwards through the day');
});

test('every activity is complete, frozen UI-ready data', () => {
  for (const a of ACTIVITIES) {
    assert.ok(Object.isFrozen(a), a.id);
    assert.ok(a.title && a.icon && a.invite, a.id);
    assert.ok(PHASES.includes(a.phase), a.id);
    assert.match(a.suggestedTime, /^\d{2}:\d{2}$/, a.id);
    assert.ok(a.windowMin.start <= a.suggestedMin && a.suggestedMin <= a.windowMin.end, a.id);
    assert.ok(a.durationMin > 0 && a.playDurationSec > 0, a.id);
    assert.ok(a.steps.length >= 3 && a.praise.length >= 2, a.id);
    assert.equal(getActivity(a.id), a);
    assert.ok(isActivityId(a.id));
  }
  assert.equal(activityById('nope'), null);
  assert.equal(isActivityId('nope'), false);
  assert.ok(Object.isFrozen(ACTIVITIES));
});

test('phases tile the day: morning, afternoon, evening, night', () => {
  assert.deepEqual(PHASES, ['morning', 'afternoon', 'evening', 'night']);
  assert.equal(phaseForTime('07:00'), 'morning');
  assert.equal(phaseForTime('11:59'), 'morning');
  assert.equal(phaseForTime('12:00'), 'afternoon');
  assert.equal(phaseForTime('16:59'), 'afternoon');
  assert.equal(phaseForTime('17:00'), 'evening');
  assert.equal(phaseForTime('19:59'), 'evening');
  assert.equal(phaseForTime('20:00'), 'night');
  assert.equal(phaseForTime('23:30'), 'night');
  assert.equal(phaseForTime('02:00'), 'night', 'night wraps past midnight');
  assert.equal(phaseForTime('04:59'), 'night');
  assert.equal(phaseForTime('05:00'), 'morning');
  assert.equal(phaseAt(at(30, 15)), 'afternoon');
  for (let m = 0; m < 24 * 60; m += 15) {
    assert.ok(PHASES.includes(phaseForTime(m)), `minute ${m} has a phase`);
  }
  for (const phase of PHASES) {
    assert.ok(PHASE_META[phase].label && PHASE_META[phase].greeting);
    assert.ok(activitiesForPhase(phase).length > 0, phase);
  }
  const timeline = routineTimeline();
  assert.deepEqual(timeline.map((s) => s.phase), PHASES);
  assert.equal(timeline.flatMap((s) => s.activities).length, ACTIVITIES.length);
  assert.ok(!routineTimeline({ includeOptional: false })
    .flatMap((s) => s.activities).some((a) => a.optional));
});

test('animation maps only to existing pet-view states/details; sound to real cues/songs', () => {
  for (const a of ACTIVITIES) {
    assert.ok(PET_STATES.includes(a.animation.state), `${a.id}: ${a.animation.state}`);
    assert.ok(a.animation.detail === null || PET_DETAILS.includes(a.animation.detail),
      `${a.id}: ${a.animation.detail}`);
    assert.ok(a.animation.cue, a.id);
    assert.ok(a.sound.cue in RECORDINGS, `${a.id}: sound ${a.sound.cue}`);
    assert.ok(a.sound.songId === null || SONG_IDS.includes(a.sound.songId),
      `${a.id}: song ${a.sound.songId}`);
  }
  assert.equal(activityById('bedtime').animation.state, 'sleeping');
  assert.equal(activityById('breakfast').animation.detail, 'feed');
  assert.equal(activityById('story-time').sound.songId, 'twinkle-twinkle');
});

test('effects only ever add, in both vocabularies', () => {
  for (const a of ACTIVITIES) {
    assert.deepEqual(Object.keys(a.effects).sort(), [...EFFECT_KEYS].sort(), a.id);
    for (const key of EFFECT_KEYS) {
      assert.ok(a.effects[key] >= 0, `${a.id}.${key} never subtracts`);
      const needsKey = NEEDS_KEY_FOR_EFFECT[key];
      if (a.effects[key]) assert.equal(a.needsEffects[needsKey], a.effects[key], a.id);
      else assert.ok(!(needsKey in a.needsEffects), a.id);
    }
    assert.ok(Object.values(a.effects).some((v) => v > 0), `${a.id} gives something`);
  }
  assert.equal(NEEDS_KEY_FOR_EFFECT.energy, 'sleepy');
  assert.equal(NEEDS_KEY_FOR_EFFECT.happy, 'fun');
  assert.ok(activityById('breakfast').effects.hunger > 0);
  assert.ok(activityById('bath-time').effects.clean > 0);
  assert.ok(activityById('bedtime').effects.energy > 0);
  assert.ok(activityById('park-playtime').effects.happy > 0);
});

test('child-safe wording: potty is tasteful, vitamin is grown-up led, no shame anywhere', () => {
  const potty = activityById('potty-time');
  assert.match(potty.title, /potty/i);
  assert.ok(potty.steps.some((s) => /flush/i.test(s)));
  assert.ok(potty.steps.some((s) => /wash your hands/i.test(s)),
    'hand-washing after is a named step');

  const vitamin = activityById('vitamin');
  assert.equal(vitamin.optional, true);
  assert.equal(vitamin.grownUp, true);
  assert.match(vitamin.title, /grown-up/i);
  assert.match(`${vitamin.invite} ${vitamin.steps.join(' ')}`, /grown-up/i);
  assert.ok(!/medicine|tablet|pill|dose/i.test(JSON.stringify(vitamin)));

  const pancakes = activityById('pancakes');
  assert.equal(pancakes.optional, true, 'a special, never a requirement');
  assert.equal(pancakes.grownUp, true, 'hot pan = grown-up helps');

  const everything = JSON.stringify(ACTIVITIES).toLowerCase();
  for (const banned of ['naughty', 'dirty boy', 'dirty girl', 'shame', 'punish',
    'you must', 'failed', 'overdue', 'streak lost', 'poopoo', 'poo-poo']) {
    assert.ok(!everything.includes(banned), `no "${banned}"`);
  }
});

test('optional and either/or activities never block a complete day', () => {
  assert.deepEqual(OPTIONAL_ACTIVITIES.map((a) => a.id), ['pancakes', 'vitamin']);
  assert.equal(activityById('bath-time').choiceGroup, 'evening-wash');
  assert.equal(activityById('shower').choiceGroup, 'evening-wash');
  assert.equal(CORE_UNIT_COUNT, CORE_ACTIVITIES.length - 1, 'bath/shower = one unit');

  // Shower instead of bath, no pancakes/vitamin: still a complete day.
  let s = createRoutineState(MORNING);
  for (const a of CORE_ACTIVITIES) {
    if (a.id !== 'bath-time') s = completeActivity(s, a.id, { now: MORNING }).state;
  }
  const progress = progressFor(s);
  assert.equal(progress.complete, true);
  assert.equal(progress.percent, 100);
  assert.equal(progress.optionalDone, 0);
  assert.ok(isSatisfied(s, 'bath-time'), 'shower satisfies the wash group');
  assert.ok(!isDone(s, 'bath-time'));
});

// ---------- Time helpers ----------

test('minutesOfDay and routineDateKey forgive their inputs', () => {
  assert.equal(minutesOfDay('07:30'), 450);
  assert.equal(minutesOfDay(450), 450);
  assert.equal(minutesOfDay(at(30, 7, 30)), 450);
  assert.equal(minutesOfDay(at(30, 7, 30).getTime()), 450);
  assert.equal(minutesOfDay('25:00'), null);
  assert.equal(minutesOfDay('banana'), null);
  assert.equal(minutesOfDay(null), null);
  assert.equal(routineDateKey(at(30, 7)), '2026-12-30');
  assert.equal(routineDateKey('2026-12-30'), '2026-12-30');
  assert.equal(routineDateKey('2026-02-30'), null, 'overflow dates rejected');
  assert.equal(routineDateKey('nope'), null);
});

// ---------- State, persistence, rollover ----------

test('a fresh state is versioned, dated and empty', () => {
  const s = createRoutineState(MORNING);
  assert.equal(s.version, ROUTINE_VERSION);
  assert.equal(s.date, '2026-12-30');
  assert.deepEqual(s.done, {});
  assert.deepEqual(s.passed, []);
  assert.deepEqual(s.history, {});
  assert.equal(progressFor(s).percent, 0);
  assert.match(progressFor(s).message, /brand-new/);
});

test('sanitise heals corrupt saves and never throws or mutates', () => {
  for (const junk of [null, undefined, 42, 'not json', [], {}, { done: 'x' }]) {
    const s = sanitiseRoutineState(junk, MORNING);
    assert.equal(s.version, ROUTINE_VERSION);
    assert.ok(s.date);
  }
  const messy = {
    date: '2026-12-30',
    done: { breakfast: MORNING.getTime(), 'made-up': 1, lunch: 'soon' },
    passed: ['snack', 'snack', 'breakfast', 'made-up'],
    history: { '2026-12-29': { done: ['wake-up', 'made-up'] }, 'not-a-date': { done: [] } },
    extra: 'dropped',
  };
  const before = JSON.stringify(messy);
  const s = sanitiseRoutineState(messy, MORNING);
  assert.equal(JSON.stringify(messy), before, 'input untouched');
  assert.deepEqual(Object.keys(s.done).sort(), ['breakfast', 'lunch']);
  assert.deepEqual(s.passed, ['snack'], 'deduped, unknowns and done dropped');
  assert.deepEqual(Object.keys(s.history), ['2026-12-29']);
  assert.deepEqual(s.history['2026-12-29'].done, ['wake-up']);
  assert.equal(s.history['2026-12-29'].complete, false);
  assert.ok(!('extra' in s));
  // Array-shaped done from another version is forgiven.
  assert.ok(isDone(sanitiseRoutineState({ done: ['snack'] }, MORNING), 'snack'));
  assert.equal(sanitizeRoutineState, sanitiseRoutineState);
});

test('serialise/parse and injected storage round-trip; blocked storage is safe', () => {
  let s = completeActivity(createRoutineState(MORNING), 'wake-up', { now: MORNING }).state;
  s = passActivity(s, 'school', { now: MORNING });
  const round = parseRoutineState(serialiseRoutineState(s), MORNING);
  assert.deepEqual(round.done, s.done);
  assert.deepEqual(round.passed, ['school']);
  assert.equal(serializeRoutineState, serialiseRoutineState);
  assert.deepEqual(parseRoutineState('', MORNING).done, {});
  assert.deepEqual(parseRoutineState('{broken', MORNING).done, {});

  const store = new Map();
  const storage = {
    getItem: (k) => store.get(k) ?? null,
    setItem: (k, v) => store.set(k, v),
  };
  writeRoutineState(storage, s);
  assert.ok(store.has(ROUTINE_STORAGE_KEY));
  assert.deepEqual(readRoutineState(storage, MORNING).done, s.done);

  const blocked = {
    getItem: () => { throw new Error('no'); },
    setItem: () => { throw new Error('full'); },
  };
  assert.doesNotThrow(() => writeRoutineState(blocked, s));
  assert.deepEqual(readRoutineState(blocked, MORNING).done, {});
  assert.doesNotThrow(() => readRoutineState(null, MORNING));
});

test('ensureToday archives yesterday as it was and starts fresh', () => {
  let s = createRoutineState(at(29, 8));
  s = completeActivity(s, 'wake-up', { now: at(29, 8) }).state;
  s = passActivity(s, 'school', { now: at(29, 8) });
  const today = ensureToday(s, MORNING);
  assert.equal(today.date, '2026-12-30');
  assert.deepEqual(today.done, {});
  assert.deepEqual(today.passed, []);
  assert.deepEqual(today.history['2026-12-29'].done, ['wake-up']);
  assert.equal(today.history['2026-12-29'].complete, false);
  // Same day passes through untouched.
  assert.equal(ensureToday(today, MORNING).date, '2026-12-30');
  // A day with nothing done leaves no history entry to feel bad about.
  const empty = ensureToday(createRoutineState(at(29, 8)), MORNING);
  assert.deepEqual(empty.history, {});
});

test('history is capped so storage stays tiny', () => {
  const history = {};
  for (let i = 0; i < HISTORY_LIMIT_DAYS + 25; i += 1) {
    history[routineDateKey(new Date(2026, 0, 1 + i))] = { done: ['wake-up'] };
  }
  const s = sanitiseRoutineState({ date: '2026-12-30', history }, MORNING);
  assert.equal(Object.keys(s.history).length, HISTORY_LIMIT_DAYS);
});

// ---------- Completing, passing, undo ----------

test('completeActivity celebrates and returns the full UI bundle, immutably', () => {
  const before = createRoutineState(MORNING);
  const result = completeActivity(before, 'breakfast', { now: MORNING, seed: 7 });
  assert.deepEqual(before.done, {}, 'input state untouched');
  assert.equal(result.activity.id, 'breakfast');
  assert.equal(result.alreadyDone, false);
  assert.ok(result.activity.praise.includes(result.praise));
  assert.equal(result.effects, result.activity.effects);
  assert.equal(result.needsEffects.hunger, result.effects.hunger);
  assert.equal(result.animation.state, 'acting');
  assert.equal(result.sound.cue, 'pop');
  assert.ok(isDone(result.state, 'breakfast'));
  assert.equal(result.state.done.breakfast, MORNING.getTime());
  assert.equal(result.progress.doneCount, 1);
  assert.ok(result.next.activity);
  assert.deepEqual(result.state.history['2026-12-30'].done, ['breakfast']);

  const again = completeActivity(result.state, 'breakfast', { now: at(30, 8), seed: 7 });
  assert.equal(again.alreadyDone, true);
  assert.equal(again.state.done.breakfast, MORNING.getTime(), 'first time kept');
  assert.equal(again.praise, result.praise, 'seeded praise is stable');
});

test('unknown activities are a gentle no-op, never a throw', () => {
  const s = createRoutineState(MORNING);
  const result = completeActivity(s, 'skydiving', { now: MORNING });
  assert.equal(result.activity, null);
  assert.equal(result.praise, null);
  assert.deepEqual(result.state.done, {});
  assert.equal(passActivity(s, 'skydiving', { now: MORNING }).passed.length, 0);
  assert.equal(undoActivity(s, 'skydiving', { now: MORNING }).date, s.date);
  assert.match(inviteFor('skydiving'), /lovely/);
  assert.equal(praiseFor('skydiving'), 'Lovely job!');
});

test('pass means maybe-later: no progress or streak penalty, easily undone', () => {
  let s = createRoutineState(MORNING);
  s = passActivity(s, 'wake-up', { now: MORNING });
  assert.deepEqual(s.passed, ['wake-up']);
  assert.equal(progressFor(s).coreDone, 0);
  assert.notEqual(nextActivity(s, { now: MORNING }).activityId, 'wake-up',
    'passed things stop being suggested first');
  s = clearPass(s, 'wake-up', { now: MORNING });
  assert.deepEqual(s.passed, []);
  // Completing a passed activity clears the pass.
  s = passActivity(s, 'wake-up', { now: MORNING });
  s = completeActivity(s, 'wake-up', { now: MORNING }).state;
  assert.deepEqual(s.passed, []);
  // Undo removes the tick and the history entry, no questions asked.
  s = undoActivity(s, 'wake-up', { now: MORNING });
  assert.ok(!isDone(s, 'wake-up'));
  assert.ok(!('2026-12-30' in s.history));
});

test('praise and invites are deterministic and activity-specific', () => {
  for (const a of ACTIVITIES) {
    assert.ok(a.praise.includes(praiseFor(a.id, 3)), a.id);
    assert.equal(praiseFor(a.id, 3), praiseFor(a.id, 3));
    assert.equal(inviteFor(a.id), a.invite);
  }
});

// ---------- Next-activity logic ----------

test('next: in-window first, then upcoming, then friendly catch-up', () => {
  const fresh = createRoutineState(MORNING);
  const morning = nextActivity(fresh, { now: at(30, 7, 2) });
  assert.equal(morning.activityId, 'wake-up');
  assert.equal(morning.reason, 'now');

  // Mid-morning with the early things done: dress-up/school are in window.
  let s = fresh;
  for (const id of ['wake-up', 'potty-time', 'wash-hands-face', 'brush-teeth', 'breakfast']) {
    s = completeActivity(s, id, { now: MORNING }).state;
  }
  assert.equal(nextActivity(s, { now: at(30, 8, 20) }).activityId, 'dress-up');

  // Nothing in window at 10:45 (school done): lunch is next up.
  s = completeActivity(s, 'dress-up', { now: MORNING }).state;
  s = completeActivity(s, 'school', { now: MORNING }).state;
  const upcoming = nextActivity(s, { now: at(30, 10, 45) });
  assert.equal(upcoming.activityId, 'lunch');
  assert.equal(upcoming.reason, 'upcoming');

  // Late evening, morning things undone, evening done: gentle catch-up,
  // earliest first, with no comment on the time.
  let evening = createRoutineState(at(30, 19, 50));
  for (const id of ['dinner', 'bath-time', 'pyjamas', 'story-time', 'bedtime']) {
    evening = completeActivity(evening, id, { now: at(30, 19, 50) }).state;
  }
  // 21:45 is night: Wake Up is tomorrow's first thing, not a catch-up
  // to do now (QA 30 Dec: night greeting + "Up next: Wake Up").
  const catchUp = nextActivity(evening, { now: at(30, 21, 45) });
  assert.equal(catchUp.reason, 'in-the-morning');
  assert.equal(catchUp.activityId, 'wake-up');

  // 03:00, fresh date: same story, and no "brand-new day" progress copy
  // contradicting the night greeting.
  const night = daySummary(createRoutineState(at(31, 3, 0)), { now: at(31, 3, 0) });
  assert.equal(night.phase, 'night');
  assert.match(night.greeting, /night-time/);
  assert.equal(night.next.activityId, 'wake-up');
  assert.equal(night.next.reason, 'in-the-morning');
  assert.doesNotMatch(night.progress.message, /brand-new day/);
  assert.match(night.progress.message, /Sleepy time/);
});

test('next: all core done offers a treat, then rests; passed-only is softest', () => {
  const done = completeAllCore(createRoutineState(MORNING));
  const treat = nextActivity(done, { now: MORNING });
  assert.equal(treat.reason, 'optional');
  assert.equal(treat.activityId, 'pancakes');
  const all = completeActivity(
    completeActivity(done, 'pancakes', { now: MORNING }).state,
    'vitamin', { now: MORNING },
  ).state;
  assert.deepEqual(
    (({ activity, reason }) => ({ activity, reason }))(nextActivity(all, { now: MORNING })),
    { activity: null, reason: 'all-done' },
  );
  assert.equal(nextActivity(done, { now: MORNING, includeOptional: false }).reason, 'all-done');
  assert.equal(nextActivityId(done, { now: MORNING }), 'pancakes');

  let passedAll = createRoutineState(MORNING);
  for (const a of CORE_ACTIVITIES) passedAll = passActivity(passedAll, a.id, { now: MORNING });
  const soft = nextActivity(passedAll, { now: MORNING });
  assert.equal(soft.reason, 'maybe-later');
  assert.equal(progressFor(passedAll).complete, false);
});

test('progress counts units, phases and optionals honestly', () => {
  let s = createRoutineState(MORNING);
  for (const id of ['wake-up', 'breakfast', 'pancakes', 'bath-time', 'shower']) {
    s = completeActivity(s, id, { now: MORNING }).state;
  }
  const p = progressFor(s);
  assert.equal(p.doneCount, 5);
  assert.equal(p.optionalDone, 1);
  assert.equal(p.coreDone, 3, 'wake + breakfast + one wash unit');
  assert.equal(p.coreTotal, CORE_UNIT_COUNT);
  assert.equal(p.percent, Math.round((3 / CORE_UNIT_COUNT) * 100));
  assert.equal(p.byPhase.morning.done, 2);
  assert.equal(p.byPhase.evening.done, 1);
  assert.equal(p.complete, false);
  assert.match(p.message, /Every little thing counts/);
});

// ---------- Streaks ----------

test('streaks celebrate consecutive complete days and never punish a gap', () => {
  let s = createRoutineState(at(28, 8));
  s = completeAllCore(s, at(28, 8));
  s = ensureToday(s, at(29, 8));
  s = completeAllCore(s, at(29, 8));
  // Today still in progress: yesterday-ending streak stands.
  const inProgress = streakFor(ensureToday(s, MORNING), MORNING);
  assert.equal(inProgress.current, 2);
  assert.equal(inProgress.best, 2);
  assert.equal(inProgress.totalCompleteDays, 2);
  assert.equal(inProgress.todayComplete, false);
  assert.match(inProgress.message, /2 wonderful days/);

  const doneToday = completeAllCore(ensureToday(s, MORNING), MORNING);
  assert.equal(streakFor(doneToday, MORNING).current, 3);
  assert.equal(streakFor(doneToday, MORNING).todayComplete, true);

  // A quiet day pauses, never shames: count restarts, memory remains.
  const afterGap = streakFor(ensureToday(doneToday, at(31 + 1, 8)), at(31 + 1, 8));
  assert.equal(afterGap.current, 0);
  assert.equal(afterGap.best, 3);
  assert.equal(afterGap.totalCompleteDays, 3);
  assert.match(afterGap.message, /Every lovely day counts/);
  assert.ok(!/lost|broken|missed|failed/i.test(afterGap.message));

  const fresh = streakFor(createRoutineState(MORNING), MORNING);
  assert.equal(fresh.current, 0);
  assert.match(fresh.message, /first full day/);
});

// ---------- Day summary for the UI ----------

test('daySummary gives phase sections with per-activity status', () => {
  let s = createRoutineState(MORNING);
  s = completeActivity(s, 'wake-up', { now: MORNING }).state;
  s = completeActivity(s, 'shower', { now: MORNING }).state;
  s = passActivity(s, 'school', { now: MORNING });
  const summary = daySummary(s, { now: at(30, 7, 10) });
  assert.equal(summary.date, '2026-12-30');
  assert.equal(summary.phase, 'morning');
  assert.match(summary.greeting, /Good morning/);
  assert.deepEqual(summary.phases.map((p) => p.phase), PHASES);
  assert.equal(summary.phases[0].isCurrentPhase, true);
  const byId = Object.fromEntries(
    summary.phases.flatMap((p) => p.activities).map((a) => [a.id, a.status]),
  );
  assert.equal(byId['wake-up'], 'done');
  assert.equal(byId.shower, 'done');
  assert.equal(byId['bath-time'], 'satisfied');
  assert.equal(byId.school, 'passed');
  assert.equal(byId[summary.next.activityId], 'next');
  assert.equal(summary.progress.doneCount, 2);
  assert.equal(summary.streak.current, 0);
});

test('future clock: a future-dated save starts a fresh today, history kept', () => {
  // Clock set ahead to the 31st, activities done there, then corrected
  // back to the 30th: today is fresh (not the future day already done),
  // and the future day is kept in history, not thrown away.
  let s = createRoutineState(at(28, 8));
  s = completeActivity(s, 'wake-up', { now: at(28, 8) }).state;
  s = ensureToday(s, at(31, 8)); // clock jumps ahead
  s = completeActivity(s, 'breakfast', { now: at(31, 8) }).state;
  s = passActivity(s, 'school', { now: at(31, 8) });
  const back = ensureToday(s, MORNING); // clock corrected to the 30th
  assert.equal(back.date, '2026-12-30', 'fresh day today, not stuck in the future');
  assert.deepEqual(back.done, {});
  assert.deepEqual(back.passed, []);
  assert.deepEqual(back.history['2026-12-28'].done, ['wake-up'], 'earlier history kept');
  assert.deepEqual(back.history['2026-12-31'].done, ['breakfast'], 'future day kept in history');
  // A future complete day does not inflate streaks before it happens...
  let f = ensureToday(createRoutineState(MORNING), at(31, 8));
  f = completeAllCore(f, at(31, 8));
  const streak = streakFor(ensureToday(f, MORNING), MORNING);
  assert.equal(streak.totalCompleteDays, 0);
  assert.equal(streak.best, 0);
  // ...and when the 31st really arrives, its done activities are restored
  // from history instead of being asked for again.
  const arrived = ensureToday(ensureToday(f, MORNING), at(31, 8));
  assert.equal(arrived.date, '2026-12-31');
  assert.ok(isDone(arrived, 'wake-up') && isDone(arrived, 'bedtime'));
  assert.equal(progressFor(arrived).complete, true);
});
