import * as T from 'three';
import { activeTrail, center, height, LENGTH } from './course';
import { mulberry32 } from '../track/prng';

type Point = [number, number, number];

// Merge the detail of each repeated prop into one vertex-coloured mesh.
class Shape {
  private vertices: number[] = [];
  private colors: number[] = [];
  private rgb = new T.Color();
  face(color: number, a: Point, b: Point, c: Point, d?: Point) {
    this.rgb.setHex(color);
    this.vertices.push(...a, ...b, ...c);
    if (d) this.vertices.push(...a, ...c, ...d);
    for (let i = 0; i < (d ? 6 : 3); i++) this.colors.push(this.rgb.r, this.rgb.g, this.rgb.b);
  }

  // Connect two horizontal cross sections in clockwise order, viewed from above.
  band(color: number, a: Point[], b: Point[]) {
    for (let i = 0; i < a.length; i++) {
      const n = (i + 1) % a.length;
      this.face(color, a[i], b[i], b[n], a[n]);
    }
  }
  box(color: number, x: number, y: number, z: number, w: number, h: number, l: number, roll = 0, pitch = 0) {
    const q = new T.Quaternion().setFromEuler(new T.Euler(pitch, 0, roll));
    const ring = (v: number) =>
      [
        [-1, -1],
        [1, -1],
        [1, 1],
        [-1, 1]
      ].map(([u, t]) => {
        const p = new T.Vector3((u * w) / 2, (v * h) / 2, (t * l) / 2).applyQuaternion(q);
        return [p.x + x, p.y + y, p.z + z] as Point;
      });
    const a = ring(-1),
      b = ring(1);
    this.band(color, a, b);
    this.face(color, a[0], a[1], a[2], a[3]);
    this.face(color, b[3], b[2], b[1], b[0]);
  }
  geometry() {
    const g = new T.BufferGeometry();
    g.setAttribute('position', new T.Float32BufferAttribute(this.vertices, 3));
    g.setAttribute('color', new T.Float32BufferAttribute(this.colors, 3));
    g.computeVertexNormals();
    return g;
  }
}

const snow = 0xf3faff,
  steel = 0x4c606f,
  dark = 0x182532;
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

// Forest leaves room for the cable corridor and the approach to each chalet.
export function inClearing(x: number, d: number) {
  if (activeTrail.id === 'ridge') return Math.abs(x - liftX) < 8;
  if (activeTrail.id === 'timber')
    return lodges.some((l) => d > l.d - 30 && d < l.d + 10 && Math.abs(x - l.x + 4 * l.side) < 14);
  return false;
}

function cabin() {
  const s = new Shape();
  const red = 0xda3322;
  const ring = (y: number, r: number): Point[] =>
    [
      [-0.78, -1],
      [0.78, -1],
      [1, -0.7],
      [1, 0.7],
      [0.78, 1],
      [-0.78, 1],
      [-1, 0.7],
      [-1, -0.7]
    ].map(([x, z]) => [x * r, y, z * r]);
  const base = ring(-3.5, 1.02),
    belt = ring(-2.82, 1.25),
    glass = ring(-2.71, 1.26),
    top = ring(-1.4, 1.14);
  s.band(red, base, belt);
  s.band(snow, belt, glass);
  s.band(0x152c42, glass, ring(-2.2, 1.245));
  s.band(0x406788, ring(-2.2, 1.245), top);
  s.band(red, top, ring(-1.2, 1.13));
  for (let i = 0; i < 8; i++) {
    const n = (i + 1) % 8;
    s.face(dark, base[i], base[n], [0, -3.5, 0]);
    s.face(snow, [0, -1.19, 0], top[n], top[i]);
  }
  for (const f of [-1, 1]) {
    s.box(dark, 0, -2.06, f * 1.21, 0.073, 1.33, 0.09, 0, -f * 0.09);
    s.box(dark, f * 1.21, -2.06, 0, 0.09, 1.33, 0.07, f * 0.09);
    s.box(steel, 0, -1.18, f * 0.62, 2.05, 0.12, 0.14);
    s.box(snow, 0, -3.06, f * 1.187, 0.84, 0.12, 0.07);
  }
  s.box(steel, 0, -0.56, 0, 0.17, 1.22, 0.18, -0.36);
  s.box(dark, 0.18, -0.04, 0, 0.29, 0.22, 0.85);
  return s.geometry();
}

