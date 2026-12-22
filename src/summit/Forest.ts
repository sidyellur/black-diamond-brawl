import * as T from 'three';
import { activeTrail } from './course';
import { inClearing } from './Landmarks';
import { CARD_ANGLE, CARD_ASPECT, CARD_VIEWS, granite, SPECIES, spruce, treeCards } from './ForestArt';
import { BLEND, forestUniforms, rockMaterial, treeMaterial, treeShadowMaterial } from './ForestMaterials';
import { ATLAS_COLUMNS, ATLAS_ROWS, graniteTexture, mipChain, paintForest, randomSource, sheetTexture } from './ForestTextures';
import type { Tier } from './Quality';

type Hazard = { x: number; d: number; r: number; kind: 'rock' | 'tree' };
type Item = {
  d: number;
  changeAt: number;
  detail: ForestBatch;
  matrix: T.Matrix4;
  card?: T.Matrix4;
  cell: number;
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
  private readonly blend?: T.InstancedBufferAttribute;

  constructor(geometry: T.BufferGeometry, material: T.Material, capacity: number, blended = false) {
    super(geometry, material, capacity);
    if (!blended) return;
    this.blend = new T.InstancedBufferAttribute(new Float32Array(capacity * 2), 2).setUsage(T.DynamicDrawUsage);
    geometry.setAttribute('blend', this.blend);
  }

  /** Where a tree swaps between model and card, and its cell in the sheet.
   * For a rock the cell is one when it stands on the piste. */
  setBlend(index: number, changeAt: number, cell: number) {
    this.blend?.setXY(index, changeAt, cell);
  }

  // A view change need not change which instances are on screen. The
  // high-detail model matrices are immutable, unlike the rotating cards.
  appendStatic(matrix: T.Matrix4, changeAt: number, cell: number) {
    const index = this.count++;
    if (this.matrices[index] === matrix) return;
    this.matrices[index] = matrix;
    this.setMatrixAt(index, matrix);
    this.setBlend(index, changeAt, cell);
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
    if (!this.blend) return;
    this.blend.clearUpdateRanges();
    this.blend.addUpdateRange(0, this.count * 2);
    this.blend.needsUpdate = true;
  }
}

