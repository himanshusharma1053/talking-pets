// Launch invariants checked against the shipped files: the page, the
// service worker, the manifest and the build script must agree with the
// code, and nothing in the app may reach out to the network. These catch
// the class of bug unit tests miss (a renamed id, a file left out of the
// offline cache, a button for a game that no longer exists).
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { ACTIONS, GAMES } from '../js/actions.js';

const read = (path) => readFileSync(path, 'utf8');
const page = read('index.html');
const app = read('js/app.js');

test('launch: every id the app looks up exists in the page', () => {
  const lookedUp = [...app.matchAll(/\$\('([a-z0-9-]+)'\)/g)].map((m) => m[1]);
  assert.ok(lookedUp.length > 20);
  for (const id of new Set(lookedUp)) {
    // In the page, or created by the app itself before it is looked up.
    const created = app.includes(`id = '${id}'`) || app.includes(`id="${id}"`);
    assert.ok(page.includes(`id="${id}"`) || created, `#${id} missing from index.html`);
  }
});

test('launch: game and action buttons match the games and actions that exist', () => {
  const gameButtons = [...page.matchAll(/data-game="([a-z-]+)"/g)].map((m) => m[1]);
  assert.deepEqual([...gameButtons].sort(), Object.keys(GAMES).sort());
  const actionButtons = [...page.matchAll(/data-action="([a-z-]+)"/g)].map((m) => m[1]);
  assert.deepEqual([...actionButtons].sort(), Object.keys(ACTIONS).sort());
});

test('launch: dialogs are labelled by headings that exist', () => {
  for (const m of page.matchAll(/aria-labelledby="([a-z0-9-]+)"/g)) {
    assert.ok(page.includes(`id="${m[1]}"`), m[1]);
  }
  assert.match(page, /<html lang="en">/);
  assert.match(page, /<title>[^<]+<\/title>/);
});

test('launch: every static button has an accessible name', () => {
  for (const m of page.matchAll(/<button\b([^>]*)>([\s\S]*?)<\/button>/g)) {
    const [, attrs, inner] = m;
    const label = attrs.match(/aria-label="([^"]+)"/)?.[1];
    const text = inner.replace(/<[^>]+>/g, '').trim();
    assert.ok(label || text, `button without a name: ${attrs.trim()}`);
  }
});