// Twin lanes with parabolic sag. Both the suspension cable and vehicle grips
// sample this same curve so the cabins stay attached during a slow replay.
const span = 83,
  spacing = 51;
const towers = Array.from({ length: Math.ceil((LENGTH + 520) / span) + 1 }, (_, i) => {
  const d = i * span - 230;
  return { d, y: height(liftX, d) + 14 };
});
function cableY(d: number) {
  const i = Math.min(towers.length - 2, Math.max(0, Math.floor((d - towers[0].d) / span)));
  const t = (d - towers[i].d) / span;
  return towers[i].y * (1 - t) + towers[i + 1].y * t - 5 * t * (1 - t);
}
function lift() {
  const s = new Shape();
  for (const { d, y } of towers) {
    s.box(0x727f8a, liftX, y - 7.8, -d, 0.58, 14.9, 0.67);
    s.box(steel, liftX, y - 0.5, -d, 7.7, 0.43, 0.62);
    s.box(snow, liftX, y - 0.24, -d, 7.7, 0.14, 0.63);
    s.box(0x344657, liftX, y - 13, -d, 1.46, 4.5, 1.56);
    s.box(snow, liftX, y - 10.64, -d, 1.52, 0.18, 1.62);
    s.box(0xc74e22, liftX, y - 11.15, -d, 1.51, 0.35, 1.6);
    s.box(steel, liftX, y - 2.8, -d, 0.72, 0.21, 0.84);
    s.box(steel, liftX, y - 7, -d, 0.72, 0.21, 0.84);
    for (const f of [-1, 1]) {
      const x = liftX + f * 3;
      s.box(steel, liftX + f * 1.1, y - 1.55, -d, 0.24, 3.04, 0.27, -f * 0.8);
      s.box(dark, x, y - 0.16, -d, 0.38, 0.24, 2.55);
      if (d === towers[towers.length - 1].d) continue;
      const length = span / 10;
      for (let j = 0; j < 10; j++) {
        const a = d + j * length,
          ya = cableY(a),
          yb = cableY(a + length);
        s.box(
          dark,
          x,
          (ya + yb) * 0.5,
          -a - length * 0.5,
          0.075,
          0.075,
          Math.hypot(length, ya - yb),
          0,
          Math.atan2(yb - ya, length)
        );
      }
    }
  }
  return s.geometry();
}

