// Routine UI: child-facing renderer for js/routine.js ("My day").
//
// Self-contained: builds its own DOM with createElement/textContent only
// (never innerHTML) and injects one <style> whose every selector is a
// `routine-` class, so styles.css needs no changes. Kindness rules from
// routine.js are kept in the copy: passing is "maybe later", progress and
// streaks only celebrate, nothing is ever overdue, lost or broken.
//
// API
// ---
//   import { mount } from './routine-ui.js';
//   const ui = mount(el, {
//     onActivity, // (event) => void — { type: 'complete'|'pass'|'undo'|
//                 //   'clear-pass', activity, activityId, praise,
//                 //   effects, needsEffects, animation, sound,
//                 //   progress, streak, next, state }
//                 //   ('complete' carries completeActivity()'s result)
//     onSong,     // (songId, activity) => void — sing-along tapped
//     say,        // (text) => void — pet speaks invite/praise lines
//     storage,    // optional localStorage-like; defaults to
//                 // globalThis.localStorage, null = memory only
//     state,      // optional initial routine state (else read from storage)
//     now,        // optional () => Date|ms, or a Date|ms (tests/clock)
//     document,   // optional; defaults to el.ownerDocument / global
//     sayOnOpen,  // optional; false = expanding a card stays quiet
//   });
//   ui.root                 // mounted <section class="routine-ui">
//   ui.refresh({ reload })  // re-render (reload: re-read storage first)
//   ui.complete(id) / ui.pass(id) / ui.undo(id) / ui.clearPass(id)
//   ui.greet()              // say greeting + next invitation, return text
//   ui.getState() / ui.getSummary() / ui.setState(state)
//   ui.dispose()            // remove DOM + listener; idempotent
//
// mount() clears the mount element (it is a dedicated mount point, e.g.
// features-ui's .features-routine-mount placeholder) and returns null if
// there is no element/document to mount into. Callbacks and storage may
// throw or be absent; the panel keeps working regardless. Nothing is
// spoken on mount — greet() is the caller's choice.

import {
  activityById, clearPass as clearPassState, completeActivity, daySummary,
  ensureToday, passActivity, praiseFor, readRoutineState, undoActivity,
  writeRoutineState,
} from './routine.js';

// ---------- Pure helpers (exported for tests / reuse) ----------

const STATUS_META = Object.freeze({
  done: Object.freeze({ icon: '✓', label: 'Done' }),
  satisfied: Object.freeze({ icon: '✓', label: 'Done another way' }),
  passed: Object.freeze({ icon: '💛', label: 'Maybe later' }),
  next: Object.freeze({ icon: '⭐', label: 'Up next' }),
  todo: Object.freeze({ icon: '○', label: 'Ready when you are' }),
});

export function statusMeta(status) {
  return STATUS_META[status] ?? STATUS_META.todo;
}
export const statusLabel = (status) => statusMeta(status).label;

export function nextReasonText(reason) {
  return {
    now: 'Perfect for right now',
    upcoming: 'Coming up next',
    'catch-up': 'Whenever you are ready',
    'maybe-later': 'Only if you would like',
    optional: 'A bonus treat',
    'in-the-morning': 'In the morning, after sleep',
    'all-done': 'What a wonderful day!',
  }[reason] ?? 'Whenever you are ready';
}

// '07:40' -> '7:40 am'; anything unparseable is returned as-is.
export function formatSuggestedTime(activityOrTime) {
  const hhmm = typeof activityOrTime === 'string'
    ? activityOrTime : activityOrTime?.suggestedTime;
  const match = /^(\d{1,2}):(\d{2})$/.exec(String(hhmm ?? ''));
  if (!match) return String(hhmm ?? '');
  const hour = Number(match[1]);
  const suffix = hour < 12 ? 'am' : 'pm';
  return `${hour % 12 || 12}:${match[2]} ${suffix}`;
}

export function progressText(progress, phase = null) {
  if (!progress) return '';
  if (progress.complete) return 'Everything done — what a wonderful day!';
  // Past midnight the date is new but the child is not: no "brand-new day"
  // under a night-time greeting.
  if (!progress.coreDone && phase === 'night') {
    return 'Sleepy time — the day starts in the morning.';
  }
  if (!progress.coreDone) return 'A brand-new day, ready when you are.';
  return `${progress.coreDone} of ${progress.coreTotal} lovely things done`;
}

