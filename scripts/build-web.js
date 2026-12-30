// Copy the app's files into www/, the folder the Android app is built from.
// The app itself has no build step; this only gathers what it needs.

import { cpSync, rmSync, mkdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const out = join(root, 'www');
const FILES = ['index.html', 'ASSETS.md', 'privacy.html', 'styles.css', 'manifest.webmanifest', 'icon.svg', 'sw.js', 'js', 'vendor', 'models', 'sounds', 'icons'];

rmSync(out, { recursive: true, force: true });
mkdirSync(out);
for (const name of FILES) {
  mkdirSync(join(out, dirname(name)), { recursive: true });
  cpSync(join(root, name), join(out, name), { recursive: true });
}

console.log(`Copied ${FILES.length} entries to www/`);
