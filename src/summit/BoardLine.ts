import { smooth } from './course';
import type { Racer } from './run';

/** The edge releases progressively under a sideways load. Keep the track,
 * shadow and spray in the same frame while the board drifts across the run. */
export function boardYaw(r: Racer, reduced = false) {
  const heading = 0.19 - Math.atan2(r.vx, r.speed) * 1.38 - r.edge * 0.15;
  const { skid, progress, kick } = r.contact;
  // A short slide scrubs speed at an angle. A lost edge travels farther
  // toward broadside. The nose leads the recovery back down the hill.
  const drift = skid && skid * smooth(0, 0.3, progress) * (1 - 0.27 * smooth(0.45, 0.83, progress));
  const yaw = heading * (1 - Math.abs(drift)) - 0.98 * drift + kick * 0.1;
  return yaw - (reduced ? 0 : r.butter.turn * Math.PI);
}
