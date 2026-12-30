// Features sheet: the panel lives behind the "More fun" button so it
// cannot shrink the pet. Layout itself is verified in Chromium (see
// docs/REVIEW_CHECKLIST.md); these tests pin the toggle logic and the
// CSS/HTML invariants the layout depends on.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { setSheetOpen, isSheetOpen, initFeaturesSheet, FEATURES_SHEET_EVENT } from '../js/features-sheet.js';

const read = (path) => readFileSync(path, 'utf8');

function stub() {
  const classes = new Set();
  return {
    attrs: {},
    textContent: '',
    classList: {
      toggle: (name, force) => { if (force) classes.add(name); else classes.delete(name); },
      contains: (name) => classes.has(name),
    },
    setAttribute(name, value) { this.attrs[name] = value; },
  };
}

test('sheet: toggle opens and closes with aria-expanded in sync', () => {
  const bar = stub(); const toggle = stub();
  assert.equal(isSheetOpen(bar), false);
  assert.equal(setSheetOpen(bar, toggle, true), true);
  assert.equal(isSheetOpen(bar), true);
  assert.equal(toggle.attrs['aria-expanded'], 'true');
  assert.match(toggle.textContent, /Close/);
  assert.equal(setSheetOpen(bar, toggle, false), false);
  assert.equal(isSheetOpen(bar), false);
  assert.equal(toggle.attrs['aria-expanded'], 'false');
  assert.match(toggle.textContent, /More fun/);
  assert.equal(setSheetOpen(null, toggle, true), false);
});

test('sheet: page has the toggle wired to the panel and loads the module', () => {
  const page = read('index.html');
  assert.match(page, /id="features-toggle"[^>]*aria-expanded="false"[^>]*aria-controls="features-bar"/);
  assert.match(page, /<script type="module" src="js\/features-sheet\.js"><\/script>/);
  assert.ok(read('sw.js').includes("'js/features-sheet.js'"), 'sheet module cached for offline use');
});

test('sheet: panel is an overlay, never back in flow shrinking the arena', () => {
  const css = read('styles.css');
  const sheet = css.slice(css.indexOf('Features panel as a sheet'));
  assert.ok(sheet.length > 0, 'sheet CSS block exists');
  assert.match(sheet, /\.features-bar\{[^}]*position:fixed/);
  assert.match(sheet, /\.features-bar\.is-open\{[^}]*overflow-y:auto/);
  // No in-flow height reservation for the panel in the sheet block.
  assert.doesNotMatch(sheet, /\.features-bar\{[^}]*max-height:24dvh/);
});

test('sheet: live output survives the closed sheet (caption, karaoke, bedtime)', () => {
  const css = read('styles.css');
  const sheet = css.slice(css.indexOf('Features panel as a sheet'));
  // Closed state hides menu children but exempts caption and bedtime.
  assert.match(sheet, /:not\(\.is-open\) \.features-ui>\*:not\(\.features-caption\):not\(\.features-bedtime\)\{display:none\}/);
  // Karaoke reappears while a song is singing.
  assert.match(sheet, /:has\(\.features-song\.is-singing\) \.features-karaoke/);
  // Stage state must not hide the bedtime overlay inside the bar.
  assert.match(sheet, /\.features-bar:has\(\.features-bedtime:not\(\[hidden\]\)\)\{display:block\}/);
  // Nor a visible caption during playing/sleeping (Toddler/Calm words
  // on screen), and only the caption shows — no sheet over the game.
  assert.match(sheet, /\[data-state="playing"\],\[data-state="sleeping"\]\) \.features-bar:has\(\.features-caption:not\(\[hidden\]\)\)\{[^}]*display:block/);
  assert.match(sheet, /\.features-bar:has\(\.features-caption:not\(\[hidden\]\)\) \.features-ui>\*:not\(\.features-caption\):not\(\.features-bedtime\)/);
  // Closed bar carries no transform (would trap the fixed bedtime overlay).
  const closed = sheet.match(/\.features-bar\{([^}]*)\}/)[1];
  assert.doesNotMatch(closed, /transform/);
});

