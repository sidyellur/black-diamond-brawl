import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { MathUtils, PerspectiveCamera, Quaternion, Vector3 } from 'three';
import type { Racer, SummitRun as Race } from '../src/summit/run';

// One fresh page per mountain, as in verifyLongTrails.
const id = process.argv[2] ?? 'ridge';
Object.defineProperty(globalThis, 'location', { value: new URL('https://example.org/?trail=' + id) });
const { gates, height, LENGTH } = await import('../src/summit/course');
const { SummitRun, STEP, neutral } = await import('../src/summit/run');
const { driveLine } = await import('./trailDriver');
const { CameraRig, MAX_SHAKE, MAX_TILT } = await import('../src/summit/CameraRig');
const { Spring } = await import('../src/summit/Spring');
const { Highlights } = await import('../src/summit/Replay');

const degrees = MathUtils.radToDeg;
const point = new Vector3();

// The spring itself: 1 s in one step, 10 or 1000 lands in the same place.
for (const damping of [0.4, 0.99]) {
  const ends = [1, 10, 1000].map((n) => {
    const spring = new Spring(12, damping);
    spring.kick(3);
    for (let i = 1; i <= n; i++) spring.step(i / n, 1 / n);
    const held = spring.value;
    assert.equal(spring.step(50, 0), held, 'no time, no motion');
    return held;
  });
  for (const end of ends) assert.ok(Math.abs(end - ends[0]) < 1e-9);
}

class Eye {
  readonly rig;
  readonly cam;
  constructor(
    readonly ticks: number,
    readonly reduced = false,
    readonly aspect = 844 / 390
  ) {
    this.rig = new CameraRig(reduced);
    this.cam = new PerspectiveCamera(59, aspect, 0.08, 1600);
  }
  draw(run: Race, dt = this.ticks * STEP, intro = 0, finish = 0, replay?: number) {
    const p = run.player;
    this.rig.update(this.cam, run, dt, run.time, height(p.x, p.d), intro, finish, replay);
    this.cam.updateMatrixWorld();
    const { x, y, z } = this.cam.position;
    assert.ok([x, y, z, this.cam.fov, ...this.cam.quaternion].every(Number.isFinite), 'finite pose');
    assert.ok(y - height(x, -z) > 0.6, `lens ${(y - height(x, -z)).toFixed(2)} m above the snow at ${p.d}`);
  }
  see(r: Racer, lift: number) {
    return point.set(r.x, r.y + lift, -r.d).project(this.cam);
  }
  /** Board and helmet inside the frame, with a margin. */
  holds(r: Racer, margin = 0.9) {
    for (const lift of [0, 1.65]) {
      const at = this.see(r, lift);
      assert.ok(
        Math.abs(at.x) < margin && Math.abs(at.y) < margin && at.z < 1,
        `player leaves the frame at ${r.d.toFixed(1)} m (${at.x.toFixed(2)}, ${at.y.toFixed(2)})`
      );
    }
  }
}
const tilt = (cam: PerspectiveCamera) => {
  // Angle between the camera's right and the horizontal plane.
  point.set(1, 0, 0).applyQuaternion(cam.quaternion);
  return Math.abs(Math.asin(point.y));
};

const worst = { drift: 0, turn: 0, tilt: 0, shake: 0, late: 0 };
const seen = { hits: 0, landings: 0, boosts: 0, powder: 0, wrecks: 0, crowded: 0, covered: 0, frames: 0 };

/** Screen share of riders standing behind the player, as View would draw them. */
function blocked(run: Race, eye: Eye) {
  const p = run.player;
  let area = 0;
  for (const r of run.racers) {
    const gap = p.d - r.d;
    if (!r.id || gap < 0.75 || gap > 3.45 || Math.abs(r.x - p.x) < 0.85) continue;
    let left = 1, right = -1, low = 1, top = -1;
    for (const side of [-0.4, 0.4])
      for (const lift of [0, 1.65]) {
        point.set(r.x + side, r.y + lift, -r.d).applyMatrix4(eye.cam.matrixWorldInverse);
        if (point.z > -0.1) continue;
        point.applyMatrix4(eye.cam.projectionMatrix);
        left = Math.min(left, point.x), right = Math.max(right, point.x);
        low = Math.min(low, point.y), top = Math.max(top, point.y);
      }
    const span = (a: number, b: number) => Math.max(0, Math.min(1, b) - Math.max(-1, a));
    area += (span(left, right) * span(low, top)) / 4;
  }
  return area;
}

