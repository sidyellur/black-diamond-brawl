import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

// Like the browser, each trail gets a fresh module graph. Terrain, rendering,
// riding physics and replay all read the same selection at import time.
const id = process.argv[2];
if (id)
  Object.defineProperty(globalThis, 'location', {
    value: new URL('https://example.org/?distance=sprint&trail=' + id)
  });
const {
  activeTrail,
  center,
  courseFor,
  elevation,
  gates,
  grade,
  hazardsFor,
  height,
  LENGTH,
  lips,
  TRAILS,
  trailFor
} = await import('../src/summit/course');
const { SummitRun, neutral, STEP } = await import('../src/summit/run');
const { driveLine } = await import('./trailDriver');
const { goals } = await import('../src/summit/Progress');
assert.equal(activeTrail.id, id ?? 'ridge');

// Use only ordinary digital steering at 100 ms intervals. Following the
// orange flags and blue launches should remain viable on every test seed.
function race(seed: number, stars: boolean) {
  const run = new SummitRun(seed);
  let input = neutral(),
    launches = 0;
  for (let i = 0; i < 110 / STEP && !run.player.finish; i++) {
    if (i % 12 === 0) input = driveLine(run, stars);
    run.step(input);
    input.hit = input.jump = false;
    if (run.events.some((e) => e.sound === 'jump')) launches++;
  }
  assert.ok(run.player.finish, 'complete the trail');
  return { run, launches };
}

if (activeTrail.id === 'ridge') {
  for (const query of ['', '?seed=17', '?trail=no-such-run', '?trail=constructor']) {
    assert.equal(trailFor(query).id, 'ridge');
  }
  const drops = new Set<number>();
  const turns = new Set<string>();
  for (const trail of TRAILS) {
    assert.equal(trailFor('?seed=42&trail=' + trail.id).id, trail.id);
    const preview = courseFor(trail.id);
    drops.add(Math.round(-preview.elevation(LENGTH)));
    turns.add(preview.districts.map((s) => Math.round(preview.center(s.d))).join(','));
    if (trail.id === 'ridge') continue; // The original course has its own race suite.
    execFileSync(process.execPath, ['--import', 'tsx', fileURLToPath(import.meta.url), trail.id], {
      stdio: 'inherit'
    });
  }
  assert.equal(drops.size, TRAILS.length);
  assert.equal(turns.size, TRAILS.length);
} else {
  await import('./verifyRails');
  const preview = courseFor(activeTrail.id);
  assert.deepEqual(gates, preview.gates);
  assert.deepEqual(lips, preview.lips);
  assert.deepEqual([gates.length, lips.length], id === 'timber' ? [18, 5] : [12, 8]);
  assert.equal(center(0), 0);
  for (let d = 0; d <= LENGTH; d++) {
    const tangent = (elevation(d - 0.01) - elevation(d + 0.01)) / 0.02;
    assert.ok(Math.abs(tangent - grade(d)) < 1e-6 && tangent > 0);
    assert.ok(Math.abs(center(d + 1) - center(d)) < 0.45);
    assert.equal(preview.center(d), center(d));
    assert.ok(Number.isFinite(height(center(d), d)));
  }

  const marks = [...gates, ...lips].sort((a, b) => a.d - b.d);
  for (let seed = 0; seed < 512; seed++) {
    const hazards = hazardsFor(seed);
    assert.deepEqual(hazards, hazardsFor(seed));
    assert.notDeepEqual(hazards, hazardsFor(seed + 1));
    assert.ok(hazards.length > 0);
    for (const h of hazards) {
      const next = marks.findIndex((m) => m.d > h.d);
      assert.ok(next > 0);
      const a = marks[next - 1],
        b = marks[next];
      const u = a.x - center(a.d),
        v = b.x - center(b.d);
      const safe = u + (v - u) * ((h.d - a.d) / (b.d - a.d));
      assert.ok(Math.abs(h.x - center(h.d) - safe) > h.r + 1.4);
      assert.ok(gates.every((g) => Math.abs(g.d - h.d) >= 12));
      assert.ok(lips.every((l) => h.d <= l.d - 34 || h.d >= l.d + (id === 'glacier' ? 72 : 54)));
    }
  }

  for (const seed of [202, 0, 101, 981, 0xffffffff]) {
    const { run, launches } = race(seed, false);
    assert.ok(run.gateCount >= gates.length - 2 && launches >= lips.length - 1);
    if (seed === 202) {
      assert.equal(run.gateCount, gates.length);
      assert.equal(launches, lips.length);
    }
  }

  console.log('PASS ' + activeTrail.name + ' terrain, protected landings, preview and digital races');
}
const { run } = race(202, true);
for (const goal of goals[activeTrail.id]) assert.ok(goal.achieved(run), goal.label);
console.log('PASS ' + activeTrail.name + ' full run earns all three stars');
