// The orphan Muse-generated hero artwork is disconnected under a
// publish gate (ASSETS.md): scripts/build-web.js must keep it out of
// www/ — the folder the Android app is built from — even though the
// files still sit on disk awaiting deletion, and even though the
// build copies the whole js/ tree.
import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
const EXCLUDED = ['js/hero-art', 'js/hero-pet.js', 'assets/pets'];

test('build-web: www/ ships no hero artwork, stub or pet sources', () => {
  // Excluding must not delete: remember which orphans are on disk so
  // the build can be checked to have left them untouched.
  const orphansOnDisk = EXCLUDED.filter((path) => existsSync(join(root, path)));

  execFileSync(process.execPath, [join(root, 'scripts/build-web.js')], {
    cwd: root, stdio: 'pipe',
  });

  const shipped = readdirSync(join(root, 'www'), { recursive: true })
    .map((path) => String(path).split(sep).join('/'));
  assert.ok(shipped.length > 20, 'build produced a real www/');
  for (const excluded of EXCLUDED) {
    assert.ok(
      !shipped.some((path) => path === excluded || path.startsWith(`${excluded}/`)),
      `www/ must not contain ${excluded}`,
    );
  }
  assert.deepEqual(
    shipped.filter((path) => /(^|\/)hero(-art|-pet\.js)(\/|$)/.test(path)),
    [],
    'no hero files anywhere in www/',
  );
  // Positive controls: the app itself still ships.
  for (const needed of ['index.html', 'styles.css', 'js/app.js', 'js/studio.js', 'sw.js']) {
    assert.ok(shipped.includes(needed), `www/ is missing ${needed}`);
  }
  for (const orphan of orphansOnDisk) {
    assert.ok(existsSync(join(root, orphan)), `build deleted source ${orphan}`);
  }
});

test('build-web: every orphan path is on the explicit exclusion list', () => {
  // assets/pets is not copied today, but naming it keeps a future
  // `assets` entry in FILES from bundling the gated sources.
  const build = readFileSync(join(root, 'scripts/build-web.js'), 'utf8');
  for (const excluded of EXCLUDED) {
    assert.ok(build.includes(`'${excluded}'`), `build-web excludes ${excluded}`);
  }
  assert.match(build, /filter: \(src\) => !isExcluded\(src\)/);
});
