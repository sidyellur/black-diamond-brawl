import assert from 'node:assert/strict';
import { BRACE_WINDOW, shoulderCheck, SLAM_PROGRESS } from '../src/summit/Contact';
import { STEP, SummitRun, neutral } from '../src/summit/run';

// Start side by side at race pace, then let the actual movement, drag and
// stun timers play out, varying the attacker's carve and the loaded edge.
function duel(side: number, carve: number, { counter = false, incoming = false, steer = 0, edge = 0 } = {}) {
  const run = new SummitRun(202);
  const [player, rival, ...rest] = run.racers;
  for (const other of rest) other.finish = 1;
  const attacker = incoming ? rival : player;
  const victim = incoming ? player : rival;
  attacker.d = victim.d = attacker.x = 0;
  attacker.speed = victim.speed = 20;
  attacker.vx = 4 * side * carve;
  attacker.edge = side * carve;
  const start = 1.15 * side;
  victim.x = start;
  victim.edge = side * edge;
  victim.vx = 4 * side * edge;
  const hit = shoulderCheck(attacker, victim, counter);
  const initialSpeed = victim.speed;
  const contact = victim.contact;
  let slams = 0;
  let caught = false;
  let maxSkid = 0;
  while (victim.stun && run.time < 1) {
    const prev = contact.progress;
    run.step({ ...neutral(), steer });
    if (victim.stun) assert.ok(contact.progress > prev && contact.progress < 1);
    if (contact.recovering) {
      assert.ok(prev >= 0.15);
      caught = true;
    }
    maxSkid = Math.max(maxSkid, side * contact.skid);
    for (const event of run.events) {
      if (event.impact !== 'slam') continue;
      assert.ok(prev < SLAM_PROGRESS && contact.progress >= SLAM_PROGRESS);
      assert.ok(event.power && event.power <= 1);
      assert.equal(Math.sign(event.pan!), incoming ? 0 : side);
      slams++;
    }
  }
  assert.equal(slams, Number(hit.knockdown));
  assert.ok(maxSkid > hit.power * 0.68 && maxSkid <= hit.power);
  assert.ok(!victim.stun && victim.immune && initialSpeed > victim.speed);
  assert.ok(!contact.progress && !contact.knockdown && !contact.skid && !contact.recovering);
  return { hit, caught, time: run.time, distance: (victim.x - start) * side, speed: victim.speed };
}

for (const side of [-1, 1]) {
  const glance = duel(side, -1);
  const normal = duel(side, 0);
  const hard = duel(side, 1);
  const counter = duel(side, 0, { counter: true });
  const rolled = duel(side, 1, { edge: 0.5 });
  const tripped = duel(side, 1, { edge: -0.5 });
  assert.ok(!glance.hit.knockdown && !normal.hit.knockdown);
  assert.ok(!hard.hit.knockdown && !counter.hit.knockdown && !rolled.hit.knockdown);
  assert.ok(glance.distance < normal.distance && normal.distance < counter.distance && counter.distance < hard.distance);
  assert.ok(hard.distance > 1 && hard.distance < 1.8 && hard.speed > 15);
  assert.ok(hard.speed < normal.speed && normal.speed < glance.speed);
  assert.ok(tripped.hit.knockdown && tripped.time > 0.6 && tripped.speed < hard.speed && tripped.distance < 3);

  // Only steering against the slide shortens the recovery. The player
  // keeps more speed and travels less far sideways on both shoulders.
  const loose = duel(side, 1, { incoming: true });
  const wrong = duel(side, 1, { incoming: true, steer: side });
  const save = duel(side, 1, { incoming: true, steer: -side });
  assert.ok(save.caught && !wrong.caught && !loose.caught);
  assert.ok(loose.time < 0.5 && save.time < 0.75 * loose.time && loose.time === wrong.time);
  assert.ok(save.distance < 0.7 * loose.distance && save.speed > loose.speed + 1);
}

// Slate's opening attack. A single tap in the final window absorbs the
// hit. The same tap too early, or after impact, must leave a real skid.
function defend(lead: number) {
  const run = new SummitRun(202);
  run.safe = 0;
  run.combo = 2;
  run.comboTime = 5;
  let tapped = false;
  for (let tick = 0; tick < 2 / STEP; tick++) {
    const brake = !!run.threat && !tapped && run.warning <= lead;
    tapped ||= brake;
    run.step({ ...neutral(), brake });
    const event = run.events.find((e) => e.impact === 'check');
    if (!event) continue;
    assert.ok(!run.player.contact.bracing && !run.threat);
    return { run, event };
  }
  assert.fail('Expected a check after the opening warning');
}
const timed = defend(BRACE_WINDOW - STEP);
const early = defend(BRACE_WINDOW + 2 * STEP);
const late = defend(0);
assert.equal(timed.run.saves, 1);
assert.ok(timed.run.combo > 2 && !timed.event.hit && timed.event.sound === 'evade');
assert.ok(timed.event.power! < early.event.power! * 0.35 && timed.run.player.stun < 0.15);
for (const { run, event } of [early, late]) {
  assert.ok(event.hit && !run.saves && !run.combo);
  assert.ok(run.player.stun > 0.2 && run.player.speed < timed.run.player.speed);
  run.step({ ...neutral(), brake: true });
  assert.ok(!run.player.contact.bracing && !run.saves);
}
console.log('PASS balanced checks, edge catches, progressive steering recovery and timed bracing.');
