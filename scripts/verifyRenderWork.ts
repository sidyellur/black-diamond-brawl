import assert from 'node:assert/strict';
import type { BufferAttribute, InterleavedBuffer, InstancedBufferGeometry, InterleavedBufferAttribute, Mesh } from 'three';
import { InstancedBufferAttribute } from 'three';
import { STEP, neutral, SummitRun } from '../src/summit/run';
import { RenderScale } from '../src/summit/RenderScale';
import { Tracks } from '../src/summit/Tracks';

const scale = new RenderScale();
function render(seconds: number, fps: number) {
  for (let i = 0; i < seconds * fps; i++) {
    const before = scale.value;
    assert.equal(scale.sample(1 / fps), before !== scale.value);
  }
  return scale.value;
}

assert.equal(render(2, 120), 1);
scale.sample(0.1);
assert.equal(render(2, 60), 1, 'one missed frame should not lower quality');
assert.equal(render(5, 35), 0.64);
assert.equal(render(5, 50), 0.64);
assert.equal(render(4, 60), 0.64);
scale.reset();
assert.equal(render(4, 60), 0.64, 'restart must discard incomplete measurements');
assert.equal(render(3, 60), 0.74);
assert.equal(render(14, 60), 1, 'restore full resolution once there is headroom');

// Mirror what WebGL can see using only declared update ranges. Stale slots
// are most likely at the ends of the circular buffers and on a fresh start.
function mirror(buffer: InterleavedBuffer | BufferAttribute) {
  const gpu = new Float32Array(buffer.array.length);
  let version = buffer.version;
  let sent = 0;
  let full = 0;
  return (length: number) => {
    const data = buffer.array as Float32Array;
    if (version !== buffer.version) {
      assert.ok(buffer.updateRanges.length);
      for (const { start, count } of buffer.updateRanges) {
        assert.ok(start >= 0 && count > 0 && start + count <= data.length);
        gpu.set(data.subarray(start, start + count), start);
        sent += count;
      }
      version = buffer.version;
      buffer.clearUpdateRanges();
      full += data.length;
    }
    assert.deepEqual(gpu.subarray(0, length), data.subarray(0, length));
    return sent / full;
  };
}

const tracks = new Tracks();
const decals = (tracks.root.children[0] as Mesh).geometry;
const strips = (decals.getAttribute('position') as InterleavedBufferAttribute).data;
const syncStrips = mirror(strips);
const cloud = tracks.root.children[1] as Mesh<InstancedBufferGeometry>;
const pieces = Object.values(cloud.geometry.attributes).filter((a) => a instanceof InstancedBufferAttribute);
assert.equal(pieces.length, 3, 'every per-particle attribute is mirrored');
const flakes = pieces.map((attribute) => {
  return { attribute, sync: mirror(attribute) };
});
for (const seed of [202, 203]) {
  tracks.reset();
  assert.equal(cloud.geometry.instanceCount, 0);
  const run = new SummitRun(seed);
  const input = neutral();
  let wrapped = false;
  for (let frame = 0; frame < 440; frame++) {
    input.steer = frame % 60 < 30 ? 1 : -1;
    input.jump = frame % 100 === 35;
    const ticks = frame % 8 === 0 ? 8 : 3;
    for (let i = 0; i < ticks; i++) {
      run.step(input);
      input.jump = false;
    }
    tracks.tick(run.racers, STEP * ticks, 360, false);
    const fraction = syncStrips(strips.array.length);
    if (frame > 100) assert.ok(fraction < 0.1);
    if (!cloud.visible) continue;
    for (const { attribute, sync } of flakes) {
      wrapped ||= attribute.updateRanges.length > 1;
      const fraction = sync(cloud.geometry.instanceCount * attribute.itemSize);
      if (frame > 100) assert.ok(fraction < 0.1);
    }
  }
  assert.ok(wrapped, 'test must cross the particle ring boundary');
}
console.log('Adaptive resolution, partial track and particle updates, wrap and restart verified');
