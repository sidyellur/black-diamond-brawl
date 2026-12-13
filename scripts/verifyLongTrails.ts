import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

// One fresh page per mountain. Omitting "distance" must start the long run.
const id = process.argv[2] ?? 'ridge';
Object.defineProperty(globalThis, 'location', { value: new URL('https://example.org/?trail=' + id) });
const {
  activeTrail,
  bank,
  center,
  districts,
  elevation,
  gates,
  grade,
  hazardsFor,
  height,
  LENGTH,
  lips,
  section,
  sprint,
  TRAILS
} = await import('../src/summit/course');
const { rails, railX, railY } = await import('../src/summit/railsModel');
const { SummitRun, STEP, neutral } = await import('../src/summit/run');
const { driveLine } = await import('./trailDriver');
const { goals, readBook, recordFinish, starCount, PaceGhost } = await import('../src/summit/Progress');
const { Highlights } = await import('../src/summit/Replay');

assert.equal(activeTrail.id, id);
assert.equal(sprint, false);
assert.equal(LENGTH, 3600);
assert.equal(districts.length, 12);
assert.equal(new Set(districts.map((s) => s.label)).size, 12);
assert.equal(rails.length, lips.length);
assert.ok(lips.length >= 16 && gates.length >= 35);
for (const stage of districts) assert.equal(section(stage.d), stage);
for (let d = 0; d <= LENGTH; d++) {
  const tangent = (elevation(d - 0.01) - elevation(d + 0.01)) / 0.02;
  assert.ok(tangent > 0.15 && tangent < 0.6 && Math.abs(tangent - grade(d)) < 1e-6);
  assert.ok(Math.abs(center(d + 1) - center(d)) < 0.45);
  assert.ok(Math.abs(bank(d)) <= 0.082);
  for (const offset of [-12, 0, 12]) assert.ok(Number.isFinite(height(center(d) + offset, d)));
}
// The launch and landing must share one line. No switchback or sudden
// steepening is allowed to carry the landing out from under the rider.
for (const [i, lip] of lips.entries()) {
  if (lip.d < 1200) continue;
  for (let d = lip.d - 10; d <= lip.d + 54; d++) {
    assert.ok(Math.abs(center(d) - center(lip.d)) < 1e-6);
    assert.ok(Math.abs(bank(d)) < 1e-6);
    assert.ok(Math.abs(grade(d) - grade(lip.d)) < 0.03);
  }
  const rail = rails[i];
  assert.ok(Math.abs(railX(rail, lip.d) - lip.x) > 5.5);
  for (let d = rail.start; d <= rail.end; d++) {
    const x = railX(rail, d);
    const lift = railY(rail, d) - height(x, d);
    assert.ok(lift > 0.04 && lift < 0.85);
  }
}
const marks = [...gates, ...lips].sort((a, b) => a.d - b.d);
for (let seed = 0; seed < 256; seed++) {
  const hazards = hazardsFor(seed);
  assert.deepEqual(hazards, hazardsFor(seed));
  assert.ok(hazards.some((h) => h.d > 3000));
  for (const [i, h] of hazards.entries()) {
    assert.ok(i === 0 || h.d >= hazards[i - 1].d);
    if (h.d < 1200) continue;
    assert.ok(gates.every((g) => Math.abs(g.d - h.d) >= 12));
    assert.ok(lips.every((l) => h.d <= l.d - 34 || h.d >= l.d + 78));
    const next = marks.findIndex((m) => m.d > h.d);
    assert.ok(next > 0);
    const a = marks[next - 1],
      b = marks[next];
    const from = a.x - center(a.d),
      to = b.x - center(b.d);
    const safe = from + (to - from) * ((h.d - a.d) / (b.d - a.d));
    assert.ok(Math.abs(h.x - center(h.d) - safe) > h.r + 1.4);
  }
}
for (const seed of [202, 0, 101, 981, 0xffffffff]) {
  const run = new SummitRun(seed);
  let input = neutral(),
    launches = 0;
  for (let n = 0; n < 270 / STEP && !run.player.finish; n++) {
    if (n % 12 === 0) input = driveLine(run, false);
    run.step(input);
    input.hit = input.jump = false;
    if (run.events.some((e) => e.sound === 'jump')) launches++;
  }
  assert.ok(run.player.finish && run.time > 120);
  assert.ok(run.gateCount >= gates.length - 2 && launches >= lips.length - 1);
  if (seed === 202) {
    assert.equal(run.gateCount, gates.length);
    assert.equal(launches, lips.length);
    console.log(
      `PASS ${activeTrail.name} • ${LENGTH} m, ${run.gateCount} gates, ${launches} jumps, ${run.time.toFixed(1)} s`
    );
  }
}
// All three long-run goals must be achievable together using ordinary
// controls. Tap a flip when there is enough time, vary the grab direction
// and compress just before touchdown. Save and replay the whole run.
const rider = new SummitRun(202),
  reel = new Highlights();
const p = rider.player;
let command = neutral();
for (let n = 0; n < 270 / STEP && !p.finish; n++) {
  if (n % 12 === 0) {
    command = driveLine(rider, false);
    if (p.air) {
      command.jump = p.canBrace && !p.brace && p.flight - p.air <= 0.225;
      command.flip = p.freestyle.canFlip(p);
      if (p.progress > 0.18 && !p.grab) {
        command.hit = true;
        command.steer = (rider.grabs % 3) - 1;
      }
    }
  }
  rider.step(command);
  reel.record(command, rider);
  command.hit = command.jump = command.flip = false;
}
assert.ok(p.finish);
for (const goal of goals[activeTrail.id]) assert.ok(goal.achieved(rider), goal.label);
const book = readBook(null, null);
recordFinish(book, rider, reel);
const saved = readBook(JSON.stringify(book), null);
assert.equal(starCount(saved), 3);
const ghost = new PaceGhost(saved[activeTrail.id]);
for (let tick = 0; tick < Math.round(rider.time / STEP); tick++) ghost.step();
assert.deepEqual(ghost.run, rider);
console.log('PASS ' + activeTrail.name + ' three stars, saved record and full-length ghost');
if (!process.argv[2]) {
  for (const trail of TRAILS.slice(1))
    execFileSync(process.execPath, ['--import', 'tsx', fileURLToPath(import.meta.url), trail.id], {
      stdio: 'inherit'
    });
}