// Streaks celebrate only: no counts at zero, never "lost" or "broken".
export function streakText(streak) {
  if (!streak) return '';
  if (streak.current >= 2) return `🌟 ${streak.current} wonderful days in a row!`;
  if (streak.current === 1) return '🌟 A whole wonderful day — well done!';
  if (streak.totalCompleteDays > 0) return '💛 Every lovely day counts, whenever it happens.';
  return '💛 No rush — every little thing counts.';
}

export function cardAriaLabel(activity, status, isNext = false, nextReason = null) {
  if (!activity) return 'Routine activity';
  const parts = [activity.title, `about ${formatSuggestedTime(activity)}`];
  if (activity.optional) parts.push('bonus treat');
  if (activity.grownUp) parts.push('with a grown-up');
  if (isNext && status !== 'done') {
    parts.push(nextReason === 'in-the-morning' ? 'in the morning' : 'up next');
  }
  else parts.push(statusLabel(status).toLowerCase());
  return parts.join(', ');
}

// Which action button a status leads with (for focus restore + tests).
export function primaryActionForStatus(status) {
  if (status === 'done') return 'undo';
  if (status === 'passed') return 'clear-pass';
  return 'complete';
}

// ---------- Styles (injected; every selector is routine-*) ----------

export const ROUTINE_UI_CSS = `
.routine-ui{box-sizing:border-box;font:inherit;color:inherit;display:block;text-align:left}
.routine-ui *{box-sizing:border-box}
.routine-status{margin:0 0 .6rem;padding:.6rem .8rem;border-radius:14px;background:rgba(255,193,7,.22);font-weight:700}
.routine-status[hidden]{display:none}
.routine-head{margin:0 0 .8rem}
.routine-greeting{margin:0 0 .5rem;font-size:1.05rem;font-weight:700}
.routine-progress-row{display:flex;align-items:center;gap:.6rem;flex-wrap:wrap}
.routine-progress-track{flex:1 1 140px;height:16px;border-radius:999px;background:rgba(127,127,127,.25);overflow:hidden}
.routine-progress-fill{display:block;height:100%;border-radius:999px;background:linear-gradient(90deg,#ffb300,#ff7a59);transition:width .4s ease}
.routine-progress-text{font-weight:700}
.routine-streak{margin:.35rem 0 0;opacity:.9}
.routine-next{display:flex;align-items:center;gap:.6rem;width:100%;min-height:56px;margin:0 0 .9rem;padding:.6rem .8rem;border:3px solid #f2a900;border-radius:16px;background:rgba(255,193,7,.18);color:inherit;font:inherit;font-weight:700;text-align:left;cursor:pointer}
.routine-next-icon{font-size:1.6rem;line-height:1}
.routine-next-reason{display:block;font-weight:400;opacity:.85}
.routine-phase{margin:0 0 1rem}
.routine-phase-head{display:flex;align-items:center;gap:.5rem;margin:0 0 .5rem;font-size:1rem}
.routine-phase-count{margin-left:auto;font-weight:400;opacity:.8;font-size:.9rem}
.routine-badge{display:inline-block;margin-left:.35rem;padding:.1rem .5rem;border-radius:999px;background:#ffe9a8;color:#4a3200;font-size:.78rem;font-weight:700;vertical-align:middle}
.routine-badge-now{background:#ffd54f}
.routine-badge-next{background:#ffb300;color:#3d2700}
.routine-badge-bonus{background:#e1bee7;color:#3d1450}
.routine-badge-grownup{background:#bbdefb;color:#0d2f4f}
.routine-cards{display:grid;grid-template-columns:repeat(auto-fill,minmax(min(260px,100%),1fr));gap:.6rem;list-style:none;margin:0;padding:0}
.routine-card{border:2px solid rgba(127,127,127,.35);border-radius:16px;background:rgba(127,127,127,.08);overflow:hidden}
.routine-card-next{border-color:#f2a900;box-shadow:0 0 0 3px rgba(242,169,0,.35);background:rgba(255,193,7,.14)}
.routine-card-done,.routine-card-satisfied{border-color:rgba(46,160,90,.65);background:rgba(46,160,90,.12)}
.routine-card-passed{border-style:dashed;opacity:.75}
.routine-card-main{display:flex;align-items:center;gap:.6rem;width:100%;min-height:56px;padding:.55rem .7rem;border:0;background:transparent;color:inherit;font:inherit;text-align:left;cursor:pointer}
.routine-card-icon{font-size:1.7rem;line-height:1}
.routine-card-titles{flex:1 1 auto;min-width:0}
.routine-card-title{display:block;font-weight:700}
.routine-card-meta{display:block;font-size:.85rem;opacity:.85}
.routine-card-status{font-weight:700;white-space:nowrap}
.routine-detail{padding:0 .8rem .8rem}
.routine-detail[hidden]{display:none}
.routine-invite{margin:.2rem 0 .5rem}
.routine-steps{margin:0 0 .7rem;padding-left:1.4rem}
.routine-step{margin:.25rem 0}
.routine-actions{display:flex;flex-wrap:wrap;gap:.5rem}
.routine-btn{min-height:48px;padding:.5rem .9rem;border-radius:999px;border:2px solid rgba(127,127,127,.55);background:transparent;color:inherit;font:inherit;font-weight:700;cursor:pointer}
.routine-btn-complete{border-color:#1b7a43;background:#1b7a43;color:#fff}
.routine-btn-song{border-color:#7b1fa2;background:rgba(171,71,188,.16)}
.routine-btn:focus-visible,.routine-card-main:focus-visible,.routine-next:focus-visible{outline:3px solid #005fcc;outline-offset:2px}
.routine-all-done{margin:0 0 .9rem;padding:.7rem .8rem;border-radius:16px;background:rgba(46,160,90,.16);font-weight:700}
@media (prefers-reduced-motion:reduce){.routine-progress-fill{transition:none}}
`.trim();

