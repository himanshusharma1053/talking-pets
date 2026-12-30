import test from 'node:test';
import assert from 'node:assert/strict';
import {
  mount, mountRoutine, ROUTINE_UI_CSS, statusLabel, statusMeta,
  nextReasonText, formatSuggestedTime, progressText, streakText,
  cardAriaLabel, primaryActionForStatus,
} from '../js/routine-ui.js';
import {
  ACTIVITIES, CORE_ACTIVITIES, PHASES, ROUTINE_STORAGE_KEY,
  activityById, createRoutineState, parseRoutineState,
} from '../js/routine.js';

// ---------- Fakes (features-ui.test.js mould, trimmed) ----------

class FakeElement {
  constructor(tag) {
    this.tagName = tag.toUpperCase();
    this.children = [];
    this.parentNode = null;
    this.dataset = {};
    this.style = {};
    this.attributes = {};
    this.listeners = new Map();
    this.disabled = false;
    this.hidden = false;
    this.type = '';
    this.id = '';
    this.focused = false;
    this._text = '';
    this._classes = new Set();
    this.classList = this._makeClassList();
  }

  _makeClassList() {
    const classes = this._classes;
    return {
      add: (...names) => names.forEach((n) => classes.add(n)),
      remove: (...names) => names.forEach((n) => classes.delete(n)),
      contains: (name) => classes.has(name),
      toggle: (name, force) => {
        const on = force === undefined ? !classes.has(name) : Boolean(force);
        if (on) classes.add(name); else classes.delete(name);
        return on;
      },
    };
  }

  set className(value) {
    this._classes = new Set(String(value).split(/\s+/).filter(Boolean));
    this.classList = this._makeClassList();
  }
  get className() { return [...this._classes].join(' '); }
  set textContent(value) { this._text = String(value); this.children = []; }
  get textContent() { return this._text + this.children.map((c) => c.textContent).join(''); }

  append(...nodes) {
    for (const node of nodes) { node.parentNode = this; this.children.push(node); }
  }
  replaceChildren(...nodes) {
    for (const child of this.children) child.parentNode = null;
    this.children = [];
    this.append(...nodes);
  }
  remove() {
    if (this.parentNode) {
      this.parentNode.children = this.parentNode.children.filter((c) => c !== this);
      this.parentNode = null;
    }
  }
  setAttribute(name, value) { this.attributes[name] = String(value); }
  getAttribute(name) { return this.attributes[name] ?? null; }
  addEventListener(type, fn) {
    if (!this.listeners.has(type)) this.listeners.set(type, []);
    this.listeners.get(type).push(fn);
  }
  removeEventListener(type, fn) {
    this.listeners.set(type, (this.listeners.get(type) ?? []).filter((f) => f !== fn));
  }
  focus() { this.focused = true; }
  click() {
    if (this.disabled) return;
    let node = this;
    while (node) {
      for (const fn of node.listeners.get('click') ?? []) fn({ target: this });
      node = node.parentNode;
    }
  }
}

const fakeDocument = () => ({ createElement: (tag) => new FakeElement(tag) });
function fakeStorage(seed = {}) {
  const map = new Map(Object.entries(seed));
  return {
    map,
    getItem: (key) => map.get(key) ?? null,
    setItem: (key, value) => map.set(key, String(value)),
  };
}

const MORNING = new Date(2026, 11, 30, 7, 10); // Wed, wake-up window

function setup(overrides = {}) {
  const storage = overrides.storage === undefined ? fakeStorage() : overrides.storage;
  const said = [];
  const events = [];
  const songs = [];
  const container = new FakeElement('div');
  container.append(Object.assign(new FakeElement('p'), { _text: 'placeholder' }));
  const ui = mount(container, {
    document: fakeDocument(),
    storage,
    now: () => MORNING,
    say: (text) => said.push(text),
    onActivity: (event) => events.push(event),
    onSong: (songId, activity) => songs.push({ songId, activityId: activity.id }),
    ...overrides.options,
  });
  return { ui, container, storage, said, events, songs };
}

