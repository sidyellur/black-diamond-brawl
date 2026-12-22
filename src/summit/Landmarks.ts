import * as T from 'three';
import { mulberry32 } from '../track/prng';
import { crag, footprint } from './CliffArt';
import { activeTrail, center, height, LENGTH, lips } from './course';
import { cabin, cabinGlass, farCabin, farTower, LANE, tower, TOWER_HEIGHT } from './LiftArt';
import { chalet, farChalet, fence, groomer, onlookers, smoke, timingHut } from './LodgeArt';
import { cliffMaterial, glassMaterial, type Point, propMaterial, propQuality, Shape, SNOW_FINISH } from './Surfaces';

const liftX = -28;
const lodges = [
  62, 241, 412, 599, 813, 957, 1137, 1362, 1538, 1716, 1850, 2058, 2276, 2507, 2726, 2903, 3033, 3070, 3112, 3167,
  3222, 3288, 3487, 3580
]
  .filter((d) => d < LENGTH)
  .map((d, i) => {
    const side = i % 2 ? -1 : 1;
    return { d, x: center(d) + side * 25, side };
  });

// Forest leaves room for the cable corridor, the approach to each chalet,
// and the fenced strips where people watch the start and the finish.
export function inClearing(x: number, d: number) {
  if (((d > 4 && d < 34) || (d > LENGTH - 46 && d < LENGTH + 14)) && Math.abs(x - center(d)) < 22) return true;
  if (activeTrail.id === 'ridge') return Math.abs(x - liftX) < 8;
  if (activeTrail.id === 'timber')
    return lodges.some((l) => d > l.d - 30 && d < l.d + 10 && Math.abs(x - l.x + 4 * l.side) < 14);
  return false;
}

type Placed = { d: number; matrix: T.Matrix4 };

/** Copies of one prop along the whole course. Only the stretch around the
 * rider is uploaded, and only when an item enters or leaves it. */
class Scatter {
  private first = -1;
  private end = -1;
  private split = -1;
  private from = -1;
  private readonly near: T.InstancedMesh;
  private readonly far?: T.InstancedMesh;
  constructor(
    root: T.Group,
    private readonly items: Placed[],
    material: T.Material,
    private readonly behind: number,
    private readonly ahead: number,
    geometry: T.BufferGeometry,
    distant?: T.BufferGeometry,
    private readonly detail = 0
  ) {
    items.sort((a, b) => a.d - b.d);
    let capacity = 1;
    for (let i = 0, j = 0; i < items.length; i++) {
      while (items[i].d - items[j].d > behind + ahead) j++;
      capacity = Math.max(capacity, i - j + 1);
    }
    const make = (g: T.BufferGeometry) => {
      const mesh = new T.InstancedMesh(g, material, capacity);
      mesh.instanceMatrix.setUsage(T.DynamicDrawUsage);
      mesh.visible = false;
      mesh.receiveShadow = true;
      root.add(mesh);
      return mesh;
    };
    this.near = make(geometry);
    this.near.castShadow = !material.transparent;
    if (distant) this.far = make(distant);
  }
  update(d: number) {
    const { items } = this;
    let first = 0;
    while (first < items.length && items[first].d < d - this.behind) first++;
    let end = first;
    while (end < items.length && items[end].d < d + this.ahead) end++;
    // Only the stretch within `detail` metres gets the full model.
    let near = first,
      split = this.far ? first : end;
    if (this.far && propQuality.tier !== 'low') {
      while (near < end && items[near].d < d - 30) near++;
      split = near;
      while (split < end && items[split].d < d + this.detail) split++;
    }
    if (first === this.first && end === this.end && split === this.split && near === this.from) return;
    this.first = first;
    this.end = end;
    this.split = split;
    this.from = near;
    this.fill(this.near, near, split, split, split);
    if (this.far) this.fill(this.far, first, near, split, end);
  }
  private fill(mesh: T.InstancedMesh, a: number, b: number, c: number, e: number) {
    mesh.count = 0;
    for (let i = a; i < b; i++) mesh.setMatrixAt(mesh.count++, this.items[i].matrix);
    for (let i = c; i < e; i++) mesh.setMatrixAt(mesh.count++, this.items[i].matrix);
    mesh.visible = mesh.count > 0;
    if (!mesh.visible) return;
    mesh.instanceMatrix.needsUpdate = true;
    mesh.computeBoundingSphere();
  }
}

