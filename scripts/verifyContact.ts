import assert from 'node:assert/strict';
import { BRACE_WINDOW, brushes, shoulderCheck, reach } from '../src/summit/Contact';
import { checkTarget } from '../src/summit/Rivals';
import { SummitRun, STEP, neutral } from '../src/summit/run';

function pair(offset = 1.15) {
  const run = new SummitRun(202);
  const [a, b] = run.racers;
  for (const r of run.racers) {
    if (r.id > 1) r.finish = 1;
    r.speed = 20;
    r.d = 0;
  }
  b.x = offset;
  return { run, a, b };
}

// Same carve, mirrored on the opposite shoulder. The boarder who throws
// the check also absorbs some recoil and loses a little speed.
for (const side of [-1, 1]) {
  const { run, a, b } = pair(side * 1.1);
  a.vx = 4 * side;
  a.edge = side;
  const hard = shoulderCheck(a, b, false);
  assert.equal(hard.side, side);
  assert.equal(hard.label, 'Power check');
  assert.ok(hard.power > 0.8 && hard.power <= 1);
  assert.ok(b.speed < a.speed && a.speed < 20 && side * a.vx < 4);
  assert.ok(side * b.vx > 0 && b.immune > b.stun && b.stun > 0.35);
  assert.ok(a.contact.kick * side < 0 && b.contact.kick * side > 0);
  assert.equal(checkTarget(run), null, 'no immediate repeat against the same rider');
  const { a: c, b: d } = pair(side * 1.9);
  c.vx = -2 * side;
  const glance = shoulderCheck(c, d, false);
  assert.equal(glance.label, 'Glancing check');
  assert.ok(glance.power < hard.power && d.speed > b.speed && d.stun < b.stun);
  for (let i = 0; i < 0.5 / STEP; i++) brushes(run, STEP);
  assert.ok(!a.contact.force && !b.contact.force);
}

{
  const { a, b } = pair();
  const { a: c, b: d } = pair();
  const normal = shoulderCheck(a, b, false);
  const counter = shoulderCheck(c, d, true);
  assert.ok(counter.power > normal.power && c.speed > a.speed && b.speed > d.speed);
}

{
  // Holding the brake through a whole warning cannot renew the brace.
  // A fresh press is required. Air and separation from the threat clear it.
  const { run, a, b } = pair();
  run.threat = b;
  a.braking = true;
  brushes(run, STEP);
  assert.ok(a.contact.bracing);
  for (let i = 0; i < (BRACE_WINDOW + 0.1) / STEP; i++) brushes(run, STEP);
  assert.ok(!a.contact.bracing);
  for (const cancel of ['air', 'clear']) {
    a.braking = false;
    brushes(run, STEP);
    a.braking = true;
    brushes(run, STEP);
    assert.ok(a.contact.bracing);
    if (cancel === 'air') a.air = STEP;
    else run.threat = null;
    brushes(run, STEP);
    assert.ok(!a.contact.bracing);
    a.air = 0;
  }
}

{
  const { run, a, b } = pair();
  const other = run.racers[2];
  other.finish = 0;
  other.x = -1.3;
  assert.equal(checkTarget(run), b);
  a.edge = -1;
  assert.equal(checkTarget(run), other);
  run.threat = b;
  assert.equal(checkTarget(run), b);
  b.x = 2.1;
  assert.ok(reach(a, b) > 1);
  assert.equal(checkTarget(run), other);
}

{
  // The rival re-enters reach only one frame before their tell expires.
  // The player must have had a real counter window to take a hit.
  const { run, a, b } = pair();
  run.threat = b;
  run.warning = STEP;
  run.step(neutral());
  assert.ok(!a.stun && run.events.some((e) => e.sound === 'evade'));
}

{
  const { run, a, b } = pair(0.7);
  a.vx = 2.5;
  b.vx = -0.5;
  const momentum = a.vx + b.vx;
  const touch = brushes(run, STEP);
  assert.ok(touch > 0 && touch < 0.35);
  assert.ok(a.vx < 2.5 && b.vx > -0.5);
  assert.ok(Math.abs(a.vx + b.vx - momentum) < 1e-9);
  assert.ok(!a.stun && !b.stun && !a.immune && !b.immune);
  for (let i = 0; i < 0.35 / STEP; i++) assert.equal(brushes(run, STEP), 0);
  assert.ok(!run.checks && !run.score && !run.combo);
}
for (const protectedBy of ['air', 'immune', 'finish', 'stun'] as const) {
  const { run, a, b } = pair(0.7);
  a.vx = 2;
  b[protectedBy] = 0.5;
  assert.equal(brushes(run, STEP), 0);
  assert.ok(!a.contact.kick && !b.contact.kick);
}

{
  // Nova can check another rival to make a pass, away from the player.
  const { run, a, b } = pair(0);
  const other = run.racers[2];
  Object.assign(other, { finish: 0, d: 8.3, x: 1.3, speed: 18 });
  b.d = 8;
  run.time = 10;
  assert.equal(brushes(run, STEP), 0);
  assert.ok(b.swing && other.stun && b.cooldown);
  assert.ok(!run.score && !run.combo && !run.checks && !a.contact.force);
  assert.ok(run.events.some((e) => e.impact === 'check' && !e.hit));
}
console.log('PASS shoulder momentum, edge selection, counter windows, brushes and rival passes.');
