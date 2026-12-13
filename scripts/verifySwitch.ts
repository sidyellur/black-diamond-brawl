import assert from 'node:assert/strict';
import { height, lips } from '../src/summit/course';
import { timeToLand } from '../src/summit/Flight';
import { neutral, STEP, SummitRun, type Command } from '../src/summit/run';

const half = { jump: true };
const right = { hit: true, steer: 1 };
const left = { hit: true, steer: -1 };
type Taps = Record<number, Partial<Command>>;

function fly(run: SummitRun, taps: Taps) {
  const p = run.player;
  const stance = p.switch;
  run.step({ ...neutral(), jump: true });
  assert.ok(p.air);
  const show = p.freestyle;
  let blend = Number(stance);
  let partial = false;
  let spin = 0;
  for (let tick = 0; tick < 3 / STEP && p.air; tick++) {
    const input = { ...neutral(), ...taps[tick] };
    if (p.canBrace && !p.brace && timeToLand(p) <= 0.18) {
      assert.ok(!show.canHalf(p));
      input.jump = true;
    }
    run.step(input);
    if (!p.air) break;
    assert.equal(p.switch, stance, 'the stance only changes on landing');
    const pose = show.switchBlend(p);
    if (pose > 0 && pose < 1) partial = true;
    assert.ok(stance ? pose <= blend : pose >= blend, 'no reversal of the spotting pose');
    blend = pose;
    assert.ok(Math.abs(p.spin) >= spin - 1e-9 && Math.abs(p.spin) <= show.turns + 1e-9);
    spin = Math.abs(p.spin);
  }
  assert.equal(p.air, 0);
  assert.ok(show.complete);
  assert.equal(partial, show.switches);
  assert.equal(blend, Number(p.switch));
  if (p.flight > 1) assert.equal(run.perfects, 1);
  return show;
}

// An early second tap on a flat ollie changes feet. Doing it again can
// restore the original stance, but cannot build a combo between features.
const flat = new SummitRun(202);
const first = fly(flat, { 18: half, 32: half });
assert.equal(first.shortName, '180°');
assert.equal(flat.player.switch, true);
const score = flat.score;
const combo = flat.combo;
const second = fly(flat, { 20: half });
assert.equal(second.shortName, 'Switch 180°');
assert.equal(flat.player.switch, false);
assert.equal(flat.score - score, 25);
assert.equal(flat.combo, combo);
assert.equal(fly(new SummitRun(202), { 2: half, 67: half }).turns, 0);

// Force a premature touchdown while turning. An edge catch must not
// change the leading foot or award points for the intended rotation.
const caught = new SummitRun(202);
const rider = caught.player;
caught.step({ ...neutral(), jump: true });
for (let i = 0; i < 17; i++) caught.step(neutral());
caught.step({ ...neutral(), jump: true });
assert.ok(rider.freestyle.switches && !rider.freestyle.complete);
rider.y = height(rider.x, rider.d) + 0.01;
rider.vy = -8;
caught.step(neutral());
assert.equal(caught.events[0].text, 'Edge catch');
assert.ok(!rider.switch && !caught.score);

function kicker(taps: Taps, switched = false) {
  const run = new SummitRun(202);
  const p = run.player;
  p.switch = switched;
  p.d = lips[3].d - 0.06;
  p.x = lips[3].x;
  p.y = height(p.x, p.d);
  p.speed = 27;
  return fly(run, taps);
}

// A grabbed 540 can start with either the half turn or the spinning
// grab. Opposite steering at the second tap must not reverse momentum.
const nose = kicker({ 16: { ...half, steer: -1 }, 50: left });
assert.equal(nose.yaw.angle, -1.5);
assert.match(nose.shortName, /540°.*Nose/);
const tail = kicker({ 16: right, 50: { ...half, steer: -1 } });
assert.equal(tail.yaw.angle, 1.5);
assert.match(tail.shortName, /540°.*Tail/);
const reverse = kicker({ 16: right, 50: half }, true);
assert.match(reverse.shortName, /^Switch 540°/);
assert.ok(reverse.points > tail.points);
const nine = kicker({ 16: right, 42: right, 68: half, 90: right });
assert.equal(nine.yaw.angle, 2.5);
assert.ok(nine.points > tail.points);
const max = kicker({ 16: right, 42: right, 68: right, 90: half });
assert.equal(max.yaw.angle, 3);
assert.equal(max.switches, false);
assert.equal(kicker({}).turns, 0, 'a landing tap never triggers a spin');
console.log('PASS 180s, switch stance, linked 540s and 900s, rotation limits and landing input.');