// The snow mesh is coarse beyond the piste, so its surface can lie well
// above or below height(). Rest wide drifts on whichever is lower.
const COLUMNS = [16, 18, 20, 22, 25, 31, 40, 55];
function lowest(x: number, d: number) {
  const mid = center(d),
    u = x - mid,
    a = Math.abs(u),
    side = Math.sign(u);
  let i = 1;
  while (i < COLUMNS.length - 1 && COLUMNS[i] < a) i++;
  const p = COLUMNS[i - 1],
    q = COLUMNS[i],
    t = (a - p) / (q - p);
  const drawn = height(mid + side * p, d) * (1 - t) + height(mid + side * q, d) * t;
  return Math.min(height(x, d), a > p ? drawn : Infinity);
}

/** Snow banked up against walls and footings, shaped to the slope. */
class Drifts {
  readonly mesh: T.Mesh;
  private readonly shape = new Shape();
  private readonly spans: { d: number; end: number }[] = [];
  constructor(root: T.Group, sites: { d: number; ring: (out: number) => [x: number, z: number][]; rise: number }[]) {
    const { shape } = this;
    shape.use(SNOW_FINISH);
    for (const { d, ring, rise } of sites.sort((a, b) => a.d - b.d)) {
      const level = (out: number, lift: number): Point[] =>
        ring(out).map(([x, z], i) => [
          x,
          lowest(x, -z) + lift + (lift > 0 ? rise * (0.24 * Math.sin(i * 1.3 + d) + 0.13 * Math.sin(i * 2.9 + d * 2)) : 0),
          z
        ]);
      shape.sheet([level(3.4 * rise, -0.75), level(2.1 * rise, 0.06), level(1.2 * rise, 0.34 * rise), level(0.45 * rise, 0.7 * rise), level(-0.12, 0.82 * rise)], true);
      this.spans.push({ d, end: shape.triangles * 3 });
    }
    this.mesh = new T.Mesh(shape.geometry(), propMaterial());
    this.mesh.receiveShadow = true;
    this.mesh.frustumCulled = false;
    root.add(this.mesh);
  }
  update(d: number) {
    let from = 0,
      to = 0;
    for (const span of this.spans) {
      if (span.d < d - 120) from = span.end;
      if (span.d < d + 170) to = span.end;
    }
    this.mesh.visible = to > from;
    this.mesh.geometry.setDrawRange(from, to - from);
  }
}

// Twin lanes with parabolic sag. Both the haul rope and vehicle grips
// sample this same curve so the cabins stay attached during a slow replay.
const span = 83,
  spacing = 51;
const towers = Array.from({ length: Math.ceil((LENGTH + 520) / span) + 1 }, (_, i) => {
  const d = i * span - 230;
  return { d, y: height(liftX, d) + TOWER_HEIGHT };
});
function cableY(d: number) {
  const i = Math.min(towers.length - 2, Math.max(0, Math.floor((d - towers[0].d) / span)));
  const t = (d - towers[i].d) / span;
  return towers[i].y * (1 - t) + towers[i + 1].y * t - 7 * t * (1 - t);
}

const ROPE_STEPS = 12;
/** Vertices store the rope's centre. The shader adds the radius and never
 * lets it drop below about a pixel, so the line doesn't break up far away. */