test('launch: the app makes no external network references', () => {
  const files = ['index.html', 'styles.css', ...readdirSync('js').filter((f) => f.endsWith('.js')).map((f) => `js/${f}`)];
  for (const file of files) {
    const source = read(file);
    assert.doesNotMatch(source, /https?:\/\//, `${file} references an external URL`);
    assert.doesNotMatch(source, /\beval\s*\(|new Function\s*\(/, `${file} evaluates code`);
  }
});

test('launch: no debug leftovers in shipped code', () => {
  for (const file of readdirSync('js').filter((f) => f.endsWith('.js')).map((f) => `js/${f}`)) {
    const source = read(file);
    assert.doesNotMatch(source, /\bdebugger\b|console\.(log|debug)\s*\(/, file);
    assert.doesNotMatch(source, /\b(TODO|FIXME|XXX)\b/, file);
  }
});

test('launch: the offline cache list names real files and covers every script', () => {
  const worker = read('sw.js');
  const shell = [...worker.matchAll(/'([a-z0-9./-]+)'/g)]
    .map((m) => m[1])
    .filter((entry) => entry.includes('.') || entry === './');
  assert.ok(shell.length > 20);
  for (const entry of shell) {
    if (entry === './') continue;
    assert.ok(existsSync(entry), `sw.js caches missing file ${entry}`);
  }
  // The lazy 3D chain is runtime-cached on first online pick, not
  // precached: sculpt/pet3d code without vendor three.js (~2.1MB) cannot
  // open a 3D pet offline, so precaching it alone would be a false claim.
  const LAZY_3D = ['js/pet3d.js', 'js/sculpt.js', 'js/sculpt-specs.js', 'js/sculpt-prims-a.js', 'js/sculpt-prims-b.js'];
  for (const file of readdirSync('js').filter((f) => f.endsWith('.js'))) {
    if (LAZY_3D.includes(`js/${file}`)) {
      assert.ok(!shell.includes(`js/${file}`), `js/${file} must not be precached without three.js`);
    } else {
      assert.ok(shell.includes(`js/${file}`), `js/${file} is not cached for offline use`);
    }
  }
  assert.match(worker, /runtime-caches/, 'sw.js documents runtime caching of the 3D chain');
  assert.match(worker, /cache\.put\(event\.request/, 'fetch handler runtime-caches successful GETs');
  // Embedded hero art: thumbs with the shell, and every per-pet layer
  // module + garden precached too, so a hero first picked while offline
  // is the real pet, not thumbnail-only over a missing background.
  assert.ok(shell.includes('js/hero-art/thumbs.js'), 'thumbs module precached');
  for (const file of readdirSync('js/hero-art')) {
    assert.ok(existsSync(`js/hero-art/${file}`), file);
    assert.ok(shell.includes(`js/hero-art/${file}`), `js/hero-art/${file} precached for offline first pick`);
  }
});

test('launch: manifest icons exist and the manifest parses', () => {
  const manifest = JSON.parse(read('manifest.webmanifest'));
  assert.ok(manifest.name && manifest.short_name);
  assert.ok(manifest.icons.length > 0);
  for (const icon of manifest.icons) assert.ok(existsSync(icon.src), icon.src);
});

test('launch: the web build only copies files that exist', () => {
  const build = read('scripts/build-web.js');
  const list = build.match(/const FILES = \[([^\]]+)\]/)?.[1] ?? '';
  const files = [...list.matchAll(/'([^']+)'/g)].map((m) => m[1]);
  assert.ok(files.length > 5);
  for (const file of files) assert.ok(existsSync(file), `build copies missing ${file}`);
  // Everything the page needs at runtime must be in the Android bundle.
  for (const needed of ['index.html', 'styles.css', 'js', 'sounds', 'icons']) {
    assert.ok(files.includes(needed), `${needed} not copied into www/`);
  }
});

test('launch: first load stays inside the 1MB budget (QA3 perf)', async () => {
  // Everything the picker needs before a pet is picked: page, styles,
  // the static module graph, and the nine picker thumbnails. Hero
  // layers and three.js load per picked pet, so they must not creep
  // back into the static graph (that was 5.28MB: 2.35MB of base64 hero
  // art + 2.12MB of three.js for every visit, hero-only included).
  const { statSync } = await import('node:fs');
  const { dirname, join, normalize } = await import('node:path');
  const seen = new Set();
  const stack = ['index.html', 'styles.css',
    ...[...page.matchAll(/<script[^>]+src="([^"]+)"/g)].map((m) => m[1])];
  let bytes = 0;
  while (stack.length) {
    const file = normalize(stack.pop());
    if (seen.has(file)) continue;
    seen.add(file);
    bytes += statSync(file).size;
    if (file.endsWith('.js')) {
      const source = read(file);
      for (const m of source.matchAll(/^\s*(?:import|export)\s+(?:[^'"]*?\sfrom\s+)?['"](\.[^'"]+)['"]/gm)) {
        stack.push(join(dirname(file), m[1]));
      }
    }
  }
  assert.ok(![...seen].some((f) => f.includes('pet3d') || f.includes('vendor')),
    'three.js/pet3d must stay out of the static graph');
  assert.match(app, /import\('\.\/pet3d\.js'\)/, 'pet3d loads on demand');
  // Thumbs ship embedded in js/hero-art/thumbs.js, already counted in the
  // static graph above; full hero layers/garden are dynamic imports and
  // must stay out of it (only thumbs.js may appear under hero-art/).
  const artInGraph = [...seen].filter((f) => f.includes('hero-art'));
  assert.deepEqual(artInGraph, ['js/hero-art/thumbs.js'],
    `only thumbs embedded up front, got ${artInGraph}`);
  assert.ok(bytes < 1_000_000,
    `first load ${bytes}B (static graph incl. embedded thumbs) exceeds 1MB budget`);
  // The service worker precaches hero art in the background at install
  // (offline first pick), but the whole lazy 3D chain (pet3d, sculpt,
  // sculpt-specs, sculpt-prims-a/b, vendor three.js) stays runtime-cached
  // and no .webp path is precached (binaries are not in the repo push).
  // The static graph above is what first paint downloads, and it stays
  // inside the budget because the art modules are dynamic imports.
  const worker = read('sw.js');
  assert.doesNotMatch(worker, /'vendor\/|\.webp'/);
  assert.match(worker, /js\/hero-art\/thumbs\.js/);
  for (const pet of ['dog', 'cat', 'bunny', 'panda', 'fox', 'tangelo', 'garden']) {
    assert.match(worker, new RegExp(`js/hero-art/${pet}\\.js`), `${pet} art precached`);
  }
});

test('launch: share gate purpose survives a wrong answer', () => {
  // Regression: the wrong-answer retry called openGate() with no purpose,
  // defaulting to 'parents' — a grown-up sharing a card who mistyped once
  // landed in settings and the pending card was stranded.
  assert.match(app, /openGate\(gatePurpose\)/, 'retry preserves the gate purpose');
  assert.doesNotMatch(app, /if \(token === gateToken && !gate\.hidden\) openGate\(\);/);
  assert.match(app, /pendingShare = \{ blob, filename \}; openGate\('share'\)/);
});

test('launch: countdown clamps at zero, catch drag and beep use <= 0', () => {
  // Regression: countdown overshot below zero and `countdown === 0`
  // checks (catch drag steering, final-seconds beep) never fired again.
  assert.match(app, /countdown = Math\.max\(0, countdown - dt\)/);
  assert.match(app, /game\?\.state\.kind === 'catch' && countdown <= 0/);
  assert.doesNotMatch(app, /countdown === 0\) \{/);
  // A long frame jumping past "Go!" still beeps.
  assert.match(app, /now === 0 && before > 1\) \{ sounds\?\.ding\(\)/);
});

test('launch: attempt() reports failures instead of masking them', () => {
  assert.match(app, /console\.warn\('Talking Pets: a flourish failed/);
  assert.match(app, /result\.catch\(reportAttemptFailure\)/);
  assert.doesNotMatch(app, /result\.catch\(\(\) => \{\}\)/);
});

test('launch: sleep button label follows the state, not just the emoji', () => {
  assert.match(page, /id="sleep-label"/);
  assert.match(app, /\$\('sleep-label'\)\.textContent = asleep \? 'Wake' : 'Sleep'/);
});

test('launch: privacy kept-on-device list names My day, accessibility and photo choices', () => {
  const privacy = read('privacy.html');
  const kept = privacy.slice(privacy.indexOf('What is kept on the device'),
    privacy.indexOf('Photo booth cards'));
  assert.match(kept, /My day routine progress/);
  assert.match(kept, /accessibility choices \(age mode, big buttons, high contrast, reduced motion and captions\)/);
  assert.match(kept, /photo-booth choices: the card frame, background, stickers and card words/);
  assert.match(kept, /Best scores, outfits and paint colours/);
  assert.match(kept, /never leave the device|none of it leaves the device/i);
});
