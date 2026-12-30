import test from 'node:test';
import assert from 'node:assert/strict';
import { heroPose, pickZone, isHeroPet, HERO_ASSETS } from '../js/hero-pet.js';
test('hero pets are puppy and kitten with 3 variants', () => {
  assert.ok(isHeroPet({id:'dog'})); assert.ok(isHeroPet({id:'cat'})); assert.ok(!isHeroPet({id:'fox'}));
  for (const a of Object.values(HERO_ASSETS)) assert.deepEqual(Object.keys(a).sort(), ['blink','idle','sing']);
});
test('mouth drives sing layer, dance bounces, reduced motion calmer', () => {
  assert.equal(heroPose({mouth:0}).sing, 0); assert.ok(heroPose({mouth:1}).sing > 0.9);
  const dance = Math.min(...[0.1,0.3,0.5].map(t=>heroPose({state:'acting',detail:'dance',t,time:t}).y));
  assert.ok(dance < -10);
  const calm = heroPose({state:'acting',detail:'dance',t:0.3,time:0.3,reduced:true});
  assert.ok(Math.abs(calm.y) < Math.abs(heroPose({state:'acting',detail:'dance',t:0.3,time:0.3}).y));
});
test('pick zones', () => {
  assert.equal(pickZone(.5,.2),'head'); assert.equal(pickZone(.5,.6),'belly');
  assert.equal(pickZone(.5,.92),'feet'); assert.equal(pickZone(.88,.65),'tail');
  assert.equal(pickZone(.01,.5),null);
});
