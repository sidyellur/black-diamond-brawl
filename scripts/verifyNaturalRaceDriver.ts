import { layDownhill, gradeAt } from '../src/track/descent';
/** Local model proof for the exact driver serialized into browser acceptance.
 * Uses real production entities and reproduces RaceScene.simulate ordering,
 * including its fixed-60 clock, combat freeze, pickups, recorder and splits.
 * This complements (does not replace) the actual RaceScene browser test.
 */
import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync } from 'node:fs';
import { SEGMENT_LENGTH } from '../src/config';
import { AIRider } from '../src/entities/aiRider';
import { CollisionSystem } from '../src/entities/collision';
import { CombatSystem } from '../src/entities/combat';
import { Player } from '../src/entities/player';
import { collectPickups } from '../src/entities/pickup';
import { BoostMeter } from '../src/entities/boost';
import { ScoreTracker } from '../src/entities/scoring';
import { CUP_SEEDS, cupRivalParams } from '../src/progression/cup';
import { CheckpointTracker, GhostRecorder, checkpointWorldZs, type GhostRecording } from '../src/progression/ghost';
import { generateTrack } from '../src/track/generator';
import { surfaceAtZ } from '../src/track/surface';
import { chuteAhead } from '../src/track/chute';
// Plain JavaScript intentionally keeps the exact function browser-serializable.
// @ts-expect-error JavaScript acceptance helper is outside production tsconfig.
import { naturalRaceDriver } from './naturalRaceDriver.mjs';

