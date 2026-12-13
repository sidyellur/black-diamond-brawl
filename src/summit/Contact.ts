import { center, clamp, smooth } from './course';
import type { Racer, SummitRun } from './run';

// Shared by the rider's fall, the burst of powder and the sound cue.
export const SLAM_PROGRESS = 0.33;
export const BRACE_WINDOW = 0.3;

// Resolve skids relative to the trail. On a bend both riders already
// have a cross-slope velocity, which is not part of the collision.
function fallLine(r: Racer) {
  return (center(r.d + 1) - center(r.d - 1)) * 0.5 * r.speed;
}

// Terms are in metres and seconds. A check has a little more reach across
// the boards than along them. Use the same envelope for the prompt, a
// counter, the threat timer and the final impact.
export function reach(a: Racer, b: Racer): number {
  return Math.hypot(a.x - b.x, (a.d - b.d) * 1.15) / 1.57;
}

export class Contact {
  kick = 0;
  force = 0;
  quiet = 0;
  inRange = 0;
  progress = 0;
  recovering = false;
  knockdown = false;
  private impact = 0;
  private duration = 0;
  private brakeHeld = false;
  private ready = 0;

  get bracing() {
    return this.ready > 0;
  }

  clearBrace() {
    this.ready = 0;
  }

  // A quick edge set counts even if released before contact. Holding
  // brake throughout the warning won't keep renewing the window.
  prepare(p: Racer, threatened: boolean, dt: number) {
    const pressed = p.braking && !this.brakeHeld;
    this.brakeHeld = p.braking;
    if (!threatened || p.air || p.grind || p.stun || p.swing || p.finish) this.clearBrace();
    else if (pressed) {
      this.ready = BRACE_WINDOW;
      p.load = Math.max(p.load, 0.42);
    } else this.ready = Math.max(0, this.ready - dt);
  }

  // Unlike the short recoil, the board continues to scrape across the
  // slope until the rider rolls onto an edge. Signed for pose and spray.
  get skid() {
    const peak = this.impact * (this.knockdown ? 1 : 0.72);
    return peak * smooth(0, 0.25, this.progress) * (1 - smooth(0.46, 1, this.progress));
  }

  react(side: number, power: number) {
    this.kick = side * power;
    this.force = power;
    this.quiet = 0.46;
  }

  skidOut(r: Racer, side: number, power: number, caught: boolean) {
    this.react(side, power);
    this.impact = side * power;
    this.knockdown = caught;
    this.duration = this.bracing ? 0.1 : 0.15 + 0.25 * power;
    if (caught) this.duration += r.id ? 0.34 : 0.19;
    r.stun = this.duration;
    r.immune = 1.5;
    const across = (r.vx - fallLine(r)) * side;
    // Keep momentum along the old line. A planted rider takes the
    // contact on a bent knee without a sudden reversal of direction.
    const deflection = this.bracing
      ? across * 0.9 + 3 * power
      : Math.max(0.3, across * 0.54 + 0.55 + 4.2 * power);
    r.speed *= 1 - (this.bracing ? 0.04 : 0.088) * power;
    r.vx = fallLine(r) + side * clamp(deflection, -r.speed * 0.48, Math.min(5.3, r.speed * 0.46));
    r.edge *= this.bracing ? 0.84 : 0.35;
    r.surge = 0;
    r.load = Math.max(r.load, this.bracing ? 0.62 : 0.22 + power * 0.53);
    this.clearBrace();
  }

  // Motion has already advanced the stun timer. Report impact strength
  // on the tick the rider hits the snow, once per knockdown.
  slide(r: Racer, steer: number, dt: number): number {
    if (!this.duration) return 0;
    const grip = smooth(this.knockdown ? 0.45 : 0.15, 0.92, this.progress);
    this.recovering = !r.id && grip > 0 && this.impact * steer < 0;
    if (this.recovering) r.stun = Math.max(0, r.stun - dt * 0.7);
    if (!r.stun || r.finish) {
      this.impact = this.duration = this.progress = 0;
      this.knockdown = this.recovering = false;
      return 0;
    }
    const prev = this.progress;
    this.progress = 1 - r.stun / this.duration;
    // The edge scrubs speed as it slides broadside. As grip returns,
    // steering into the slide gets the board tracking downhill sooner.
    const skid = Math.abs(this.skid);
    r.speed = Math.max(5, r.speed * Math.exp(-dt * skid * (this.recovering ? 0.25 : 0.84)));
    const edge = r.id ? 0 : grip * steer;
    const direction = fallLine(r) + edge * r.speed * 0.35;
    const response = 0.65 + 3.7 * grip + (this.recovering ? 3 : 0);
    r.vx += (direction - r.vx) * (1 - Math.exp(-dt * response));
    r.edge += (edge - r.edge) * (1 - Math.exp(-dt * 8 * grip));
    r.load = Math.max(r.load, 0.78 * skid);
    const landed = prev < SLAM_PROGRESS && this.progress >= SLAM_PROGRESS;
    return this.knockdown && landed ? Math.abs(this.impact) : 0;
  }
}