function race(seed: number, reckless: boolean) {
  const run = new SummitRun(seed),
    p = run.player,
    reel = new Highlights();
  const eyes = [new Eye(1), new Eye(2), new Eye(4)],
    calm = new Eye(2, true),
    tall = new Eye(2, false, 390 / 844),
    choppy = new Eye(12); // the longest step the app ever passes on
  const all = [...eyes, calm, tall, choppy];
  for (const eye of all) {
    eye.draw(run, 0, 1);
    eye.holds(p);
    eye.draw(run, 0);
  }
  const before = new Quaternion();
  let input = neutral(),
    immune = 0,
    boosting = false;
  for (let n = 1; n < 270 / STEP && !p.finish; n++) {
    if (n % 12 === 1) {
      input = driveLine(run);
      // Weave into the banks, the trees and other riders.
      if (reckless && Math.floor(run.time / 5) % 4 === 0) input.steer = Math.floor(run.time / 1.7) % 2 ? 1 : -1;
      // Never strike first, so the rivals get their checks in.
      if (reckless && !p.air) input.hit = false;
    }
    const flying = p.air;
    run.step(input);
    reel.record(input, run);
    input.hit = input.jump = input.flip = false;
    if (flying && !p.air) seen.landings++;
    if (p.immune > immune) p.contact.quiet > 0.44 ? seen.hits++ : seen.wrecks++;
    if (run.boosting && !boosting) seen.boosts++;
    if (p.powder) seen.powder++;
    immune = p.immune;
    boosting = run.boosting;
    for (const eye of all) {
      if (n % eye.ticks) continue;
      if (eye === calm) before.copy(eye.cam.quaternion);
      eye.draw(run);
      eye.holds(p);
      const angle = tilt(eye.cam);
      worst.tilt = Math.max(worst.tilt, angle);
      worst.shake = Math.max(worst.shake, eye.rig.shake.length());
      assert.ok(angle <= MAX_TILT + 1e-6, 'horizon tilt');
      assert.ok(eye.rig.shake.length() <= MAX_SHAKE + 1e-9, 'shake');
      if (eye === calm) {
        assert.ok(angle < 1e-6, 'reduced motion keeps a level horizon');
        assert.equal(eye.rig.shake.length(), 0, 'reduced motion has no shake');
        assert.ok(degrees(before.angleTo(eye.cam.quaternion)) < 1.1, 'reduced motion turns slowly');
        assert.ok(Math.abs(eye.cam.position.x - p.x) < 3);
        assert.equal(eye.cam.fov, 58, 'reduced motion keeps one lens');
      }
      const gate = gates.find((g) => g.d > p.d + 7);
      // Someone riding the banks on purpose has to look for the course.
      if (gate && !reckless) {
        point.set(gate.x, height(gate.x, gate.d) + 1.2, -gate.d).project(eye.cam);
        assert.ok(Math.abs(point.x) < 1 && Math.abs(point.y) < 1, `gate ${gate.d} off screen from ${p.d.toFixed(1)} m`);
      }
    }
    if (n % 2 === 0) {
      seen.frames++;
      const area = blocked(run, eyes[1]);
      if (area) seen.crowded++, (seen.covered += area);
      if (area > 0.12) worst.late++;
    }
    if (n % 4 === 0) {
      // Compare all three frame rates on the frame they share.
      for (const eye of eyes.slice(1)) {
        worst.drift = Math.max(worst.drift, eye.cam.position.distanceTo(eyes[0].cam.position));
        worst.turn = Math.max(worst.turn, eye.cam.quaternion.angleTo(eyes[0].cam.quaternion));
      }
    }
  }
  assert.ok(p.finish && p.d >= LENGTH);
  // The orbit after the line runs on finish alone, with the race stopped.
  for (const eye of all) {
    eye.draw(run);
    const from = eye.cam.position.clone();
    eye.draw(run, 0);
    assert.ok(from.distanceTo(eye.cam.position) < 1e-9, 'a paused race holds still');
    for (let f = 0; f <= 1; f += 1 / 64) {
      eye.draw(run, 0, 0, f);
      eye.holds(p, 1);
    }
  }
  for (const eye of all) {
    const clip = reel.play(seed);
    eye.rig.reset();
    eye.draw(clip.run, 0, 0, 0, clip.progress);
    for (let i = 0; i < 800 && clip.progress < 1; i++) {
      const dt = clip.advance(1 / 60);
      eye.draw(clip.run, dt, 0, 0, clip.progress);
      eye.holds(clip.run.player, 0.94);
      if (!eye.reduced) assert.ok(tilt(eye.cam) <= MAX_TILT, 'the operator stays level');
    }
    assert.equal(clip.progress, 1);
  }
}
race(202, false);
race(9, true);

const report = `${degrees(worst.tilt).toFixed(1)}° tilt, ${degrees(worst.shake).toFixed(2)}° shake, 30-120 fps within ${(worst.drift * 100).toFixed(1)} cm and ${degrees(worst.turn).toFixed(2)}°`;
const cover = seen.covered / Math.max(1, seen.crowded);
console.log(`${id}: ${report}`, seen, `rivals behind cover ${(cover * 100).toFixed(1)}%, over 12% in ${worst.late} frames`);
assert.ok(degrees(worst.shake) < 0.6 && degrees(worst.tilt) < 7);
assert.ok(degrees(worst.tilt) > 2.5 && degrees(worst.shake) > 0.1, 'the ride can be felt');
assert.ok(worst.drift < 0.12 && degrees(worst.turn) < 0.8, 'same motion at 30, 60 and 120 fps');
assert.ok(seen.landings > 20 && seen.boosts > 5 && seen.powder > 60 && seen.hits > 0, 'the races cover every impulse');
assert.ok(cover < 0.035 && worst.late < seen.frames * 0.004, 'riders behind stay out of the picture');

if (!process.argv[2])
  for (const trail of ['timber', 'glacier'])
    execFileSync(process.execPath, ['--import', 'tsx', fileURLToPath(import.meta.url), trail], { stdio: 'inherit' });