const findAll = (root, pred, out = []) => {
  if (!root) return out;
  if (pred(root)) out.push(root);
  for (const child of root.children) findAll(child, pred, out);
  return out;
};
const byClass = (root, name) => findAll(root, (n) => n.classList?.contains(name));
const card = (ui, id) => byClass(ui.root, 'routine-card').find((c) => c.dataset.activity === id);
const actionBtn = (ui, action, id) => findAll(ui.root,
  (n) => n.dataset?.action === action && n.dataset?.activity === id)[0];

// ---------- Pure helpers ----------

test('pure helpers: labels, times, gentle progress/streak copy', () => {
  assert.equal(statusLabel('done'), 'Done');
  assert.equal(statusLabel('passed'), 'Maybe later');
  assert.equal(statusLabel('nonsense'), 'Ready when you are');
  assert.equal(statusMeta('next').icon, '⭐');
  assert.equal(nextReasonText('now'), 'Perfect for right now');
  assert.equal(nextReasonText('maybe-later'), 'Only if you would like');
  assert.match(nextReasonText('in-the-morning'), /morning/);
  assert.equal(formatSuggestedTime('07:40'), '7:40 am');
  assert.equal(formatSuggestedTime(activityById('dinner')), '6:00 pm');
  assert.equal(formatSuggestedTime('12:30'), '12:30 pm');
  assert.equal(formatSuggestedTime('00:05'), '12:05 am');
  assert.equal(formatSuggestedTime(null), '');
  assert.match(progressText({ coreDone: 3, coreTotal: 15, complete: false }), /3 of 15/);
  assert.match(progressText({ coreDone: 0, coreTotal: 15, complete: false }), /brand-new day/);
  assert.doesNotMatch(progressText({ coreDone: 0, coreTotal: 15, complete: false }, 'night'), /brand-new day/);
  assert.match(progressText({ coreDone: 15, coreTotal: 15, complete: true }), /wonderful day/);
  assert.match(streakText({ current: 3, totalCompleteDays: 5 }), /3 wonderful days in a row/);
  assert.match(streakText({ current: 1, totalCompleteDays: 1 }), /whole wonderful day/);
  for (const streak of [
    { current: 0, totalCompleteDays: 0 },
    { current: 0, totalCompleteDays: 4 },
    { current: 2, totalCompleteDays: 2 },
  ]) {
    assert.doesNotMatch(streakText(streak), /lost|broken|missed|failed|overdue/i);
  }
  assert.equal(primaryActionForStatus('done'), 'undo');
  assert.equal(primaryActionForStatus('passed'), 'clear-pass');
  assert.equal(primaryActionForStatus('todo'), 'complete');
  const label = cardAriaLabel(activityById('vitamin'), 'todo', false);
  assert.match(label, /Vitamin with a Grown-Up/);
  assert.match(label, /bonus treat/);
  assert.match(label, /with a grown-up/);
  assert.match(cardAriaLabel(activityById('wake-up'), 'next', true), /up next/);
});

test('injected CSS is self-contained and every selector is routine-*', () => {
  const selectors = ROUTINE_UI_CSS.split('}')
    .map((chunk) => chunk.split('{')[0].trim())
    .filter(Boolean)
    .filter((s) => !s.startsWith('@media'));
  assert.ok(selectors.length > 15);
  for (const selector of selectors) {
    for (const part of selector.split(',')) {
      assert.match(part.trim(), /^\.routine-/, `selector must be prefixed: ${part}`);
    }
  }
  assert.match(ROUTINE_UI_CSS, /min-height:48px/, 'big touch targets');
  assert.match(ROUTINE_UI_CSS, /:focus-visible/, 'visible keyboard focus');
  assert.match(ROUTINE_UI_CSS, /prefers-reduced-motion/);
});

// ---------- Rendering ----------

