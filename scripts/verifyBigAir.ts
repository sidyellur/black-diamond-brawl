import assert from 'node:assert/strict';
import { LANES, SEGMENT_LENGTH } from '../src/config';
import { Player } from '../src/entities/player';
import { generateTrack } from '../src/track/generator';
import { AIR_FINISH, AIR_GATES, AirRun, buildAirCourse, CUTS, onStrip } from '../src/practice/bigAir';
import { rideTargets } from '../src/audio/ride';

const track = generateTrack(202).segments;
const obstacles = buildAirCourse(track);
assert.equal(track.filter(s => s.isFinish).length, 1);
assert.equal(track[AIR_FINISH].grade, 0);
assert.equal(obstacles.filter(o => o.kind === 'mogul').length, 6);
for (const c of CUTS) {
  const rocks = obstacles.filter(o => o.kind === 'rock' && o.segIndex >= c.start && o.segIndex < c.end);
  assert.equal(rocks.length, 4);
  assert.ok(rocks.every(o => Math.abs(o.lane - c.lane) === 1));
  assert.ok(onStrip(c.lane, LANES[c.lane]));
  assert.ok(!onStrip(c.lane, 0));
  assert.ok(track.slice(c.start, c.end).every(s => s.surface === 'powder'));
}

const air = new AirRun();
const step = 1000 / 60;
const p = new Player();
p.worldZ = AIR_GATES[0].z - 1200;
p.speed = 3000;
p.jump(true, true, true);
let ticks = 0;
while (p.airborne && ticks++ < 110) {
  const z = p.worldZ;
  if (ticks === 50) p.tryGrab(0);
  if (ticks === 58) air.press(p);
  if (ticks === 60) {
    const start = air.spinStart;
    assert.ok(start > 0);
    air.press(p);
    assert.equal(start, air.spinStart);
    assert.equal(air.rotation(start), 0);
    assert.equal(air.rotation(1), 360);
    assert.equal(air.bonus, 0);
  }
  p.update(step);
  air.tick(z, true, p);
}
assert.ok(ticks >= 99 && ticks <= 100);
assert.deepEqual([air.spins, air.perfect, air.bonus, air.combo], [1, 1, 350, 1]);
p.worldZ = AIR_GATES[1].z + 10;
air.tick(p.worldZ - 20, false, p);
assert.equal(air.combo, 0);
assert.equal(air.bestCombo, 1);
p.worldZ = CUTS[1].end * SEGMENT_LENGTH;
air.tick(CUTS[1].start * SEGMENT_LENGTH - 1, false, p);
assert.equal(air.cuts, 0);
const base = { speed01: 1, airborne: false, carving: false, boosting: false };
assert.ok(rideTargets({ ...base, storm: 1 }).windGain > rideTargets(base).windGain);
assert.ok(rideTargets({ ...base, carving: true }).edgeGain > 0);
assert.equal(rideTargets({ ...base, airborne: true, carving: true }).edgeGain, 0);
console.log('PASS Big Air routes, spin timing, landing, missed gate, combo and weather audio');
