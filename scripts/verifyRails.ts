import assert from 'node:assert/strict';
import { center, height, lips } from '../src/summit/course';
import {
  type Grind,
  type Rail,
  rails,
  railX,
  railY,
  stepRail,
  RAIL_POP,
  RAIL_TOLERANCE
} from '../src/summit/railsModel';
import { neutral, STEP, SummitRun } from '../src/summit/run';

function approach(rail: Rail, offset = 0, speed = 20) {
  const run = new SummitRun(202);
  const p = run.player;
  p.d = rail.start - 0.005;
  p.x = railX(rail, p.d) + offset;
  p.y = height(p.x, p.d);
  p.speed = speed;
  p.vx = speed * (railX(rail, p.d + 0.5) - railX(rail, p.d - 0.5));
  return run;
}

function ride(rail: Rail, style: 'pop' | 'slide' | 'slip' | 'early', speed = 20, offset = 0) {
  const r = approach(rail, offset, speed),
    p = r.player;
  r.step(neutral());
  assert.ok(p.grind && r.events.some((e) => e.sound === 'railLock'));
  let steer = 0;
  for (let i = 0; i < 5 / STEP && p.grind; i++) {
    // Sample the balance gauge every 100ms with ordinary digital inputs.
    const { balance, progress, sweet }: Grind = p.grind;
    if (i % 12 === 0) {
      if (style === 'slip') steer = rail.side;
      else steer = Math.abs(balance) > 0.32 ? -Math.sign(balance) : 0;
    }
    assert.equal(p.y, railY(rail, p.d));
    assert.ok(Math.abs(balance) < 1);
    assert.ok(progress >= 0 && progress <= 1);
    assert.equal(sweet, progress >= RAIL_POP && Math.abs(balance) <= 0.64);
    const jump = style === 'early' ? progress > 0.23 : style === 'pop' && sweet;
    r.step({ ...neutral(), steer, jump, hit: true, boost: true });
    assert.equal(r.checks, 0);
    assert.equal(r.boosting, false);
  }
  assert.equal(p.grind, null);
  assert.equal(r.grinds, Number(style === 'slide' || style === 'pop'));
  assert.equal(r.railPops, Number(style === 'pop'));
  assert.equal(!!p.air, style === 'early' || style === 'pop');
  assert.equal(!!p.stun, false);
  if (style === 'pop') assert.ok(p.flight > 1 && r.meter > 32);
  if (style === 'slide') assert.ok(p.d >= rail.end && r.meter > 32);
  if (style === 'early') assert.ok(p.flight < 1);
  if (style === 'slip') assert.ok(p.d < rail.end && r.events.some((e) => e.sound === 'railSlip'));
  const score = r.score;
  // A centered dismount has time for a complete aerial trick, with the
  // same grab and landing inputs as a normal blue ramp.
  if (style === 'pop' && speed === 20 && !offset) {
    let rotation = 0;
    while (p.air && r.time < 6) {
      const input = neutral();
      if (p.progress > 0.25 && !p.grab) {
        input.hit = true;
        input.steer = -rail.side;
      }
      input.jump = p.canBrace;
      r.step(input);
      rotation = Math.max(rotation, Math.abs(p.spin));
    }
    assert.ok(rotation > 0.88);
    assert.equal(r.grabs, 1);
    assert.equal(r.stomps, 1);
    assert.equal(r.grinds, 1);
    return r;
  }
  while (p.d < rail.end + 1 && r.time < 7) {
    r.step(neutral());
    assert.equal(p.grind, null);
  }
  assert.equal(r.score, score, 'one scoring opportunity per rail');
  return r;
}

assert.equal(rails.length, lips.length);
for (const rail of rails) {
  const lip = lips[rail.index];
  assert.equal(rail.start, lip.d - 4);
  assert.equal(rail.end, lip.d + 26);
  assert.equal(rail.x, railX(rail, rail.start));
  assert.ok(Math.abs(railX(rail, lip.d) - lip.x) > 5.5);
  for (let d = rail.start; d <= rail.end; d += 0.25) {
    const x = railX(rail, d),
      lift = railY(rail, d) - height(x, d);
    assert.ok(Math.abs(x - center(d)) < 9);
    assert.ok(lift >= 0.04 && lift < 0.85);
  }
  for (const side of [-1, 1]) {
    const miss = approach(rail, side * (RAIL_TOLERANCE + 0.1));
    miss.step(neutral());
    assert.equal(miss.player.grind, null);
  }
  for (const reason of ['air', 'stun', 'jump'] as const) {
    const p = approach(rail).player;
    const d0 = p.d;
    p.d += 0.1;
    if (reason !== 'jump') p[reason] = 0.1;
    assert.equal(stepRail(p, d0, 0, reason === 'jump'), null);
    assert.equal(p.grind, null);
  }
  for (const speed of [9, 20, 30])
    for (const offset of [-1, 0, 1]) {
      const pop = ride(rail, 'pop', speed, offset);
      const slide = ride(rail, 'slide', speed, offset);
      assert.ok(pop.score > slide.score);
    }
  ride(rail, 'early');
  ride(rail, 'slip');
}
assert.deepEqual(ride(rails[0], 'pop'), ride(rails[0], 'pop'));
console.log(
  'PASS rail entries, balance, timing windows, exits, rewards and repeatability across ' +
    rails.length +
    ' features.'
);