function chalet() {
  const s = new Shape();
  s.box(0x777372, 0, -1.45, 0, 8.96, 7.1, 6.96);
  for (let i = 0; i < 11; i++) {
    s.box(i % 2 ? 0x6e402c : 0x875435, 0, 2.08 + i * 0.308, 0, 9.17, 0.29, 7.1);
  }
  s.box(0x794329, 0, 3.7, 0, 9, 3.6, 7);
  s.box(0x493128, 2.9, 5.75, -0.3, 0.85, 4.1, 0.92);
  s.box(snow, 2.9, 7.9, -0.3, 1.05, 0.24, 1.08);
  for (const side of [-1, 1]) {
    // Deep eaves with timber rafters, a log balcony and warm lit windows.
    const roll = -side * 0.437;
    s.box(0x49291d, side * 2.59, 6.1, 0, 5.86, 0.42, 9.45, roll);
    s.box(snow, side * 2.59, 6.63, 0, 5.86, 0.75, 9.5, roll);
    s.face(0x673b27, [-4.5 * side, 5.4, 3.5 * side], [4.5 * side, 5.4, 3.5 * side], [0, 7.35, 3.5 * side]);
    s.box(0x47281a, 0, 2.3, 4.02 * side, 9.35, 0.26, 1.3);
    s.box(0x35251d, 0, 0.7, 3.49 * side, 1.97, 2.92, 0.23);
    s.box(0x79401c, 0, 0.54, 3.63 * side, 1.58, 2.84, 0.11);
    for (const x of [-3, 3]) {
      s.box(dark, x, 1.16, 3.49 * side, 1.76, 1.36, 0.23);
      s.box(0xf7a75a, x, 1.16, 3.62 * side, 1.59, 1.14, 0.09);
      s.box(0x51301e, x, 1.16, 3.69 * side, 0.14, 1.24, 0.12);
    }
    s.box(snow, 0, 3.32, 4.62 * side, 9.35, 0.18, 0.24);
    s.box(0x52321d, 0, 3.1, 4.62 * side, 9.35, 0.27, 0.2);
    for (const x of [-4.35, -1.53, 1.53, 4.35]) {
      s.box(0x553220, x, 3.92, side * 3.56, 0.24, 3.5, 0.3);
      s.box(0x46271c, x, 1.3, side * 3.91, 0.28, 2.1, 0.26, 0, side * 0.45);
    }
    s.box(0x4d3226, 0, 5.32, side * 3.72, 9.43, 0.24, 0.33);
    s.box(0x51301e, 0, 6.35, side * 3.74, 0.3, 1.92, 0.35);
    s.box(0xf5c077, 0, 6.1, side * 3.8, 0.78, 0.74, 0.24, Math.PI / 4);
    s.box(0x4d3226, 0, 6.1, side * 3.94, 0.084, 0.98, 0.1);
    for (let i = -4; i <= 4; i++) s.box(0x4d3226, i, 2.79, 4.62 * side, 0.15, 1.1, 0.15);
    for (const i of [-3, 0, 3]) {
      s.box(dark, i, 3.96, 3.55 * side, 1.95, 2, 0.15);
      s.box(0xffaf44, i, 3.96, 3.64 * side, 1.68, 1.69, 0.08);
      s.box(0xffd981, i, 4.54, 3.69 * side, 1.63, 0.49, 0.04);
      s.box(0x5a3221, i, 3.96, 3.71 * side, 0.13, 1.9, 0.1);
      s.box(0x5a3221, i, 4.26, 3.71 * side, 1.83, 0.13, 0.1);
    }
  }
  return s.geometry();
}

// Thin bands of sediment, vertical fractures and chips on the ice faces.
function strata() {
  const cv = document.createElement('canvas');
  cv.width = cv.height = 512;
  const c = cv.getContext('2d')!;
  const rand = mulberry32(283);
  // Fractures and ridged, stratified detail baked once into a tiling map.
  const noise = new Float32Array(64 * 64);
  for (let i = 0; i < noise.length; i++) noise[i] = rand();
  const sample = (x: number, y: number, w: number, h = w) => {
    const i = Math.floor(x),
      j = Math.floor(y),
      f = x - i,
      t = y - j;
    const v = (u: number, v: number) => noise[(u & (w - 1)) + 64 * (v & (h - 1))];
    return (v(i, j) * (1 - f) + v(i + 1, j) * f) * (1 - t) + (v(i, j + 1) * (1 - f) + v(i + 1, j + 1) * f) * t;
  };
  const pixels = c.createImageData(512, 512);
  for (let y = 0; y < 512; y++)
    for (let x = 0; x < 512; x++) {
      const u = x / 512,
        v = y / 512;
      const drift = sample(4 * u, 4 * v, 4) * 0.13 + sample(32 * u, 32 * v, 32) * 0.018;
      const bands = sample(8 * u, 64 * (v + drift), 8, 64);
      const erosion = sample(32 * (u + drift), 8 * v, 32, 8);
      const ridges = sample(64 * (u + drift), 32 * v, 64, 32);
      const k = 4 * (x + 512 * y);
      const l = 164 + 40 * bands + 41 * erosion + 59 * Math.abs(2 * ridges - 1) + 34 * (rand() - 0.5);
      pixels.data[k] = l - 12;
      pixels.data[k + 1] = l + 3;
      pixels.data[k + 2] = l + 10;
      pixels.data[k + 3] = 255;
    }
  c.putImageData(pixels, 0, 0);
  for (let i = 0; i < 200; i++) {
    const z = rand() * 512;
    c.beginPath();
    for (let x = 0; x <= 512; x += 16)
      c.lineTo(x, z + 8 * Math.sin(x * 0.012) + 4 * Math.sin(x * 0.037 + z * 0.009) + rand() * 2);
    c.strokeStyle = i % 3 ? '#ffffff37' : '#053b651a';
    c.lineWidth = rand() * 3;
    c.stroke();
  }
  for (let i = 0; i < 320; i++) {
    let x = rand() * 512;
    const y = rand() * 512;
    c.beginPath();
    for (let j = 0; j < 10; j++) {
      x += rand() * 11 - 5;
      c.lineTo(x, y + 9 * j);
    }
    c.lineWidth = 2 + rand() * 7;
    c.strokeStyle = '#00427552';
    c.stroke();
    c.translate(2, 0);
    c.lineWidth = 3;
    c.strokeStyle = '#ffffffd0';
    c.stroke();
    c.translate(-2, 0);
  }
  const tex = new T.CanvasTexture(cv);
  tex.wrapS = tex.wrapT = T.RepeatWrapping;
  tex.colorSpace = T.SRGBColorSpace;
  return tex;
}

