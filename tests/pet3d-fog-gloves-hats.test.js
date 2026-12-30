// pet3d fixes: outdoor fog greying the garden (and the pet at game
// zoom), boxing gloves floating off the sculpted paws, and hats
// sinking into Dumpling's wide sculpt crown.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { stageFog, gloveLocalPosition, SCULPT_PAWS, HAT_SEATS, CAP_PEAK, CAP_SEAT_Y } from '../js/pet3d.js';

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

test('gloves: local seat tracks the sculpted paw at every arm angle', () => {
  const pivot = [0.74, 1.72, 0.05];
  const rotZ = (a, [x, y]) => [Math.cos(a) * x - Math.sin(a) * y, Math.sin(a) * x + Math.cos(a) * y];
  for (const [petId, spec] of Object.entries(SCULPT_PAWS)) {
    for (const side of [-1, 1]) {
      const local = gloveLocalPosition(petId, side);
      assert.ok(local, `${petId} side ${side} has a glove seat`);
      const bindRot = side * (spec.bind - spec.out[side < 0 ? 0 : 1]);
      const paw = [side * spec.paw[0], spec.paw[1], spec.paw[2]];
      const rel = [paw[0] - side * pivot[0], paw[1] - pivot[1]];
      // Guard, punch and raised angles: glove world == paw world.
      for (const theta of [-2.6, -1, -0.45, 0, 0.45, 1.2, 2.6]) {
        const gloveXY = rotZ(side * theta, local);
        const pawXY = rotZ(side * theta - bindRot, rel);
        assert.ok(Math.abs(gloveXY[0] - pawXY[0]) < 1e-9 && Math.abs(gloveXY[1] - pawXY[1]) < 1e-9,
          `${petId} side ${side} angle ${theta}: glove on paw`);
      }
      assert.equal(local[2], spec.paw[2] - pivot[2], `${petId} glove z is the paw z, in front of the belly`);
      assert.ok(local[2] > 0.35, `${petId} glove well forward of the old z=0 seat`);
      const drift = Math.hypot(local[0], local[1] + 0.76, local[2]);
      assert.ok(drift > 0.3, `${petId} seat moved off the built-in paw spot (${drift.toFixed(2)})`);
    }
  }
  assert.equal(gloveLocalPosition('monkey', -1), null, 'no sculpt paw on record, no seat');
  assert.equal(gloveLocalPosition('panda', 0), null, 'side must be -1 or 1');
  assert.match(pet3d, /if \(model\.sculpted\) seatGlovesOnSculptPaws\(model, pet\.id\)/,
    'seating runs once the sculpt is on');
  // blob() bakes radius into scale over a unit sphere: the seat must
  // scale by the 0.3 radius, never to ~1 (a 2-unit glove ball).
  assert.match(pet3d, /gloves\[i\]\.scale\.set\(0\.3 \* 1\.05, 0\.3 \* 1\.15, 0\.3 \* 1\.05\)/);
});

test('hats: Dumpling seats sit on her sculpt crown, scaled to her head', () => {
  const defaults = { partyhat: 1.58, crown: 1.6, tophat: 1.62, cap: CAP_SEAT_Y, wizard: 1.58, flower: 1.48 };
  const seat = HAT_SEATS.panda;
  assert.deepEqual(Object.keys(seat).sort(), Object.keys(defaults).sort(), 'every head item seated');
  for (const [id, { pos, scale }] of Object.entries(seat)) {
    assert.ok(pos[1] > defaults[id], `${id} raised above the sunk default (${pos[1]} > ${defaults[id]})`);
    assert.ok(scale.every((s) => s > 1), `${id} scaled up to the wide head`);
  }
  // Sculpt forehead top is ≈1.77 head-local: crown/tophat bases sit
  // within a small worn sink of it, not 0.15+ below it.
  for (const id of ['crown', 'tophat', 'partyhat', 'wizard']) {
    assert.ok(seat[id].pos[1] >= 1.7 && seat[id].pos[1] <= 1.8, `${id} base on the crown`);
  }
  assert.ok(seat.cap.pos[1] >= 1.4, 'cap dome lifted clear of her forehead/eyes');
  assert.ok(seat.flower.pos[0] > 0.55 && seat.flower.pos[2] > 0.38, 'flower out and forward, not buried');
  assert.match(pet3d, /const seat = HAT_SEATS\[pet\.id\]/, 'buildPet applies the seating');
});
