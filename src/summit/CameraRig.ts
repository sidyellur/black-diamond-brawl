import * as T from 'three';
import { center, clamp, elevation, gates, height, smooth } from './course';
import { Spring } from './Spring';
import type { SummitRun } from './run';

// Limits in radians. Shake covers everything that oscillates, tilt is the
// whole angle of the horizon.
export const MAX_SHAKE = 0.0102;
export const MAX_TILT = 0.119;

const TAU = Math.PI * 2;
/** Approaches the limit without a corner in the motion. */
const soften = (x: number, limit: number) => limit * Math.tanh(x / limit);
/** Never below either input, rounded where they cross. */
const above = (a: number, b: number, round: number) => {
  const near = Math.max(0, round - Math.abs(a - b));
  return Math.max(a, b) + (near * near) / (4 * round);
};
const wave = (d: number, metres: number, phase = 0) => Math.sin((d / metres) * TAU + phase);
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;

/** Everything the viewer's eye does. Reads the simulation, never changes it.
 * The rig behaves like a heavy camera on a boom: the framing is a target, and
 * mass, impacts and the snow under the board decide how it gets there. */
export class CameraRig {
  private readonly follow = new Spring(11, 0.72);
  private readonly pitch: Spring;
  private readonly yaw = new Spring(7, 0.8);
  private readonly roll = new Spring(7.5, 0.62);
  /** Height of terrain and flight. Its overshoot is the dip after a landing. */
  private readonly heave = new Spring(14, 0.44);
  private readonly pace = new Spring(3.6, 0.95);
  private readonly push = new Spring(6.5, 0.6);
  private readonly squat = new Spring(15, 0.7);
  // Thrown by impacts, always pulled back to rest.
  private readonly sway = new Spring(12, 0.36);
  private readonly surge = new Spring(11, 0.42);
  private readonly twist = new Spring(12, 0.4);
  private readonly nod = new Spring(11, 0.45);
  // Slow and without overshoot: making room must never read as a jolt.
  private readonly room = new Spring(3.8, 0.99);
  private readonly lean = new Spring(3, 0.99);
  // The camera operator who films the replay.
  private readonly panX = new Spring(7, 0.8);
  private readonly panY = new Spring(6, 0.78);
  private readonly crane = new Spring(3.4, 0.9);
  private readonly frame = new Spring(5, 0.9);

  /** The oscillating part of the rotation this frame, for the checks. */
  readonly shake = new T.Vector3();
  private readonly targetPose = new T.Quaternion();
  private readonly forward = new T.Quaternion();
  private readonly watchPoint = new T.Vector3();
  private fresh = true;
  private shudder = 0;
  private boosting = false;
  private quiet = 0;
  private immune = 0;
  private air = 0;
  private clearance = 0;
  private fall = 0;
  private crowd = 0;
  private side = 0;
  private narrow = false;
  private next = 0;

  constructor(private readonly reduced: boolean) {
    this.pitch = reduced ? new Spring(9, 0.99) : new Spring(5.6, 0.85);
  }

  /** The next frame starts at rest on its target. */
  reset() {
    this.fresh = true;
  }

  update(
    cam: T.PerspectiveCamera,
    run: SummitRun,
    dt: number,
    wind: number,
    soil: number,
    intro: number,
    finish: number,
    replay?: number
  ) {
    this.narrow = cam.aspect < 1;
    if (this.fresh) this.settle(run, soil);
    else if (dt > 0) this.feel(run, dt, soil);
    this.chase(cam, run, wind, soil, intro, finish);
    if (replay !== undefined && !this.reduced) this.film(cam, run, dt, replay);
    this.fresh = false;
    cam.updateProjectionMatrix();
  }

