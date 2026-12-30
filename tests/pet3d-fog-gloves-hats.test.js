// pet3d fixes: outdoor fog greying the garden (and the pet at game
// zoom), and the cap that looked like a blue band.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { stageFog, CAP_PEAK } from '../js/pet3d.js';

const pet3d = readFileSync(new URL('../js/pet3d.js', import.meta.url), 'utf8');

test('fog: park/pitch get 17–36 with no deepen, indoors keep 13–30 + deepen', () => {
  for (const scene of ['park', 'pitch']) {
    for (const mode of ['day', 'evening', 'night']) {
      assert.deepEqual(stageFog(scene, mode), { near: 17, far: 36, deepen: 0, sky: mode === 'day' ? 0.55 : 0 },
        `${scene}/${mode} outdoors: restored range, FOG_DEEPEN never applies`);
    }
  }
  for (const scene of ['room', 'gym', 'show', 'bath']) {
    assert.deepEqual(stageFog(scene, 'day'), { near: 13, far: 30, deepen: 0.32, sky: 0 }, `${scene} indoors`);
    assert.equal(stageFog(scene, 'night').deepen, 0, `${scene} night never deepens`);
  }
  assert.deepEqual(stageFog('night', 'night'), { near: 13, far: 30, deepen: 0, sky: 0 });
  assert.deepEqual(stageFog('no-such-scene', 'day'), stageFog('room', 'day'), 'unknown scene falls back to room');
  // At swing zoom the camera sits ~19.5 units from the pet (Clover's
  // tall frame a touch further): the pet must be barely fogged now,
  // where the old 13–30 range put it over a third into grey fog.
  const factor = (near, far, d) => Math.min(1, Math.max(0, (d - near) / (far - near)));
  const park = stageFog('park', 'day');
  assert.ok(factor(park.near, park.far, 19.5) < 0.15, 'pet readable on the swing');
  assert.ok(factor(13, 30, 19.5) > 0.35, 'the old range really did grey the pet');
  // Wiring: applyRoom drives near/far/deepen from stageFog.
  assert.match(pet3d, /const fog = stageFog\(sceneName, mode\)/);
  assert.match(pet3d, /rig\.scene\.fog\.near = fog\.near/);
  assert.match(pet3d, /if \(fog\.deepen > 0\) rig\.scene\.fog\.color\.lerp\(FOG_DEEPEN, fog\.deepen\)/);
  assert.doesNotMatch(pet3d, /mode !== 'night'\) rig\.scene\.fog\.color\.lerp/,
    'no unconditional deepen left');
});

test('cap: half a dome over a peak that sticks out in front', () => {
  // Gloves, hats and necklaces are fitted per pet: see sculpt.test.js.
  const front = CAP_PEAK.pos[2] + CAP_PEAK.radius * CAP_PEAK.scale[2];
  assert.ok(front > 0.94 + 0.3, `peak reaches past the dome (${front})`);
  assert.ok(CAP_PEAK.pos[1] >= 0, 'peak at the rim, clear of the eyes');
  assert.match(pet3d, /new THREE\.SphereGeometry\(0\.94, 40, 16, 0, TWO_PI, 0, Math\.PI \/ 2\), denim/);
});
