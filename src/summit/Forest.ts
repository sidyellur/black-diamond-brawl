import * as T from 'three';
import { activeTrail } from './course';
import { inClearing } from './Landmarks';
import { forestAtlas, granite, randomSource, spruce, treeCards } from './ForestArt';

type Hazard = { x: number; d: number; r: number; kind: 'rock' | 'tree' };
type Item = {
  d: number;
  changeAt: number;
  detail: ForestBatch;
  matrix: T.Matrix4;
  far?: T.InstancedMesh;
  card?: T.Matrix4;
  width: number;
  contact?: T.Matrix4;
};

// One buffer for both passes. The light sees only the prefix of instances
// inside its shadow camera. The normal pass restores the complete batch.
class ForestBatch extends T.InstancedMesh {
  casterCount = 0;
  private fullCount = 0;
  private readonly matrices: T.Matrix4[] = [];
  private dirty = false;

  // A view change need not change which instances are on screen. The
  // high-detail model matrices are immutable, unlike the rotating cards.
  appendStatic(matrix: T.Matrix4) {
    const index = this.count++;
    if (this.matrices[index] === matrix) return;
    this.matrices[index] = matrix;
    this.setMatrixAt(index, matrix);
    this.dirty = true;
  }

  override onBeforeShadow() {
    this.fullCount = this.count;
    this.count = this.casterCount;
  }

  override onAfterShadow() {
    this.count = this.fullCount;
  }

  upload(dynamic = false) {
    this.visible = this.count > 0;
    if (!this.visible || !(this.dirty || dynamic)) return;
    this.dirty = false;
    this.instanceMatrix.clearUpdateRanges();
    this.instanceMatrix.addUpdateRange(0, this.count * 16);
    this.instanceMatrix.needsUpdate = true;
  }
}

function shadeMap() {
  const size = 64;
  const source = document.createElement('canvas');
  source.width = source.height = size;
  const c = source.getContext('2d')!;
  const falloff = c.createRadialGradient(32, 32, 0, 32, 32, 32);
  falloff.addColorStop(0, 'rgba(18,42,77,0.72)');
  falloff.addColorStop(0.33, 'rgba(29,58,94,0.44)');
  falloff.addColorStop(0.67, 'rgba(43,71,116,0.16)');
  falloff.addColorStop(1, 'rgba(60,99,144,0)');
  c.fillStyle = falloff;
  c.fillRect(0, 0, size, size);
  const map = new T.CanvasTexture(source);
  map.colorSpace = T.SRGBColorSpace;
  return map;
}

/** Scene-owned geometry. The active slice advances in metre steps and uses
 * three shared atlases/materials, independent of the length of the course. */
export class Forest {
  readonly root = new T.Group();
  private readonly items: Item[] = [];
  private readonly models: ForestBatch[] = [];
  private readonly decals: ForestBatch[] = [];
  private readonly contacts: ForestBatch;
  private readonly detailed: Item[] = [];
  private readonly cameraOnly: Item[] = [];
  private readonly cameraView = new T.Frustum();
  private readonly projection = new T.Matrix4();
  private readonly bounds: T.Box3[] = [];
  private last = -Infinity;
  private from = 0;
  private orbit = false;
  private readonly finishAt: number;

