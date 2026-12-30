// The Muse-generated pet pictures/thumbnails are disconnected (rights
// gate, ASSETS.md): js/hero-pet.js is an artwork-free stub awaiting
// deletion, nothing imports it, and the app's loading/failure view is
// the emoji-free neutral placeholder with picker thumbnails rendered
// from each pet's sculpt/3D canvas.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { PET_ARTWORK_DISCONNECTED } from '../js/hero-pet.js';

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');

test('hero-pet stub loads no artwork and exports no view/thumb helpers', async () => {
  assert.equal(PET_ARTWORK_DISCONNECTED, true);
  const mod = await import('../js/hero-pet.js');
  assert.deepEqual(Object.keys(mod), ['PET_ARTWORK_DISCONNECTED']);
  const stub = read('js/hero-pet.js');
  assert.doesNotMatch(stub, /^import|data:image|createHeroPetView|petThumb/m);
  // Orphans awaiting deletion are named, so they are not reconnected.
  assert.match(stub, /orphan/i);
  assert.match(stub, /build-web\.js excludes\s*\n\/\/ js\/hero-art\/\*\*, assets\/pets\/\*\* and this stub from www\//);
});

test('nothing imports the disconnected artwork modules', () => {
  for (const file of readdirSync(new URL('../js', import.meta.url))
    .filter((f) => f.endsWith('.js'))) {
    const source = read(`js/${file}`);
    assert.doesNotMatch(source, /(?:from|import\()\s*['"][^'"]*(?:hero-art|hero-pet)/,
      `js/${file} imports disconnected artwork`);
  }
  for (const file of ['js/app.js', 'sw.js', 'styles.css', 'index.html']) {
    assert.doesNotMatch(read(file), /hero-art|hero-pet|assets\/pets/,
      `${file} references disconnected artwork`);
  }
});

test('neutral placeholder + sculpt-canvas thumbnails are the routes in use', () => {
  const app = read('js/app.js');
  const styles = read('styles.css');
  // Picker: neutral silhouette first, rendered thumbnail in idle time.
  assert.match(app, /pet-thumb pet-thumb-placeholder/);
  assert.match(app, /renderThumbnails\(\[p\], 240, 300, \{ sculpt: sculptMod \}\)/);
  // Stage: neutral placeholder while loading and on any failure.
  assert.match(app, /function placeholderView\(petToShow\)/);
  assert.match(app, /stage\.dataset\.view = 'placeholder';/);
  assert.match(app, /keeping the neutral placeholder pet/);
  // Styles carry the silhouette/placeholder, no artwork-era selectors.
  assert.match(styles, /\.pet-silhouette::before/);
  assert.match(styles, /\.pet-placeholder\{/);
  assert.doesNotMatch(styles, /\.hero-|\[data-view="hero"\]/);
});
