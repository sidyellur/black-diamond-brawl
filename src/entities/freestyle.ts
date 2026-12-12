import { MAX_SPEED, SEGMENT_LENGTH } from '../config';
import type { AIRider } from './aiRider';
import type { Player } from './player';

export const PERFECT_RADIUS = 0.13;
export type Grab = 'indy' | 'tail';
export type Timing = 'early' | 'good' | 'perfect' | 'late';

export function grabTiming(progress: number): Timing {
  if (progress < 0.2) return 'early';
  if (progress > 0.8) return 'late';
  return Math.abs(progress - 0.5) <= PERFECT_RADIUS ? 'perfect' : 'good';
}

/** Follow one moving board for a quarter second before its wake pays out.
 * Switching leaders restarts the wind-up. All time comes from the race clock. */
export class Slipstream {
  leader: AIRider | null = null;
  private ms = 0;
  get active(): boolean { return this.ms >= 250; }

  update(dt: number, player: Player, rivals: readonly AIRider[], boosting: boolean): number {
    let nearest: AIRider | null = null;
    let distance = SEGMENT_LENGTH * 9;
    if (!boosting && player.speed >= MAX_SPEED * 0.55 && !player.airborne && !player.tumbling &&
        !player.stumbling && !player.hitReacting && !player.wipedOut) {
      for (const r of rivals) {
        const gap = r.worldZ - player.worldZ;
        if (gap < SEGMENT_LENGTH * 1.25 || gap > distance || r.wipedOut || r.tumbling ||
            r.airborne || r.knockedDown || r.finishTimeMs !== null || r.speed < MAX_SPEED * 0.5 ||
            Math.abs(player.laneOffsetFraction - r.laneOffsetFraction) > 0.16) continue;
        nearest = r;
        distance = gap;
      }
    }
    if (nearest !== this.leader) this.ms = 0;
    this.leader = nearest;
    const before = this.ms;
    this.ms = nearest ? before + dt : 0;
    return Math.max(0, this.ms - Math.max(250, before)) * 0.018;
  }
}
