// Rights guardrails from the copyright audit (see ASSETS.md): branded game
// names stay out of the shipped app, licence notices stay in place, and
// local-only prototype/generated-source material stays out of the push set.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, existsSync } from 'node:fs';

const read = (path) => readFileSync(path, 'utf8');

function shippedText() {
  const files = [
    'index.html', 'styles.css', 'README.md', 'ROADMAP.md', 'PLAY_STORE.md',
    ...readdirSync('js').filter((f) => f.endsWith('.js'))
      .map((f) => `js/${f}`),
  ];
  return files.map((f) => [f, read(f)]);
}

test('no branded game or character names in the shipped app or docs', () => {
  const banned = /talking\s?tom|outfit7|connect\s?4|connect four|snakes\s?(&|and)\s?ladders|simon says|memory match/i;
  for (const [file, text] of shippedText()) {
    assert.doesNotMatch(text, banned, `${file} must use the generic names in ASSETS.md`);
  }
});

test('generic game names are the ones in use', () => {
  const board = read('js/board-games.js');
  for (const title of ['Four in a Row', 'Ladders & Slides', 'Pair Match', 'Rock, Paper, Scissors']) {
    assert.ok(board.includes(`title: '${title}'`), title);
  }
  assert.ok(read('index.html').includes('data-game="copy-me"'));
});

test('third-party licence notices ship with the app', () => {
  assert.match(read('vendor/LICENSE'), /MIT License/);
  assert.match(read('sounds/LICENSE.txt'), /Creative Commons Zero \(CC0\)/);
  assert.ok(existsSync('ASSETS.md'), 'rights inventory exists');
  // build-web copies the notices into www/ (and so into the Android app).
  const build = read('scripts/build-web.js');
  for (const entry of ["'ASSETS.md'", "'vendor'", "'sounds'"]) {
    assert.ok(build.includes(entry), `build-web copies ${entry}`);
  }
});

test('prototypes and generated sources stay out of the push set', () => {
  const ignore = read('.gitignore');
  for (const entry of ['prototype-hero/', 'prototype-hero-3d/', 'assets-src/',
    'preview-heroes.jpg', 'preview-heroes2.jpg']) {
    assert.ok(ignore.includes(entry), `.gitignore covers ${entry}`);
  }
});

test('the pets\' source and what is still unconfirmed are recorded', () => {
  const assets = read('ASSETS.md');
  assert.match(assets, /93230.*93235/s, 'names the picture sheets');
  assert.match(assets, /Gemini/);
  assert.match(assets, /not legal advice/);
  assert.match(assets, /not yet confirmed/i);
  assert.match(assets, /AI-generated/);
  assert.match(read('docs/SCULPT_PETS.md'), /ASSETS\.md/);
  assert.match(read('docs/ASSET_PROVENANCE.md'), /ASSETS\.md/);
});

test('no bundled fonts or webfont downloads', () => {
  for (const [file, text] of shippedText()) {
    assert.doesNotMatch(text, /@font-face|fonts\.googleapis|\.woff2?\b|\.ttf\b|\.otf\b/i, file);
  }
});

test('the Muse-made pictures are gone and nothing asks for them', () => {
  for (const gone of ['js/hero-art', 'js/hero-pet.js', 'assets/pets']) assert.ok(!existsSync(gone), gone);
  for (const [name, text] of [...shippedText(), ['sw.js', read('sw.js')], ['scripts/build-web.js', read('scripts/build-web.js')]]) {
    if (name.endsWith('.md')) continue;
    assert.doesNotMatch(text, /hero-art|hero-pet|assets\/pets/, name);
  }
});
