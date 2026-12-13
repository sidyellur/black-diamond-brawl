import { center, clamp, gates, LENGTH, lips, smooth } from './course';
import type { Racer, SummitRun } from './run';
import { reach } from './Contact';
import { rails, railX } from './railsModel';

// Aligned with the Cup roster: Nova, Slate, Frost, Ember. Times are in seconds.
const plans = [
  { windup: 0, charge: 0, burst: 0, chase: 0 },
  { windup: 1, charge: 0.115, burst: 1.28, chase: 14 },
  { windup: 0.92, charge: 0.205, burst: 2, chase: 6 },
  { windup: 1.08, charge: 0.105, burst: 1.15, chase: 18 },
  { windup: 0.86, charge: 0.22, burst: 2.05, chase: 5 }
];
export const windup = (r: Racer) => plans[r.id].windup;

// Honor a telegraphed counter even if another rider cuts across the line.
// Share this reach test with the incoming check so every hit is counterable.
export function checkTarget(run: SummitRun): Racer | null {
  const p = run.player;
  let nearest: Racer | null = null;
  let best = 1;
  for (const r of run.racers) {
    if (!r.id || r.finish || r.immune || r.air || r.stun) continue;
    const dist = reach(p, r);
    if (dist >= 1) continue;
    if (r === run.threat) return r;
    // Lean towards the intended shoulder to choose between two riders.
    const priority = dist - 0.24 * Math.max(0, Math.sign(r.x - p.x) * p.edge);
    if (priority < best) {
      nearest = r;
      best = priority;
    }
  }
  return nearest;
}

function line(run: SummitRun, r: Racer) {
  const p = run.player,
    gap = p.d - r.d;
  const offset = Math.sin((r.d + 13) / 23 + r.id * 1.9);

  switch (r.id) {
    case 1: {
      // Nova follows the nearest wake, then peels out to pass.
      let tow: Racer | null = null;
      for (const other of run.racers) {
        if (other === r || other.stun || other.air || other.finish) continue;
        if (other.d > r.d + 0.4 && other.d < r.d + 14 && (!tow || other.d < tow.d)) tow = other;
      }
      if (tow) {
        const peel = 1 - smooth(2, 6, tow.d - r.d);
        return tow.u + (tow.u > 0 ? -1 : 1) * peel * 2.7;
      }
      const gate = gates.find((g) => g.d > r.d && g.d < r.d + 44);
      return gate ? gate.x - center(gate.d) - 1.6 : -4 + 2.5 * offset;
    }
    case 2: {
      // Slate shows a shoulder before leaning in. A carve can still escape.
      if (Math.abs(gap) < 9) {
        const side = r.x < p.x ? -1 : 1;
        const tell = run.threat === r ? smooth(0.48, 0.88, run.warning) : 0;
        return p.u + side * (1.12 + 0.28 * tell);
      }
      return 1 + 2.9 * offset;
    }
    case 3: {
      // Frost preserves a clean fall line through the inside of each bend.
      const turn = center(r.d + 35) - center(r.d);
      return clamp(3.6 + 0.57 * turn + offset, -5, 8);
    }
    default: {
      // Ember makes for the next takeoff, even when it costs a little speed.
      const ramp = lips.find((l) => l.d > r.d && l.d < r.d + 41);
      return ramp ? ramp.x - center(ramp.d) : -1 + 3.1 * offset;
    }
  }
}

