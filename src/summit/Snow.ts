import * as T from 'three';
import { center, gates, height, LENGTH, lips } from './course';
import { lightUniforms } from './Light';
import { pickTier, type Tier } from './Quality';
import { groundMaterial } from './SnowMaterial';

function ground(root: T.Group, mat: T.Material) {
  // Concentrate triangles where a board can actually touch the snow.
  const xs = [-86, -80, -75, -55, -40, -31, -25, -22, -20];
  for (let i = -36; i <= 36; i++) xs.push(i * 0.5);
  xs.push(20, 22, 25, 31, 40, 55, 75, 80, 86);
  // Stream a window of 60 m patches. A replay or finish orbit can see
  // 232 m on either side. Nine slots cover that span including partial
  // patches at the ends. The active run never allocates new geometry.
  const cols = xs.length,
    rowCount = 81;
  function rows(step: number) {
    const indices: number[] = [];
    for (let j = step; j < rowCount; j += step)
      for (let i = 1; i < cols; i++) {
        const k = j * cols + i,
          prev = k - step * cols;
        indices.push(prev - 1, prev, k, prev - 1, k, k - 1);
      }
    return new T.Uint16BufferAttribute(indices, 1);
  }
  const nearIndex = rows(1),
    farIndex = rows(4);
  const attribute = (size: number) =>
    new T.BufferAttribute(new Float32Array(cols * rowCount * size), size).setUsage(T.DynamicDrawUsage);
  const slots = Array.from({ length: 9 }, () => {
    const near = new T.BufferGeometry().setIndex(nearIndex);
    const far = new T.BufferGeometry().setIndex(farIndex);
    const position = attribute(3),
      uv = attribute(2);
    // Metres across and along the patch. They never change as slots move,
    // and small numbers keep the relief steady kilometres down the run.
    for (let j = 0, k = 0; j < rowCount; j++) for (let i = 0; i < cols; i++) uv.setXY(k++, xs[i], j * 0.75);
    for (const geometry of [near, far]) {
      geometry.setAttribute('position', position);
      geometry.setAttribute('uv', uv);
    }
    const normal = attribute(3);
    near.setAttribute('normal', normal);
    far.setAttribute('normal', normal);
    const mesh = new T.Mesh(near, mat);
    mesh.receiveShadow = true;
    root.add(mesh);
    return { mesh, near, far, position, normal, start: -Infinity, row: 0 };
  });
  // Match computeVertexNormals' area weighting and triangle order, but only
  // process newly built strips. The final row still needs faces from the
  // next batch, so leave it unnormalized until that batch is available.
  const cb = new T.Vector3(),
    ab = new T.Vector3();
  function normals(slot: (typeof slots)[number], end: number) {
    const p = slot.position.array,
      n = slot.normal.array;
    n.fill(0, slot.row * cols * 3, end * cols * 3);
    const start = Math.max(0, slot.row - 1);
    const stride = (cols - 1) * 6;
    const ix = nearIndex.array;
    for (let i = start * stride; i < (end - 1) * stride; i += 3) {
      const a = ix[i] * 3,
        b = ix[i + 1] * 3,
        c = ix[i + 2] * 3;
      cb.set(p[c] - p[b], p[c + 1] - p[b + 1], p[c + 2] - p[b + 2]);
      ab.set(p[a] - p[b], p[a + 1] - p[b + 1], p[a + 2] - p[b + 2]);
      cb.cross(ab);
      for (let j = i; j < i + 3; j++) {
        const v = ix[j] * 3;
        n[v] += cb.x;
        n[v + 1] += cb.y;
        n[v + 2] += cb.z;
      }
    }
    const limit = (end === rowCount ? end : end - 1) * cols * 3;
    for (let v = start * cols * 3; v < limit; v += 3) cb.fromArray(n, v).normalize().toArray(n, v);
  }
  function populate(slot: (typeof slots)[number], start: number, budget: number) {
    if (slot.start !== start) {
      slot.start = start;
      slot.row = 0;
    }
    if (slot.row === rowCount) return;
    const { position, near, far } = slot;
    const end = Math.min(rowCount, slot.row + budget);
    for (let j = slot.row; j < end; j++) {
      const d = start + j * 0.75,
        mid = center(d);
      for (let i = 0; i < cols; i++) {
        const x = xs[i] + mid;
        position.setXYZ(j * cols + i, x, height(x, d), -d);
      }
    }
    normals(slot, end);
    slot.row = end;
    if (end < rowCount) return;
    position.needsUpdate = slot.normal.needsUpdate = true;
    near.computeBoundingSphere();
    far.boundingSphere = near.boundingSphere;
  }
  return (d: number, rear: number) => {
    for (const slot of slots) slot.mesh.visible = false;
    const first = Math.max(-1, Math.floor((d - rear) / 60));
    let i = first;
    for (; i * 60 < d + 232; i++) {
      const slot = slots[(i + 1) % slots.length];
      const start = i * 60,
        distance = start - d;
      // Starts, restarts and replay seeks can jump to any part of the run.
      populate(slot, start, rowCount);
      slot.mesh.visible = true;
      slot.mesh.geometry = distance < 51 && distance > -100 ? slot.near : slot.far;
    }
    // Build the next patch entirely offscreen. Even at the 31 m/s speed cap
    // and 100 ms frame clamp there are at least 19 frames per 60 m. Reserve
    // all visible slots when looking uphill during a replay or finish orbit.
    if (i - first < slots.length && i * 60 < LENGTH + 232)
      populate(slots[(i + 1) % slots.length], i * 60, 5);
  };
}