function makeModel(seed: number, ghost: GhostRecording | null = null) {
  const generated = generateTrack(seed);
  layDownhill(generated.segments);
  const player = new Player();
  const aiRiders = generated.aiRiders.map((params, i) => new AIRider(cupRivalParams(i, params)));
  const collisions = new CollisionSystem();
  const aiCollisions = aiRiders.map(() => new CollisionSystem());
  const combat = new CombatSystem(player, aiRiders, generated.obstacles);
  const scoreTracker = new ScoreTracker(player, aiRiders, generated.obstacles, collisions, combat);
  const finishSegment = generated.segments.find(segment => segment.isFinish)!;
  const ghostRecorder = new GhostRecorder(seed, finishSegment.z);
  const pose = () => ({ worldZ: player.worldZ, laneOffset: player.laneOffsetFraction,
    jumpHeight: player.jumpArcHeight, lean: player.leanDirection });
  ghostRecorder.capture(0, pose());
  let prevWiped = false, prevTumbling = false, prevCrashes = 0;
  // Wax adds to the meter; this driver never holds boost, so it only absorbs the gain.
  const boost = new BoostMeter();
  return {
    seed, options: { runId: `natural-${seed}` }, countdownMs: 0, practiceObjective: null,
    player, aiRiders, aiCollisions, collisions, combat, scoreTracker,
    obstacles: generated.obstacles, pickups: generated.pickups,
    crestApexZs: generated.crestApexes.map(index => index * SEGMENT_LENGTH + SEGMENT_LENGTH / 2),
    finishSegment, ghostRecorder, ghost, ghostSplit: '',
    checkpoints: new CheckpointTracker(checkpointWorldZs(player.worldZ, finishSegment.z)),
    wallLaneSteps: 0, elapsedRaceMs: 0, simulationHitStopMs: 0, raceOver: false, recording: null as GhostRecording | null,
    simulate(delta: number, _inputFrameElapsedMs: number) {
      this.elapsedRaceMs += delta;
      const time = this.elapsedRaceMs;
      if (this.simulationHitStopMs > 0) { this.simulationHitStopMs = Math.max(0, this.simulationHitStopMs - delta); return; }
      const previousZ = player.worldZ;
      player.update(delta, false, surfaceAtZ(generated.segments, player.worldZ), gradeAt(generated.segments, player.worldZ));
      // The tree chute's outer lanes are walls: count every step the natural driver spends in one (it must be none).
      const underfoot = generated.segments[Math.min(generated.segments.length - 1, Math.floor(player.worldZ / SEGMENT_LENGTH))];
      const wallsNear = underfoot.chute || (underfoot.chuteFunnel && generated.segments[Math.floor(player.worldZ / SEGMENT_LENGTH) + 3]?.chute);
      if (wallsNear && Math.abs(player.laneOffsetFraction) > 0.6) this.wallLaneSteps++;
      if (this.crestApexZs.some(z => previousZ < z && player.worldZ >= z)) player.jump(true, false);
      collisions.update(player, this.obstacles);
      aiRiders.forEach((rider, i) => {
        rider.update(delta, this.obstacles, player, surfaceAtZ(generated.segments, rider.worldZ), chuteAhead(generated.segments, rider.worldZ), gradeAt(generated.segments, rider.worldZ));
        if (rider.finishTimeMs === null && rider.worldZ >= finishSegment.z) rider.finishTimeMs = time;
        if (rider.finishTimeMs !== null) rider.worldZ = finishSegment.z;
        aiCollisions[i].update(rider, this.obstacles);
      });
      combat.update(delta, time);
      combat.skillEvents.length = 0;
      collectPickups(player, this.pickups, boost);
      if (combat.events.length) this.simulationHitStopMs = Math.max(this.simulationHitStopMs, 50);
      if (player.wipedOut && !prevWiped) this.simulationHitStopMs = 133.33333333333334;
      else if (player.heavyCrashing && player.treeCrashSerial > prevCrashes) this.simulationHitStopMs = 100;
      else if (player.tumbling && !prevTumbling) this.simulationHitStopMs = 83.33333333333334;
      prevWiped = player.wipedOut; prevTumbling = player.tumbling; prevCrashes = player.treeCrashSerial;
      scoreTracker.update(delta);
      ghostRecorder.capture(time, pose());
      const splits = this.checkpoints.update(previousZ, player.worldZ, time - delta, time, ghost);
      if (splits.length) this.ghostSplit = JSON.stringify(splits.at(-1));
      if ((player.wipedOut && this.simulationHitStopMs <= 0) || player.worldZ >= finishSegment.z) {
        this.raceOver = true;
        this.recording = ghostRecorder.finish(time, pose(), !player.wipedOut);
      }
    }
  };
}
// Round-trip the function exactly as a browser evaluation serializer does.
const serializedDriver = (0, eval)(`(${naturalRaceDriver.toString()})`) as typeof naturalRaceDriver;
const defaultSeeds = [...new Set([1, 2, 3, 7, 11, 21, 42, 77, 101, 202, 333, 777, ...CUP_SEEDS])];
const seeds = (process.argv.find(arg => arg.startsWith('--seeds='))?.slice(8) ?? defaultSeeds.join(',')).split(',').map(Number);
const reports = seeds.map(seed => {
  const first = makeModel(seed);
  const run = serializedDriver({ scene: first, render: false });
  assert.equal(first.wallLaneSteps, 0, `seed ${seed}: the natural driver never rides a wall lane of the tree chute`);
  if (!run.finished) return { ...run, replay: null };
  assert.ok(first.recording, `seed ${seed}: genuine complete ghost`);
  const replay = makeModel(seed, first.recording);
  const firstCheckpoint = naturalRaceDriver({ scene: replay, render: false, stopAtCheckpoint: 0 });
  assert.equal(firstCheckpoint.checkpoints.length, 1);
  assert.equal(firstCheckpoint.over, false);
  const result = naturalRaceDriver({ scene: replay, render: false });
  assert.equal(result.finished, true);
  assert.equal(result.elapsedMs, run.elapsedMs);
  assert.equal(result.checkpoints.length, 3);
  assert.ok(result.checkpoints.every((split: { deltaMs: number }) => Math.abs(split.deltaMs) < 0.01));
  assert.deepEqual(result.rivals, run.rivals);
  assert.equal(result.obstacles, run.obstacles);
  assert.ok(result.unchangedCourseAndRoster);
  return { ...run, replay: { finished: result.finished, elapsedMs: result.elapsedMs,
    ghostLoaded: result.ghostLoaded, checkpoints: result.checkpoints, ghostSamples: result.ghostSamples } };
});
const proven = reports.find(report => report.seed === 202 && report.finished) ?? reports.find(report => report.finished)!;
for (const neutralOpeningSteps of [1, 30, 120]) {
  const warm = makeModel(proven.seed);
  for (let step = 0; step < neutralOpeningSteps; step++) warm.simulate(1000 / 60, 1000 / 60);
  const warmResult = serializedDriver({ scene: warm, render: false });
  assert.equal(warmResult.finished, true, 'Ordinary early RAF frames must not prevent completion');
  assert.equal(warmResult.elapsedMs, proven.elapsedMs);
  assert.deepEqual(warmResult.rivals, proven.rivals);
}
// Browser retry deliberately presses ArrowRight, then allows 350 ms of real
// movement to separate the translucent ghost for a screenshot. Validate that
// exact public action before handing control back to the natural driver.
const shiftedBase = makeModel(202);
serializedDriver({ scene: shiftedBase, render: false });
assert.ok(shiftedBase.recording);
const shifted = makeModel(202, shiftedBase.recording);
shifted.player.requestLaneShift(1);
for (let step = 0; step < 21; step++) shifted.simulate(1000 / 60, 1000 / 60);
const shiftedCheckpoint = serializedDriver({ scene: shifted, render: false, stopAtCheckpoint: 0 });
assert.equal(shiftedCheckpoint.wipedOut, false);
assert.equal(shiftedCheckpoint.over, false);
assert.equal(shiftedCheckpoint.ghostLoaded, true);
assert.equal(shiftedCheckpoint.checkpoints.length, 1);
assert.ok(Number.isFinite(shiftedCheckpoint.checkpoints[0].deltaMs));
const shiftedFinish = serializedDriver({ scene: shifted, render: false });
assert.equal(shiftedFinish.finished, true);
assert.equal(shiftedFinish.checkpoints.length, 3);
assert.ok(shiftedFinish.checkpoints.every((split: { deltaMs: number }) => Number.isFinite(split.deltaMs)));
console.log('ArrowRight + 350ms replay:', JSON.stringify({ finished: shiftedFinish.finished,
  elapsedMs: shiftedFinish.elapsedMs, checkpointMs: shiftedCheckpoint.elapsedMs,
  checkpoints: shiftedFinish.checkpoints, ghostSamples: shiftedFinish.ghostSamples }));