// Hard carving into a rider transfers momentum. Crossing tips at the edge
// of reach mostly breaks rhythm. A rider already peeling away is harder to
// displace, and an early read on a counter redirects the incoming shoulder.
export function shoulderCheck(attacker: Racer, victim: Racer, counter: boolean) {
  const side = Math.sign(victim.x - attacker.x || attacker.vx - victim.vx || victim.id - attacker.id);
  const across = (attacker.vx - victim.vx) * side;
  const fromBehind = (attacker.speed - victim.speed) * Math.sign(victim.d - attacker.d);
  const into = clamp(0.055 * across + 0.018 * fromBehind, -0.2, 0.35);
  const square = 1 - smooth(0.66, 1, reach(attacker, victim));
  const planted = attacker.edge * side * 0.065 - Number(attacker.powder) * 0.1;
  const braced = victim.contact.bracing;
  const strength = clamp(
    0.3 + 0.26 * square + into + planted + (counter ? 0.1 : 0) + 0.006 * (attacker.speed - 15),
    0.18,
    1
  );
  const power = strength * (braced ? 0.26 : 1);
  // A loaded edge opposing the impact can catch. At high crossing speeds
  // even a flat board can trip, but rolling with the contact protects it.
  const edgeLoad = 0.22 * smooth(6, 10, across) - victim.edge * side;
  const knockdown = power > 0.8 && square > 0.2 && across > 3 && edgeLoad > 0.15;

  // The loaded downhill edge supports most of the reaction. A glancing
  // attempt loses more speed than a square check. A counter costs less.
  attacker.swing = 0.34;
  attacker.swingSide = side;
  const recoil = (0.38 + 1.18 * strength) * (counter ? 0.72 : 1);
  attacker.vx -= side * recoil;
  attacker.speed *= 1 - (1.35 - power) * (counter ? 0.011 : 0.033);
  attacker.load = Math.max(attacker.load, 0.22 + 0.42 * strength);
  attacker.contact.react(-side, 0.12 + 0.37 * strength);

  victim.contact.skidOut(victim, side, power, knockdown);
  const label = counter
    ? 'Counter'
    : power > 0.8
      ? 'Power check'
      : power < 0.3
        ? 'Glancing check'
        : 'Shoulder check';
  return { power, side, label, knockdown, braced };
}

function clear(r: Racer) {
  return !r.air && !r.stun && !r.immune && !r.grind && !r.finish && !r.contact.quiet;
}

// Nova breaks out of the slipstream, Slate contests any narrow opening,
// Frost protects his line and Ember commits only on a high-speed pass.
const passThreshold = [Infinity, 0.7, 0.4, Infinity, 1.4];

function contest(run: SummitRun, a: Racer, b: Racer, dd: number): boolean {
  if (!a.id || !b.id || a.cooldown || b.cooldown || run.time < 3) return false;
  if (run.threat === a || run.threat === b || Math.min(a.d, b.d) < run.player.d + 2.5) return false;
  const challenger = dd > 0 ? a : b;
  const leader = dd > 0 ? b : a;
  if (challenger.speed - leader.speed < passThreshold[challenger.id] || reach(a, b) > 0.95) return false;
  const hit = shoulderCheck(challenger, leader, false);
  challenger.cooldown = 6;
  leader.cooldown = 4;
  const dist = challenger.d - run.player.d;
  if (dist < 25) {
    // Quieter than a direct hit. No player reaction, points or highlight.
    run.events.push({
      sound: 'land',
      impact: 'check',
      knockdown: hit.knockdown,
      power: hit.power * 0.65 * (1 - smooth(3, 25, dist)),
      pan: clamp((leader.x - run.player.x) / 5, -1, 1)
    });
  }
  return true;
}

/** Advance existing skids, then test for passing checks and light contact.
 * Only one brush per rider between recoveries, even between two boards. */
export function brushes(run: SummitRun, dt: number, steer = 0): number {
  const player = run.player;
  player.contact.prepare(player, !!run.threat, dt);
  const decay = Math.exp(-9 * dt);
  for (const r of run.racers) {
    const c = r.contact;
    c.quiet = Math.max(0, c.quiet - dt);
    c.force = c.quiet ? c.force * decay : 0;
    c.kick = Math.sign(c.kick) * c.force;
    const slam = c.slide(r, steer, dt);
    if (slam) {
      const distance = Math.hypot(r.x - player.x, r.d - player.d);
      if (distance < 25)
        run.events.push({
          sound: 'land',
          impact: 'slam',
          power: slam * (1 - smooth(4, 25, distance)),
          pan: clamp((r.x - player.x) / 5, -1, 1)
        });
    }
    c.inRange =
      r === run.threat && !player.air && !player.stun && !player.grind && !r.air && reach(player, r) < 1
        ? c.inRange + dt
        : 0;
  }

  let brush = 0;
  const pack = run.racers;
  for (let i = 0; i < pack.length - 1; i++) {
    const a = pack[i];
    if (!clear(a)) continue;
    for (let j = i + 1; j < pack.length; j++) {
      const b = pack[j];
      const dx = b.x - a.x;
      const dd = b.d - a.d;
      if (Math.abs(dd) >= 1.08 || Math.abs(dx) >= 1.92 || !clear(b)) continue;
      if (contest(run, a, b, dd)) break;
      const depth = 1 - (dx / 0.82) ** 2 - (dd / 1.08) ** 2;
      if (depth <= 0) continue;
      const side = Math.sign(dx || a.vx - b.vx || 1);
      const across = (a.vx - b.vx) * side;
      const closing = (a.speed - b.speed) * Math.sign(dd);
      if (across < -0.1 || (across < 0.1 && closing < 0.2 && depth < 0.4)) continue;

      // Split the sideways impulse between both boards. In a nose-to-tail
      // brush the rear rider scrubs a little speed to make room.
      const impulse = clamp(0.7 + 0.46 * across + 0.05 * closing + 0.5 * depth, 0.5, 3.5);
      const force = 0.05 + impulse * 0.084;
      a.vx -= side * impulse;
      b.vx += side * impulse;
      if (closing > 0) (dd > 0 ? a : b).speed -= Math.min(0.45, closing * 0.09);
      a.contact.react(-side, force);
      b.contact.react(side, force);
      if (a === player || b === player) brush = force;
      break;
    }
  }
  return brush;
}
