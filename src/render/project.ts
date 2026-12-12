import { CAMERA_HEIGHT, CAMERA_BACK_Z, CAMERA_DEPTH, ROAD_WIDTH, SCREEN_H, SCREEN_W } from '../config';

/** View-width scale on the camera depth. 1 is the normal 100 degree view; below 1 widens it (the boost pull-back). Presentation only. */
let depthScale = 1;
export function setCameraDepthScale(scale: number): void { depthScale = scale; }
export function getCameraDepthScale(): number { return depthScale; }

// Rotate the shared terrain/entity view about the board contact point.
// The player stays framed as the chase camera pitches into a drop.
let cos = 1, sin = 0;
export function setViewGrade(grade: number): void {
  cos = 1 / Math.hypot(1, grade);
  sin = grade * cos;
}

export interface ProjectedPoint {
  screenX: number;
  screenY: number;
  scale: number;
  /** Projected road half-width in screen space at this point's depth. */
  screenW: number;
}

/**
 * Projects a world-space point into screen space (design-spec §3.2).
 *
 * Returns `null` when the point is at or behind the camera (`dz <= 0`) —
 * callers must skip drawing in that case rather than divide by a zero or
 * negative `dz` (§3.4's behind-camera clamp).
 */
export function project(
  worldX: number,
  worldY: number,
  worldZ: number,
  camX: number,
  camY: number,
  camZ: number,
  lift = 0
): ProjectedPoint | null {
  const dz = worldZ - camZ;
  if (dz <= 0) {
    return null;
  }

  const forward = dz - CAMERA_BACK_Z;
  const up = worldY - camY + CAMERA_HEIGHT;
  const depth = CAMERA_BACK_Z + forward * cos - up * sin;
  if (depth <= 0) return null;
  // Jump height is measured normal to the piste, keeping airtime legible on steep slopes.
  const vertical = up * cos + forward * sin - CAMERA_HEIGHT + lift;
  const scale = CAMERA_DEPTH * depthScale / depth;
  const screenX = SCREEN_W / 2 + scale * (worldX - camX) * (SCREEN_W / 2);
  const screenY = SCREEN_H / 2 - scale * vertical * (SCREEN_H / 2);
  const screenW = scale * ROAD_WIDTH * (SCREEN_W / 2);

  return { screenX, screenY, scale, screenW };
}