test('sheet: landscape side sheet and compact short-screen dock', () => {
  const css = read('styles.css');
  const sheet = css.slice(css.indexOf('Features panel as a sheet'));
  assert.match(sheet, /orientation:landscape\) and \(max-height:540px\)[\s\S]*\.features-bar\.is-open\{[^}]*height:100dvh/);
  assert.match(sheet, /@media \(max-height:700px\)[\s\S]*\.controls button\{min-height:48px/);
  assert.match(sheet, /\.stage:has\(\.features-bar\.is-open\) \.pet-placeholder/);
});

test('docs: review checklist, AGENTS rules and provenance gate exist', () => {
  const checklist = read('docs/REVIEW_CHECKLIST.md');
  for (const needle of ['390×844', '360×640', '844×390', 'silent catch', 'data-flow', 'state → render', 'keep the branch version']) {
    assert.ok(checklist.includes(needle), `checklist mentions ${needle}`);
  }
  const agents = read('AGENTS.md');
  assert.match(agents, /must RUN the app/);
  assert.match(agents, /REVIEW_CHECKLIST/);
  const assets = read('ASSETS.md');
  assert.match(assets, /30 December 2026 in the Muse app via\s+Muse Image/);
  assert.match(assets, /no commercial licence is claimed/);
  assert.match(assets, /muse\.ai\/terms-eu-uk/);
  assert.match(read('docs/ASSET_PROVENANCE.md'), /ASSETS\.md/);
});

