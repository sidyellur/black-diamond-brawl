import assert from 'node:assert/strict';
import { InstancedMesh, Matrix4, MeshBasicMaterial, Vector3 } from 'three';
import './snowCanvas';

// The default covers the densest course, both splits and the finish banner.
const trail = process.argv[2] ?? 'timber';
const distance = process.argv[3] ?? 'full';
Object.defineProperty(globalThis, 'location', {
  value: new URL('https://example.org/?trail=' + trail + '&distance=' + distance)
});
const { activeTrail, gates, LENGTH, lips } = await import('../src/summit/course');
const { Snow } = await import('../src/summit/Snow');
const snow = new Snow();
const batches = snow.root.children.filter((part): part is InstancedMesh => part instanceof InstancedMesh);
const passed = new Set<number>();
const matrix = new Matrix4();
const position = new Vector3();

// Count every physical marker, including the 26 strips lining each takeoff.
const pieces = [...gates.map(g => [g.d, 6]), ...lips.map(l => [l.d, 30]), [LENGTH, 4]];
for (let d = 8; d < LENGTH; d += 22) pieces.push([d, 4]);
for (let d = 1200; d < LENGTH; d += 1200) pieces.push([d, 4]);

function check(d: number, orbit: boolean) {
  snow.update(d, passed, orbit);
  const visible = (at: number) => at > d - (orbit ? 232 : 12) && at < d + 144;
  let count = 0, cleared = 0;
  for (const mesh of batches) {
    if (!mesh.visible) continue;
    assert.ok(mesh.count > 0 && mesh.count <= mesh.instanceMatrix.count);
    count += mesh.count;
    if (!mesh.boundingSphere) mesh.computeBoundingSphere();
    for (let i = 0; i < mesh.count; i++) {
      mesh.getMatrixAt(i, matrix);
      // A stale bounding sphere could hide a whole batch when the camera moves.
      assert.ok(mesh.boundingSphere!.containsPoint(position.setFromMatrixPosition(matrix)));
      if (mesh.geometry.type === 'PlaneGeometry' && mesh.material instanceof MeshBasicMaterial && !mesh.material.map) {
        assert.ok(passed.has(-matrix.elements[14]));
        cleared++;
      }
    }
  }
  assert.equal(count, pieces.reduce((sum, [at, n]) => sum + (visible(at) ? n : 0), 0));
  assert.equal(cleared, gates.filter(g => visible(g.d) && passed.has(g.d)).length * 2);
}

check(0, false);
const versions = batches.map(b => b.instanceMatrix.version);
check(0, false);
assert.deepEqual(batches.map(b => b.instanceMatrix.version), versions, 'no marker uploads when stationary');
let next = 0;
for (let d = 0; d <= LENGTH; d += 2) {
  while (next < gates.length && gates[next].d <= d) passed.add(gates[next++].d);
  check(d, false);
}
for (let d = LENGTH; d >= 0; d -= 4) check(d, true);
passed.clear();
check(0, false);
passed.add(gates[0].d);
check(gates[0].d, false);
passed.clear();
check(gates[0].d, false);
assert.ok(batches.length <= 9, 'one batch per material');
console.log('PASS', activeTrail.name, LENGTH, 'm marker windows, gate colors, replay and restart');
