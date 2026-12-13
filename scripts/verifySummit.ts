import assert from 'node:assert/strict';
import { center, clamp, elevation, gates, grade, hazardsFor, height, LENGTH, lips } from '../src/summit/course';
import { STEP, neutral, SummitRun } from '../src/summit/run';
import { Highlights } from '../src/summit/Replay';

for (let d = 0; d <= LENGTH; d++) {
  const tangent = (elevation(d - 0.01) - elevation(d + 0.01)) / 0.02;
  assert.ok(Math.abs(tangent - grade(d)) < 1e-6 && tangent > 0);
}
assert.deepEqual(hazardsFor(202), hazardsFor(202));
assert.notDeepEqual(hazardsFor(202), hazardsFor(203));
for (let seed = 0; seed < 512; seed++) {
  for (const h of hazardsFor(seed)) {
    assert.ok(gates.every((g) => Math.abs(g.d - h.d) > 8));
    assert.ok(lips.every((l) => Math.abs(l.d - h.d) > 30));
  }
}

const counter = new SummitRun(202);
counter.safe = 0;
counter.step(neutral());
assert.ok(counter.threat);
const enemy = counter.threat;
counter.step({ ...neutral(), hit: true });
assert.ok(enemy.stun && counter.checks === 1 && !counter.threat);
assert.equal(counter.events[0].sound, 'counter');
const hit = new SummitRun(202);
hit.safe = 0;
for (let i = 0; i < 120; i++) hit.step(neutral());
assert.ok(hit.player.stun > 0 && hit.player.immune > 0);

const hop = new SummitRun(202);
hop.step({ ...neutral(), jump: true });
hop.step({ ...neutral(), hit: true });
while (hop.player.air && hop.time < 3) hop.step(neutral());
assert.equal(hop.grabs, 1);
assert.equal(hop.stomps, 0);
assert.equal(hop.player.y, height(hop.player.x, hop.player.d));

const beforeRepeat = hop.score;
const chain = hop.combo;
hop.step({ ...neutral(), jump: true });
hop.step({ ...neutral(), hit: true });
while (hop.player.air && hop.time < 3) hop.step(neutral());
assert.equal(hop.score - beforeRepeat, 25);
assert.equal(hop.combo, chain);
assert.equal(hop.events[0].text, 'Repeat grab');

const miss = new SummitRun(202);
miss.player.x = 10;
const speed = miss.player.speed;
miss.step({ ...neutral(), hit: true });
assert.ok(miss.player.cooldown > 0 && miss.player.speed < speed && miss.checks === 0);
const slide = new SummitRun(202);
for (let i = 0; i < 480; i++) slide.step({ ...neutral(), steer: -1 });
assert.ok(slide.player.powder && slide.player.u >= -14.3);
const pace = slide.player.speed;
for (let i = 0; i < 120; i++) slide.step({ ...neutral(), brake: true });
assert.ok(slide.player.speed < pace);
const boost = new SummitRun(202);
for (let i = 0; i < 120; i++) boost.step({ ...neutral(), boost: true });
assert.equal(boost.meter, 0);
assert.ok(boost.player.tuck > 0.9 && !boost.boosting);

// A line through the gates with only the digital controls available to a
// player. Re-evaluate every 100 ms, issuing jump and check as taps.
function drive(r: SummitRun) {
  const p = r.player;
  const input = neutral();
  const g = r.nextGate,
    l = r.nextLip;
  const a = l && l.d < (g?.d ?? 1200) ? l : g;
  const u = a ? a.x - center(a.d) : 0;
  let steer = u;
  const o = r.hazards.find(
    (o) => o.d - p.d >= -0.5 && o.d - p.d < 24 && Math.abs(o.x - center(o.d) - u) < o.r + 1.5
  );
  if (o) {
    const middle = o.x - center(o.d);
    steer = middle + Math.sign(u - middle || 1) * (o.r + 1.45);
  }
  const delta = steer - p.u - p.vx * 0.15;
  input.steer = Math.abs(delta) < 0.44 ? 0 : Math.sign(delta);
  if (p.air && p.progress > 0.26 && !p.grab) {
    input.steer = Math.sign(delta || 1);
    input.hit = true;
  }
  if (!p.air && r.target && r.time > 0.74 && !p.cooldown) input.hit = true;
  input.jump = !!((p.canBrace && !p.brace) || (!p.air && l && l.d - p.d < 1.15 && Math.abs(l.x - p.x) < 2.6));
  input.boost = !p.air && r.time > 0.5 && (!l || l.d - p.d > 10);
  return input;
}

function race(seed: number, ride: boolean, record?: Highlights) {
  const r = new SummitRun(seed);
  const p = r.player;
  let input = neutral();
  for (let n = 0; n < 120 / STEP && !p.finish; n++) {
    if (ride && n % 12 === 0) input = drive(r);
    r.step(input);
    record?.record(input, r);
    input.jump = input.hit = false;
    assert.ok(Number.isFinite(p.y) && p.speed === clamp(p.speed, 0, 31) && Math.abs(p.u) < 14.301);
    assert.ok(r.meter >= 0 && r.meter <= 100);
  }
  assert.ok(p.finish);
  const score = r.score,
    t = r.time;
  r.step(neutral());
  assert.equal(r.score, score);
  assert.equal(r.time, t);
  return r;
}
const reel = new Highlights();
const winner = race(202, true, reel);
assert.equal(winner.gateCount, gates.length);
assert.ok(winner.carving.links > 0 && winner.carvedGates > 0);
// A stream of blind checks and flat jumps must not outscore a clean line.
const repeat = new SummitRun(202);
for (let i = 0; i < 120 / STEP && !repeat.player.finish; i++) {
  repeat.step({ ...neutral(), jump: i % 120 === 0, hit: i % 24 === 0, boost: true });
}
assert.ok(repeat.player.finish > 0 && repeat.score < winner.score && repeat.time > winner.time);
assert.equal(winner.grabs, lips.length);
assert.equal(winner.stomps, lips.length);
assert.ok(winner.checks > 0 && winner.rank === 1);
assert.ok(race(202, false).time > winner.time + 8);
for (const seed of [0, 1, 42, 101, 981, 10000, 0xffffffff]) {
  const r = race(seed, true);
  assert.ok(r.gateCount >= 10 && r.time < 78 && r.grabs >= 4);
}

// Seeking and playing a highlight with different frame rates must produce
// exactly the same endpoint as the original controls at that timestamp.
for (const rate of [24, 60, 144]) {
  const clip = reel.play(202);
  assert.ok(clip.title.includes('360'));
  for (let i = 0; i < rate * 15 && clip.progress < 1; i++) clip.advance(1 / rate);
  assert.equal(clip.progress, 1);
  const original = new SummitRun(202);
  let input = neutral();
  for (let i = 0; original.time < clip.run.time; i++) {
    if (i % 12 === 0) input = drive(original);
    original.step(input);
    input.jump = input.hit = false;
  }
  assert.deepEqual(clip.run, original);
}
console.log('Summit 3D course, counter, air, carving, races and deterministic highlights passed.');