test('mount renders phase timeline cards, next highlighted, nothing spoken', () => {
  const { ui, container, said } = setup();
  assert.equal(mountRoutine, mount);
  assert.equal(container.children.length, 1, 'placeholder cleared');
  assert.equal(container.children[0], ui.root);
  assert.ok(ui.root.classList.contains('routine-ui'));
  assert.equal(byClass(ui.root, 'routine-style').length, 1);
  assert.equal(byClass(ui.root, 'routine-style')[0].textContent, ROUTINE_UI_CSS);

  const phases = byClass(ui.root, 'routine-phase');
  assert.deepEqual(phases.map((p) => p.dataset.phase), [...PHASES]);
  assert.equal(byClass(ui.root, 'routine-card').length, ACTIVITIES.length);
  assert.match(ui.root.textContent, /Good morning/);
  assert.match(byClass(ui.root, 'routine-phase')[0].textContent, /Now/);

  // Next = wake-up at 07:10, highlighted and pre-expanded with steps.
  const wake = card(ui, 'wake-up');
  assert.equal(wake.dataset.status, 'next');
  assert.ok(wake.classList.contains('routine-card-next'));
  assert.equal(ui.root.dataset.next, 'wake-up');
  const main = actionBtn(ui, 'toggle', 'wake-up');
  assert.equal(main.getAttribute('aria-expanded'), 'true');
  assert.equal(main.getAttribute('aria-current'), 'step');
  assert.match(main.getAttribute('aria-label'), /Wake Up.*up next/);
  const detail = byClass(wake, 'routine-detail')[0];
  assert.equal(detail.hidden, false);
  assert.equal(detail.id, main.getAttribute('aria-controls'));
  assert.equal(byClass(wake, 'routine-step').length, 3);
  assert.match(detail.textContent, /stretch together/);

  // Other cards start collapsed; optional/grown-up badges are shown.
  assert.equal(byClass(card(ui, 'breakfast'), 'routine-detail')[0].hidden, true);
  assert.match(card(ui, 'pancakes').textContent, /Bonus treat/);
  assert.match(card(ui, 'vitamin').textContent, /With a grown-up/);
  assert.match(card(ui, 'bath-time').textContent, /either one is lovely/);

  // Progress + streak are gentle at zero; banner names the next thing.
  const bar = byClass(ui.root, 'routine-progress-track')[0];
  assert.equal(bar.getAttribute('role'), 'progressbar');
  assert.equal(bar.getAttribute('aria-valuenow'), '0');
  assert.match(byClass(ui.root, 'routine-progress-text')[0].textContent, /brand-new day/);
  assert.match(byClass(ui.root, 'routine-streak')[0].textContent, /No rush/);
  assert.match(byClass(ui.root, 'routine-next')[0].textContent, /Up next: Wake Up/);
  assert.match(byClass(ui.root, 'routine-next')[0].textContent, /Perfect for right now/);
  assert.deepEqual(said, [], 'mount is silent; greet() is opt-in');
});

test('every interactive element is an accessible button', () => {
  const { ui } = setup();
  const buttons = findAll(ui.root, (n) => n.tagName === 'BUTTON');
  assert.ok(buttons.length > ACTIVITIES.length);
  for (const btn of buttons) {
    assert.equal(btn.type, 'button');
    assert.ok(btn.getAttribute('aria-label') || btn.textContent.trim(),
      `button needs a name: ${btn.className}`);
  }
  const status = byClass(ui.root, 'routine-status')[0];
  assert.equal(status.getAttribute('aria-live'), 'polite');
  assert.equal(status.hidden, true);
});

test('expanding a card speaks its invite; collapsing is quiet', () => {
  const { ui, said } = setup();
  actionBtn(ui, 'toggle', 'breakfast').click();
  assert.deepEqual(said, [activityById('breakfast').invite]);
  assert.equal(byClass(card(ui, 'breakfast'), 'routine-detail')[0].hidden, false);
  actionBtn(ui, 'toggle', 'breakfast').click();
  assert.equal(said.length, 1);
  assert.equal(byClass(card(ui, 'breakfast'), 'routine-detail')[0].hidden, true);
  // Hear-it replays the invite without toggling.
  actionBtn(ui, 'toggle', 'breakfast').click();
  actionBtn(ui, 'listen', 'breakfast').click();
  assert.equal(said.filter((s) => s === activityById('breakfast').invite).length, 3);
});

// ---------- Complete / pass / undo / song ----------