type Random = () => number;
function serac(rand: Random, rock: boolean) {
  const s = new Shape();
  for (let j = 0; j < 3; j++) {
    const n = 11,
      dir = rand() * 6.28;
    const edge = Array.from({ length: n }, (_, i) => {
      const t = (i * 2 * Math.PI) / n + dir;
      const radius = 0.14 + rand() * 0.24;
      return { x: radius * Math.sin(t), z: -radius * Math.cos(t), chip: rand() * 0.27 };
    });
    const h = j === 0 ? 1 : 0.47 + rand() * 0.47;
    const dx = (rand() - 0.5) * 0.43,
      dz = (rand() - 0.5) * 0.32;
    const level = (y: number, r: number) =>
      edge.map(({ x, z, chip }) => {
        return [
          x * r + dx * y + (j === 1 ? 0.27 : j === 2 ? -0.28 : 0),
          h * y - chip * y * 0.87,
          z * r + dz * y
        ] as Point;
      });
    const a = level(-0.78, 1.47),
      b = level(0.29, 1.17),
      c = level(0.78, 0.88),
      d = level(1, 0.82);
    s.band(rock ? 0x818491 : 0x85d5eb, a, b);
    s.band(rock ? 0x9096a0 : 0x93def3, b, c);
    s.band(rock ? 0xdbe1ed : 0xcaf5fc, c, d);
    const cap: Point = [dx + (j === 1 ? 0.27 : j === 2 ? -0.28 : 0), h + 0.08, dz];
    for (let i = 0; i < n; i++) s.face(snow, cap, d[(i + 1) % n], d[i]);
  }
  const g = s.geometry(),
    p = g.attributes.position,
    rgb = g.attributes.color;
  const uv = [];
  const cool = new T.Color(),
    white = new T.Color(snow),
    deep = new T.Color(rock ? 0x465161 : 0x3994b4);
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i),
      y = p.getY(i),
      z = p.getZ(i);
    const normal = g.attributes.normal;
    // Project each facet along its dominant axis to avoid stretched crevices.
    const horizontal = Math.abs(normal.getX(i)) > Math.abs(normal.getZ(i)) ? z : x;
    uv.push(horizontal * 1.5, Math.abs(normal.getY(i)) > 0.8 ? x + z : y * 1.34 + x * 0.08);
    // Blue absorption in recesses. Snow clings to upward-facing ledges.
    const amount = Math.max(0, Math.min(1, 0.85 - y * 1.04 + z * 0.32));
    const light = Math.max(0, g.attributes.normal.getY(i));
    cool
      .fromBufferAttribute(rgb, i)
      .lerp(deep, amount * 0.45)
      .lerp(white, Math.min(1, light * light * 1.5));
    cool.multiplyScalar(1.07 + light * 0.37);
    rgb.setXYZ(i, cool.r, cool.g, cool.b);
  }
  g.setAttribute('uv', new T.Float32BufferAttribute(uv, 2));
  return g;
}