  /** Where the boom would hold the camera if it had no mass. */
  private ground(run: SummitRun, soil: number) {
    return clamp(soil - elevation(run.player.d), -0.65, 4) * (this.reduced ? 0.55 : 0.62);
  }
  private lift(run: SummitRun, soil: number) {
    const p = run.player;
    return p.clearance * (0.6 + 0.23 * smooth(0.1, 4.8, p.clearance)) + (p.grind ? Math.max(0, p.y - soil) * 0.65 : 0);
  }
  private aim(run: SummitRun) {
    const p = run.player,
      d = p.d;
    const slope = Math.atan((elevation(d + 17) - elevation(d - 1)) / 18);
    // Float up with the launch, then look down for the landing.
    const drop = smooth(0.42, 0.85, p.progress) * smooth(1, 1.4, p.flight);
    return slope + smooth(0, 3, p.clearance) * (this.reduced ? 0.07 : 0.07 - 0.15 * drop);
  }
  private heading(run: SummitRun) {
    const p = run.player;
    const line = Math.atan(((center(p.d + 22) - center(p.d)) / 22) * 0.69 + p.vx * 0.004);
    if (!this.narrow) return line;
    // An upright phone sees 18 degrees to a side. Glance towards a gate that
    // is about to slip out of the picture, and in time towards the one after.
    while (this.next < gates.length && gates[this.next].d < p.d + 6) this.next++;
    let glance = 0,
      heed = 1;
    for (let i = this.next; i < Math.min(gates.length, this.next + 2); i++) {
      const gate = gates[i],
        ahead = gate.d - p.d,
        away = Math.atan((gate.x - p.x) / (ahead + 5)) - line;
      glance += Math.sign(away) * clamp(Math.abs(away) - 0.13, 0, 0.2) * heed * smooth(6, 12, ahead) * (1 - smooth(55, 75, ahead));
      heed = 1 - smooth(9, 24, ahead);
    }
    return line + glance;
  }
  /** A rider banks against the turn, so the load is speed times edge. */
  private bank(run: SummitRun) {
    const p = run.player;
    if (p.grind) return 0;
    const grip = 1 - 0.7 * smooth(0, 0.8, p.clearance);
    return -p.edge * grip * (0.03 + 0.052 * smooth(9, 27, p.speed)) * (1 + 0.25 * run.carving.pulse);
  }
  /** Finds riders who stand, or are about to stand, between lens and player. */
  private look(run: SummitRun) {
    const p = run.player;
    let clear = 1,
      sum = 0,
      total = 0.05,
      high = 0;
    for (const r of run.racers) {
      if (!r.id || r.finish) continue;
      const gap = p.d - r.d - (r.speed - p.speed) * 0.25,
        dx = r.x - p.x;
      const near =
        smooth(-0.3, 1.1, gap) * (1 - smooth(3.5, 5.6, gap)) * (1 - smooth(1.6, 3.3, Math.abs(dx)));
      clear *= 1 - near;
      // Still in the air above a player who has already landed.
      high = Math.max(high, near * clamp(r.clearance - p.clearance, 0, 3));
      sum += near * Math.tanh(dx * 1.4);
      total += near;
    }
    this.crowd = 1 - clear + high * 0.3;
    this.side = (sum / total) * (1 - clear);
  }

  private settle(run: SummitRun, soil: number) {
    const p = run.player;
    this.next = 0;
    this.look(run);
    this.follow.snap(p.u);
    this.pitch.snap(this.aim(run));
    this.yaw.snap(this.heading(run));
    this.roll.snap(this.bank(run));
    this.heave.snap(this.ground(run, soil) + this.lift(run, soil));
    this.pace.snap(p.speed);
    this.push.snap(run.boosting ? 1 : 0);
    this.squat.snap(p.load);
    this.room.snap(this.crowd);
    this.lean.snap(this.side);
    for (const s of [this.sway, this.surge, this.twist, this.nod]) s.snap(0);
    this.shudder = 0;
    this.remember(run);
  }
  private remember(run: SummitRun) {
    const p = run.player;
    this.boosting = run.boosting;
    this.quiet = p.contact.quiet;
    this.immune = p.immune;
    this.air = p.air;
    this.clearance = p.clearance;
    this.fall = -p.vy;
  }

