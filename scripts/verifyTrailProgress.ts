import assert from 'node:assert/strict';
import { SummitRun, neutral, STEP } from '../src/summit/run';
import { Highlights } from '../src/summit/Replay';
import { PaceGhost, readBook, recordFinish, starCount } from '../src/summit/Progress';
import { driveLine } from './trailDriver';

const legacy = readBook('invalid', '8800');
assert.equal(legacy.ridge.score, 8800);
assert.equal(legacy.timber.score, 0);
const run = new SummitRun(202),
  reel = new Highlights();
assert.deepEqual(recordFinish(legacy, run, reel), { earned: 0, faster: false });
let input = neutral();
const pose = (r: SummitRun) => {
  const p = r.player;
  return [p.x, p.y, p.d, p.edge, p.spin, p.grind?.balance];
};
const path = [];
for (let i = 0; i < 120 / STEP && !run.player.finish; i++) {
  if (i % 12 === 0) input = driveLine(run);
  run.step(input);
  reel.record(input, run);
  path.push(pose(run));
  input.jump = input.hit = false;
}
assert.ok(run.grinds && run.railPops);
assert.deepEqual(recordFinish(legacy, run, reel), { earned: 7, faster: true });
assert.equal(starCount(legacy), 3);
const raw = JSON.stringify(legacy);
const book = readBook(raw, null);
assert.deepEqual(book, legacy);
assert.equal(book.ridge.seed, 202);
assert.ok(book.ridge.tape.length < 1000);
// The chase uses its own physics and never affects either the player or the save.
const ghost = new PaceGhost(book.ridge);
for (const sample of path) {
  ghost.step();
  assert.deepEqual(pose(ghost.run), sample);
}
assert.deepEqual(ghost.run, run);
assert.equal(JSON.stringify(book), raw);
assert.deepEqual(recordFinish(book, run, reel), { earned: 0, faster: false });
const slow = new SummitRun(41);
for (let i = 0; i < 120 / STEP && !slow.player.finish; i++) slow.step(neutral());
assert.ok(slow.time > run.time);
assert.deepEqual(recordFinish(book, slow, new Highlights()), { earned: 0, faster: false });
assert.deepEqual(book.ridge, legacy.ridge);
// Earning the last goal on a slower run must leave the faster rider intact.
const partial = readBook(raw, null);
partial.ridge.stars = 3;
partial.ridge.time -= 1;
partial.ridge.seed = 17;
partial.ridge.tape = [1];
partial.ridge.score = 200000;
partial.timber.stars = partial.glacier.stars = 7;
assert.equal(starCount(partial), 8);
const existing = { ...partial.ridge };
assert.deepEqual(recordFinish(partial, run, reel), { earned: 4, faster: false });
assert.deepEqual(partial.ridge, { ...existing, stars: 7 });
assert.equal(starCount(readBook(JSON.stringify(partial), null)), 9);
for (const tape of [[], [64], [1, 1], [123456789], [3], [1, NaN], [-5], 'bad']) {
  const corrupted = readBook(JSON.stringify({ ridge: { ...book.ridge, tape } }), null);
  assert.ok(!corrupted.ridge.time && !corrupted.ridge.tape.length);
  assert.equal(corrupted.ridge.stars, 7);
}
console.log('PASS nine-star logbook, score migration, ghost replay, stale and invalid input protection.');
