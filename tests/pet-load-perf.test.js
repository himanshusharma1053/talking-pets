// Pet-load performance structure (Builder C): the neutral placeholder
// must paint between the synchronous load blocks, intent warming must
// be deduped, the placeholder -> living-room swap crossfades inertly, the
// service worker only stale-while-revalidates the large static trees,
// and the rights/phone gates stay documented honestly. Runtime feel
// itself is verified in Chromium + on real phones (docs/PERFORMANCE.md),
// not here.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');
const app = read('js/app.js');
const sw = read('sw.js');
const upgrade = app.slice(
  app.indexOf('async function upgradeTo3d'),
  app.indexOf('// ---------- My day'),
);

test('upgrade yields to paint between parse, polygonise and WebGL blocks', () => {
  assert.match(app, /const yieldToPaint = \(\) => new Promise/);
  assert.match(app, /requestAnimationFrame\(\(\) => requestAnimationFrame\(finish\)\)/);
  assert.match(app, /setTimeout\(finish, 120\)/, 'hidden-tab arm so rAF cannot hang the load');
  // Fetches start before the first yield; yields separate the blocks.
  const fetchAt = upgrade.indexOf('const pet3dPromise = loadPet3d()');
  const firstYield = upgrade.indexOf('await yieldToPaint()');
  const sculptAt = upgrade.indexOf('await loadSculptFor(petAtPick, pet3d)');
  const createAt = upgrade.indexOf('pet3d.createPetView(holder, petAtPick');
  assert.ok(fetchAt > -1 && fetchAt < firstYield, 'module fetch overlaps placeholder paint');
  assert.ok(firstYield < sculptAt, 'yield before polygonising');
  assert.ok(upgrade.indexOf('await yieldToPaint()', sculptAt) > sculptAt, 'yield after polygonising');
  assert.ok(upgrade.lastIndexOf('await yieldToPaint()') < createAt, 'yield before WebGL setup');
  // Stale-token checks still guard every stage; fallback untouched.
  assert.ok((upgrade.match(/token !== viewToken/g) ?? []).length >= 3);
  assert.match(upgrade, /showPlaceholder\(petAtPick\);/, 'neutral placeholder fallback kept');
  assert.match(upgrade, /performance\.measure\(\s*`talking-pets:pet-load:/);
});

test('intent warming: hover/focus/touch-down, deduped, retry after failure', () => {
  assert.match(app, /for \(const intent of \['pointerover', 'focusin'\]\)/);
  assert.match(app, /\$\('pet-grid'\)\.addEventListener\('pointerdown'/);
  assert.match(app, /const warmedPets = new Set\(\);/);
  assert.match(app, /if \(alreadyWarmed && \(!generate \|\| sculptWarmedPets\.has\(id\)\)\) return;/);
  assert.match(app, /warmedPets\.delete\(id\);/, 'failed warm may retry');
  // Sculpt generation still deferred to idle, never on touch-down.
  assert.match(app, /requestIdleCallback\(generateSculpt, \{ timeout: 1500 \}\)/);
  assert.match(app, /warmPet\(card\.dataset\.pet, \{ generate: true \}\)/, 'generation is touch-down only');
  assert.match(app, /if \(generate\) loadSculptModule\(\)/, 'hover sweep cannot polygonise the cast');
});

test('neutral placeholder crossfades inertly, reduced-motion swaps instantly', () => {
  assert.match(upgrade, /if \(!reducedMotion\(\)\) \{[\s\S]*?cloneNode\(true\)/);
  assert.match(upgrade, /fadeClone\.style\.pointerEvents = 'none'/);
  assert.match(upgrade, /fadeClone\.setAttribute\('aria-hidden', 'true'\)/);
  assert.match(upgrade, /removeAttribute\('id'\)/);
  assert.match(upgrade, /transitionend', removeFade/);
  assert.match(upgrade, /setTimeout\(removeFade, 500\)/, 'cleanup even if transitionend never fires');
  // Clone is only appended after the 3D view exists (never over fallback).
  assert.ok(upgrade.indexOf('view = real;') < upgrade.indexOf('holder.append(fadeClone)'));
});

test('service worker: SWR only for vendor, no artwork precache', () => {
  // v27 evicts caches that held the disconnected Muse-generated pictures.
  assert.match(sw, /const CACHE = 'talking-pets-v27';/);
  assert.match(sw, /const isStaleWhileRevalidate = \(url\) => url\.pathname\.includes\('\/vendor\/'\);/);
  assert.doesNotMatch(sw, /isStaleWhileRevalidate[\s\S]{0,200}app\.js/, 'app code stays network-first');
  assert.doesNotMatch(sw, /hero-art|hero-pet|assets\/pets/, 'no disconnected artwork precached or revalidated');
  assert.match(sw, /runtime-caches/, '3D chain runtime caching still documented');
});

test('rights gate covers all six sculpts; Play rights unresolved', () => {
  const assets = read('ASSETS.md');
  const provenance = read('docs/ASSET_PROVENANCE.md');
  const sculptDoc = read('docs/SCULPT_PETS.md');
  for (const doc of [assets, provenance, sculptDoc]) {
    assert.match(doc, /deliberately\s+(?:modelled to\s+)?cop(?:y|ies)/i);
    assert.match(doc, /not cleared|unresolved/i);
  }
  assert.match(assets, /six sculpt pets are inside this gate, not an escape/);
  assert.match(assets, /Biscuit, Miso, Clover, Dumpling, Rusty and Tangelo/);
  assert.doesNotMatch(assets, /Everything else in the shipped app is cleared in the tables below\./);
  assert.doesNotMatch(sculptDoc, /cleanest exit from the publish gate/);
});

test('performance doc: build measured, real-phone check honestly not done', () => {
  const perf = read('docs/PERFORMANCE.md');
  assert.match(perf, /no real-phone speed or heat check has been done/i);
  assert.match(perf, /0\.61s/);
  assert.match(perf, /copy-only/);
  assert.match(perf, /thermal throttling/);
  assert.match(perf, /talking-pets:pet-load:/);
  assert.match(read('docs/REVIEW_CHECKLIST.md'), /PERFORMANCE\.md/);
});
