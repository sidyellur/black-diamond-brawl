import { center, clamp, grade, height, lips, smooth } from './course';
import type { Racer } from './run';

const G = 9.81;
const forward = (r: Racer) => Math.sqrt(Math.max(0.6 * r.speed * r.speed, r.speed * r.speed - r.vx * r.vx));

/** Sample the board's contact patch, including the bank and natural snow rollers.
 * The slope along the rider's path differs from the fall line on a traverse. */
function surface(r: Racer) {
  const hx = height(r.x + 0.5, r.d) - height(r.x - 0.5, r.d);
  const hd = height(r.x, r.d + 0.5) - height(r.x, r.d - 0.5);
  const vy = r.vx * hx + forward(r) * hd;
  return { vy, length: Math.hypot(1, hx, hd) };
}

export function slopeAngle(r: Racer): number {
  return Math.atan2(surface(r).vy, r.speed);
}

/** Correct a ballistic estimate against the actual snow ahead. Use a local
 * downhill tangent in each iteration. Clamp the lateral projection because the
 * rider can change direction and cannot drift indefinitely beyond the bank. */
function intercept(r: Racer, seconds: number, passes = 3) {
  const vz = forward(r);
  let t = clamp(seconds, 0, 2.75);
  for (let i = 0; i < passes; i++) {
    const d = r.d + vz * t,
      mid = center(d);
    const x = clamp(r.x + r.vx * t, mid - 13, mid + 13);
    const residual = r.y + (r.vy - 0.5 * G * t) * t - height(x, d);
    if (Math.abs(residual) < 0.012) break;
    const closing = G * t - r.vy - vz * grade(d);
    t = clamp(t + clamp(residual / Math.max(2, closing), -0.24, 0.24), 0, 2.75);
  }
  return t;
}

export function timeToLand(r: Racer): number {
  if (!r.air) return 0;
  const remaining = Math.max(0, r.flight - r.air);
  return remaining > 0.55 ? remaining : intercept(r, remaining);
}

export function canBrace(r: Racer): boolean {
  return r.flight > 1 && r.air > 0.54 && timeToLand(r) <= 0.43;
}

/** The nose follows the arc then levels with the snow as the legs extend. */
export function flightPitch(r: Racer): number {
  const pitch = Math.atan2(r.vy, r.speed);
  const remaining = timeToLand(r);
  const early = pitch + 0.15 * (1 - smooth(0, 0.35, r.air));
  return remaining > 0.4 ? early : early + (slopeAngle(r) - early) * (1 - smooth(0.05, 0.4, remaining));
}

interface Kicker {
  height: number;
  d: number;
  x: number;
}

/** Store a jump pressed on the face as compression, then release at the lip.
 * Launching immediately at high speed would drive the board into the steepest
 * part of the ramp before it ever cleared the crest. */
export function takeoff(r: Racer, d0: number, pressed: boolean) {
  const reach = pressed ? Math.max(3.8, 0.22 * r.speed) : 0;
  const ramp = lips.find((l) => l.d >= d0 && l.d < r.d + reach && Math.abs(l.x - r.x) < 3.25);
  if (r.stun || r.popAt < d0) r.popAt = 0;
  if (pressed && ramp && !r.stun && !r.popAt) {
    r.popAt = ramp.d;
    r.popLead = ramp.d - d0;
  }
  if (r.popAt > 0 && r.popAt >= r.d) {
    const loading = 1 - (r.popAt - r.d) / Math.max(0.01, r.popLead);
    r.load = Math.max(r.load, 0.38 + 0.42 * smooth(0, 0.78, loading));
    return { kicker: undefined, pop: false };
  }
  const pop = (pressed || r.popAt > 0) && !r.stun;
  r.popAt = 0;
  return { kicker: ramp, pop };
}

export function launch(r: Racer, kicker: Kicker | undefined, pop: boolean): void {
  r.extraPop = !!kicker && pop;
  r.grab = r.brace = false;
  r.spin = r.spinAt = r.spinDir = r.braceAt = 0;
  r.clearance = 0;
  // This timer also flags airborne riders. The first advance owns the full tick.
  r.air = Number.EPSILON;
  if (!kicker) r.speed *= 0.97;
  const vz = forward(r);
  let rise = 0;
  let lift = 3.45 + smooth(7, 21, r.speed) * 0.34;
  if (kicker) {
    // The takeoff is a 10 m quadratic ramp. Round off the very end to
    // model the board flexing under load. An early preload loses some spring.
    const effective = kicker.height * (1 - smooth(2.35, 4.3, Math.abs(r.x - kicker.x)));
    rise = effective;
    const lipVelocity = vz * ((2 * effective) / 10);
    const timing = 1 - smooth(1.15, 5, r.popLead);
    const spring = 1.8 + (pop ? 0.72 + 0.63 * timing : 0);
    const kick = spring + 0.72 * lipVelocity;
    lift = Math.max(4, kick <= 8 ? kick : 8 + 1.55 * Math.tanh((kick - 8) / 1.55));
  }
  r.popLead = 0;
  r.vy = lift - vz * grade(r.d);
  const estimate = (lift + Math.sqrt(lift * lift + 2 * G * rise)) / G;
  const duration = intercept(r, estimate);
  // Keep flat ollies in the small-trick tier even on a steepening slope.
  r.flight = kicker ? Math.max(1.01, duration) : clamp(duration, 0.4, 0.99);
}

/** Horizontal motion has already been advanced in the race step. Keep the
 * vertical trajectory in world metres so a change in slope affects touchdown. */
export function advanceFlight(r: Racer, dt: number): boolean {
  r.air += dt;
  r.y += (r.vy - 0.5 * G * dt) * dt;
  r.vy -= G * dt;
  const snow = height(r.x, r.d);
  r.clearance = Math.max(0, r.y - snow);
  if (r.air > 0.13 && (r.y <= snow || r.air > 2.8)) {
    r.y = snow;
    r.clearance = 0;
    return true;
  }
  // In the first fraction of a second the rising lip can still support
  // the tail, especially on an oblique departure from its curved shoulder.
  if (r.y < snow) r.y = snow;
  // Refresh the estimate as air steering changes the landing line. Limit the
  // time correction per update so the trick animation never runs backwards.
  if (r.flight > 1) {
    const t = r.flight - r.air;
    r.flight = Math.max(1.01, r.flight + clamp(intercept(r, t, 1) - t, -dt, 0.8 * dt));
  }
  return false;
}

export interface Landing {
  quality: 'perfect' | 'clean' | 'rough';
  /** Closing speed perpendicular to the snow, in m/s. */
  impact: number;
}

export function land(r: Racer): Landing {
  const snow = surface(r);
  const impact = Math.max(0, (snow.vy - r.vy) / snow.length);
  const lead = r.air - r.braceAt;
  const perfect = r.brace && lead >= 0.06 && lead <= 0.25;
  const rough = !r.brace && impact > 7.6;
  const load = smooth(1.8, 10, impact);
  r.load = 0.24 + load * (perfect ? 0.5 : r.brace ? 0.61 : 0.76);
  const loss = smooth(4, 11, impact);
  const exit = perfect ? 1.45 : r.brace ? 0.95 : -r.speed * loss * 0.063;
  r.speed = clamp(r.speed + exit, 5, 31);
  r.vy = snow.vy;
  return { impact, quality: perfect ? 'perfect' : rough ? 'rough' : 'clean' };
}