function rope() {
  const position: number[] = [],
    normal: number[] = [],
    index: number[] = [];
  const total = (towers.length - 1) * ROPE_STEPS;
  for (let i = 0; i <= total; i++) {
    const d = towers[0].d + (i * span) / ROPE_STEPS;
    for (const f of [-1, 1]) {
      for (let k = 0; k < 4; k++) {
        const t = (k * Math.PI) / 2;
        position.push(liftX + f * LANE, cableY(d), -d);
        normal.push(Math.cos(t), Math.sin(t), 0);
      }
      if (i === total) continue;
      const base = i * 8 + (f > 0 ? 4 : 0);
      for (let k = 0; k < 4; k++) {
        const a = base + k,
          b = base + ((k + 1) % 4);
        index.push(a, b, b + 8, a, b + 8, a + 8);
      }
    }
  }
  const g = new T.BufferGeometry();
  g.setAttribute('position', new T.Float32BufferAttribute(position, 3));
  g.setAttribute('normal', new T.Float32BufferAttribute(normal, 3));
  g.setIndex(index);
  const material = new T.MeshStandardMaterial({ color: 0x262b2f, roughness: 0.55, metalness: 0.5 });
  material.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader.replace(
      '#include <begin_vertex>',
      `#include <begin_vertex>
      float away = distance(cameraPosition, (modelMatrix * vec4(position, 1.)).xyz);
      transformed += normal * max(.032, away * .0006);`
    );
  };
  material.customProgramCacheKey = () => 'summit-rope';
  const mesh = new T.Mesh(g, material);
  mesh.frustumCulled = false;
  return mesh;
}

/** Stands a prop on the slope, leaning with the ground it rests on. */
function stand(d: number, u: number, yaw: number, lean = 0, sink = 0): Placed {
  const x = center(d) + u,
    y = height(x, d);
  const up = new T.Vector3((height(x - 2.5, d) - height(x + 2.5, d)) / 5, 1, (height(x, d + 2.5) - height(x, d - 2.5)) / 5)
    .normalize();
  up.lerp(new T.Vector3(0, 1, 0), 1 - lean).normalize();
  const q = new T.Quaternion()
    .setFromUnitVectors(new T.Vector3(0, 1, 0), up)
    .multiply(new T.Quaternion().setFromAxisAngle(new T.Vector3(0, 1, 0), yaw));
  return { d, matrix: new T.Matrix4().compose(new T.Vector3(x, y - sink, -d), q, new T.Vector3(1, 1, 1)) };
}

const BAY = 2.4;
function fenceLine(out: Placed[], from: number, to: number, u: number) {
  for (let d = from; d < to; d += BAY) {
    const x = center(d) + u,
      y = height(x, d);
    const x1 = center(d + BAY) + u,
      y1 = height(x1, d + BAY);
    // Shear each bay along the snow: posts stay plumb and the nets meet.
    const along = new T.Vector3((x1 - x) / BAY, (y1 - y) / BAY, -1);
    out.push({
      d,
      matrix: new T.Matrix4()
        .makeBasis(along, new T.Vector3(0, 1, 0), new T.Vector3(1, 0, along.x).normalize())
        .setPosition(x, y, -d)
    });
  }
}

