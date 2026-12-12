import { parkJumps, parkMedal, parkTarget } from '../src/practice/trickPark';
import assert from 'node:assert/strict';
import { Player } from '../src/entities/player';
import { AIRider } from '../src/entities/aiRider';
import { ScoreTracker } from '../src/entities/scoring';
import { CombatSystem } from '../src/entities/combat';
import { CollisionSystem } from '../src/entities/collision';
import { grabTiming, Slipstream } from '../src/entities/freestyle';
import { MAX_SPEED } from '../src/config';

function jump(press: number, extended = false, rock = false, crash = false) {
  const p = new Player();
  p.speed = MAX_SPEED;
  const obstacles = rock ? [{ lane: p.laneIndex, z: p.worldZ + 900, kind: 'rock' as const, segIndex: 4 }] : [];
  const score = new ScoreTracker(p, [], obstacles, new CollisionSystem(), new CombatSystem(p, [], obstacles));
  p.jump(extended);
  for (let i = 0; i < 80; i++) {
    if (i === press) p.tryGrab(extended ? 1 : 0);
    if (i === press + 1) p.tryGrab(-1);
    if (crash && i === 28) p.crashIntoTree();
    p.update(1000 / 60);
    score.update();
    if (!p.airborne) break;
  }
  assert.equal(p.airborne, false);
  const result = score.finalize(false, 2000, 4);
  const bonus = score.landingBoost;
  score.update();
  assert.equal(score.landingBoost, 0);
  assert.equal(score.runningScore, result.eventTotal);
  p.jump(false);
  if (!crash) assert.equal(p.grab, null);
  return [result.trickJumpPoints, bonus, result.perfectGrabs];
}
assert.deepEqual([0, 0.2, 0.5, 0.8, 0.96].map(grabTiming), ['early', 'good', 'perfect', 'good', 'late']);
assert.deepEqual(jump(18), [0, 5, 0]);
assert.deepEqual(jump(18, false, true), [200, 15, 1]);
assert.deepEqual(jump(10, false, true), [100, 5, 0]);
assert.deepEqual(jump(36, true), [450, 15, 1]);
assert.deepEqual(jump(3, true), [250, 0, 0]);
assert.deepEqual(jump(18, true, true, true), [0, 0, 0]);
const p = new Player();
p.speed = MAX_SPEED;
const rival = new AIRider({ cruiseSpeedFactor: 1, aggression: 0, reactionDistanceSegments: 8,
  startLane: p.laneIndex, startZOffset: p.worldZ + 900, paletteIndex: 0 });
rival.speed = MAX_SPEED;
for (const hz of [30, 60, 144]) {
  const wake = new Slipstream();
  let gain = 0;
  for (let i = 0; i < hz * 2; i++) gain += wake.update(1000 / hz, p, [rival], false);
  assert.ok(Math.abs(gain - 31.5) < 0.001);
  assert.equal(wake.update(500, p, [rival], true), 0);
  assert.equal(wake.active, false);
  assert.equal(wake.update(200, p, [rival], false), 0);
  rival.airborne = true;
  assert.equal(wake.update(500, p, [rival], false), 0);
  rival.airborne = false;
}
console.log('PASS grab timing, clean landings, no flat score, crash cancellation and draft rates');

const jumps = parkJumps();
assert.equal(jumps.length, 6);
p.worldZ = jumps[0].z - 1450;
assert.equal(parkTarget(p, jumps)?.launch, true);
p.worldZ = jumps[0].z + 100;
assert.equal(parkTarget(p, jumps)?.cue, '‹  CARVE LEFT');
assert.deepEqual([0,1,3,5,6].map(parkMedal), ['KEEP RIDING','BRONZE','SILVER','GOLD','DIAMOND']);
