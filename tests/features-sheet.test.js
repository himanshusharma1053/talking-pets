// Features sheet: the panel lives behind the "More fun" button so it
// cannot shrink the pet. Layout itself is verified in Chromium (see
// docs/REVIEW_CHECKLIST.md); these tests pin the toggle logic and the
// CSS/HTML invariants the layout depends on.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { setSheetOpen, isSheetOpen } from '../js/features-sheet.js';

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
  // Closed bar carries no transform (would trap the fixed bedtime overlay).
  const closed = sheet.match(/\.features-bar\{([^}]*)\}/)[1];
  assert.doesNotMatch(closed, /transform/);
});

test('sheet: landscape side sheet and compact short-screen dock', () => {
  const css = read('styles.css');
  const sheet = css.slice(css.indexOf('Features panel as a sheet'));
  assert.match(sheet, /orientation:landscape\) and \(max-height:540px\)[\s\S]*\.features-bar\.is-open\{[^}]*height:100dvh/);
  assert.match(sheet, /@media \(max-height:700px\)[\s\S]*\.controls button\{min-height:48px/);
  assert.match(sheet, /\.stage:has\(\.features-bar\.is-open\) \.hero-pet/);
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
