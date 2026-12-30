// Copy the app's files into www/, the folder the Android app is built from.
// The app itself has no build step; this only gathers what it needs.

import { cpSync, rmSync, mkdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const out = join(root, 'www');
// Hero artwork ships embedded in js/hero-art/*.js (data URLs, lazy per
// pet; see scripts/build-hero-art.mjs), so assets/pets WebP sources are
// not copied — they are not in the pushed repo. Rest of assets/ is
// store icon/splash source.
const FILES = ['index.html', 'ASSETS.md', 'privacy.html', 'styles.css', 'manifest.webmanifest', 'icon.svg', 'sw.js', 'js', 'vendor', 'sounds', 'icons', 'assets/3d'];

rmSync(out, { recursive: true, force: true });
mkdirSync(out);
for (const name of FILES) {
  mkdirSync(join(out, dirname(name)), { recursive: true });
  cpSync(join(root, name), join(out, name), { recursive: true });
}
console.log(`Copied ${FILES.length} entries to www/`);