  constructor(
    height: (x: number, d: number) => number,
    center: (d: number) => number,
    hazards: readonly Hazard[],
    length: number
  ) {
    this.root.name = 'Alpine forest';
    this.finishAt = length - 1;
    const rng = randomSource(974121);
    const atlas = forestAtlas();
    // The glacier is above the tree line. Skip the software raster pass
    // and the six pine batches unless the gameplay layout needs a tree.
    const alpine = activeTrail.id === 'glacier';
    const trees =
      alpine && !hazards.some((h) => h.kind === 'tree') ? [] : [spruce(237), spruce(9573), spruce(10021)];
    const cards = trees.length ? treeCards(trees, atlas.image) : null;
    const branch = new T.MeshLambertMaterial({
      vertexColors: true,
      side: T.DoubleSide,
      map: atlas,
      alphaTest: 0.34
    });
    const far = new T.MeshBasicMaterial({ map: cards, alphaTest: 0.3, side: T.DoubleSide });
    const stone = new T.MeshLambertMaterial({ map: atlas, vertexColors: true });
    const batch = (geometry: T.BufferGeometry, material: T.Material, count: number, shadow: boolean) => {
      const mesh = new ForestBatch(geometry, material, count);
      mesh.instanceMatrix.setUsage(T.DynamicDrawUsage);
      mesh.count = 0;
      mesh.castShadow = mesh.receiveShadow = shadow;
      // Static local bounds are transformed per instance, not per batch.
      if (shadow) geometry.computeBoundingBox();
      mesh.frustumCulled = false;
      this.root.add(mesh);
      (shadow ? this.models : this.decals).push(mesh);
      return mesh;
    };
    const pines = trees.map((tree) => batch(tree, branch, 128, true));
    const distant = trees.map((_, index) => {
      const g = new T.PlaneGeometry(0.5, 1).translate(0, 0.5, 0);
      const uv = g.attributes.uv;
      for (let i = 0; i < uv.count; i++) uv.setX(i, (uv.getX(i) + index) / trees.length);
      return batch(g, far, 620, false);
    });
    const rocks = [4908, 3219, 937].map((seed) => batch(granite(seed), stone, 210, true));
    this.contacts = batch(
      new T.PlaneGeometry(1, 1).rotateX(-Math.PI / 2),
      new T.MeshBasicMaterial({
        map: shadeMap(),
        transparent: true,
        depthWrite: false,
        polygonOffset: true,
        polygonOffsetFactor: -2
      }),
      220,
      false
    );

    const plant = (x: number, d: number, tree: boolean, scale: number, hazard: boolean) => {
      const y = height(x, d);
      const lateral = Math.abs(x - center(d));
      const r = Math.floor(rng() * 3),
        angle = rng() * Math.PI * 2;
      const width = tree ? scale * (0.88 + rng() * 0.32) : scale;
      const matrix = new T.Matrix4().makeRotationY(angle);
      matrix.scale(new T.Vector3(width, scale, width)).setPosition(x, y, -d);
      const item: Item = {
        d,
        width,
        matrix,
        detail: tree ? pines[r] : rocks[r],
        changeAt: hazard ? 74 : lateral < 30 ? 48 : lateral < 38 ? 41 : -Infinity
      };
      if (tree) {
        item.far = distant[r];
        item.card = new T.Matrix4().makeScale(width, scale, width).setPosition(x, y - 0.08, -d);
      }
      if (lateral < 36) {
        // Project the ambient footprint onto the tangent of the actual snow.
        const size = tree ? scale * 0.4 : scale * 3.5;
        const u = size * 0.28;
        const dx = (height(x + u, d) - height(x - u, d)) / (2 * u);
        const dz = (height(x, d - u) - height(x, d + u)) / (2 * u);
        item.contact = new T.Matrix4().set(
          size,
          0,
          0,
          x,
          size * dx,
          1,
          size * dz,
          y + 0.04,
          0,
          0,
          size,
          -d,
          0,
          0,
          0,
          1
        );
      }
      this.items.push(item);
    };
    for (const h of hazards) {
      const tree = h.kind === 'tree';
      plant(h.x, h.d, tree, tree ? 7.25 + h.r * 4.2 : h.r, true);
    }
    // Summit Ridge mixes stands and wind breaks. Timber and Glacier keep
    // their own alpine character through all sections.
    for (let d = -16; d < length + 66; d += 6) {
      for (const sign of [-1, 1]) {
        for (let x = 16.7; x < 85; x += 6) {
          const u = x + rng() * 5.8,
            v = d + rng() * 5.8;
          const deep =
            activeTrail.id === 'timber' ||
            (activeTrail.id === 'ridge' &&
              ((v >= 286 && v < 610) || (v > 2100 && v < 2420) || (v > 3110 && v < 3380)));
          const glacier =
            alpine ||
            (activeTrail.id === 'ridge' &&
              ((v >= 610 && v < 925) || (v > 1770 && v < 2050) || (v > 2700 && v < 2870)));
          const thicket = Math.sin(v / 25 + sign * 1.3) * Math.cos(u / 18 + v / 51);
          const rock = alpine || rng() < (glacier ? 0.48 : 0.082);
          const density = (deep ? 0.98 : glacier ? 0.23 : 0.63) + thicket * 0.44;
          if (rng() > density || (rock && u > 54) || inClearing(center(v) + sign * u, v)) continue;
          const size = rock ? 0.92 + rng() * 2.95 : (6.5 + rng() * 8.7) * (deep ? 1.06 : 0.97);
          plant(center(v) + sign * u, v, !rock, size, false);
        }
      }
    }
    this.items.sort((a, b) => a.d - b.d);
    this.update(0);
  }