  private feel(run: SummitRun, dt: number, soil: number) {
    const p = run.player;
    this.look(run);
    this.room.step(this.crowd, dt);
    this.lean.step(this.side, dt);
    this.pitch.step(this.aim(run), dt);
    this.yaw.step(this.heading(run), dt);
    if (this.reduced) return;
    this.follow.step(p.u, dt);
    this.roll.step(this.bank(run), dt);
    this.pace.step(p.speed, dt);
    this.squat.step(p.load, dt);
    this.shudder *= Math.exp(-dt * 3.4);
    let jolt = 0,
      lit = dt / 2;
    if (run.boosting && !this.boosting) {
      // A full tank hits harder. Relighting a boost that just ran dry doesn't.
      jolt = clamp(1 - this.push.value, 0, 1) * (0.35 + 0.65 * smooth(12, 45, run.meter));
      this.shudder = Math.max(this.shudder, jolt);
      this.nod.kick(0.2 * jolt);
    }
    this.push.step(run.boosting ? 1 : 0, dt);

    // The board leaves and meets the snow between frames. Bend the path at
    // that instant so a 30 fps phone feels the same landing as a 120 Hz one.
    const snow = this.ground(run, soil),
      rest = snow + this.lift(run, soil);
    if (this.air && !p.air) {
      const speed = Math.max(0.5, this.fall + p.vy),
        left = clamp(this.clearance / speed, 0, dt);
      const impact = Math.min(14, speed + 9.81 * left);
      this.heave.step(snow, left);
      this.heave.kick(-0.16 * impact);
      this.heave.step(rest, dt - left);
      this.nod.step(0, left);
      this.nod.kick(-0.045 * impact);
      this.nod.step(0, dt - left);
      lit = dt - left;
    } else {
      const flying = p.air && !this.air ? Math.min(dt, p.air) : 0;
      if (flying) this.heave.step(snow, dt - flying);
      this.heave.step(rest, flying || dt);
      this.nod.step(0, dt);
    }

    // Contact timers say how long ago a hit was, down to the tick.
    let age = 0,
      side = 0,
      shove = 0,
      slow = 0;
    if (p.immune > this.immune + 1e-6 && p.contact.quiet <= this.quiet) {
      // A tree or a rock stops the board. The viewer keeps going.
      age = 1.5 - p.immune;
      side = -Math.sign(p.vx);
      shove = 0.8;
      slow = 1;
    } else if (p.contact.quiet > this.quiet + 1e-6) {
      age = 0.46 - p.contact.quiet;
      // The rider is knocked out from under the viewer. Landing a check
      // recoils the other way, so the view follows through into the rival.
      side = -Math.sign(p.contact.kick);
      const own = run.checks && run.time - run.lastCheck < dt + 1e-6;
      shove = own ? 0.3 + 0.7 * run.lastPower : Math.min(1, Math.abs(p.contact.kick) * Math.exp(9 * age) * 1.25);
      slow = 0.45 * shove;
    }
    age = clamp(age, 0, dt);
    this.sway.step(0, dt - age);
    this.twist.step(0, dt - age);
    if (shove) {
      this.sway.kick(side * shove * 8.5);
      this.twist.kick(side * shove * 0.66);
      this.heave.kick(-shove * 2.2);
      this.sway.step(0, age);
      this.twist.step(0, age);
      lit = age;
    }
    this.surge.step(0, dt - lit);
    this.surge.kick(4.4 * jolt - 6.5 * slow);
    this.surge.step(0, lit);
    this.remember(run);
  }