export function steerRival(run: SummitRun, r: Racer): number {
  let target = line(run, r);
  const player = run.player;
  const attacking = run.threat === r;
  if (attacking) {
    // Commit the inside shoulder near the end of the tell. No tracking
    // through an evade, even if the opponent carves back towards us.
    const side = Math.sign(r.x - player.x || 1);
    const close = (1 - smooth(0.06, 0.54, run.warning)) * (1 - smooth(1.5, 2.2, Math.abs(r.u - player.u)));
    target += close * (player.u + side * 0.92 - target);
  }
  const cross = (center(r.d + 1) - center(r.d - 1)) * 0.5 * r.speed;
  for (const other of run.racers) {
    if (other === r || other.air || other.finish || Math.abs(other.d - r.d) > 3.5) continue;
    // Stay on the same side until the boards are clear of one another.
    const dx = r.x - other.x;
    const side = Math.sign(dx || r.id - other.id);
    const room = (1 - smooth(1.4, 3.5, Math.abs(other.d - r.d))) * (1 - smooth(2, 3.5, Math.abs(dx)));
    const space = other === player && attacking ? 0.9 : other === player && r.id === 2 ? 1.14 : 1.34;
    const intrusion = (other.u - target) * side + space;
    if (intrusion > 0) target += side * intrusion * room;
  }
  // Reserve the outer approach for the player's grind. Look a few board
  // lengths down the curved deck so the rider is already clear as it bends.
  for (const rail of rails) {
    if (rail.start > r.d + 22) break;
    if (rail.end < r.d) continue;
    const d = clamp(r.d + 9, rail.start, rail.end);
    const inner = (railX(rail, d) - center(d)) * rail.side - 1.85;
    target = rail.side * Math.min(target * rail.side, inner);
    // Set the takeoff edge before hitting the lip. A last-second cut
    // towards a rail can carry its momentum all the way to the landing.
    const lip = lips[rail.index];
    const launch = lip.d - r.d;
    if (r.air || (launch > 0 && launch < 9 && Math.abs(lip.x - center(lip.d) - r.u) < 4.2)) {
      const drift = (r.vx - cross) * rail.side;
      const limit = r.u * rail.side + (inner - r.u * rail.side) * 0.32 - drift * 0.23;
      target = rail.side * Math.min(target * rail.side, limit);
    }
  }
  // Plan from the farthest hazard back so the nearest obstacle takes priority.
  const horizon = clamp(1.35 * r.speed, 19, 34);
  for (let i = run.hazards.length - 1; i >= 0; i--) {
    const h = run.hazards[i],
      ahead = h.d - r.d;
    if (ahead < -1) break;
    if (ahead > horizon) continue;
    const u = h.x - center(h.d),
      clearance = h.r + 1.8;
    if (Math.abs(target - u) < clearance || (ahead < 14 && (target - u) * (r.u - u) < 0)) {
      const side = Math.sign((ahead < 14 ? r.u : target) - u || 1);
      target = u + (Math.abs(u + side * clearance) > 10 ? -side : side) * clearance;
    }
  }
  return clamp((clamp(target, -9.75, 9.75) - r.u) * 0.42 - (r.vx - cross) * 0.08, -1, 1);
}

export function rivalForce(run: SummitRun, r: Racer, dt: number): number {
  const plan = plans[r.id],
    gap = run.player.d - r.d;
  const runout = 1 - smooth(LENGTH - 140, LENGTH - 30, r.d);
  const wake =
    !r.air &&
    !r.stun &&
    run.racers.some(
      (other) =>
        other !== r &&
        !other.finish &&
        !other.stun &&
        !other.air &&
        other.d - r.d > 1.3 &&
        other.d - r.d < 11 &&
        Math.abs(other.x - r.x) < 1.55
    );
  // Drafting builds a passing reserve. Ember also earns charge in the
  // air. A check cancels the burst and the last 30 m are pure momentum.
  if (r.stun || !runout) {
    r.surge = 0;
    return 0;
  }
  if (!r.surge) {
    const charge = plan.charge + (wake ? 0.17 : 0) + (r.id === 4 && r.grab ? 0.085 : 0);
    r.reserve = Math.min(1, r.reserve + dt * charge);
    const lastChance = r.d > LENGTH - 580 && gap > -2;
    const closing = wake && gap > 1;
    if (!r.air && r.reserve === 1 && (gap > plan.chase || closing || lastChance)) {
      r.reserve = 0;
      r.surge = plan.burst;
    }
  }
  r.surge = Math.max(0, r.surge - dt);
  // Slate uses the draft to stalk the player's shoulder, then commits on
  // the tell. Other riders carry speed as they come through.
  if (r.id === 2 && gap < 12) {
    const pace = 0.5 * gap + 0.88 * (run.player.speed - r.speed);
    return runout * clamp(pace, -0.72 - 1.28 * smooth(12, 17, r.speed), r.surge > 0 ? 4.85 : 2.55);
  }
  return runout * (r.surge > 0 ? 4.85 : clamp((gap - 4) / 14, -0.72, 2.55) + (wake ? 0.65 : 0));
}
