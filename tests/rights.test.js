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

test('sculpt rights wording is softened and PR #4 provenance is recorded', () => {
  const assets = read('ASSETS.md');
  const sculptDoc = read('docs/SCULPT_PETS.md');
  const provenance = read('docs/ASSET_PROVENANCE.md');
  // No clearance claims for the sculpt while PR #4 authorship/licence and
  // the derivative-work position are unverified.
  assert.doesNotMatch(assets, /not\*\* under the hero-artwork publish gate/);
  assert.doesNotMatch(sculptDoc, /do not carry the hero-artwork/);
  assert.doesNotMatch(sculptDoc, /may be used in\s+store screenshots/);
  assert.match(assets, /PR #4/);
  assert.match(assets, /claude\/project-thread-vqfcpi/);
  assert.match(assets, /biscuit\.glb/);
  assert.match(assets, /not independently verified/);
  assert.match(provenance, /PR #4/);
  assert.match(sculptDoc, /not a clearance/);
});

test('no bundled fonts or webfont downloads', () => {
  for (const [file, text] of shippedText()) {
    assert.doesNotMatch(text, /@font-face|fonts\.googleapis|\.woff2?\b|\.ttf\b|\.otf\b/i, file);
  }
});

test('disconnected Muse-generated artwork stays disconnected', () => {
  // Rights gate (ASSETS.md): no shipped code may import, precache or
  // fall back to the generated pet pictures/thumbnails. Pets are their
  // sculpt/3D models, picker thumbs render from that canvas, and the
  // loading/failure view is the neutral placeholder.
  const app = read('js/app.js');
  const worker = read('sw.js');
  const styles = read('styles.css');
  const page = read('index.html');
  for (const [file, text] of [['js/app.js', app], ['sw.js', worker],
    ['styles.css', styles], ['index.html', page]]) {
    assert.doesNotMatch(text, /hero-art|hero-pet|assets\/pets/, `${file} references disconnected artwork`);
  }
  for (const file of readdirSync('js').filter((f) => f.endsWith('.js'))) {
    const source = read(`js/${file}`);
    assert.doesNotMatch(source, /(?:from|import\()\s*['"][^'"]*(?:hero-art|hero-pet)/,
      `js/${file} imports disconnected artwork`);
  }
  // The stub documents the orphan files awaiting deletion; it loads none.
  const stub = read('js/hero-pet.js');
  assert.match(stub, /PET_ARTWORK_DISCONNECTED = true/);
  assert.doesNotMatch(stub, /^import|data:image/m);
  // Neutral routes are the ones in use.
  assert.match(app, /pet-thumb-placeholder/);
  assert.match(app, /renderThumbnails/);
  assert.match(app, /placeholderView/);
});