test('tap Done: praise spoken, event emitted, persisted, next advances', () => {
  const { ui, storage, said, events } = setup();
  actionBtn(ui, 'complete', 'wake-up').click();

  assert.equal(card(ui, 'wake-up').dataset.status, 'done');
  assert.ok(card(ui, 'wake-up').classList.contains('routine-card-done'));
  assert.match(card(ui, 'wake-up').textContent, /✓ Done/);
  assert.equal(said.length, 1);
  assert.ok(activityById('wake-up').praise.includes(said[0]));
  assert.match(byClass(ui.root, 'routine-status')[0].textContent, /🌟/);
  assert.equal(byClass(ui.root, 'routine-status')[0].hidden, false);

  const event = events.find((e) => e.type === 'complete');
  assert.equal(event.activityId, 'wake-up');
  assert.equal(event.praise, said[0]);
  assert.deepEqual(event.needsEffects, { sleepy: 18, fun: 8 });
  assert.equal(event.animation.state, 'reacting');
  assert.equal(event.progress.coreDone, 1);
  assert.equal(event.next.activityId, 'potty-time');

  const saved = parseRoutineState(storage.getItem(ROUTINE_STORAGE_KEY), MORNING);
  assert.ok('wake-up' in saved.done, 'completion persisted');
  assert.equal(ui.root.dataset.next, 'potty-time');
  assert.ok(card(ui, 'potty-time').classList.contains('routine-card-next'));
  assert.equal(byClass(card(ui, 'potty-time'), 'routine-detail')[0].hidden, false,
    'new next card opens');
  assert.match(byClass(ui.root, 'routine-progress-text')[0].textContent, /1 of \d+ lovely/);
  // Focus lands on the successor button (Undo), not <body>.
  assert.equal(actionBtn(ui, 'undo', 'wake-up').focused, true);
});

test('maybe later passes kindly, show-again restores, undo reopens', () => {
  const { ui, said, events } = setup();
  ui.complete('wake-up');
  actionBtn(ui, 'pass', 'potty-time').click();
  assert.equal(card(ui, 'potty-time').dataset.status, 'passed');
  assert.match(card(ui, 'potty-time').textContent, /Maybe later/);
  assert.ok(said.at(-1).includes('maybe later'));
  assert.equal(events.at(-1).type, 'pass');
  assert.equal(ui.root.dataset.next, 'wash-hands-face',
    'passed activity stops being suggested first');
  assert.doesNotMatch(ui.root.textContent, /overdue|missed|failed/i);

  actionBtn(ui, 'toggle', 'potty-time').click(); // expand passed card
  actionBtn(ui, 'clear-pass', 'potty-time').click();
  assert.equal(events.at(-1).type, 'clear-pass');
  assert.notEqual(card(ui, 'potty-time').dataset.status, 'passed');

  actionBtn(ui, 'undo', 'wake-up').click();
  assert.equal(events.at(-1).type, 'undo');
  assert.notEqual(card(ui, 'wake-up').dataset.status, 'done');
  assert.ok(actionBtn(ui, 'complete', 'wake-up'), 'can be done again');
  assert.match(said.at(-1), /No problem/);
});

test('sing-along button reports songId + activity; no button without a song', () => {
  const { ui, songs } = setup();
  assert.equal(actionBtn(ui, 'song', 'wake-up'), undefined);
  actionBtn(ui, 'toggle', 'brush-teeth').click();
  actionBtn(ui, 'song', 'brush-teeth').click();
  assert.deepEqual(songs, [{ songId: 'head-shoulders-knees-and-toes', activityId: 'brush-teeth' }]);
  assert.match(byClass(ui.root, 'routine-status')[0].textContent, /Sing along/);
});

test('either/or: completing bath marks shower satisfied, not failed', () => {
  const { ui } = setup();
  ui.complete('bath-time');
  assert.equal(card(ui, 'shower').dataset.status, 'satisfied');
  assert.match(card(ui, 'shower').textContent, /Done another way/);
});

test('completing the core day celebrates: banner, progress, streak', () => {
  const { ui } = setup();
  for (const a of CORE_ACTIVITIES) {
    if (a.id !== 'shower') ui.complete(a.id); // bath satisfies the pair
  }
  assert.equal(ui.getSummary().progress.complete, true);
  assert.match(byClass(ui.root, 'routine-all-done')[0].textContent, /wonderful day/);
  assert.equal(byClass(ui.root, 'routine-next').length, 0);
  assert.equal(byClass(ui.root, 'routine-progress-track')[0]
    .getAttribute('aria-valuenow'), '100');
  assert.match(byClass(ui.root, 'routine-streak')[0].textContent, /whole wonderful day/);
  assert.match(ui.greet(), /everything done/);
});

