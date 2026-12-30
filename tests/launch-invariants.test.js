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
  const gameButtons = [...page.matchAll(/data-game="([a-z]+)"/g)].map((m) => m[1]);
  assert.deepEqual([...gameButtons].sort(), Object.keys(GAMES).sort());
  const actionButtons = [...page.matchAll(/data-action="([a-z]+)"/g)].map((m) => m[1]);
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
  const files = ['index.html', 'styles.css', ...readdirSync('js').map((f) => `js/${f}`)];
  for (const file of files) {
    const source = read(file);
    assert.doesNotMatch(source, /https?:\/\//, `${file} references an external URL`);
    assert.doesNotMatch(source, /\beval\s*\(|new Function\s*\(/, `${file} evaluates code`);
  }
});

test('launch: no debug leftovers in shipped code', () => {
  for (const file of readdirSync('js').map((f) => `js/${f}`)) {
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
  for (const file of readdirSync('js')) {
    assert.ok(shell.includes(`js/${file}`), `js/${file} is not cached for offline use`);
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