let instanceCount = 0;

// ---------- Mount ----------

export function mount(container, options = {}) {
  const doc = options.document ?? container?.ownerDocument ?? globalThis.document;
  if (!container || !doc?.createElement) return null;

  const uid = `routine-${++instanceCount}`;
  const say = typeof options.say === 'function' ? options.say : () => {};
  const onActivity = typeof options.onActivity === 'function' ? options.onActivity : () => {};
  const onSong = typeof options.onSong === 'function' ? options.onSong : null;
  const nowDate = () => {
    const value = typeof options.now === 'function' ? options.now() : options.now;
    const date = value instanceof Date ? value : new Date(value ?? Date.now());
    return Number.isNaN(date.getTime()) ? new Date() : date;
  };
  const storage = options.storage !== undefined ? options.storage
    : (() => { try { return globalThis.localStorage ?? null; } catch { return null; } })();

  let state = options.state ?? options.initialState
    ? ensureToday(options.state ?? options.initialState, nowDate())
    : readRoutineState(storage, nowDate());
  let summary = null;
  let expanded = new Set();
  let disposed = false;

  const el = (tag, className, text) => {
    const node = doc.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined) node.textContent = text;
    return node;
  };
  const button = (className, label, ariaLabel, action, activityId) => {
    const node = el('button', className, label);
    node.type = 'button';
    if (ariaLabel) node.setAttribute('aria-label', ariaLabel);
    if (action) node.dataset.action = action;
    if (activityId) node.dataset.activity = activityId;
    return node;
  };
  const speak = (text) => { if (text) { try { say(text); } catch { /* speech is a flourish */ } } };
  const emit = (event) => { try { onActivity(event); } catch { /* caller's problem */ } };
  const persist = () => { if (storage) writeRoutineState(storage, state); };

  // Persistent chrome: style + live status survive re-renders so screen
  // readers actually announce praise; only .routine-body is rebuilt.
  const root = el('section', 'routine-ui');
  root.setAttribute('aria-label', 'My day');
  const style = el('style', 'routine-style', ROUTINE_UI_CSS);
  const status = el('p', 'routine-status');
  status.setAttribute('aria-live', 'polite');
  status.hidden = true;
  const body = el('div', 'routine-body');
  root.append(style, status, body);

  function setStatus(text) {
    status.textContent = text ?? '';
    status.hidden = !text;
  }

  function badge(text, kind) {
    return el('span', `routine-badge routine-badge-${kind}`, text);
  }

  function renderCard(activity, nextId, nextReason = null) {
    const isNext = activity.id === nextId && activity.status !== 'done';
    const inMorning = isNext && nextReason === 'in-the-morning';
    const card = el('li',
      `routine-card routine-card-${activity.status}${isNext ? ' routine-card-next' : ''}`);
    card.dataset.activity = activity.id;
    card.dataset.status = activity.status;
    card.dataset.phase = activity.phase;

    const detailId = `${uid}-${activity.id}`;
    const open = expanded.has(activity.id);
    const main = button('routine-card-main', undefined,
      cardAriaLabel(activity, activity.status, isNext, nextReason), 'toggle', activity.id);
    main.setAttribute('aria-expanded', String(open));
    main.setAttribute('aria-controls', detailId);
    if (isNext) main.setAttribute('aria-current', 'step');

    const icon = el('span', 'routine-card-icon', activity.icon);
    icon.setAttribute('aria-hidden', 'true');
    const titles = el('span', 'routine-card-titles');
    const title = el('span', 'routine-card-title', `${activity.title} `);
    // No "Up next" badge here: the status at the card's right already says
    // it, and the card said it twice. Bonus/grown-up badges stay.
    if (!isNext && activity.optional) title.append(badge('Bonus treat', 'bonus'));
    if (activity.grownUp) title.append(badge('With a grown-up', 'grownup'));
    const meta = [`About ${formatSuggestedTime(activity)}`];
    if (activity.durationMin < 120) meta.push(`about ${activity.durationMin} min`);
    if (activity.choiceGroup) meta.push('either one is lovely');
    titles.append(title, el('span', 'routine-card-meta', meta.join(' · ')));
    const metaStatus = statusMeta(activity.status);
    const statusEl = el('span', 'routine-card-status',
      inMorning ? '🌙 In the morning'
        : `${metaStatus.icon} ${isNext ? 'Up next' : metaStatus.label}`);
    main.append(icon, titles, statusEl);

    const detail = el('div', 'routine-detail');
    detail.id = detailId;
    detail.hidden = !open;
    detail.append(el('p', 'routine-invite', inMorning
      ? 'This one is for the morning, after sleep. Cosy dreams first.'
      : activity.invite));
    const steps = el('ol', 'routine-steps');
    for (const step of activity.steps) steps.append(el('li', 'routine-step', step));
    detail.append(steps);
    if (activity.status === 'done') {
      detail.append(el('p', 'routine-praise', `🌟 ${praiseFor(activity.id, 1)}`));
    }

    const actions = el('div', 'routine-actions');
    if (activity.status === 'done') {
      actions.append(button('routine-btn routine-btn-undo', '↩ Undo',
        `Undo ${activity.title}`, 'undo', activity.id));
    } else {
      actions.append(button('routine-btn routine-btn-complete', '✓ Done!',
        `Mark ${activity.title} done`, 'complete', activity.id));
      if (activity.status === 'passed') {
        actions.append(button('routine-btn routine-btn-clear-pass', '💛 Show again',
          `Show ${activity.title} again`, 'clear-pass', activity.id));
      } else if (activity.status !== 'satisfied') {
        actions.append(button('routine-btn routine-btn-pass', 'Maybe later',
          `Maybe later for ${activity.title}`, 'pass', activity.id));
      }
    }
    if (activity.sound?.songId) {
      actions.append(button('routine-btn routine-btn-song', '🎵 Sing along',
        `Sing along with ${activity.title}`, 'song', activity.id));
    }
    actions.append(button('routine-btn routine-btn-listen', '🔊 Hear it',
      `Hear about ${activity.title}`, 'listen', activity.id));
    detail.append(actions);

    card.append(main, detail);
    return card;
  }

  function render(focusKey = null) {
    summary = daySummary(state, { now: nowDate() });
    state = summary.state; // day rollover, if the clock crossed midnight
    const { progress, streak, next } = summary;
    const nodes = [];

    const head = el('div', 'routine-head');
    head.append(el('p', 'routine-greeting', summary.greeting));
    const row = el('div', 'routine-progress-row');
    const track = el('span', 'routine-progress-track');
    track.setAttribute('role', 'progressbar');
    track.setAttribute('aria-label', progressText(progress, summary.phase));
    track.setAttribute('aria-valuemin', '0');
    track.setAttribute('aria-valuemax', '100');
    track.setAttribute('aria-valuenow', String(progress.percent));
    const fill = el('span', 'routine-progress-fill');
    fill.style.width = `${progress.percent}%`;
    track.append(fill);
    row.append(track, el('span', 'routine-progress-text', progressText(progress, summary.phase)));
    head.append(row, el('p', 'routine-streak', streakText(streak)));
    nodes.push(head);

    if (progress.complete) {
      nodes.push(el('p', 'routine-all-done',
        '🎉 Everything done — what a wonderful day!'
        + (next.activity ? ' Bonus treats are still here if you fancy one.' : ' Time to rest and dream.')));
    } else if (next.activity) {
      const inMorning = next.reason === 'in-the-morning';
      const bannerLabel = inMorning
        ? `In the morning: ${next.activity.title}`
        : `Up next: ${next.activity.title}`;
      const banner = button('routine-next', undefined,
        `${bannerLabel}. ${nextReasonText(next.reason)}`,
        'open', next.activity.id);
      if (!inMorning) banner.setAttribute('aria-current', 'step');
      const icon = el('span', 'routine-next-icon', next.activity.icon);
      icon.setAttribute('aria-hidden', 'true');
      const text = el('span', 'routine-next-text', bannerLabel);
      text.append(el('span', 'routine-next-reason', nextReasonText(next.reason)));
      banner.append(icon, text);
      nodes.push(banner);
    }

    for (const section of summary.phases) {
      const phaseEl = el('section', 'routine-phase');
      phaseEl.dataset.phase = section.phase;
      phaseEl.setAttribute('aria-label', section.label);
      const heading = el('h3', 'routine-phase-head',
        `${section.icon} ${section.label} `);
      if (section.isCurrentPhase) heading.append(badge('Now', 'now'));
      const counts = progress.byPhase[section.phase];
      if (counts) {
        heading.append(el('span', 'routine-phase-count',
          `${counts.done}/${counts.total} done`));
      }
      const cards = el('ul', 'routine-cards');
      for (const activity of section.activities) {
        cards.append(renderCard(activity, next.activityId, next.reason));
      }
      phaseEl.append(heading, cards);
      nodes.push(phaseEl);
    }

    body.replaceChildren(...nodes);
    root.dataset.phase = summary.phase;
    root.dataset.next = next.activityId ?? '';
    if (focusKey) restoreFocus(focusKey);
    return summary;
  }

  // Re-rendering replaces the tapped button; put focus back on its
  // successor so keyboard/screen-reader users are not dropped to <body>.
  function restoreFocus({ action, activityId }) {
    const wanted = { complete: 'undo', pass: 'clear-pass', undo: 'complete',
      'clear-pass': 'complete' }[action] ?? action;
    const walk = (node) => {
      if (node.dataset?.action === wanted && node.dataset?.activity === activityId) return node;
      for (const child of node.children ?? []) {
        const found = walk(child);
        if (found) return found;
      }
      return null;
    };
    try { walk(body)?.focus?.({ preventScroll: true }); } catch { /* fake DOM */ }
  }

  // ---------- Actions (shared by taps and the programmatic API) ----------

  function complete(id, focusKey = null) {
    const result = completeActivity(state, id, { now: nowDate() });
    if (!result.activity) return result;
    state = result.state;
    persist();
    expanded.add(id);
    if (result.next.activityId) expanded.add(result.next.activityId);
    setStatus(`🌟 ${result.praise}`);
    speak(result.praise);
    render(focusKey);
    emit({ type: 'complete', ...result, activityId: id });
    return result;
  }

  function pass(id, focusKey = null) {
    const activity = activityById(id);
    if (!activity) return null;
    state = passActivity(state, id, { now: nowDate() });
    persist();
    expanded.delete(id);
    const after = daySummary(state, { now: nowDate() });
    if (after.next.activityId) expanded.add(after.next.activityId);
    const line = `Okay, maybe later. ${activity.title} will be here whenever you like.`;
    setStatus(`💛 ${line}`);
    speak(line);
    render(focusKey);
    const event = { type: 'pass', activity, activityId: id, state,
      progress: after.progress, streak: after.streak, next: after.next };
    emit(event);
    return event;
  }

  function undo(id, focusKey = null) {
    const activity = activityById(id);
    if (!activity) return null;
    state = undoActivity(state, id, { now: nowDate() });
    persist();
    expanded.add(id);
    const after = daySummary(state, { now: nowDate() });
    const line = `No problem — ${activity.title} is ready to do again.`;
    setStatus(line);
    speak(line);
    render(focusKey);
    const event = { type: 'undo', activity, activityId: id, state,
      progress: after.progress, streak: after.streak, next: after.next };
    emit(event);
    return event;
  }

  function clearPass(id, focusKey = null) {
    const activity = activityById(id);
    if (!activity) return null;
    state = clearPassState(state, id, { now: nowDate() });
    persist();
    expanded.add(id);
    setStatus('');
    render(focusKey);
    const event = { type: 'clear-pass', activity, activityId: id, state,
      progress: summary.progress, streak: summary.streak, next: summary.next };
    emit(event);
    return event;
  }

  function toggle(id) {
    const activity = activityById(id);
    if (!activity) return;
    if (expanded.has(id)) expanded.delete(id);
    else {
      expanded.add(id);
      if (options.sayOnOpen !== false) speak(activity.invite);
    }
    render({ action: 'toggle', activityId: id });
  }

  function onClick(event) {
    if (disposed) return;
    let node = event?.target;
    while (node && node !== root && !node.dataset?.action) node = node.parentNode;
    const action = node?.dataset?.action;
    const id = node?.dataset?.activity;
    if (!action || !id) return;
    const focusKey = { action, activityId: id };
    if (action === 'complete') complete(id, focusKey);
    else if (action === 'pass') pass(id, focusKey);
    else if (action === 'undo') undo(id, focusKey);
    else if (action === 'clear-pass') clearPass(id, focusKey);
    else if (action === 'toggle') toggle(id);
    else if (action === 'open') {
      expanded.add(id);
      if (options.sayOnOpen !== false) speak(activityById(id)?.invite);
      render({ action: 'toggle', activityId: id });
    }
    else if (action === 'listen') speak(activityById(id)?.invite);
    else if (action === 'song') {
      const activity = activityById(id);
      const songId = activity?.sound?.songId;
      if (!songId) return;
      setStatus(`🎵 Sing along: ${activity.title}!`);
      if (onSong) { try { onSong(songId, activity); } catch { /* caller's problem */ } }
      else speak(activity.invite);
    }
  }

  // First render: open the next card so steps are one glance away.
  summary = daySummary(state, { now: nowDate() });
  if (summary.next.activityId) expanded.add(summary.next.activityId);
  if (typeof container.replaceChildren === 'function') container.replaceChildren();
  else container.textContent = '';
  container.append(root);
  root.addEventListener('click', onClick);
  persist(); // store the rolled-over day, if any
  render();

  return {
    root,
    refresh({ reload = false } = {}) {
      if (disposed) return summary;
      if (reload && storage) state = readRoutineState(storage, nowDate());
      return render();
    },
    complete: (id) => complete(id),
    pass: (id) => pass(id),
    undo: (id) => undo(id),
    clearPass: (id) => clearPass(id),
    greet() {
      const next = summary?.next;
      // At night the next invite ("Good morning!…") contradicts the night
      // greeting, so invite sleep instead and keep Wake Up for morning.
      const invite = next?.reason === 'in-the-morning'
        ? `Time to sleep now. ${next.activity.title} will be here in the morning.`
        : next?.activity?.invite;
      const text = summary?.progress.complete
        ? `${summary.greeting} What a wonderful day — everything done!`
        : next?.activity
          ? `${summary.greeting} ${invite}`
          : `${summary?.greeting ?? ''} What a wonderful day — everything done!`.trim();
      // No setStatus(text): the head already shows the greeting and the
      // caption shows the spoken line — putting it in the status too made
      // the panel say everything twice.
      speak(text);
      return text;
    },
    getState: () => state,
    getSummary: () => summary,
    setState(nextState) {
      state = ensureToday(nextState, nowDate());
      persist();
      return render();
    },
    dispose() {
      if (disposed) return;
      disposed = true;
      try { root.removeEventListener?.('click', onClick); } catch { /* fake DOM */ }
      try { root.remove?.(); } catch { /* already gone */ }
    },
  };
}

export const mountRoutine = mount;
export const createRoutineUI = mount;
export default mount;
