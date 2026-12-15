import assert from 'node:assert/strict';
import {isDeepStrictEqual} from 'node:util';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {gunzipSync} from 'node:zlib';

export function rollBaseline() {
  // Exact bytes from git cat-file blob v1.4.0:qa/x-flip-3.13.json.
  const file = new URL('./fixtures/x-flip-3.13.json.gz', import.meta.url);
  const bytes = gunzipSync(readFileSync(file));
  const sha256 = createHash('sha256').update(bytes).digest('hex');
  assert.equal(sha256, '7420c0bc4ac23a7bce99061f9993bdd3238894dcd2ca5d1d53a54b3e9f36ecd9');
  return {source:'v1.4.0:qa/x-flip-3.13.json', sha256, summaries:JSON.parse(bytes).summaries};
}

// The 3.14 snapshot predates electrical recovery and configurable arm/payload
// geometry. Every shared parameter must still agree exactly. Explicitly pin
// all additions so that a changed rating or an unknown field fails the pair.
const introduced = Object.freeze({
  liftOffBraking:true, regenEnabled:true, regenEfficiency:.78, chargePowerLimitW:60000, regenTaperSoc:.95,
  liftArmX:.59, liftArmZ:1.42, liftCantXDeg:0, liftCantZDeg:0, payloadKg:0, payloadArmX:.35, payloadArmZ:.65
});

export function matchedRatings(legacy, current) {
  return Object.keys(introduced).every(key => !(key in legacy)) &&
    isDeepStrictEqual({...legacy, ...introduced}, current);
}

export function pilotBaseline() {
  const root = new URL('./fixtures/pilot-input-3.14-before/', import.meta.url);
  const manifest = JSON.parse(readFileSync(new URL('provenance.json', root)));
  const source = readFileSync(new URL('physics.js', root), 'utf8');
  const hash = text => createHash('sha256').update(text).digest('hex');
  // Provenance records the original CRLF checkout. Permit a Git LF checkout.
  assert.ok([source, source.replace(/\r?\n/g,'\r\n')].some(text => hash(text) === manifest.fixtureSHA256));
  return {...manifest, currentOnlyParameters:introduced};
}

// Equilibrium on a horizontal plane with four identical vertical springs.
// Measure the four actual supports before the first input. Discard the probe
// wrench without integrating it. Independent settling otherwise biases the
// newer solver by the difference in numerical damping and timestep rules.
export function supportAtRest(sim) {
  const {body, params:p} = sim;
  const load = body.mass * p.gravity / 4;
  const extension = p.suspensionRest - load / p.springRate;
  assert.ok(extension > p.suspensionMin + .015);
  body.position.y = p.wheelRadius + extension - .06;
  sim._wheels(1 / 120, {brake:1, throttle:0, steer:0});
  assert.equal(sim._contactCount, 4);
  for (const wheel of sim.wheelStates) {
    assert.equal(wheel.contactObjectId, 'ground');
    assert.ok(Math.abs(wheel.normalLoadN - load) < 1e-8);
    assert.ok(Math.abs(wheel.suspensionLength - extension) < 1e-12);
  }
  body.force.setZero();
  body.torque.setZero();
}
