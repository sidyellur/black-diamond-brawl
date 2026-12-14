import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { DirectionalLight, Frustum, InstancedMesh, Matrix4, PerspectiveCamera, Vector3 } from 'three';
import './snowCanvas';

const trail = process.argv[2] ?? 'ridge';
Object.defineProperty(globalThis, 'location', { value: new URL('https://example.org/?trail=' + trail) });
const { activeTrail, center, hazardsFor, height, LENGTH, TRAILS } = await import('../src/summit/course');
const { Forest } = await import('../src/summit/Forest');
const forest = new Forest(height, center, hazardsFor(202), LENGTH);
type Batch = InstancedMesh & { onBeforeShadow(): void; onAfterShadow(): void };
const models = forest.root.children.filter((m): m is Batch => m instanceof InstancedMesh && m.receiveShadow);
const camera = new PerspectiveCamera(59, 16 / 9, 0.08, 1600);
const light = new DirectionalLight();
Object.assign(light.shadow.camera, { left: -24, right: 24, top: 24, bottom: -24, near: 1, far: 107 });
light.shadow.camera.updateProjectionMatrix();

function instances(mesh: Batch) {
  return Array.from({ length: mesh.count }, (_, i) => {
    const matrix = new Matrix4();
    mesh.getMatrixAt(i, matrix);
    return matrix;
  });
}

let offscreen = 0, skipped = 0;
for (const [d, angle] of [[0, 0], [350, 0], [350, 1.3], [350, 2.7], [2150, 0], [LENGTH, 2.55], [0, 0]]) {
  const x = center(d), y = height(x, d);
  camera.position.set(x + 4.3 * Math.sin(angle), y + 3.2, -d + 4.3 * Math.cos(angle));
  camera.rotation.set(-0.35, angle, 0, 'YXZ');
  light.target.position.set(x, y - 2.5, -d - 8);
  light.position.copy(light.target.position).add(new Vector3(-28, 34, -25));

  // Capture every model in the original terrain window before applying the cameras.
  forest.update(d, x, !!angle);
  const candidates = models.map(instances);
  forest.update(d, x, !!angle, camera, light);
  const view = new Frustum().setFromProjectionMatrix(camera.projectionMatrix.clone().multiply(camera.matrixWorldInverse));
  const shadow = light.shadow.getFrustum();
  models.forEach((mesh, i) => {
    const casters: Matrix4[] = [], visible: Matrix4[] = [];
    for (const matrix of candidates[i]) {
      const bounds = mesh.geometry.boundingBox!.clone().applyMatrix4(matrix);
      if (shadow.intersectsBox(bounds)) {
        casters.push(matrix);
        if (!view.intersectsBox(bounds)) offscreen++;
      } else if (view.intersectsBox(bounds)) visible.push(matrix);
      else skipped++;
    }
    assert.equal(mesh.castShadow, casters.length > 0);
    assert.equal(mesh.visible, casters.length + visible.length > 0);
    mesh.onBeforeShadow();
    assert.deepEqual(instances(mesh), casters);
    mesh.onAfterShadow();
    assert.deepEqual(instances(mesh), [...casters, ...visible]);
  });
  const versions = models.map(m => m.instanceMatrix.version);
  forest.update(d, x, !!angle, camera, light);
  assert.deepEqual(models.map(m => m.instanceMatrix.version), versions, 'unchanged batches should not upload');
}
assert.ok(offscreen && skipped, 'exercise both offscreen casters and fully culled models');
console.log('PASS', activeTrail.name, 'forest shadows, orbit, restart and unchanged buffers');
if (!process.argv[2]) {
  for (const t of TRAILS.slice(1))
    execFileSync(process.execPath, ['--import', 'tsx', fileURLToPath(import.meta.url), t.id], { stdio: 'inherit' });
}
