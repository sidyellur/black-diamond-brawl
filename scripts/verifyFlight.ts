import assert from 'node:assert/strict';
import { height, lips } from '../src/summit/course';
import { advanceFlight, canBrace, flightPitch, land, launch, slopeAngle, timeToLand } from '../src/summit/Flight';
import { neutral, Racer, STEP, SummitRun } from '../src/summit/run';

// A controlled flight holds the line at a constant horizontal speed to compare
// the model with the ballistic equation over the same piece of terrain.
function arc(
  kicker: (typeof lips)[number] | undefined,
  speed: number,
  pop: boolean,
  braceLead = 0,
  popLead = 0,
  dt = STEP
) {
  const r = new Racer(0);
  r.speed = speed;
  r.d = kicker?.d ?? 0;
  r.popLead = popLead;
  r.x = kicker?.x ?? 0;
  r.y = height(r.x, r.d);
  launch(r, kicker, pop);
  const prediction = timeToLand(r);
  const initial = { y: r.y, vy: r.vy };
  let peak = 0,
    window = 0;
  while (r.air < 3) {
    const remaining = timeToLand(r);
    if (canBrace(r)) {
      window ||= r.air;
      if (!r.brace && braceLead && remaining <= braceLead) {
        r.brace = true;
        r.braceAt = r.air;
      }
    }
    const pitch = flightPitch(r);
    assert.ok(Number.isFinite(pitch));
    if (remaining < 0.05) assert.ok(Math.abs(pitch - slopeAngle(r)) < 1e-8);
    r.d += dt * r.speed;
    if (advanceFlight(r, dt)) break;
    peak = Math.max(peak, r.clearance);
    const expected = initial.y + initial.vy * r.air - (9.81 * r.air ** 2) / 2;
    assert.ok(Math.abs(expected - r.y) < 1e-8);
  }
  assert.ok(r.air < 2.8 && r.clearance === 0);
  assert.equal(r.y, height(r.x, r.d));
  assert.ok(Math.abs(prediction - r.air) < 0.025);
  const approach = r.speed;
  const result = land(r);
  return {
    ...result,
    duration: r.air,
    exit: r.speed,
    approach,
    load: r.load,
    peak,
    window: window ? r.air - window : 0
  };
}

const ollie = arc(undefined, 12, true);
assert.ok(ollie.duration < 1 && ollie.peak < 1 && ollie.window === 0);
const slow = arc(lips[0], 13, false);
const fast = arc(lips[0], 21, false);
const popped = arc(lips[0], 21, true);
const earlyPop = arc(lips[0], 21, true, 0, 2.8);
assert.ok(fast.peak > slow.peak && fast.duration > slow.duration);
assert.ok(popped.duration > fast.duration && popped.peak > fast.peak);
assert.ok(popped.duration > earlyPop.duration);
const large = lips.find((l) => l.height > 1.95)!;
const hard = arc(large, 21, true);
const clean = arc(large, 21, true, 0.4);
const perfect = arc(large, 21, true, 0.15);
assert.ok(hard.duration > 1.6 && hard.duration < 2.5 && hard.peak > 4);
assert.ok(hard.window >= 0.4 && hard.window <= 0.45);
assert.equal(hard.quality, 'rough');
assert.equal(clean.quality, 'clean');
assert.equal(perfect.quality, 'perfect');
assert.equal(hard.impact, perfect.impact);
assert.ok(hard.exit < hard.approach && clean.exit > hard.approach && perfect.exit > clean.exit);
assert.ok(hard.load > clean.load && clean.load > perfect.load);
assert.ok(Math.abs(arc(large, 21, true, 0, 0, STEP / 2).duration - hard.duration) <= STEP);

// Cross a bank at an angle. Matching the surface velocity should feel soft
// even if the rider is falling quickly in world space.
const bank = new Racer(0);
bank.speed = 21;
bank.vx = 6;
bank.d = 87;
bank.x = 12;
const angle = slopeAngle(bank);
bank.vy = bank.speed * Math.tan(angle);
assert.ok(land(bank).impact < 1e-8);
// A tap at the start of the prompt compresses the rider, then launches
// once at the crest even on a fast approach to a large jump.
const loaded = new SummitRun(202);
const rider = loaded.player;
rider.d = large.d - 3.7;
rider.x = large.x;
rider.speed = 29;
rider.y = height(rider.x, rider.d);
loaded.step({ ...neutral(), jump: true });
assert.ok(!rider.air && rider.popAt === large.d && rider.load > 0.35);
while (!rider.air && loaded.time < 1) loaded.step(neutral());
assert.ok(rider.air && rider.extraPop && !rider.popAt && rider.d >= large.d);
while (rider.air && loaded.time < 4) loaded.step(neutral());
assert.ok(loaded.maxAir > 1.5 && !rider.air);

// The live prediction can move as the rider steers toward a bank. It
// should never reverse a pose or prevent a well-timed landing at high speed.
for (const lip of lips) {
  for (const steer of [-1, 1]) {
    const run = new SummitRun(202);
    const p = run.player;
    p.d = lip.d - 0.01;
    p.x = lip.x + steer * 2.8;
    p.y = height(p.x, p.d);
    p.speed = 28;
    p.vx = steer * 7;
    run.step({ ...neutral(), jump: true, steer });
    assert.ok(p.air);
    while (p.air && run.time < 3) {
      const progress = p.progress;
      const jump = p.canBrace && !p.brace && timeToLand(p) <= 0.17;
      run.step({ ...neutral(), steer, jump });
      if (p.air) assert.ok(p.progress >= progress && p.y >= height(p.x, p.d));
    }
    assert.ok(!p.air && run.stomps === 1 && run.perfects === 1);
  }
}
console.log('PASS ballistic arcs, lip timing, landing predictions, surface impact and timed compression.');
