import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { type BufferAttribute, BufferGeometry, Mesh } from 'three';
import './snowCanvas';

const trail = process.argv[2] ?? 'ridge';
Object.defineProperty(globalThis, 'location', { value: new URL('https://example.org/?trail=' + trail) });
const { activeTrail, height, LENGTH, TRAILS } = await import('../src/summit/course');
const { Snow } = await import('../src/summit/Snow');
const snow = new Snow();
const passed = new Set<number>();
type Patch = Mesh<BufferGeometry<{ position: BufferAttribute; normal: BufferAttribute }>>;
const patches = snow.root.children.filter((m): m is Patch => m instanceof Mesh && m.receiveShadow);
assert.equal(patches.length, 9);
snow.update(0, passed, false);

// The far geometry shares the near normals. Rebuild the latter with Three's
// unbatched reference implementation for each patch as it comes into view.
const start = (mesh: Mesh) => -mesh.geometry.attributes.position.getZ(0);
const reference = new BufferGeometry().setIndex(patches.find(m => m.visible && start(m) === 0)!.geometry.index);
const checked = new Map<Mesh, number>();
let prepared = 0;
function check(d: number, orbit: boolean, continuous = false) {
  const versions = patches.map(mesh => mesh.geometry.attributes.position.version);
  snow.update(d, passed, orbit);
  const visible = patches.filter(mesh => mesh.visible).sort((a, b) => start(a) - start(b));
  let next = Math.max(-1, Math.floor((d - (orbit ? 232 : 12)) / 60)) * 60;
  for (const mesh of visible) {
    assert.equal(start(mesh), next);
    assert.ok(next < d + 232);
    next += 60;
    const { position, normal } = mesh.geometry.attributes;
    if (continuous) {
      // At maximum race speed the next slot must be ready before it is visible.
      assert.equal(position.version, versions[patches.indexOf(mesh)]);
    }
    if (checked.get(mesh) === position.version) continue;
    checked.set(mesh, position.version);
    if (continuous) prepared++;
    assert.equal(normal.version, position.version);
    reference.setAttribute('position', position);
    reference.computeVertexNormals();
    assert.deepEqual(normal.array, reference.attributes.normal.array);
    reference.computeBoundingSphere();
    assert.ok(reference.boundingSphere!.equals(mesh.geometry.boundingSphere!));
    for (let i = 0; i < position.count; i++) {
      const expected = height(position.getX(i), -position.getZ(i));
      assert.ok(Math.abs(position.getY(i) - expected) < 0.0002, 'mesh follows the physical snow surface');
    }
  }
  assert.ok(next >= d + 232);
}

// Allow the two-second countdown, then drive at 31 m/s with 100 ms frames.
for (let i = 0; i < 20; i++) check(0, false);
for (let d = 3.1; d < LENGTH; d += 3.1) check(d, false, true);
assert.equal(prepared, LENGTH / 60);
// Seek back to a highlight, jump into a partially filled slot and restart.
for (const d of [LENGTH, 1050, 1051, 975, 157, LENGTH]) check(d, true);
for (const d of [0, 5, 19, 1719, 0]) check(d, false);
console.log('PASS ' + activeTrail.name + ' • ' + prepared + ' streamed patches, normals, orbit and restart');
if (!process.argv[2]) {
  for (const t of TRAILS.slice(1))
    execFileSync(process.execPath, ['--import', 'tsx', fileURLToPath(import.meta.url), t.id], { stdio: 'inherit' });
}
