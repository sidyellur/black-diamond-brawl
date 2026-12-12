import { COLLISION_LANE_FRACTION, LANES, SEGMENT_LENGTH } from '../config';
import { segmentCentreZ, type Obstacle } from '../entities/obstacle';
import type { Player } from '../entities/player';
import { layDownhill } from '../track/descent';
import type { Segment } from '../track/segment';

const jumpLanes = [2, 1, 2, 3, 2, 1];
export const AIR_GATES: Obstacle[] = jumpLanes.map((lane, index) => {
  const segIndex = 56 + index * 76;
  return { lane, kind: 'mogul', segIndex, z: segmentCentreZ(segIndex) };
});
export const AIR_FINISH = AIR_GATES[5].segIndex + 42;

// A narrow groomed line between rocks cuts across each powder field. The
// opposite two lanes are always open for a slower, forgiving approach.
export const CUTS = AIR_GATES.filter((_, i) => i % 2).map(gate => ({
  start: gate.segIndex - 42, end: gate.segIndex - 24, lane: gate.lane
}));

export function buildAirCourse(track: Segment[]): Obstacle[] {
  const obstacles = AIR_GATES.slice();
  let relief = 0;
  for (const s of track) {
    const i = s.index;
    const lip = AIR_GATES.find(g => i >= g.segIndex - 12 && i <= g.segIndex + 22);
    const cut = CUTS.find(c => i >= c.start && i < c.end);
    s.theme = lip ? 'ridge' : cut ? 'forest' : 'bowl';
    s.surface = cut ? 'powder' : undefined;
    s.isFinish = i === AIR_FINISH;
    // A shallow takeoff, then a steep landing face beyond the lip.
    if (lip) relief += (i < lip.segIndex ? 0.39 : -0.45) * SEGMENT_LENGTH;
    s.y = relief;
    s.curve = i < AIR_FINISH - 30 ? Math.sin(i / 25) * 1.1 : 0;
  }
  layDownhill(track.slice(0, AIR_FINISH + 18));
  for (let i = AIR_FINISH + 18; i < track.length; i++) {
    track[i].grade = 0;
    track[i].y = track[i - 1].y;
  }
  for (const cut of CUTS) {
    for (const lane of [cut.lane - 1, cut.lane + 1]) {
      for (const segIndex of [cut.start, cut.end - 1]) {
        obstacles.push({ kind: 'rock', lane, segIndex, z: segmentCentreZ(segIndex) });
      }
    }
  }
  return obstacles.sort((a, b) => a.z - b.z);
}

export function onStrip(lane: number, offset: number): boolean {
  return Math.abs(LANES[lane] - offset) < 0.17;
}

export class AirRun {
  bonus = 0;
  perfect = 0;
  spins = 0;
  cuts = 0;
  combo = 0;
  bestCombo = 0;
  spinStart = 0;
  private clean = false;
  private clearedGate = false;

  canSpin(p: Player): boolean {
    return p.airborne && p.extendedJump && !!p.grab && p.jumpProgress < 0.72 && !this.spinStart;
  }

  press(p: Player): void {
    if (this.canSpin(p)) this.spinStart = p.jumpProgress;
  }

  // Both effects use the fixed-step jump clock, including in slow motion.
  rotation(progress: number): number {
    if (!this.spinStart) return 0;
    const t = Math.min(1, Math.max(0, (progress - this.spinStart) / (0.98 - this.spinStart)));
    return 360 * t * t * (3 - 2 * t);
  }

  tick(prevZ: number, wasAirborne: boolean, p: Player): string {
    for (const gate of AIR_GATES) {
      if (prevZ < gate.z && p.worldZ >= gate.z) {
        this.clearedGate = p.extendedJump && p.airborne &&
          Math.abs(LANES[gate.lane] - p.laneOffsetFraction) <= COLLISION_LANE_FRACTION;
        if (!this.clearedGate) this.combo = 0;
      }
    }
    for (const c of CUTS) {
      const start = c.start * SEGMENT_LENGTH, end = c.end * SEGMENT_LENGTH;
      if (prevZ < start && p.worldZ >= start) this.clean = true;
      if (p.worldZ >= start && prevZ < end) {
        this.clean &&= !p.airborne && !p.tumbling && onStrip(c.lane, p.laneOffsetFraction);
        if (p.worldZ >= end && this.clean) {
          this.cuts++;
          this.bonus += 300;
          return 'CLEAN CUT  +300';
        }
      }
    }
    if (wasAirborne && !p.airborne) {
      const spin = !!this.spinStart;
      this.spinStart = 0;
      const valid = this.clearedGate && p.extendedJump && !p.tumbling && !p.stumbling;
      this.clearedGate = false;
      if (!valid || !p.grab) {
        this.combo = 0;
        return '';
      }
      if (p.timing === 'perfect') this.perfect++;
      if (spin) this.spins++;
      this.bestCombo = Math.max(this.bestCombo, ++this.combo);
      const points = (spin ? 350 : 0) + 100 * (this.combo - 1);
      this.bonus += points;
      return points ? (spin ? '360 + ' : '') + p.grab.toUpperCase() + '  ×' + this.combo + '  +' + points : '';
    }
    if (p.tumbling || p.stumbling) this.combo = 0;
    return '';
  }

  approachingCut(z: number) {
    const i = z / SEGMENT_LENGTH;
    return CUTS.find(c => i >= c.start - 26 && i < c.end);
  }

  hint(p: Player, gateCue: string): string {
    if (p.airborne) {
      if (!p.extendedJump) return 'HIT THE FLAGS FOR BIG AIR';
      if (this.spinStart) return '360  +  ' + p.grab?.toUpperCase();
      if (this.canSpin(p)) return 'SPIN READY  ·  +350 ON LANDING';
      return p.timing ? 'PREPARE TO LAND' : 'GRAB IN GOLD  ·  PRESS AGAIN TO SPIN';
    }
    const cut = this.approachingCut(p.worldZ);
    if (cut) return 'FAST LINE ' + (cut.lane === 1 ? 'LEFT' : 'RIGHT') + '   ·   FOLLOW BLUE OR STAY IN POWDER';
    return gateCue === 'RUNOUT' ? 'FINISH STRAIGHT' : gateCue;
  }
}