/** Fencing, spectators and machinery. Everything stands at |u| > 15. */
function trackside(root: T.Group) {
  const nets: Placed[] = [],
    people: Placed[] = [],
    cats: Placed[] = [];
  const rand = mulberry32(60217);
  for (const side of [-1, 1]) {
    fenceLine(nets, 7, 31, side * 15.7);
    fenceLine(nets, LENGTH - 42, LENGTH + 10, side * 15.7);
    for (const d of [15, 24]) people.push(stand(d + rand() * 3, side * (17.3 + rand()), side * -1.1 + rand() * 0.5, 0, 0.05));
    for (let i = 0; i < 6; i++)
      people.push(stand(LENGTH - 33 + i * 6.4 + rand() * 2, side * (17.1 + rand() * 1.2), side * -1.2 + rand() * 0.8, 0, 0.05));
  }
  // Elsewhere, a short run of netting guards the outside of each big bend.
  for (let d = 130; d < LENGTH - 120; d += 24) {
    const bend = center(d + 16) - 2 * center(d) + center(d - 16);
    if (Math.abs(bend) < 1.5 || lips.some((l) => d > l.d - 30 && d < l.d + 40)) continue;
    fenceLine(nets, d - 12, d + 12, -Math.sign(bend) * 15.9);
    d += 90;
  }
  if (activeTrail.id === 'timber')
    lodges.forEach((l, i) => {
      if (i % 3 === 0 && l.d < LENGTH - 60) cats.push(stand(l.d - 15, l.side * 21.6, 0.5 * l.side + (i % 2 ? Math.PI : 0), 1, 0.14));
    });
  // Timber's last lodge already fills this spot.
  if (activeTrail.id !== 'timber') cats.push(stand(LENGTH - 22, -23.5, 0.35, 0.75, 0.2));
  const net = fence();
  return [
    new Scatter(root, nets, net.material, 40, 190, net.geometry),
    new Scatter(root, people, propMaterial(), 60, 130, onlookers()),
    new Scatter(root, cats, propMaterial(), 60, 190, groomer()),
    new Scatter(root, [stand(LENGTH + 4, 20, -0.42, 0, 0.1)], propMaterial(), 60, 200, timingHut())
  ];
}

const circle = (x: number, z: number, r: number, n = 14) => (out: number) =>
  Array.from({ length: n }, (_, i): [number, number] => {
    const t = (i / n) * Math.PI * 2;
    return [x + Math.cos(t) * (r + out), z - Math.sin(t) * (r + out)];
  });

/** A rounded rectangle around a building that stands at an angle. */
const walls = (x: number, z: number, w: number, l: number, yaw: number) => (out: number) =>
  Array.from({ length: 28 }, (_, i): [number, number] => {
    const t = ((i + 0.5) / 28) * Math.PI * 2;
    const c = Math.cos(t),
      s = -Math.sin(t);
    const u = Math.sign(c) * Math.abs(c) ** 0.4 * (w + out),
      v = Math.sign(s) * Math.abs(s) ** 0.4 * (l + out);
    return [x + u * Math.cos(yaw) + v * Math.sin(yaw), z - u * Math.sin(yaw) + v * Math.cos(yaw)];
  });

const SECTION = 85;

/** Holds the crags whose shadows can reach the piste first in the buffer,
 * so the shadow pass draws those and skips the rest of the valley wall. */
