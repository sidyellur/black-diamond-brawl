import { center, clamp, grade, height, lips, smooth } from './course';
import type { Racer } from './run';

export interface Rail {
  readonly index: number;
  readonly start: number;
  readonly end: number;
  readonly x: number;
  readonly side: number;
}

export interface Grind {
  rail: Rail;
  progress: number;
  balance: number;
  sweet: boolean;
  entryOffset: number;
}

export const RAIL_POP = 0.68;
export const RAIL_TOLERANCE = 1.2;
const OFFSET = 7;

// Park features share the jump's protected corridor, but run on the opposite
// flank. Stay outside both the jump mesh and the player's normal landing line.
export const rails: readonly Rail[] = lips.map((lip, index) => {
  const start = lip.d - 4;
  const offset = lip.x - center(lip.d);
  const side = Math.abs(offset) > 0.05 ? -Math.sign(offset) : index % 2 ? -1 : 1;
  return { start, end: start + 30, x: center(start) + side * OFFSET, side, index };
});

function fraction(rail: Rail, d: number) {
  return clamp((d - rail.start) / (rail.end - rail.start), 0, 1);
}

// A low, flared entry and a gentle curve back toward the piste. Use exactly
// the same centreline and deck profile in physics, rendering and replays.
export function railX(rail: Rail, d: number) {
  return center(d) + rail.side * (OFFSET - 1.6 * smooth(0.32, 1, fraction(rail, d)));
}

export function railY(rail: Rail, d: number) {
  const t = fraction(rail, d);
  return height(railX(rail, d), d) + 0.05 + 0.76 * smooth(0, 0.17, t) * (1 - smooth(0.79, 1, t));
}

function tangent(rail: Rail, d: number) {
  return (railX(rail, d + 0.1) - railX(rail, d - 0.1)) / 0.2;
}

export type RailEvent = 'lock' | 'slide' | 'early' | 'clean' | 'pop' | 'slip';

/** Call after advancing down the slope and before normal snow contact.
 * Balance is integrated per metre, so the same line works at any pace.
 * The short input grace period lets a held carve unwind at the entrance. */
export function stepRail(p: Racer, d0: number, steer: number, jump: boolean): RailEvent | null {
  if (p.air || p.stun) {
    p.grind = null;
    return null;
  }

  const entering = !p.grind;
  if (!p.grind) {
    if (jump) return null;
    const rail = rails.find((r) => r.start >= d0 && r.start < p.d);
    if (!rail) return null;
    const offset = p.x - railX(rail, p.d);
    if (Math.abs(offset) > RAIL_TOLERANCE) return null;
    const approach = p.vx / Math.max(1, p.speed) - tangent(rail, p.d);
    p.grind = {
      rail,
      progress: 0,
      entryOffset: offset,
      sweet: false,
      balance: clamp(0.32 * offset + 0.42 * approach, -0.52, 0.52)
    };
  }

  const ride = p.grind;
  const rail = ride.rail;
  const t = fraction(rail, p.d);
  const travel = t - ride.progress;
  // A good line can coast through the first rail. The stronger outward
  // lean on later rails usually needs one or two corrective taps.
  const drift = rail.side * ((rail.index === 0 ? 0.44 : 0.68) + 0.27 * Math.sin(t * Math.PI * 2));
  ride.balance += travel * (0.9 * ride.balance + drift + 4 * steer * smooth(0.06, 0.18, t));
  ride.progress = t;
  ride.sweet = t >= RAIL_POP && Math.abs(ride.balance) <= 0.64;
  p.x = railX(rail, p.d) + ride.entryOffset * (1 - smooth(0, 0.18, t));
  p.y = railY(rail, p.d);
  p.vx = p.speed * tangent(rail, p.d);
  p.vy = (p.speed * (railY(rail, p.d + 0.1) - railY(rail, p.d - 0.1))) / 0.2;
  p.edge = clamp(ride.balance, -1, 1);
  p.powder = false;

  if (Math.abs(ride.balance) >= 1) {
    // A missed balance check costs the bonus. A small lateral step clears
    // the steel without a wipeout or a second chance to lock this rail.
    const side = Math.sign(ride.balance);
    p.grind = null;
    p.x += side * 0.78;
    p.y = height(p.x, p.d);
    p.vx += side * 2;
    p.speed *= 0.94;
    p.load = 0.88;
    return 'slip';
  }
  if (jump) {
    p.grind = null;
    const lift = ride.sweet ? 5.2 : 3.5;
    p.clearance = Math.max(0, p.y - height(p.x, p.d));
    p.flight = (lift + Math.sqrt(lift * lift + 19.62 * p.clearance)) / 9.81;
    p.vy = lift - p.speed * grade(p.d);
    p.air = (p.d - d0) / Math.max(1, p.speed);
    p.grab = p.brace = p.extraPop = false;
    p.spin = p.spinDir = 0;
    return ride.sweet ? 'pop' : 'early';
  }
  if (t >= 1) {
    p.grind = null;
    p.y = height(p.x, p.d);
    p.load = 0.48;
    return 'clean';
  }
  return entering ? 'lock' : 'slide';
}
