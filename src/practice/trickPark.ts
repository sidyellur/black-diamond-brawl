import { COLLISION_LANE_FRACTION, LANES, PLAYER_START_Z, SEGMENT_LENGTH } from '../config';
import type { Obstacle } from '../entities/obstacle';
import type { Player } from '../entities/player';

const line = [2, 1, 3, 4, 2, 0];
export const PARK_RUNOUT = 6000;
export const PARK_WINDOW = 1500;

export function parkJumps(): Obstacle[] {
  return line.map((lane, i) => {
    const segIndex = Math.floor(PLAYER_START_Z / SEGMENT_LENGTH) + 40 + i * 48;
    return { kind: 'mogul', lane, segIndex, z: (segIndex + 0.5) * SEGMENT_LENGTH };
  });
}

export function parkTarget(p: Player, obstacles: Obstacle[]) {
  const next = obstacles.find(o => o.z > p.worldZ + 100);
  if (!next) return null;
  const offset = LANES[next.lane] - p.laneOffsetFraction;
  const aligned = Math.abs(offset) <= COLLISION_LANE_FRACTION;
  const launch = aligned && next.z - p.worldZ <= PARK_WINDOW;
  const cue = !aligned ? (offset < 0 ? '‹  CARVE LEFT' : 'CARVE RIGHT  ›') :
    launch ? 'JUMP NOW' : 'HOLD YOUR LINE';
  return { next, launch, cue };
}

export function parkMedal(perfect: number): string {
  return perfect === line.length ? 'DIAMOND' : perfect >= 5 ? 'GOLD' : perfect >= 3 ? 'SILVER'
    : perfect >= 1 ? 'BRONZE' : 'KEEP RIDING';
}