class CragBatch extends T.InstancedMesh {
  casters = 0;
  private total = 0;
  override onBeforeShadow() {
    this.total = this.count;
    this.count = this.casters;
  }
  override onAfterShadow() {
    this.count = this.total;
  }
}
type CliffSection = { group: T.Group; batches: { mesh: T.InstancedMesh; near: T.BufferGeometry; far: T.BufferGeometry }[] };
function icefall(root: T.Group) {
  const rand = mulberry32(3751);
  const mat = cliffMaterial();
  // Three rock walls and two ice towers, each with a lighter distant twin.
  const variants = [false, false, false, true, true].map((ice, i) => {
    const near = crag(407 + i * 31, ice, true);
    return { near, far: crag(407 + i * 31, ice, false), radius: footprint(near) };
  });
  const sections: CliffSection[] = [];
  const o = new T.Object3D();
  // Meshes are split by valley section for frustum culling on mobile.
  for (let d = -48; d < LENGTH + 125; d += SECTION) {
    const group = new T.Group();
    const batches = variants.map(({ near, far }) => {
      return { mesh: new CragBatch(near, mat, 26), near, far, lit: [] as T.Matrix4[], casting: [] as T.Matrix4[] };
    });
    for (const side of [-1, 1]) {
      const density = Math.cos(d * 0.013 + side * 2.34);
      for (let i = 0; i < 13; i++) {
        const near = i % 3 === 0;
        if (near && rand() > density + 0.42) continue;
        const v = d + rand() * SECTION;
        const size = near ? 4 + rand() * 6 : 11 + rand() * 18;
        const offset = near ? 23 + rand() * 6 : 38 + rand() * 32;
        o.rotation.set((rand() - 0.5) * 0.12, Math.PI * (0.5 + Math.floor(rand() * 2)) + (rand() - 0.5) * 1.1, (rand() - 0.5) * 0.12);
        o.scale.set(size * 1.2, size * (0.5 + rand() * 0.4), size * (0.95 + rand() * 0.3));
        const index = rand() < (near ? 0.62 : 0.3) ? 3 + Math.floor(rand() * 2) : Math.floor(rand() * 3);
        // Reserve clearance even on the sharpest bend (|dx/dd| < 0.6).
        const width = 1.17 * size * 1.25 * variants[index].radius;
        const crowd = v < 40 || (v > LENGTH - 60 && v < LENGTH + 24);
        const u = Math.max(offset, (crowd ? 30 : 17) + width);
        const mid = center(v) + side * u;
        o.position.set(mid, height(mid, v), -v);
        o.updateMatrix();
        // The sun stands down the hill to the left, so only the left wall
        // throws its shadow towards the riders.
        const reach = variants[index].radius * size * 1.2 + (side < 0 ? size * 0.9 : 0);
        batches[index][u - reach < 24 ? 'casting' : 'lit'].push(o.matrix.clone());
      }
    }
    for (const { mesh, lit, casting } of batches) {
      [...casting, ...lit].forEach((m, i) => mesh.setMatrixAt(i, m));
      mesh.count = casting.length + lit.length;
      mesh.casters = casting.length;
      mesh.castShadow = casting.length > 0;
      mesh.receiveShadow = true;
    }
    const used = batches.filter(({ mesh }) => mesh.count);
    for (const { mesh } of used) group.add(mesh);
    root.add(group);
    sections.push({ group, batches: used });
  }
  return sections;
}