test('greet() speaks greeting plus next invite', () => {
  const { ui, said } = setup();
  const text = ui.greet();
  assert.match(text, /Good morning/);
  assert.ok(text.includes(activityById('wake-up').invite));
  assert.deepEqual(said, [text]);
  // The greeting is not duplicated into the status line (head + caption
  // already show it; QA 30 Dec saw it twice).
  const status = byClass(ui.root, 'routine-status')[0];
  assert.ok(status.hidden || !status.textContent.includes('Good morning'));
});

test('at 03:00 the panel is sleepy, consistent, and says things once', () => {
  const night = new Date(2026, 11, 31, 3, 0);
  const { ui, said } = setup({ options: { now: () => night } });
  const all = ui.root.textContent;
  assert.match(byClass(ui.root, 'routine-greeting')[0].textContent, /night-time/);
  assert.equal(all.split('It is night-time').length - 1, 1, 'greeting once');
  assert.doesNotMatch(all, /Good morning|brand-new day|Up next/);
  assert.match(byClass(ui.root, 'routine-next')[0].textContent, /In the morning: Wake Up/);
  assert.match(byClass(ui.root, 'routine-progress-text')[0].textContent, /Sleepy time/);
  const wake = card(ui, 'wake-up');
  assert.equal(wake.textContent.split('In the morning').length - 1, 1, 'card badge once');
  const text = ui.greet();
  assert.match(text, /night-time/);
  assert.match(text, /Time to sleep now/);
  assert.doesNotMatch(text, /Good morning/);
  assert.deepEqual(said, [text]);
});

test('the next card says "Up next" once, not badge + status', () => {
  const { ui } = setup();
  const wake = card(ui, 'wake-up');
  assert.equal(wake.textContent.split('Up next').length - 1, 1);
});

// ---------- State / robustness ----------

test('saved state is restored; setState + refresh(reload) work', () => {
  const storage = fakeStorage();
  const first = setup({ storage });
  first.ui.complete('wake-up');
  first.ui.dispose();

  const second = setup({ storage });
  assert.equal(card(second.ui, 'wake-up').dataset.status, 'done');
  second.ui.setState(createRoutineState(MORNING));
  assert.notEqual(card(second.ui, 'wake-up').dataset.status, 'done');
  second.ui.complete('breakfast');
  assert.equal(card(second.ui, 'breakfast').dataset.status, 'done');
  second.ui.refresh({ reload: true });
  assert.equal(card(second.ui, 'breakfast').dataset.status, 'done');
});

test('throwing storage/callbacks and missing deps never break the panel', () => {
  const hostile = {
    getItem() { throw new Error('blocked'); },
    setItem() { throw new Error('full'); },
  };
  const { ui } = setup({
    storage: hostile,
    options: {
      say() { throw new Error('no voice'); },
      onActivity() { throw new Error('caller bug'); },
      onSong() { throw new Error('caller bug'); },
    },
  });
  ui.complete('wake-up');
  assert.equal(card(ui, 'wake-up').dataset.status, 'done');
  actionBtn(ui, 'toggle', 'brush-teeth').click();
  actionBtn(ui, 'song', 'brush-teeth').click();

  const bare = mount(new FakeElement('div'), {
    document: fakeDocument(), storage: null, now: MORNING,
  });
  bare.complete('lunch');
  assert.equal(card(bare, 'lunch').dataset.status, 'done');
  assert.equal(bare.complete('nope').activity, null, 'unknown id is a gentle no-op');
  assert.equal(bare.pass('nope'), null);
  bare.dispose();

  assert.equal(mount(null), null);
  assert.equal(mount(new FakeElement('div'), { document: null }), null);
});

test('dispose removes DOM and listener; copy stays child-safe', () => {
  const { ui, container, events } = setup();
  const done = actionBtn(ui, 'complete', 'wake-up');
  const text = ui.root.textContent.toLowerCase();
  for (const banned of ['http', 'www.', 'advert', 'buy now', 'subscribe', 'overdue']) {
    assert.ok(!text.includes(banned), `copy must not contain ${banned}`);
  }
  ui.dispose();
  ui.dispose(); // idempotent
  assert.equal(container.children.length, 0);
  done.click();
  assert.equal(events.length, 0, 'listener removed');
});
