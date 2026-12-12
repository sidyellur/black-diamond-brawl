import { SEGMENT_LENGTH } from '../config';
import type { MountainSafeZone, MountainSetpiece, MountainTheme } from './mountain';

/** What the road is made of, where it differs from groomed snow (#39). Absent
 *  means ordinary piste. Powder is placed in bowl sections, ice in ridge sections. */
export type Surface = 'powder' | 'ice';

// A single slice of road (design-spec §3.1).
export interface Segment {
  /** Position of this segment in the track array. */
  index: number;
  /** Signed curve strength (negative = left, positive = right); accumulated
   *  into the per-segment horizontal offset walk (design-spec §3.3). */
  curve: number;
  /** World elevation at the segment's FAR edge. A segment's near-edge
   *  elevation is the previous segment's far-edge `y` (design-spec §3.4). */
  y: number;
  /** Positive vertical drop per forward unit on a point-to-point descent. */
  grade?: number;
  /** World-Z of the segment's near edge (`index * SEGMENT_LENGTH`). */
  z: number;
  /** Alternates every few segments to drive alternating snow/rumble shading. */
  colorBand: 0 | 1;
  /** Marks the single final segment of a generated course (design-spec
   *  §4.2) — where the finish banner is projected and crossing is detected.
   *  Absent/false on every other segment (including the hand-built sampler
   *  track, which has no finish line). */
  isFinish?: boolean;
  /** Shared generation/placement/rendering contract; absent on legacy samplers. */
  theme?: MountainTheme;
  sectionIndex?: number;
  setpiece?: MountainSetpiece;
  safeZone?: MountainSafeZone;
  /** Intended alternating forest gate lane, verified by the placement DP. */
  slalomLane?: number;
  /** Riding surface under this segment; absent on ordinary piste. */
  surface?: Surface;
  /** Walled stretch of a tree chute (#39): lanes 0 and 4 are lined with trees on
   *  every second segment and only lanes 1-3 are rideable. */
  chute?: boolean;
  /** The obstacle-free entry funnel before a chute's walls, marked with poles. */
  chuteFunnel?: boolean;
}

/**
 * Road elevation directly under a world-Z position (design-spec §3.4).
 *
 * Each segment's `y` is its far-edge elevation, so the elevation under `z` is
 * a linear interpolation between the containing segment's near edge (the
 * previous segment's far `y`) and its own far `y`, by the fractional position
 * within the segment. The camera's `camY` is this value plus a fixed height,
 * so the horizon rises and falls as the player crests hills.
 *
 * `z` is wrapped into the looping track, matching the renderer's draw loop.
 */
export function roadElevationAt(track: Segment[], z: number): number {
  if (track.length === 0) {
    return 0;
  }

  const len = track.length;
  const trackLength = len * SEGMENT_LENGTH;
  const descent = track[0].grade !== undefined;
  if (descent && z >= trackLength) return track[len - 1].y;
  if (descent && z <= 0) return 0;
  const zMod = ((z % trackLength) + trackLength) % trackLength;
  const baseIndex = Math.floor(zMod / SEGMENT_LENGTH) % len;
  const fraction = (zMod % SEGMENT_LENGTH) / SEGMENT_LENGTH;

  const nearY = descent && baseIndex === 0 ? 0 : track[(baseIndex - 1 + len) % len].y;
  const farY = track[baseIndex].y;

  return nearY + (farY - nearY) * fraction;
}
