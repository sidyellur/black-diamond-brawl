import assert from 'node:assert/strict';
import { height, lips } from '../src/summit/course';
import { timeToLand } from '../src/summit/Flight';
import { neutral, SummitRun, STEP, type Command } from '../src/summit/run';
import { readBook, sprintBook } from '../src/summit/Progress';

function jump(taps: Record<number, Partial<Command>>, timed = true) {
  const run = new SummitRun(202),
    p = run.player;
  const kicker = lips[3];
  p.d = kicker.d - 0.06;
  p.x = kicker.x;
  p.speed = 27;
  p.y = height(p.x, p.d);
  run.step({ ...neutral(), jump: true });
  assert.ok(p.air && p.flight > 1.75);
  let greatestPitch = 0,
    mostSpin = 0;
  for (let tick = 0; tick < 3 / STEP && p.air; tick++) {
    const input = { ...neutral(), ...taps[tick] };
    if (timed && p.canBrace && !p.brace && timeToLand(p) < 0.19) input.jump = true;
    run.step(input);
    if (p.air) {
      assert.ok(Math.abs(p.spin) >= mostSpin - 1e-8);
      mostSpin = Math.abs(p.spin);
      greatestPitch = Math.max(greatestPitch, Math.abs(p.freestyle.pitch.angle));
    }
  }
  assert.equal(p.air, 0);
  if (timed) assert.equal(run.perfects, 1);
  return { run, show: p.freestyle, mostSpin, greatestPitch };
}

const grab = { hit: true, steer: 1 };
const plain = jump({ 16: { hit: true } });
assert.deepEqual(plain.show.holds, ['indy']);
const spin = jump({ 16: grab });
assert.equal(spin.mostSpin, 1);
assert.deepEqual(spin.show.holds, ['tail']);
const double = jump({ 16: grab, 50: grab });
const triple = jump({ 16: grab, 50: grab, 87: grab });
assert.equal(double.mostSpin, 2);
assert.equal(triple.mostSpin, 3);
assert.ok(triple.run.score > double.run.score && double.run.score > spin.run.score);
const mixed = jump({ 6: { flip: true }, 20: { hit: true, steer: -1 }, 62: { hit: true }, 91: grab });
assert.deepEqual(mixed.show.holds, ['nose', 'method', 'melon']);
assert.equal(mixed.run.flips, 1);
assert.equal(mixed.run.grabTypes.size, 3);
assert.equal(mixed.greatestPitch, 1);
assert.match(mixed.run.bestTrick, /Backflip/);
const front = jump({ 8: { flip: true, steer: 1 }, 24: grab, 55: grab });
assert.match(front.run.bestTrick, /Frontflip.*720/);
assert.equal(front.run.spins, 1);
assert.equal(front.run.flips, 1);
const tooLate = jump({ 226: { hit: true, flip: true, steer: -1 } }, false);
assert.ok(!tooLate.run.spins && !tooLate.run.flips);
const held = jump({ 0: { boost: true }, 1: { boost: true }, 2: { boost: true } });
assert.equal(held.run.flips, 0);
const hop = new SummitRun(202);
hop.step({ ...neutral(), jump: true });
while (hop.player.air) hop.step({ ...neutral(), flip: true, hit: true, steer: 1 });
assert.equal(hop.spins + hop.flips, 0);
assert.equal(hop.grabTypes.size, 1);
// Scores and earned stars from the earlier physics remain in Sprint.
// A legacy input stream cannot drive a new-physics ghost.
const prior = JSON.stringify({ ridge: { stars: 3, score: 9800, seed: 202, time: 61, tape: [1] } });
const migrated = sprintBook(null, prior, '9300');
assert.equal(migrated.ridge.score, 9800);
assert.equal(migrated.ridge.stars, 3);
assert.equal(migrated.ridge.time, 0);
assert.deepEqual(migrated.ridge.tape, []);
assert.deepEqual(readBook(null, null).ridge.stars, 0);
console.log('PASS five grabs, both flips, linked tricks, 360 through 1080, landing windows and migration.');
