import { MAX_SPEED, PLAYER_ACCEL, SEGMENT_LENGTH } from '../config';
import { roadElevationAt, type Segment } from './segment';

// The generator builds local jumps and hollows about zero. Drape that relief
// over a sustained descent after placement, retaining the original takeoff Zs.
export function layDownhill(track: Segment[]): void {
  let y = 0, lastRelief = 0;
  for (const s of track) {
    const relief = (s.y - lastRelief) / SEGMENT_LENGTH;
    lastRelief = s.y;
    const i = s.index;
    const wave = 0.087 * Math.sin(i / 24 - 1.3) + 0.052 * Math.sin(i / 11 - 0.7);
    const runout = Math.min(1, Math.max(0, (track.length - 30 - i) / 65));
    const desired = runout * Math.min(0.62, Math.max(0.045, 0.32 + wave - 0.63 * relief));
    // Round off transitions so terrain cannot hide a hazard until the last turn.
    const prior = track[i - 1]?.grade ?? desired;
    const grade = Math.max(prior - 0.023, Math.min(desired, prior + 0.023));
    y -= grade * SEGMENT_LENGTH;
    s.y = y;
    s.grade = grade;
  }
}

export function gradeAt(track: Segment[], z: number): number | undefined {
  return track[Math.floor(z / SEGMENT_LENGTH)]?.grade;
}

// A spatial average follows the snow independently of FPS, ignoring jump arcs.
// Look beyond the nose to reveal a landing before the rider leaves the lip.
export function sightGrade(track: Segment[], z: number): number {
  const behind = Math.max(0, z - 4 * SEGMENT_LENGTH);
  const ahead = z + 17 * SEGMENT_LENGTH;
  return (roadElevationAt(track, behind) - roadElevationAt(track, ahead)) / (ahead - behind);
}

// Gravity along the fall line against quadratic drag. A turn scrubs momentum,
// then the board accelerates out of the arc. Keep the placement speed envelope.
export function coast(speed: number, dt: number, grade: number, turning: boolean, cruise = MAX_SPEED): number {
  const downhill = grade / Math.hypot(1, grade);
  const target = Math.min(MAX_SPEED * 1.08, cruise * (0.875 + 0.41 * downhill));
  const drag = (speed / target) ** 2;
  const force = PLAYER_ACCEL * (0.76 + downhill) * (1 - drag) - (turning ? 240 * drag : 0);
  return Math.min(MAX_SPEED * 1.08, Math.max(0, speed + force * dt));
}
