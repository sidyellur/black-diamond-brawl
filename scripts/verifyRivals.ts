import assert from 'node:assert/strict';
import { center, LENGTH, lips } from '../src/summit/course';
import { checkTarget, rivalForce, steerRival, windup } from '../src/summit/Rivals';
import { rails, railX } from '../src/summit/railsModel';
import { neutral, STEP, SummitRun, type Racer } from '../src/summit/run';

function place(r: Racer, d: number, u: number) {
  r.d = d;
  r.x = center(d) + u;
  r.vx = (center(d + 1) - center(d - 1)) * 0.5 * r.speed;
}
function duel(id: number) {
  const run = new SummitRun(202);
  for (const r of run.racers) if (r.id !== id && r.id !== 0) r.finish = 1;
  return { run, player: run.player, rival: run.racers[id] };
}

// A crossing rider cannot steal a telegraphed counter. Leaving reach or
// going airborne does cancel the lock. There are no guaranteed hits.
{
  const run = new SummitRun(202);
  run.safe = 0;
  run.step(neutral());
  const enemy = run.threat;
  assert.ok(enemy);
  const other = run.racers[1];
  place(other, run.player.d + 1.1, -0.9);
  assert.equal(checkTarget(run), enemy);
  enemy.air = STEP;
  assert.equal(checkTarget(run), other);
  enemy.air = 0;
  const x = enemy.x;
  enemy.x += 10;
  assert.equal(checkTarget(run), other);
  enemy.x = x;
  run.step({ ...neutral(), hit: true });
  assert.ok(enemy.stun > 0 && !other.stun && run.checks === 1 && !run.threat);
}

{
  // Slate telegraphs the shoulder before closing the gap.
  const { run, player, rival } = duel(2);
  place(player, 2, 0);
  place(rival, 4, 2);
  run.threat = rival;
  run.warning = windup(rival);
  const tell = steerRival(run, rival);
  run.warning = 0.1;
  assert.ok(tell > steerRival(run, rival));
  run.step({ ...neutral(), jump: true });
  let evaded = false;
  for (let i = 0; i < 18; i++) {
    run.step(neutral());
    evaded ||= run.events.some((event) => event.sound === 'evade');
  }
  assert.ok(evaded && !player.stun && !run.threat);
}

{
  // Nova uses another rider's wake instead of spending her reserve into
  // open snow. Her exit line opens a passing lane before contact.
  const { run, player, rival } = duel(1);
  place(player, 12, 0);
  place(rival, 5, 0);
  rival.reserve = 1;
  const tow = steerRival(run, rival);
  player.x += 5;
  const alone = rivalForce(run, rival, STEP);
  assert.equal(rival.surge, 0);
  player.x -= 5;
  assert.ok(rivalForce(run, rival, STEP) > alone);
  assert.ok(rival.surge > 0 && rival.reserve === 0);
  place(rival, 9, 0);
  assert.ok(Math.abs(steerRival(run, rival)) > Math.abs(tow) + 0.2);
  rival.stun = 0.36;
  assert.equal(rivalForce(run, rival, STEP), 0);
  assert.equal(rival.surge, 0);
}
{
  // Ember earns more charge while grabbing than coasting.
  const { run, rival } = duel(4);
  const lip = lips.find((l) => Math.abs(l.x - center(l.d)) >= 2)!;
  place(rival, lip.d - 24, 0);
  assert.equal(Math.sign(steerRival(run, rival)), Math.sign(lip.x - center(lip.d)));
  rival.air = 0.4;
  rival.reserve = 0;
  rivalForce(run, rival, STEP);
  const coasting = rival.reserve;
  rival.reserve = 0;
  rival.grab = true;
  rivalForce(run, rival, STEP);
  assert.ok(rival.reserve > coasting);
}
for (const id of [1, 2, 3, 4]) {
  const { run, player, rival } = duel(id);
  assert.ok(windup(rival) > 0.8 && windup(rival) <= 1.1);
  // Every rider yields the grind deck to the player.
  for (const rail of rails) {
    place(rival, rail.start, railX(rail, rail.start) - center(rail.start));
    assert.ok(steerRival(run, rival) * rail.side < 0);
  }
  place(rival, LENGTH - 28, 2);
  place(player, LENGTH - 5, 0);
  rival.surge = 1.5;
  assert.equal(rivalForce(run, rival, STEP), 0);
}
// A 350 ms reaction leaves enough time to counter. Follow a pack through
// several whole races to exercise the chase beyond the first few seconds.
let contested = 0;
for (const seed of [36, 42, 99, 134, 202]) {
  const run = new SummitRun(seed);
  let counters = 0;
  let close = 0;
  while (!run.player.finish && run.time < 120) {
    const hit = !!(run.threat && run.target === run.threat && windup(run.threat) - run.warning >= 0.35);
    run.step({ ...neutral(), boost: true, hit });
    if (run.events.some((e) => e.sound === 'counter')) counters++;
    if (
      run.player.d > LENGTH - 400 &&
      run.racers.some((r) => r.id && !r.finish && Math.abs(r.d - run.player.d) < 12)
    )
      close += STEP;
  }
  assert.ok(run.player.finish && counters > 0, 'a timed counter should work in a live run');
  if (close > 1) contested++;
}
assert.ok(contested >= 3, 'the pack should still challenge the player late in most runs');
console.log('Summit rival lines, passing, telegraphs, counter priority, evasion and finish pacing passed.');
