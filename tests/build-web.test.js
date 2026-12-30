// scripts/build-web.js makes www/, the folder the Android app is built from.
import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));

test('build-web: www/ has the app and every pet, byte for byte', () => {
  execFileSync(process.execPath, [join(root, 'scripts/build-web.js')], { cwd: root, stdio: 'pipe' });
  const pets = ['dog', 'cat', 'bunny', 'panda', 'fox', 'tangelo'];
  for (const needed of ['index.html', 'styles.css', 'js/app.js', 'js/studio.js', 'sw.js', 'vendor/LICENSE', 'icons/pets/unicorn.webp',
    ...pets.flatMap((id) => ['pet.json', 'pet.bin', 'coat.webp', 'lid.webp'].map((name) => `models/${id}/${name}`))]) {
    assert.ok(existsSync(join(root, 'www', needed)), `www/ is missing ${needed}`);
    assert.ok(readFileSync(join(root, 'www', needed)).equals(readFileSync(join(root, needed))), needed);
  }
  for (const kept of ['tools', 'tests', 'docs']) assert.ok(!existsSync(join(root, 'www', kept)), `${kept} is not shipped`);
});