  /** Snow through the board. Everything is a function of distance travelled,
   * so it speeds up with the rider and never depends on the frame rate. The
   * shortest wave passes at about 11 Hz flat out, slow enough for 30 fps. */
  private chatter(run: SummitRun, calm: number) {
    const p = run.player,
      d = p.d;
    const contact = p.grind ? 0.35 : 1 - smooth(0, 0.22, p.clearance);
    const speed = smooth(6, 30, p.speed),
      deep = p.grind ? 0 : smooth(9, 13, Math.abs(p.u));
    const patch = 0.7 + 0.3 * wave(d, 47) * wave(d, 19, 1);
    const hard = contact * speed * patch * (1 - deep) * calm;
    const float = contact * smooth(4, 18, p.speed) * deep * calm;
    const rasp = hard * Math.max(smooth(0.4, 1, Math.abs(p.edge)), Math.abs(p.contact.skid));
    const kick = this.shudder * calm;
    const buzz = wave(d, 2.9) * 0.6 + wave(d, 4.3, 2) * 0.4;
    const scrape = wave(d, 3.1, 1) * 0.55 + wave(d, 5.3) * 0.45;
    const sink = wave(d, 13) * 0.6 + wave(d, 21, 2) * 0.4;
    const t = run.time * TAU;
    this.shake.set(
      buzz * hard * 0.0021 + sink * float * 0.0068 + Math.sin(t * 9.1) * kick * 0.0042,
      scrape * rasp * 0.0022 + Math.sin(t * 7.3 + 1) * kick * 0.0022,
      scrape * rasp * 0.0036 + wave(d, 17, 1) * float * 0.006 + Math.sin(t * 8.3) * kick * 0.0034
    );
    const size = this.shake.length();
    if (size > 0) this.shake.multiplyScalar(soften(size, MAX_SHAKE) / size);
    return buzz * hard * 0.011 + scrape * rasp * 0.008 + sink * float * 0.085;
  }

  private chase(cam: T.PerspectiveCamera, run: SummitRun, wind: number, soil: number, intro: number, finish: number) {
    const p = run.player,
      d = p.d,
      live = this.reduced ? 0 : (1 - finish) * (1 - intro);
    const portrait = cam.aspect < 1;
    const flight = smooth(0.1, 4.8, p.clearance);
    const pace = live * smooth(10, 28, this.pace.value),
      push = live * this.push.value;
    const dir = (center(d + 22) - center(d)) / 22;
    const swing = this.reduced ? 0 : intro * (0.39 + 0.08 * Math.sin(wind * 0.41)) + finish * 2.55;
    const pitch = lerp(this.pitch.value, this.aim(run), finish);

    // Making room: rise over the riders behind and step away from the side
    // they are on. Moving in closer would only put them against the lens.
    const room = this.room.value * (1 - finish) * (1 - intro);
    // Speed draws the camera in and down, unless someone is in the way.
    const tuck = pace * Math.max(0, 1 - room);
    const base = portrait ? 5.65 : 4.3;
    const inertia = live * soften((p.speed - this.pace.value) * 0.07, 0.4);
    const rest = base - tuck * 0.62 + intro * 0.32 + flight * 0.64;
    const back = Math.max(2.5, rest + room * 0.3 + inertia + push * 0.16 + live * this.surge.value);
    const steep = 0.49 - Math.sin(pitch) * Math.cos(swing),
      foot = 0.1 - intro * 0.52;
    const raise = room * (portrait ? 1.35 : 1.7);
    // Keep the player where they were on the screen while the boom moves.
    const tip = Math.atan2(back * steep + foot + raise - 0.9, back) - Math.atan2(rest * steep + foot - 0.9, rest);

    const jitter = this.chatter(run, live);
    const lag = live * soften(this.follow.value - p.u, portrait ? 0.42 : 0.8);
    const shift = -this.lean.value * (1 - finish) * (1 - intro) * (portrait ? 0.6 : 0.8);
    const aside = soften(lag + shift, portrait ? 0.75 : 1.5),
      trail = dir * back * 0.46;
    const camX = p.x + aside + live * this.sway.value * (portrait ? 0.6 : 1) + back * Math.sin(swing) - trail;
    const camZ = -d + back * Math.cos(swing);
    const settled = this.ground(run, soil) + this.lift(run, soil);
    const heave = lerp(settled, this.heave.value, live);
    const floor = elevation(d) + heave - live * (this.squat.value * 0.2 + tuck * 0.3 + push * 0.12);
    cam.position.set(camX, above(height(camX, -camZ) + 0.95, floor + back * steep + foot + raise + jitter, 0.3), camZ);

    cam.fov = (portrait ? 70 : 58) + pace * (portrait ? 5 : 9) + push * 5.5 + (this.reduced ? 0 : flight * 2.3);

    // A steep launch can outrun the boom. Tip back before the rider's head
    // reaches the top of the picture.
    const down = pitch - 0.058 + intro * 0.078 + pace * 0.022 - tip * 0.75 + live * this.nod.value;
    const escape =
      Math.atan2(p.y + 1.7 - cam.position.y, back) - down - cam.fov * (portrait ? 0.0048 : 0.0063);
    const chase = ((escape + Math.hypot(escape, 0.11)) / 2) * (1 - finish) * (1 - intro);
    // The view may lead into a bend only while the player stays in it.
    const at = Math.atan((trail - aside) / back),
      lead = this.yaw.value - at,
      span = portrait ? 0.13 : 0.35;
    const over = Math.max(0, Math.abs(lead) - span);
    const yaw = this.yaw.value - Math.sign(lead) * (over - soften(over, span * 0.8)) * (1 - finish) * (1 - intro);
    const tilt = live * (this.roll.value + this.twist.value) + this.shake.z;
    cam.rotation.set(
      down + chase + this.shake.x,
      swing - yaw + this.shake.y,
      soften(tilt, MAX_TILT),
      'YXZ'
    );
    if (finish > 0 && !this.reduced) {
      this.forward.copy(cam.quaternion);
      cam.lookAt(p.x, p.y + 1.05, -d);
      this.targetPose.copy(cam.quaternion);
      cam.quaternion.copy(this.forward).slerp(this.targetPose, smooth(0, 0.36, finish));
      cam.rotateY(0.11 * finish);
    }
  }