export class Landmarks {
  readonly root = new T.Group();
  private readonly scatters: Scatter[];
  private readonly drifts?: Drifts;
  private readonly cabins: T.InstancedMesh[] = [];
  private readonly rope?: T.Mesh;
  private readonly smoke?: ReturnType<typeof smoke>;
  private readonly houses: { d: number; mesh: T.Mesh; near: T.BufferGeometry; far: T.BufferGeometry }[] = [];
  private readonly cliffs: CliffSection[] = [];
  private readonly dummy = new T.Object3D();
  constructor() {
    const material = propMaterial();
    this.scatters = trackside(this.root);
    const hut = { d: LENGTH + 4, ring: walls(center(LENGTH + 4) + 20, -LENGTH - 4, 1.6, 1.4, -0.42), rise: 0.55 };
    if (activeTrail.id === 'ridge') {
      this.scatters.push(
        new Scatter(
          this.root,
          towers.map(({ d, y }) => ({ d, matrix: new T.Matrix4().makeTranslation(liftX, y, -d) })),
          material,
          150,
          232,
          tower(),
          farTower(),
          75
        )
      );
      this.rope = rope();
      this.root.add(this.rope);
      // Near cabins, their windows, then the plain cabins further off.
      for (const [g, m, n] of [
        [cabin(), material, 10],
        [cabinGlass(), glassMaterial(), 10],
        [farCabin(), material, 20]
      ] as const) {
        const mesh = new T.InstancedMesh(g, m, n);
        mesh.instanceMatrix.setUsage(T.DynamicDrawUsage);
        mesh.frustumCulled = false;
        mesh.castShadow = !this.cabins.length;
        this.cabins.push(mesh);
        this.root.add(mesh);
      }
      this.drifts = new Drifts(this.root, [hut, ...towers.map(({ d }) => ({ d, ring: circle(liftX, -d, 0.7), rise: 0.8 }))]);
    } else if (activeTrail.id === 'timber') {
      const models = [0, 1].map((v) => ({ near: chalet(v), far: farChalet(v) }));
      const sites = lodges.map(({ x, d, side }, i) => {
        const model = models[(i >> 1) % 2];
        const mesh = new T.Mesh(model.far, material);
        mesh.position.set(x, height(x, d), -d);
        mesh.rotation.y = -side * 0.52;
        mesh.castShadow = mesh.receiveShadow = true;
        this.root.add(mesh);
        this.houses.push({ d, mesh, ...model });
        mesh.updateMatrix();
        return { d, matrix: mesh.matrix, variant: (i >> 1) % 2, ring: walls(x, -d, 4.4, 3.4, -side * 0.52), rise: 0.75 };
      });
      this.smoke = smoke(sites);
      this.root.add(this.smoke);
      this.drifts = new Drifts(this.root, [hut, ...sites]);
    } else {
      this.cliffs = icefall(this.root);
      this.drifts = new Drifts(this.root, [hut]);
    }
    this.update(0, 0, true);
  }
  update(d: number, time: number, reduced: boolean) {
    for (const s of this.scatters) s.update(d);
    this.drifts?.update(d);
    const low = propQuality.tier === 'low';
    for (const house of this.houses) {
      const gap = house.d - d;
      house.mesh.visible = Math.abs(gap) < 280;
      house.mesh.geometry = !low && gap > -30 && gap < 75 ? house.near : house.far;
    }
    if (this.smoke) this.smoke.material.uniforms.drift.value = reduced ? 0 : 1;
    for (let i = 0; i < this.cliffs.length; i++) {
      const gap = i * SECTION - 5 - d;
      const { group, batches } = this.cliffs[i];
      group.visible = Math.abs(gap) < 280;
      const near = !low && gap > -36 && gap < 52;
      for (const b of batches) b.mesh.geometry = near ? b.near : b.far;
    }
    if (this.rope) this.ride(d, time, reduced, low);
  }
  private ride(d: number, time: number, reduced: boolean, low: boolean) {
    const from = Math.max(0, Math.floor(((d - 230 - towers[0].d) / span) * ROPE_STEPS));
    this.rope!.geometry.setDrawRange(from * 48, Math.ceil((470 / span) * ROPE_STEPS) * 48);
    const [near, glass, far] = this.cabins;
    const obj = this.dummy;
    near.count = far.count = 0;
    for (const f of [-1, 1]) {
      const phase = (reduced ? 0 : time * 4.6 * f) + (f > 0 ? 43 : 14);
      const first = Math.ceil((d - 225 - phase) / spacing) * spacing + phase;
      for (let u = first; u < d + 225; u += spacing) {
        obj.position.set(liftX + f * LANE, cableY(u), -u);
        // Each cabin hangs plumb and swings on its own slow period.
        const id = Math.round((u - phase) / spacing) * 1.7 + f;
        const swing = reduced ? 0 : 0.026 * Math.sin(time * 0.93 + id) + 0.012 * Math.sin(time * 1.71 + id * 2.3);
        const nod = reduced ? 0 : 0.021 * Math.sin(time * 1.18 + id * 1.9);
        // The hanger bows away from the towers on both lanes.
        obj.rotation.set(nod, f > 0 ? 0 : Math.PI, swing, 'YXZ');
        obj.updateMatrix();
        const mesh = !low && u > d - 25 && u < d + 85 && near.count < near.instanceMatrix.count ? near : far;
        if (mesh === near) glass.setMatrixAt(near.count, obj.matrix);
        mesh.setMatrixAt(mesh.count++, obj.matrix);
      }
    }
    glass.count = near.count;
    for (const mesh of this.cabins) {
      mesh.visible = mesh.count > 0;
      mesh.instanceMatrix.needsUpdate = true;
    }
  }
}