mkdirSync('.verify', { recursive: true });
writeFileSync('.verify/natural-driver-model.json', JSON.stringify(reports, null, 2));
console.log(JSON.stringify(reports.map(r => ({ seed: r.seed, finished: r.finished, elapsedMs: r.elapsedMs,
  obstacles: r.obstacles, crests: r.crestCrossings, shifts: r.shifts, jumps: r.jumps,
  collected: r.collected, rockRecoveries: r.rockRecoveries, rivalHitReactions: r.rivalHitReactions,
  ghostSamples: r.ghostSamples, replay: !!r.replay })), null, 2));
assert.ok(reports.every(r => r.finished), 'Every selected natural-course regression seed must finish');
console.log(`${reports.length} courses, each with a tree chute: 0 steps in a wall lane, 0 wall trees touched.`);
console.log(`${reports.filter(r => r.finished).length}/${reports.length} full-course seeds finished; each successful seed replayed with three matching natural ghost splits.`);

// Two-strike trees: natural play dodges trees entirely, a single tree is a
// survivable heavy crash that the natural driver recovers from, and a second
// tree ends the run.
assert.ok(reports.every(report => report.treeStrikes === 0), 'the natural driver never touches a tree');
{
  const crashSeed = proven.seed;
  const once = makeModel(crashSeed);
  for (let step = 0; step < 600; step++) once.simulate(1000 / 60, 1000 / 60);
  once.player.crashIntoTree();
  assert.equal(once.player.wipedOut, false, 'the first tree does not end the run');
  const onceResult = serializedDriver({ scene: once, render: false });
  assert.equal(onceResult.wipedOut, false);
  assert.equal(onceResult.finished, true, 'a once-crashed rider recovers and finishes');
  assert.equal(onceResult.treeStrikes, 1);
  assert.ok(onceResult.elapsedMs > proven.elapsedMs + 1500, 'the heavy crash cost real time');

  const twice = makeModel(crashSeed);
  for (let step = 0; step < 600; step++) twice.simulate(1000 / 60, 1000 / 60);
  twice.player.crashIntoTree();
  for (let step = 0; step < 300; step++) twice.simulate(1000 / 60, 1000 / 60);
  twice.player.crashIntoTree(); // as a collision would once immunity lapsed
  for (let step = 0; step < 30 && !twice.raceOver; step++) twice.simulate(1000 / 60, 1000 / 60);
  assert.equal(twice.player.wipedOut, true);
  assert.equal(twice.raceOver, true, 'the second tree ends the run');
}
console.log('Two-strike trees: natural driver never strikes; one tree is survived and finished; the second ends the run.');