function icefall(root: T.Group) {
  const rand = mulberry32(3751);
  const mat = new T.MeshLambertMaterial({ vertexColors: true, map: strata() });
  // Meshes are split by valley section for frustum culling on mobile.
  const variants = Array.from({ length: 6 }, (_, i) => serac(rand, i > 4));
  const radii = variants.map((g) => {
    const p = g.attributes.position;
    let radius = 0;
    for (let i = 0; i < p.count; i++) radius = Math.max(radius, Math.hypot(p.getX(i), p.getZ(i)));
    return radius;
  });
  for (let d = -48; d < LENGTH + 125; d += 85) {
    const section = new T.Group();
    const batches = variants.map((g) => {
      const mesh = new T.InstancedMesh(g, mat, 26);
      mesh.count = 0;
      mesh.castShadow = mesh.receiveShadow = true;
      return mesh;
    });
    for (const side of [-1, 1]) {
      const density = Math.cos(d * 0.013 + side * 2.34);
      for (let i = 0; i < 13; i++) {
        const near = i % 3 === 0;
        if (near && rand() > density + 0.42) continue;
        const v = d + rand() * 85;
        const size = near ? 4 + rand() * 6 : 10 + rand() * 17;
        const offset = near ? 23 + rand() * 6 : 38 + rand() * 32;
        const o = new T.Object3D();
        o.rotation.y = rand() * Math.PI * 2;
        o.scale.set(size, size * (0.68 + rand() * 0.47), size);
        const index = Math.floor(rand() * (near ? 4 : 6));
        const mesh = batches[index];
        // Reserve clearance even on the sharpest bend (|dx/dd| < 0.6).
        const u = Math.max(offset, 17 + 1.17 * size * radii[index]);
        const mid = center(v) + side * u;
        o.position.set(mid, height(mid, v), -v);
        o.updateMatrix();
        mesh.setMatrixAt(mesh.count++, o.matrix);
      }
    }
    for (const mesh of batches) if (mesh.count) section.add(mesh);
    root.add(section);
  }
}

const material = () => new T.MeshLambertMaterial({ vertexColors: true });

export class Landmarks {
  readonly root = new T.Group();
  private readonly cabins?: T.InstancedMesh;
  private readonly dummy = new T.Object3D();
  constructor() {
    if (activeTrail.id === 'ridge') {
      this.root.add(new T.Mesh(lift(), material()));
      this.cabins = new T.InstancedMesh(cabin(), material(), 22);
      this.cabins.instanceMatrix.setUsage(T.DynamicDrawUsage);
      this.cabins.frustumCulled = false;
      this.root.add(this.cabins);
    } else if (activeTrail.id === 'timber') {
      const g = chalet(),
        m = material();
      for (const { x, d, side } of lodges) {
        const mesh = new T.Mesh(g, m);
        mesh.position.set(x, height(x, d), -d);
        mesh.rotation.y = -side * 0.52;
        mesh.castShadow = mesh.receiveShadow = true;
        this.root.add(mesh);
      }
    } else icefall(this.root);
    this.update(0, 0, true);
  }
  update(d: number, time: number, reduced: boolean) {
    if (!this.cabins) {
      for (const [i, o] of this.root.children.entries()) {
        const mid = activeTrail.id === 'timber' ? lodges[i].d : i * 85 - 5;
        o.visible = Math.abs(d - mid) < 280;
      }
      return;
    }
    const cars = this.cabins,
      obj = this.dummy;
    cars.count = 0;
    for (const f of [-1, 1]) {
      const phase = (reduced ? 0 : time * 4.6 * f) + (f > 0 ? 43 : 14);
      const first = Math.ceil((d - 225 - phase) / spacing) * spacing + phase;
      for (let u = first; u < d + 225; u += spacing) {
        obj.position.set(liftX + f * 3, cableY(u), -u);
        obj.rotation.z = reduced ? 0 : 0.022 * Math.sin(u * 0.12 + time * 0.62);
        obj.updateMatrix();
        cars.setMatrixAt(cars.count++, obj.matrix);
      }
    }
    cars.instanceMatrix.needsUpdate = true;
  }
}
