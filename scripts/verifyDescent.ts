import assert from 'node:assert/strict';
import { CAMERA_BACK_Z, CAMERA_HEIGHT, MAX_SPEED, RIDER_JUMP_HEIGHT_WORLD, SEGMENT_LENGTH } from '../src/config';
import { project, setViewGrade } from '../src/render/project';
import { coast, layDownhill, sightGrade } from '../src/track/descent';
import { generateTrack } from '../src/track/generator';
import { roadElevationAt } from '../src/track/segment';

let shortest = Infinity;
for (const seed of [1, 9, 42, 202, 12345, 2147483647]) {
  const { segments } = generateTrack(seed);
  layDownhill(segments);
  const length = segments.length * SEGMENT_LENGTH;
  assert.equal(roadElevationAt(segments, 0), 0);
  assert.equal(roadElevationAt(segments, length + 500), segments.at(-1)!.y);
  assert.equal(sightGrade(segments, length - 500), 0);
  assert.ok(segments.at(-1)!.y < -length * 0.25);
  for (const s of segments) {
    assert.ok(s.grade! >= 0 && s.grade! <= 0.62);
    const z = s.z + SEGMENT_LENGTH / 2;
    const y = roadElevationAt(segments, z);
    setViewGrade(sightGrade(segments, z));
    const point = (at: number, lift = 0) => project(0, roadElevationAt(segments, at), at,
      0, y + CAMERA_HEIGHT, z - CAMERA_BACK_Z, lift)!;
    const ground = point(z);
    const jump = point(z, RIDER_JUMP_HEIGHT_WORLD);
    assert.ok(ground.screenY > 450 && ground.screenY < 470);
    assert.ok(ground.screenY - jump.screenY > 90);
    let previous = ground.screenY;
    for (let i = 1; i <= 24; i++) {
      const next = point(s.z + i * SEGMENT_LENGTH).screenY;
      if (next >= previous) { shortest = Math.min(shortest, i - 1); break; }
      previous = next;
    }
  }
}
setViewGrade(0);
console.log('Shortest unobstructed view over crests in segments', shortest);
assert.ok(shortest >= 20);
const glide = (grade: number, turn: boolean) => {
  let speed = MAX_SPEED;
  for (let i = 0; i < 120; i++) speed = coast(speed, 1 / 60, grade, turn);
  return speed;
};
assert.ok(glide(0.55, false) > MAX_SPEED);
assert.ok(glide(0.05, false) < MAX_SPEED);
assert.ok(glide(0.35, true) < glide(0.35, false));
