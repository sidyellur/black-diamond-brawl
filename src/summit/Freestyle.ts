import { clamp, smooth } from './course';
import type { Command, Racer } from './run';

export type Grab = 'indy' | 'nose' | 'tail' | 'method' | 'melon';
const names: Record<Grab, string> = { indy: 'Indy', nose: 'Nose', tail: 'Tail', method: 'Method', melon: 'Melon' };

// Interpolate turns, not Euler angles. Carry angular velocity through a
// second input, and bring it smoothly to zero before board contact.
class Rotation {
  angle = 0;
  target = 0;
  private from = 0;
  private start = 0;
  private duration = 1;
  private slope = 0;
  private rate = 0;
  add(now: number, delta: number, window: number) {
    this.from = this.angle;
    this.start = now;
    this.target += delta;
    this.duration = window;
    this.slope = Math.sign(delta) * Math.min(Math.abs(this.rate * window), Math.abs(this.target - this.angle) * 2);
  }
  sample(now: number) {
    const t = clamp((now - this.start) / this.duration, 0, 1);
    const arc = this.target - this.from;
    this.angle = this.from + arc * t * t * (3 - 2 * t) + this.slope * t * (1 - t) * (1 - t);
    this.rate = (6 * t * (1 - t) * arc + this.slope * (1 - t) * (1 - 3 * t)) / this.duration;
    return this.angle;
  }
}

/** A fresh line starts on departure from snow or steel. Taps choose a
 * move while there is time to turn, then leave room to spot the landing. */
export class Freestyle {
  readonly yaw = new Rotation();
  readonly pitch = new Rotation();
  grab: Grab = 'indy';
  readonly holds: Grab[] = [];
  private changed = -1;
  private previous: Grab = 'indy';
  private queued = false;
  private steer = 0;
  private lastTap = -1;
  private halfFrom = -1;
  private fromSwitch = false;
  get turns() {
    return Math.abs(this.yaw.target);
  }
  get switches() {
    return this.halfFrom >= 0;
  }
  // Spot the new downhill shoulder during the requested half turn. An
  // additional 360 must not unwind a stance already earned in mid-air.
  switchBlend(r: Racer) {
    if (!this.switches || !r.air) return Number(r.switch);
    const turn = smooth(0.05, 0.46, Math.abs(r.spin) - this.halfFrom);
    return r.switch ? 1 - turn : turn;
  }
  get flipped() {
    return !!this.pitch.target;
  }
  get moves() {
    return Math.ceil(this.turns) + this.holds.length + Number(this.flipped);
  }
  canFlip(r: Racer) {
    return !this.flipped && r.flight >= 1.25 && r.flight - r.air >= 0.88 && !r.brace;
  }
  private canExtend(r: Racer, extra: number) {
    // Budget for the unfinished rotation as well as the new one, and
    // reserve 130 ms for spotting the snow before touchdown.
    const pending = this.turns - Math.abs(r.spin);
    return this.turns + extra <= 3 && r.flight - r.air > 0.13 + 0.435 * (extra + pending);
  }
  canSpin(r: Racer) {
    return (
      !r.brace &&
      r.flight > 1 &&
      (this.turns === 0 ? r.flight - r.air >= 0.44 && r.progress < 0.56 : this.canExtend(r, 1))
    );
  }
  canHalf(r: Racer) {
    // Leave the approach to touchdown entirely for the landing input.
    return (
      !this.switches &&
      r.air >= 0.1 &&
      r.progress < 0.65 &&
      !r.stun &&
      !r.brace &&
      !r.canBrace &&
      this.canExtend(r, 0.5)
    );
  }
  canGrab(r: Racer) {
    return r.air > 0 && !r.brace && r.progress < 0.8 && (!r.grab || r.flight > 1.05);
  }
  // Release the old edge of the board before reaching across for the new one.
  poseName(r: Racer) {
    return this.holds.length > 1 && r.air - this.changed < 0.065 ? this.previous : this.grab;
  }
  grip(r: Racer) {
    const elapsed = r.air - this.changed;
    const reach = this.holds.length > 1 ? smooth(0, 0.065, Math.abs(0.065 - elapsed)) : smooth(0, 0.13, elapsed);
    return reach * (1 - smooth(0.74, 0.96, r.progress));
  }
  /** Signed pitch is in turns about the board's lateral axis. */
  step(r: Racer, input: Command) {
    const left = r.flight - r.air;
    let moved = false;
    if (input.flip && this.canFlip(r)) {
      this.pitch.add(r.air, input.steer > 0 ? -1 : 1, Math.min(1.35, left - 0.12));
      moved = true;
    }
    if (input.hit && this.canGrab(r) && r.air - this.lastTap > 0.145) {
      this.steer = Math.sign(input.steer);
      this.queued = true;
      this.lastTap = r.air;
    }
    if (input.jump && this.canHalf(r)) {
      // A tapped direction starts the rotation. After a spinning grab,
      // preserve angular momentum even if the rider steers back across.
      r.spinDir ||= Math.sign(input.steer || (this.queued && this.steer) || (r.switch ? -1 : 1));
      this.halfFrom = this.turns;
      const pending = this.turns - Math.abs(r.spin);
      this.yaw.add(r.air, r.spinDir * 0.5, Math.min(left - 0.075, 0.6 + 0.62 * pending));
      moved = true;
    }
    if (this.queued && r.air >= Math.min(0.11, 0.13 * r.flight)) {
      this.queued = false;
      const dir = this.steer;
      const adding = dir !== 0 && (!this.turns || dir === r.spinDir) && this.canSpin(r);
      const hold: Grab = !r.grab
        ? dir < 0
          ? 'nose'
          : dir > 0
            ? 'tail'
            : 'indy'
        : !dir
          ? 'method'
          : adding
            ? dir > 0
              ? 'tail'
              : 'nose'
            : 'melon';
      if (adding) {
        r.spinDir = dir;
        this.yaw.add(r.air, dir, Math.min(left - 0.075, this.turns ? 1.22 : 0.94));
        moved = true;
      }
      if (!this.holds.includes(hold) && this.holds.length < 3) {
        this.previous = this.grab;
        this.grab = hold;
        this.holds.push(hold);
        this.changed = r.air;
        r.grab = true;
        moved = true;
      }
    }
    if (moved) this.fromSwitch = r.switch;
    return moved;
  }
  pose(r: Racer) {
    r.spin = this.yaw.sample(r.air);
    this.pitch.sample(r.air);
  }
  get shortName() {
    const parts = [];
    if (this.flipped) parts.push(this.pitch.target > 0 ? 'Backflip' : 'Frontflip');
    if (this.turns) parts.push(this.turns * 360 + '°');
    if (this.holds.length) parts.push(names[this.grab] + (this.moves === 1 ? ' grab' : ''));
    return (this.fromSwitch ? 'Switch ' : '') + parts.join('  ·  ');
  }
  get complete() {
    return (
      Math.abs(this.yaw.target - this.yaw.angle) < 0.125 && Math.abs(this.pitch.target - this.pitch.angle) < 0.1
    );
  }
  get points() {
    return (
      this.turns * 300 +
      Number(this.flipped) * 540 +
      (this.holds.length ? 320 + (this.holds.length - 1) * 245 : 0) +
      (this.fromSwitch ? 100 : 0)
    );
  }
}
