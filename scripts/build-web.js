// Copy the app's files into www/, the folder the Android app is built from.
// The app itself has no build step; this only gathers what it needs.

import { cpSync, rmSync, mkdirSync, readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join, relative, sep } from 'node:path';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const out = join(root, 'www');
// The orphan Muse-generated hero artwork is disconnected under a
// publish gate (commercial-use rights unverified; see ASSETS.md and
// the js/hero-pet.js stub) and awaits deletion. It must never ship,
// so it is excluded explicitly: copying the whole js/ tree — or
// adding assets/ to FILES later — cannot re-bundle it by accident.
// Excluding is not deleting: the source files stay on disk untouched.
const EXCLUDED = ['js/hero-art', 'js/hero-pet.js', 'assets/pets'];
const isExcluded = (src) => {
  const rel = relative(root, src).split(sep).join('/');
  return EXCLUDED.some((path) => rel === path || rel.startsWith(`${path}/`));
};
const FILES = ['index.html', 'ASSETS.md', 'privacy.html', 'styles.css', 'manifest.webmanifest', 'icon.svg', 'sw.js', 'js', 'vendor', 'sounds', 'icons'];

rmSync(out, { recursive: true, force: true });
mkdirSync(out);
for (const name of FILES) {
  mkdirSync(join(out, dirname(name)), { recursive: true });
  cpSync(join(root, name), join(out, name), {
    recursive: true,
    filter: (src) => !isExcluded(src),
  });
}

// Fail loudly rather than ship gated artwork if an exclusion above is
// ever weakened: no hero file may exist anywhere in the build output.
const shipped = readdirSync(out, { recursive: true })
  .map((path) => String(path).split(sep).join('/'))
  .filter((path) => EXCLUDED.some(
    (excluded) => path === excluded || path.startsWith(`${excluded}/`),
  ));
if (shipped.length) {
  throw new Error(`build-web: disconnected hero artwork in www/: ${shipped.join(', ')}`);
}
console.log(`Copied ${FILES.length} entries to www/ (hero artwork excluded)`);