  /** The replay is shot by an operator riding alongside. They hold their own
   * height over the snow, lead the rider a little, and have to catch up. */
  private film(cam: T.PerspectiveCamera, run: SummitRun, dt: number, replay: number) {
    const p = run.player,
      portrait = cam.aspect < 1;
    // From a low three-quarter view beside the line to the tail.
    const spin = 1.99 - 1.84 * smooth(0, 1, replay);
    const elapsed = run.time - run.lastCheck;
    const foe = run.racers[run.checkedId];
    const accent = run.lastPower * smooth(0, 0.25, elapsed) * (1 - smooth(0.48, 1.2, elapsed));
    const wide = accent * 1.5 + smooth(0.4, 4.5, p.clearance) * 1.1;
    const radius = (portrait ? 4.55 : 3.62) + wide;
    const side = accent * clamp((foe.x - p.x) * 0.36, -1.8, 1.8) * 0.8;
    const rise = p.clearance;
    if (this.fresh) {
      this.panX.snap(p.u);
      this.panY.snap(rise);
      this.crane.snap(rise * 0.3);
      this.frame.snap(side);
    }
    const drift = soften(this.panX.step(p.u, dt) - p.u, 0.34);
    const tilt = soften(this.panY.step(rise, dt) - rise, 0.42);
    const crane = this.crane.step(rise * 0.3, dt);
    const aside = this.frame.step(side, dt);
    const x = p.x + drift + radius * Math.sin(spin),
      back = radius * Math.cos(spin);
    const snow = height(x, p.d - back);
    const base = elevation(p.d) + this.ground(run, height(p.x, p.d));
    const breath = Math.sin(run.time * 1.9) * 0.6 + Math.sin(run.time * 3.1 + 1) * 0.4;
    const y = above(snow + 0.64, base + 1.36 + 0.28 * back + crane + breath * 0.035, 0.3);
    cam.position.set(x, y, -p.d + back);
    cam.lookAt(
      this.watchPoint.set(p.x + drift * 0.4 + aside, p.y + tilt + 0.86, -p.d - 0.24 + accent * 0.7)
    );
    cam.rotateZ(soften(-p.edge * 0.02 * Math.cos(spin), 0.03) + breath * 0.004);
    cam.fov = (portrait ? 65 : 50) - 4 * smooth(0.25, 0.6, replay) + wide * 1.5;
  }
}