const still = typeof matchMedia !== 'undefined' && matchMedia('(prefers-reduced-motion:reduce)').matches;

/** Lit nylon, billowing in the wind. It skips tone mapping, which would wash
 * race colours out to pastel, so it shades itself within display range.
 * The mounting angle tells which vertical edge is tied to a pole. Cloth
 * without an angle is a banner tied at both ends. */
function nylon(material: T.MeshBasicMaterial, glow = 0) {
  material.toneMapped = false;
  material.onBeforeCompile = (shader) => {
    shader.uniforms.windTime = lightUniforms.windTime;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>
        uniform float windTime;
        varying vec2 vFold;`)
      .replace('#include <begin_vertex>', `
        vec3 transformed = position;
        float turn = instanceMatrix[0].z;
        float side = abs(turn) < .001 ? 0. : sign(turn);
        float wide = length(instanceMatrix[0].xyz);
        // 0 at the pole, 1 at the free edge, or bellying between two poles.
        float loose = side == 0. ? 1. - 4. * position.x * position.x : .5 - side * position.x;
        float where = instanceMatrix[3].z * .37 + instanceMatrix[3].x * .61;
        float along = loose * wide * 5.2 + position.y * 2.3;
        float gust = .72 + .28 * sin(windTime * .9 + where);
        float a = along - windTime * 7.3 + where, b = along * 1.9 + position.y * 3.1 - windTime * 11.7 + where;
        float reach = min(wide, 1.3) * .19 * gust * (side == 0. ? .45 : loose) * float(${still ? 0.25 : 1});
        transformed.z += reach * (sin(a) + .35 * sin(b) + .4);
        transformed.x += side * reach * .22 * (1. + cos(a));
        vFold = vec2(reach * (cos(a) * 5.2 + cos(b) * 3.4), position.y);`);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec2 vFold;')
      .replace('#include <map_fragment>', `#include <map_fragment>
        // Folds turn towards and away from the sun, which also shines through.
        float fold = clamp(vFold.x * .62, -.5, .5);
        diffuseColor.rgb *= 1. + fold * .55 + .05 * vFold.y;
        diffuseColor.rgb += ${glow.toFixed(2)} * max(fold, 0.) * diffuseColor.rgb;`);
  };
  material.customProgramCacheKey = () => 'nylon-' + glow;
  return material;
}

function cloth(text: string, long = false, split = false) {
  const cv = document.createElement('canvas');
  cv.width = long ? 1024 : 128;
  cv.height = long ? 128 : 512;
  const c = cv.getContext('2d')!;
  const w = cv.width,
    h = cv.height;
  c.fillStyle = long || split ? '#0c1d33' : text.startsWith('AIR') ? '#0668ff' : '#ff4a08';
  c.fillRect(0, 0, w, h);
  c.fillStyle = split ? '#ffb01c' : long ? '#ff6a14' : '#fff4d7';
  for (const x of [0, w - 12]) c.fillRect(x, 0, 12, h);
  // Hem stitching and the straps that hold the cloth to its pole.
  c.fillStyle = 'rgba(5,16,32,.3)';
  if (!long) for (let y = 6; y < h; y += 14) for (const x of [13, w - 15]) c.fillRect(x, y, 2, 8);
  for (const y of long ? [] : [0, h / 2 - 5, h - 10]) c.fillRect(0, y, 12, 10);
  c.translate(w / 2, h / 2);
  if (!long) c.rotate(-Math.PI / 2);
  c.fillStyle = '#fff';
  c.font = 'italic 900 ' + (long ? 77 : 65) + 'px Arial';
  c.textAlign = 'center';
  c.textBaseline = 'middle';
  c.fillText(text, 0, 3, long ? 930 : 450);
  const map = new T.CanvasTexture(cv);
  map.colorSpace = T.SRGBColorSpace;
  map.anisotropy = 4;
  return nylon(new T.MeshBasicMaterial({ map, side: T.DoubleSide }), 0.3);
}

const FRONT = 144, ORBIT_REAR = 232;
type Marker = { d: number; matrix: T.Matrix4; cleared?: boolean };

// Keep one draw per visible material. The GPU buffers only need to hold
// the busiest window, including the uphill view in the finish orbit.
function markerBatch(root: T.Group, shape: T.BufferGeometry, parts: Marker[], material: T.Material, clear?: T.Material, shadow = false) {
  parts.sort((a, b) => a.d - b.d);
  let capacity = 0;
  for (let i = 0, j = 0; i < parts.length; i++) {
    while (parts[i].d - parts[j].d >= FRONT + ORBIT_REAR) j++;
    capacity = Math.max(capacity, i - j + 1);
  }
  const make = (mat: T.Material) => {
    const mesh = new T.InstancedMesh(shape, mat, capacity);
    mesh.instanceMatrix.setUsage(T.DynamicDrawUsage);
    mesh.visible = false;
    mesh.castShadow = shadow;
    root.add(mesh);
    return mesh;
  };
  const normal = make(material), passedFlags = clear && make(clear);
  const batches = passedFlags ? [normal, passedFlags] : [normal];
  let first = 0, end = 0;
  return (near: number, far: number, passed: Set<number>) => {
    // Both ends move backwards on restart, rewind or a switch into replay.
    const prevFirst = first, prevEnd = end;
    while (first && parts[first - 1].d > near) first--;
    while (first < parts.length && parts[first].d <= near) first++;
    while (end && parts[end - 1].d >= far) end--;
    while (end < parts.length && parts[end].d < far) end++;
    let changed = first !== prevFirst || end !== prevEnd;
    if (passedFlags) {
      for (let i = first; i < end; i++) {
        const part = parts[i], cleared = passed.has(part.d);
        if (part.cleared !== cleared) changed = true;
        part.cleared = cleared;
      }
    }
    if (!changed) return;
    for (const mesh of batches) mesh.count = 0;
    for (let i = first; i < end; i++) {
      const part = parts[i];
      const mesh = part.cleared && passedFlags ? passedFlags : normal;
      mesh.setMatrixAt(mesh.count++, part.matrix);
    }
    for (const mesh of batches) {
      mesh.visible = mesh.count > 0;
      mesh.boundingSphere = null;
      mesh.instanceMatrix.needsUpdate = mesh.visible;
    }
  };
}

export class Snow {
  readonly root = new T.Group();
  private readonly markers: ReturnType<typeof markerBatch>[] = [];
  private readonly updateGround: ReturnType<typeof ground>;
  constructor(tier: Tier = pickTier(false)) {
    this.updateGround = ground(this.root, groundMaterial(tier));
    const box = new T.BoxGeometry(), plane = new T.PlaneGeometry(1, 1, 5, 5), wide = new T.PlaneGeometry(1, 1, 28, 2);
    const posts: Marker[] = [], blue: Marker[] = [], orange: Marker[] = [], flags: Marker[] = [], jumps: Marker[] = [];
    const transform = new T.Object3D();
    const place = (parts: Marker[], d: number, x: number, y: number, w: number, h: number, l = 1, yaw = 0) => {
      transform.scale.set(w, h, l);
      transform.position.set(x, y, -d);
      transform.rotation.y = yaw;
      transform.updateMatrix();
      parts.push({ d, matrix: transform.matrix.clone() });
    };
    for (const g of gates) {
      for (const side of [-1, 1]) {
        const x = g.x + side * g.half,
          y = height(x, g.d);
        place(posts, g.d, x, y + 1.25, 0.065, 3, 0.065);
        place(flags, g.d, x + side * 0.28, y + 1.62, 0.54, 2.16, 1, side * 0.14);
        place(orange, g.d, x, y + 0.18, 0.13, 0.55, 0.13);
      }
    }
    // Low blue whiskers mark the boundary between packed snow and powder.
    for (let d = 8; d < LENGTH; d += 22) {
      for (const side of [-1, 1]) {
        const x = center(d) + side * 11.5,
          y = height(x, d);
        place(posts, d, x, y + 0.45, 0.06, 1.15, 0.06);
        place(blue, d, x, y + 0.93, 0.105, 0.43, 0.105);
      }
    }
    const edge = new T.Object3D();
    for (const lip of lips) {
      for (const side of [-1, 1]) {
        const x = lip.x + side * 3,
          y = height(x, lip.d);
        place(posts, lip.d, x, y + 1.2, 0.075, 3.55, 0.075);
        place(jumps, lip.d, x + side * 0.34, y + 1.65, 0.66, 2.5, 1, side * 0.1);
        for (let k = 0; k < 13; k++) {
          const d = lip.d - k * 0.75;
          const a = new T.Vector3(x, height(x, d) + 0.035, -d);
          const b = new T.Vector3(x, height(x, d - 0.75) + 0.035, 0.75 - d);
          edge.position.lerpVectors(a, b, 0.5);
          edge.scale.set(0.19, 0.028, a.distanceTo(b));
          edge.lookAt(b);
          edge.updateMatrix();
          blue.push({ d: lip.d, matrix: edge.matrix.clone() });
        }
      }
    }
    // Tall split pennants flank the groomer, well clear of both riding lines.
    for (let d = 1200; d < LENGTH; d += 1200) {
      const split: Marker[] = [];
      for (const side of [-1, 1]) {
        const x = center(d) + side * 14.8;
        const y = height(x, d);
        place(posts, d, x, y + 2.3, 0.115, 6.2, 0.115);
        place(split, d, x - side * 0.62, y + 2.9, 1.25, 5, 1, -side * 0.23);
      }
      this.markers.push(markerBatch(this.root, plane, split, cloth('SPLIT   0' + d / 1200, false, true)));
    }
    const x = center(LENGTH),
      y = height(x, LENGTH);
    for (const side of [-1, 1]) place(orange, LENGTH, x + side * 15, y + 3, 0.6, 11, 0.7);
    place(posts, LENGTH, x, y + 7, 30, 2.6, 0.65);
    const finish = [{ d: LENGTH, matrix: new T.Matrix4().makeScale(21, 2.5, 1).setPosition(x, y + 7, 0.5 - LENGTH) }];
    const clear = nylon(new T.MeshBasicMaterial({ color: 0x17dca6, side: T.DoubleSide }));
    this.markers.push(
      markerBatch(this.root, box, posts, new T.MeshStandardMaterial({ color: 0x14212b }), undefined, true),
      markerBatch(this.root, box, orange, new T.MeshBasicMaterial({ color: 0xff4d08, toneMapped: false })),
      markerBatch(this.root, box, blue, new T.MeshBasicMaterial({ color: 0x0a63f0, toneMapped: false })),
      markerBatch(this.root, plane, flags, cloth('◆  B D B'), clear, true),
      markerBatch(this.root, plane, jumps, cloth('AIR  ↑'), undefined, true),
      markerBatch(this.root, wide, finish, cloth('◆   FINISH   /   BLACK DIAMOND   ◆', true))
    );
  }
  update(d: number, passed: Set<number>, orbit: boolean) {
    const rear = orbit ? ORBIT_REAR : 12;
    this.updateGround(d, rear);
    for (const update of this.markers) update(d - rear, d + FRONT, passed);
  }
}