  update(d: number, riderX?: number, replay = false, camera?: T.Camera, light?: T.DirectionalLight): void {
    const at = Math.floor(d);

    // The replay and finish camera orbits uphill, so restore a backdrop behind the line.
    const orbit = replay || at >= this.finishAt;
    if (at !== this.last || orbit !== this.orbit) this.updateWindow(at, riderX, orbit);

    // The replay can turn in place. Cull against the current camera and
    // light every frame, even between metre changes in the terrain window.
    if (camera) {
      camera.updateMatrixWorld();
      this.projection.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
      this.cameraView.setFromProjectionMatrix(this.projection);
    }
    if (light) {
      light.updateMatrixWorld();
      light.target.updateMatrixWorld();
      light.shadow.updateMatrices(light);
    }
    const shadow = light?.shadow.getFrustum();
    for (const mesh of this.models) mesh.count = 0;
    this.cameraOnly.length = 0;
    for (let i = 0; i < this.detailed.length; i++) {
      const item = this.detailed[i];
      // Off-screen objects can still cast a visible shadow onto the snow.
      if (!shadow || shadow.intersectsBox(this.bounds[i])) item.detail.appendStatic(item.matrix);
      else if (!camera || this.cameraView.intersectsBox(this.bounds[i])) this.cameraOnly.push(item);
    }
    for (const mesh of this.models) {
      mesh.casterCount = mesh.count;
      mesh.castShadow = !!mesh.casterCount;
    }
    for (const item of this.cameraOnly) item.detail.appendStatic(item.matrix);
    for (const mesh of this.models) mesh.upload();
  }

  private updateWindow(at: number, riderX: number | undefined, orbit: boolean) {
    const rear = orbit ? 237 : 14;
    if (at < this.last || (orbit && !this.orbit)) this.from = 0;
    this.orbit = orbit;
    this.last = at;
    for (const mesh of this.decals) mesh.count = 0;
    this.detailed.length = 0;
    while (this.from < this.items.length && this.items[this.from].d < at - rear) this.from++;
    for (let i = this.from; i < this.items.length; i++) {
      const item = this.items[i];
      const ahead = item.d - at;
      if (ahead > 237) break;
      // After a collision, a branch between the camera and the recovering
      // rider would otherwise fill the screen for most of the stumble.
      if (
        ahead <= -0.5 &&
        ahead > -10 &&
        riderX !== undefined &&
        Math.abs(item.matrix.elements[12] - riderX) < 3.6
      )
        continue;
      if (item.far && item.card && Math.abs(ahead) > item.changeAt) {
        // Face each distant tree toward the rider even when the replay
        // camera swings around and looks back up the mountain.
        const e = item.card.elements;
        const dx = (riderX ?? 0) - e[12],
          dist = Math.max(1, Math.hypot(dx, ahead));
        e[0] = (item.width * ahead) / dist;
        e[2] = (-item.width * dx) / dist;
        e[8] = dx / dist;
        e[10] = ahead / dist;
        item.far.setMatrixAt(item.far.count++, item.card);
      } else if (item.far || Math.abs(ahead) <= 166) {
        // Recycle one world-space box per active model across the whole trail.
        const box = (this.bounds[this.detailed.length] ??= new T.Box3());
        box.copy(item.detail.geometry.boundingBox!).applyMatrix4(item.matrix);
        this.detailed.push(item);
      }
      if (Math.abs(ahead) < 66 && item.contact) this.contacts.setMatrixAt(this.contacts.count++, item.contact);
    }
    for (const mesh of this.decals) mesh.upload(true);
  }
}
