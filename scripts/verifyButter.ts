import assert from 'node:assert/strict';
import { neutral, SummitRun } from '../src/summit/run';
import { Highlights } from '../src/summit/Replay';
import { PaceGhost, readBook, recordFinish } from '../src/summit/Progress';

function start() {
  const run = new SummitRun(202);
  run.player.speed = 16;
  return run;
}

for (const steer of [-1, 0, 1]) {
  const run = start();
  const p = run.player;
  run.step({ ...neutral(), steer, flip: true });
  for (let i = 0; i < 45; i++) run.step(neutral());
  assert.ok(p.butter.press > 0.95 && !p.switch && !p.air);
  assert.equal(Math.sign(p.butter.turn), steer);
  for (let i = 0; i < 60; i++) run.step(neutral());
  assert.equal(p.switch, !!steer);
  assert.ok(!p.butter.press && !p.butter.turn);
  const score = run.score;
  assert.equal(score, steer ? 220 : 110);
  run.step({ ...neutral(), steer, flip: true });
  for (let i = 0; i < 105; i++) run.step(neutral());
  assert.ok(!p.switch && !p.butter.elapsed);
  assert.equal(run.score, score, 'immediate repeat cannot farm points');
}
for (const action of ['brake', 'jump', 'boost', 'hit']) {
  const run = start();
  run.step({ ...neutral(), flip: true, steer: -1 });
  for (let i = 0; i < 16; i++) run.step(neutral());
  run.step({ ...neutral(), [action]: true });
  assert.ok(!run.player.butter.elapsed && !run.player.switch);
}

// A press on the first tick used to look like an invalid airborne flip.
const race = new SummitRun(202), reel = new Highlights();
for (let i = 0; i < 14000 && !race.player.finish; i++) {
  const command = { ...neutral(), flip: i === 0, steer: i === 0 ? -1 : 0 };
  race.step(command);
  reel.record(command, race);
}
assert.ok(race.player.finish && race.player.switch);
const book = readBook(null, null);
recordFinish(book, race, reel);
const stored = readBook(JSON.stringify(book), null);
assert.equal(stored.ridge.time, race.time);
const ghost = new PaceGhost(stored.ridge);
for (let i = 0; i < 14000 && !ghost.run.player.finish; i++) ghost.step();
assert.deepEqual(ghost.run, race);
const old = readBook(JSON.stringify({ ridge: { ...stored.ridge, model: 2, stars: 5 } }), null);
assert.ok(!old.ridge.tape.length && !old.ridge.time);
assert.equal(old.ridge.stars, 5);
assert.equal(old.ridge.priorTime, race.time);
assert.equal(old.ridge.score, race.score);
console.log('PASS tail presses, butter pivots, recovery, repeat protection, switch ghosts and migration.');
