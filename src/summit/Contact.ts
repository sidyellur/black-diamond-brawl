import { clamp, smooth } from './course';
import type { Racer, SummitRun } from './run';

// Terms are in metres and seconds. A check has a little more reach across
// the boards than along them. Use the same envelope for the prompt, a
// counter, the threat timer and the final impact.
export function reach(a: Racer, b: Racer): number {
  return Math.hypot(a.x - b.x, (a.d - b.d) * 1.15) / 2.02;
}

export class Contact {
  kick = 0;
  force = 0;
  quiet = 0;
  inRange = 0;

  react(side: number, power: number) {
    this.kick = side * power;
    this.force = power;
    this.quiet = 0.46;
  }
}

// Hard carving into a rider transfers momentum. Crossing tips at the edge
// of reach mostly breaks rhythm. A rider already peeling away is harder to
// displace, and an early read on a counter redirects the incoming shoulder.
export function shoulderCheck(attacker: Racer, victim: Racer, counter: boolean) {
  const side = Math.sign(victim.x - attacker.x || attacker.vx - victim.vx || victim.id - attacker.id);
  const across = (attacker.vx - victim.vx) * side;
  const fromBehind = (attacker.speed - victim.speed) * Math.sign(victim.d - attacker.d);
  const into = clamp(0.085 * across + 0.026 * fromBehind, -0.3, 0.44);
  const square = 1 - smooth(0.52, 1, reach(attacker, victim));
  const planted = attacker.edge * side * 0.07 - Number(attacker.powder) * 0.1;
  const power = clamp(
    0.36 + 0.23 * square + into + planted + (counter ? 0.3 : 0) + 0.01 * (attacker.speed - 15),
    0.23,
    1
  );

  // The loaded downhill edge supports most of the reaction. A glancing
  // attempt loses more speed than a square check. A counter costs less.
  attacker.swing = 0.34;
  attacker.swingSide = side;
  const recoil = (0.58 + 1.46 * power) * (counter ? 0.72 : 1);
  attacker.vx -= side * recoil;
  attacker.speed *= 1 - (1.35 - power) * (counter ? 0.011 : 0.033);
  attacker.load = Math.max(attacker.load, 0.22 + 0.29 * power);
  attacker.contact.react(-side, 0.18 + 0.3 * power);

  // Keep part of the victim's old line. Cap the deflection so that a
  // full-speed check still gives the other rider a chance to recover.
  victim.stun = 0.18 + 0.28 * power;
  victim.immune = 1.5;
  victim.speed *= 0.91 - 0.23 * power;
  const shove = 2.25 + 5 * power;
  const lateral = victim.vx * side;
  victim.vx = side * clamp(0.45 * lateral + shove, 1.65, Math.min(9.5, victim.speed * 0.72));
  victim.edge *= 0.24;
  victim.surge = 0;
  victim.load = Math.max(victim.load, 0.27 + power * 0.64);
  victim.contact.react(side, power);
  const label = counter
    ? 'Counter'
    : power > 0.78
      ? 'Power check'
      : power < 0.36
        ? 'Glancing check'
        : 'Shoulder check';
  return { power, side, label };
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
      power: hit.power * 0.65 * (1 - smooth(3, 25, dist)),
      pan: clamp((leader.x - run.player.x) / 5, -1, 1)
    });
  }
  return true;
}

/** Light, uncommanded contact. No stun or reward. Only one brush per
 * rider between recoveries, even when squeezed between two boards. */
export function brushes(run: SummitRun, dt: number): number {
  const player = run.player;
  const decay = Math.exp(-9 * dt);
  for (const r of run.racers) {
    const c = r.contact;
    c.quiet = Math.max(0, c.quiet - dt);
    c.force = c.quiet ? c.force * decay : 0;
    c.kick = Math.sign(c.kick) * c.force;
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