/** Soft contact shade in the colour that the snow has out of the sun. */
function shadeMap() {
  const size = 64;
  const data = new Uint8Array(size * size * 4);
  for (let j = 0, o = 0; j < size; j++) {
    for (let i = 0; i < size; i++, o += 4) {
      const r = Math.hypot(i - 31.5, j - 31.5) / 31.5;
      const fall = Math.max(0, 1 - r);
      data.set([58, 84, 126, 255 * (0.62 * fall * fall + 0.34 * Math.max(0, 1 - r * 2.7))], o);
    }
  }
  const map = new T.DataTexture(data, size, size);
  map.magFilter = map.minFilter = T.LinearFilter;
  map.colorSpace = T.SRGBColorSpace;
  map.needsUpdate = true;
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
  private readonly cards?: ForestBatch;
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
    length: number,
    tier: Tier = 'high'
  ) {
    this.root.name = 'Alpine forest';
    this.finishAt = length - 1;
    const rng = randomSource(974121);
    // Looks draw from their own stream, so art never moves a tree.
    const look = randomSource(55217);
    // The glacier is above the tree line. Skip the painting, the software
    // raster pass and the pine batches unless the layout needs a tree.
    const alpine = activeTrail.id === 'glacier';
    const trees =
      alpine && !hazards.some((h) => h.kind === 'tree') ? [] : SPECIES.map((species) => spruce(species, tier));
    const batch = (geometry: T.BufferGeometry, material: T.Material, count: number, shadow: boolean, blended = false) => {
      const mesh = new ForestBatch(geometry, material, count, blended);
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
    let pines: ForestBatch[] = [];
    if (trees.length) {
      const atlas = mipChain(paintForest(), ATLAS_COLUMNS, ATLAS_ROWS, 6);
      const sheets = treeCards(trees, atlas);
      const smooth = tier !== 'low';
      const branch = treeMaterial({ color: sheetTexture(atlas, 'color'), detail: sheetTexture(atlas, 'detail') }, 0, smooth);
      const far = treeMaterial({ color: sheetTexture(sheets, 'color'), detail: sheetTexture(sheets, 'detail') }, trees.length * CARD_VIEWS, smooth);
      const shade = treeShadowMaterial();
      pines = trees.map((tree) => {
        const mesh = batch(tree, branch, 128, true, true);
        mesh.customDepthMaterial = shade;
        return mesh;
      });
      // One draw covers every distant tree. The cell picks its picture. A
      // replay on Timber looks both ways and shows about 1500 of them.
      this.cards = batch(new T.PlaneGeometry(CARD_ASPECT, 1).translate(0, 0.5, 0), far, 1860, false, true);
    }
    const stone = rockMaterial(graniteTexture());
    const rocks = [4908, 3219, 937].map((seed) => batch(granite(seed, tier), stone, 210, true, true));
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
      const r = Math.floor(rng() * 3);
      let angle = rng() * Math.PI * 2;
      const width = tree ? scale * (0.88 + rng() * 0.32) : scale;
      const changeAt = hazard ? 74 : lateral < 30 ? 48 : lateral < 38 ? 41 : -Infinity;
      // Obstacles are always one of the two full spruces: a slender or a
      // broken tree would understate how much room to leave.
      const roll = look(),
        view = Math.floor(look() * CARD_VIEWS);
      const kind = hazard ? r % 2 : roll < 0.4 ? 0 : roll < 0.76 ? 1 : roll < 0.94 ? 2 : 3;
      if (tree) {
        // Turn the model so that, where it takes over from its card, the
        // rider sees it from the side that the card shows.
        const reach = Number.isFinite(changeAt) ? changeAt - 3 : 60;
        angle = view * CARD_ANGLE + Math.atan2(center(d - reach) - x, reach);
      }
      const matrix = new T.Matrix4().makeRotationY(angle);
      matrix.scale(new T.Vector3(width, scale, width)).setPosition(x, y, -d);
      const item: Item = {
        d,
        width,
        matrix,
        detail: tree ? pines[kind] : rocks[r],
        changeAt,
        cell: tree ? kind * CARD_VIEWS + view : Number(hazard)
      };
      if (tree) item.card = new T.Matrix4().makeScale(width, scale, width).setPosition(x, y, -d);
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
          let size = rock ? 0.92 + rng() * 2.95 : (6.5 + rng() * 8.7) * (deep ? 1.06 : 0.97);
          // Young trees fill the gaps between the grown ones.
          if (!rock && look() < 0.1) size *= 0.34 + 0.2 * look();
          plant(center(v) + sign * u, v, !rock, size, false);
        }
      }
    }
    this.items.sort((a, b) => a.d - b.d);
    this.update(0);
  }

  update(d: number, riderX?: number, replay = false, camera?: T.Camera, light?: T.DirectionalLight): void {
    const at = Math.floor(d);
    forestUniforms.riderDepth.value = d;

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
      if (!shadow || shadow.intersectsBox(this.bounds[i])) item.detail.appendStatic(item.matrix, item.changeAt, item.cell);
      else if (!camera || this.cameraView.intersectsBox(this.bounds[i])) this.cameraOnly.push(item);
    }
    for (const mesh of this.models) {
      mesh.casterCount = mesh.count;
      mesh.castShadow = !!mesh.casterCount;
    }
    for (const item of this.cameraOnly) item.detail.appendStatic(item.matrix, item.changeAt, item.cell);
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
      const away = Math.abs(ahead);
      // Both forms are drawn while they dissolve into each other. The extra
      // metre covers the rider's progress until the window next moves.
      if (item.card && this.cards && away > item.changeAt - BLEND - 1) {
        // Face each distant tree toward the rider even when the replay
        // camera swings around and looks back up the mountain.
        const e = item.card.elements;
        const dx = (riderX ?? 0) - e[12],
          dist = Math.max(1, Math.hypot(dx, ahead));
        e[0] = (item.width * ahead) / dist;
        e[2] = (-item.width * dx) / dist;
        e[8] = dx / dist;
        e[10] = ahead / dist;
        this.cards.setMatrixAt(this.cards.count, item.card);
        this.cards.setBlend(this.cards.count++, item.changeAt, item.cell);
      }
      if (away <= (item.card ? item.changeAt + 1 : 166)) {
        // Recycle one world-space box per active model across the whole trail.
        const box = (this.bounds[this.detailed.length] ??= new T.Box3());
        box.copy(item.detail.geometry.boundingBox!).applyMatrix4(item.matrix);
        this.detailed.push(item);
      }
      if (away < 66 && item.contact) this.contacts.setMatrixAt(this.contacts.count++, item.contact);
    }
    for (const mesh of this.decals) mesh.upload(true);
  }
}