test('qa30: bedtime overlay is opaque with dark text on cream buttons', () => {
  const css = read('styles.css');
  const bedtime = css.match(/\.features-bedtime\{([^}]*)\}/)[1];
  assert.doesNotMatch(bedtime, /rgba\(43,32,72,\.88\)/, 'no translucent sheet ghost');
  assert.match(bedtime, /linear-gradient\(rgb\(43,32,72\),rgb\(24,18,48\)\)/);
  assert.match(css, /\.features-bedtime \.features-bedtime-chip[^{]*\{background:#fff8eb;color:#2f2440\}/,
    'timer/lullaby/wake-up text is dark on cream, not cream-on-cream');
  assert.match(css, /\.features-bedtime-status\{[^}]*color:#ffe9b8/);
  // Sheet-open animation must not fade (ghost of what is behind).
  assert.doesNotMatch(css, /features-sheet-up\{from\{[^}]*opacity/);
});

test('qa30: karaoke and status stick inside the open sheet', () => {
  const css = read('styles.css');
  assert.match(css, /\.features-bar\.is-open \.features-karaoke\{position:sticky;top:0/);
  assert.match(css, /\.features-bar\.is-open \.features-status\{position:sticky;bottom:0/);
});

test('qa30: zoom is allowed (no user-scalable=no, no gesture blockers)', () => {
  const page = read('index.html');
  assert.doesNotMatch(page, /user-scalable=no/);
  assert.doesNotMatch(page, /maximum-scale/);
  const app = read('js/app.js');
  assert.doesNotMatch(app, /gesturestart|gesturechange/);
});

test('qa30: privacy policy has no placeholder, current date, photo-booth share', () => {
  const privacy = read('privacy.html');
  assert.doesNotMatch(privacy, /\[CONTACT EMAIL\]/);
  assert.match(privacy, /contact us via the Talking Pets listing on Google Play/);
  assert.match(privacy, /Last updated: 30 December 2026/);
  assert.match(privacy, /Photo booth cards/);
  assert.match(privacy, /grown-up passes the grown-ups check/);
  assert.match(privacy, /share sheet/);
  assert.match(privacy, /never uploads a card/);
});

test('qa30: grown-ups dialogs move and return focus', () => {
  const app = read('js/app.js');
  assert.match(app, /function focusIntoDialog/);
  assert.match(app, /focusIntoDialog\(gate, 'gate-close'\)/);
  assert.match(app, /focusIntoDialog\(parents, 'parents-close'\)/);
  assert.match(app, /function restoreDialogFocus/);
  assert.ok((app.match(/restoreDialogFocus\(\)/g) ?? []).length >= 4,
    'close, share, parents-close and Escape all return focus');
});


// ---------- Builder A regressions (closing / bedtime / photo wiring) ----------

function sheetElement() {
  const node = stub();
  node.children = [];
  node.listeners = new Map();
  node.dispatched = [];
  node.dataset = {};
  node.prepend = (child) => node.children.unshift(child);
  node.append = (...kids) => node.children.push(...kids);
  node.addEventListener = (type, fn) => node.listeners.set(type, fn);
  node.dispatchEvent = (event) => { node.dispatched.push(event); return true; };
  node.click = () => node.listeners.get('click')?.();
  return node;
}

test('closing: sheet announces close so panels close and the mic reopens', () => {
  const bar = sheetElement();
  const toggle = sheetElement();
  const stage = sheetElement();
  const docListeners = new Map();
  const doc = {
    getElementById: (id) => ({ 'features-bar': bar, 'features-toggle': toggle, stage })[id] ?? null,
    createElement: () => sheetElement(),
    addEventListener: (type, fn) => docListeners.set(type, fn),
  };
  const sheet = initFeaturesSheet(doc);
  assert.ok(sheet, 'sheet initialised');
  toggle.click(); // open More fun
  assert.equal(isSheetOpen(bar), true);
  sheet.close.click(); // ✖ Close inside the sheet
  assert.equal(isSheetOpen(bar), false);
  assert.deepEqual(
    bar.dispatched.map((event) => [event.type, event.detail.open, event.bubbles]),
    [[FEATURES_SHEET_EVENT, true, true], [FEATURES_SHEET_EVENT, false, true]],
    'open and close transitions announced (bubbling to document)',
  );
  // Escape closes and announces too; a redundant close stays silent.
  toggle.click();
  docListeners.get('keydown')({ key: 'Escape' });
  assert.equal(isSheetOpen(bar), false);
  const announced = bar.dispatched.length;
  sheet.set(false);
  assert.equal(bar.dispatched.length, announced, 'no transition, no announcement');
});

test('closing/bedtime/photo: app wiring keeps mic, pose and snapshot honest', () => {
  const app = read('js/app.js');
  // Sheet close closes panels and reopens the mic.
  assert.match(app, /addEventListener\('talking-pets:features-sheet'/);
  assert.match(app, /features\?\.closePanels\(\)\);\s*\n\s*openMic\(\)/);
  // Panel open while listening clears the listening pose/state.
  assert.match(app, /'studio-open'\][\s\S]*?if \(state === 'listening'\) dispatch\('speechDiscard'\)/);
  // Lullaby stop/end, replay end/error/empty during bedtime keep the
  // mic shut and the sleep pose; openMic itself refuses in bedtime.
  assert.match(app, /\['song-end', 'song-stop', 'replay-end', 'replay-error', 'replay-empty'\][\s\S]*?if \(inBedtime\(\)\) keepBedtime\(\)/);
  assert.match(app, /function openMic\(\) \{[\s\S]*?features\?\.getState\(\)\.bedtime[\s\S]*?voice\?\.setEnabled\(false\)/);
  assert.match(app, /keepBedtime = \(\) => \{[\s\S]*?setState\('sleeping', null\)/);
  // Backgrounding in bedtime: stopAll but no idle reset / mic reopen.
  assert.match(app, /Backgrounding during bedtime[\s\S]*?features\?\.stopAll\(\)[\s\S]*?setState\('sleeping', null\)/);
  // Auto-started lullaby needing audio: dropped if bedtime already
  // ended while audio started, never sung on the stage / mic reopened.
  assert.match(app, /if \(e\.quiet && !inBedtime\(\)\) return;/);
  assert.match(app, /Back from background still in bedtime[\s\S]*?voice\?\.setEnabled\(false\)/);
  // Voice pick stops current talking before the replay.
  assert.match(app, /e\.type === 'voice-effect'[\s\S]*?playback\.stop\(\)[\s\S]*?if \(state === 'talking'\) dispatch\('done'\)/);
  // Photo booth: rendered frame/thumbnail via resolveSnapshot, never a path.
  assert.match(app, /resolveSnapshot\(attempt\(\(\) => view\?\.snapshot\?\.\(\)\), null\)/);
  assert.doesNotMatch(app, /hero-art|hero-pet|assets\/pets/);
  // Android: no Capacitor filesystem/share plugin in package.json, so
  // Save/Share are hidden there instead of faking success.
  const pkg = JSON.parse(read('package.json'));
  const deps = { ...pkg.dependencies, ...pkg.devDependencies };
  assert.ok(!deps['@capacitor/filesystem'] && !deps['@capacitor/share'],
    'no save/share plugin ships (hide, do not fake)');
  assert.match(app, /allowCardSaveShare: !window\.Capacitor\?\.isNativePlatform\?\.\(\)/);
  // Captions are part of toddler/calm in app state too.
  assert.match(app, /ageMode === 'toddler' \|\| a11y\.ageMode === 'calm'\) a11y = \{ \.\.\.a11y, captions: true \}/);
  // Playtime games draw the chosen pet: identity passed at mount and
  // pushed via setPet if the pet changes under a mounted panel.
  assert.match(app, /mountPlaytimeUI\(el, \{\s*\n\s*pet: chosenPetInfo\(\),/);
  assert.match(app, /\{ id: pet\.id, name: pet\.name, kind: pet\.kind, emoji: pet\.emoji \}/);
  assert.match(app, /playtimeUI\?\.setPet\(chosenPetInfo\(\)\)/);
});

test('qa P2/P3: sticky Close header band, caption/hint/back, scroll padding', () => {
  const css = read('styles.css');
  const block = css.slice(css.indexOf('QA P2/P3 fixes'));
  assert.ok(block.length > 0, 'QA P2/P3 CSS block exists');
  // Close lives in an opaque full-width sticky band, hidden when the
  // sheet is closed or only caption/bedtime may show.
  assert.match(block, /\.features-sheet-head\{[^}]*position:sticky;top:-13px;z-index:3;[^}]*background:#fff8eb/);
  assert.match(block, /\.features-bar:not\(\.is-open\) \.features-sheet-head\{display:none\}/);
  assert.match(block, /\[data-state="playing"\],[^}]*\.features-sheet-head\{display:none\}/);
  // Anchored panels land below the band.
  assert.match(block, /\.features-bar\.is-open\{scroll-padding-top:74px\}/);
  // Caption replaces the hint pill instead of half-covering it.
  assert.match(block, /\.stage:has\(\.features-caption:not\(\[hidden\]\)\) \.stage-hint\{visibility:hidden\}/);
  // Big-buttons portrait: caption below the 72px back chip, karaoke
  // below the caption.
  assert.match(block, /body\.a11y-big-buttons \.features-bar:not\(\.is-open\) \.features-caption,[\s\S]*?top:calc\(var\(--safe-top,0px\) \+ 86px\)/);
  assert.match(block, /body\.a11y-big-buttons \.features-bar:not\(\.is-open\):has\(\.features-song\.is-singing\) \.features-karaoke\{\s*top:calc\(var\(--safe-top,0px\) \+ 142px\)/);
  // Sheet module builds the band around the close button.
  const sheet = read('js/features-sheet.js');
  assert.match(sheet, /head\.className = 'features-sheet-head'/);
  assert.match(sheet, /head\.append\(close\);\s*\n\s*bar\.prepend\(head\);/);
});
