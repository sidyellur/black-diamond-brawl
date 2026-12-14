import assert from 'node:assert/strict';
import type { Command, SummitRun as Race } from '../src/summit/run';

// Use a full descent so the winning clip is well past the start of the run.
Object.defineProperty(globalThis, 'location', { value: new URL('https://example.org/?trail=ridge') });
const { SummitRun, STEP, neutral } = await import('../src/summit/run');
const { driveLine } = await import('./trailDriver');
const { Highlights } = await import('../src/summit/Replay');
const { PaceGhost, readBook, recordFinish } = await import('../src/summit/Progress');

const race = new SummitRun(202);
const highlights = new Highlights();
const finish = new Highlights();
let input = neutral();
for (let i = 0; i < 270 / STEP && !race.player.finish; i++) {
  if (i % 12 === 0) input = driveLine(race);
  race.step(input);
  highlights.record(input, race);
  // Force the no-highlight fallback with exactly the same input tape.
  race.events.length = 0;
  finish.record(input, race);
  input.hit = input.jump = input.flip = false;
}
assert.ok(race.player.finish && race.time > 120);
const book = readBook(null, null);
recordFinish(book, race, highlights);
assert.deepEqual(finish.tape(), book.ridge.tape);

// Count simulated ticks rather than setting a machine-dependent timing limit.
function seek(reel: typeof highlights) {
  const step = SummitRun.prototype.step;
  let ticks = 0;
  SummitRun.prototype.step = function (command: Command) {
    ticks++;
    step.call(this, command);
  };
  try {
    const clip = reel.play(race.seed);
    assert.ok(ticks < 0.5 / STEP, `seeking ran ${ticks} simulation ticks`);
    return clip;
  } finally {
    SummitRun.prototype.step = step;
  }
}

for (const reel of [highlights, finish]) {
  const clip = seek(reel);
  assert.equal(clip.title === 'Finish line', reel === finish);
  assert.ok(clip.run.time > 100);
  const independent = seek(reel);
  const ghost = new PaceGhost(book.ridge);
  for (let i = 0; i < Math.round(clip.run.time / STEP); i++) ghost.step();
  assert.deepEqual(clip.run, ghost.run);
  let ticks = 0;
  function checkTick(frame: Race) {
    ghost.step();
    ticks++;
    // The sound callback must see the original events on the correct tick.
    assert.deepEqual(frame, ghost.run);
    assert.equal(frame.player, frame.racers[0]);
    if (frame.threat) assert.equal(frame.threat, frame.racers[frame.threat.id]);
  }
  for (let i = 0; i < 500 && clip.progress < 1; i++) clip.advance(1 / 30, checkTick);
  assert.equal(clip.progress, 1);
  assert.equal(ticks, Math.round(4.25 / STEP));
  assert.equal(clip.run.time === race.time, reel === finish);
  assert.deepEqual(independent.run, seek(reel).run);
  for (let i = 0; i < 2000 && independent.progress < 1; i++) independent.advance(1 / 144);
  assert.deepEqual(independent.run, ghost.run);
  assert.deepEqual(reel.tape(), book.ridge.tape);
}
console.log('PASS bounded Best Moment seek, full-length finish fallback and tick-perfect replay against a saved ghost.');
