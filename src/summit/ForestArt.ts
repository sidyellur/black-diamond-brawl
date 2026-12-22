import * as T from 'three';
import { ALPHA_REF, ATLAS_COLUMNS, ATLAS_ROWS, BARK, CURTAIN, mipChain, randomSource, type Sheet, sheet } from './ForestTextures';
import type { Tier } from './Quality';

const TAU = Math.PI * 2;
const clamp = (x: number, a = 0, b = 1) => Math.min(b, Math.max(a, x));
const ramp = (a: number, b: number, x: number) => {
  const t = clamp((x - a) / (b - a));
  return t * t * (3 - 2 * t);
};

// Every vertex carries its own baked light: occlusion, a tint, how much snow
// it may hold (a half is neutral, one is solid snow) and how freely it
// moves. `crown` is the horizontal position inside the canopy, one at its
// surface, from which the shader finds how much foliage hides the sun.
class MeshBuilder {
  private readonly position: number[] = [];
  private readonly uv: number[] = [];
  private readonly bake: number[] = [];
  private readonly crown: number[] = [];
  private readonly index: number[] = [];

  vertex(
    tile: number, p: T.Vector3, u: number, v: number,
    ao: number, tone: number, snow: number, sway: number, radius: number
  ) {
    this.position.push(p.x, p.y, p.z);
    this.uv.push(
      ((tile % ATLAS_COLUMNS) + 0.012 + u * 0.976) / ATLAS_COLUMNS,
      (Math.floor(tile / ATLAS_COLUMNS) + 0.01 + v * 0.955) / ATLAS_ROWS
    );
    this.bake.push(ao, tone, snow, sway);
    this.crown.push(clamp(p.x / radius, -1, 1), clamp(p.z / radius, -1, 1));
    return this.position.length / 3 - 1;
  }

  face(i: number, j: number, k: number) {
    this.index.push(i, j, k);
  }

  finish() {
    const geometry = new T.BufferGeometry();
    geometry.setAttribute('position', new T.Float32BufferAttribute(this.position, 3));
    geometry.setAttribute('uv', new T.Float32BufferAttribute(this.uv, 2));
    geometry.setAttribute('bake', new T.Uint8BufferAttribute(this.bake.map((v) => clamp(v) * 255), 4, true));
    geometry.setAttribute('crown', new T.Int8BufferAttribute(this.crown.map((v) => v * 127), 2, true));
    geometry.setIndex(this.index);
    geometry.computeVertexNormals();
    return geometry;
  }
}

type Species = {
  seed: number;
  /** Height of the lowest boughs, and the widest crown radius. */
  base: number;
  spread: number;
  /** Above one is a concave spire, below one a fuller cone. */
  taper: number;
  boughs: number;
  droop: number;
  /** A tree that lost its top in a storm ends here. */
  snapped?: number;
};

// Heights are normalized to one. The first two and the fourth are ordinary
// spruces, then a slender subalpine spire and a storm-broken veteran.
export const SPECIES: readonly Species[] = [
  { seed: 237, base: 0.1, spread: 0.225, taper: 0.84, boughs: 1, droop: 1 },
  { seed: 9573, base: 0.15, spread: 0.195, taper: 0.76, boughs: 0.95, droop: 1.25 },
  { seed: 10021, base: 0.07, spread: 0.128, taper: 0.7, boughs: 0.92, droop: 1.5 },
  { seed: 4410, base: 0.17, spread: 0.195, taper: 0.62, boughs: 0.78, droop: 1.2, snapped: 0.74 }
];
const BOUGHS: Record<Tier, number> = { low: 82, medium: 116, high: 150 };

export function spruce(species: Species, tier: Tier) {
  const { base, spread, taper, droop, snapped } = species;
  const rng = randomSource(species.seed);
  const b = new MeshBuilder();
  const p = new T.Vector3();
  const crown = (f: number) => spread * Math.pow(1 - f, taper) * (0.74 + 0.26 * ramp(0, 0.13, f)) + 0.004;

  // Trunk with a root flare. It leans and tapers a little, never straight.
  const lean = (rng() - 0.5) * 0.03,
    leanZ = (rng() - 0.5) * 0.03;
  const sides = tier === 'low' ? 6 : 8;
  const top = snapped ?? 0.985;
  const heights = [-0.16, -0.01, 0.05, 0.42, top];
  heights.forEach((y, j) => {
    const r = [0.04, 0.033, 0.023, 0.0125, snapped ? 0.0085 : 0.001][j];
    for (let i = 0; i <= sides; i++) {
      const phi = (i * TAU) / sides;
      const jag = snapped && j === 4 ? 0.045 * Math.abs(Math.sin(i * 2.4)) : 0;
      p.set(Math.cos(phi) * r + lean * Math.max(0, y), y + jag, Math.sin(phi) * r + leanZ * Math.max(0, y));
      const shade = j < 2 ? 0.95 : j === 2 ? 0.8 : j === 3 ? 0.42 : 0.8;
      const k = b.vertex(BARK, p, Math.abs(((i * 2) / sides) % 2 - 1), y < 0.05 ? (y + 0.16) * 3.8 : 0.8 + (y - 0.05) * 0.2, shade, 0.5, 0.5, 0, 0.09);
      if (j && i) {
        b.face(k - sides - 2, k - 1, k);
        b.face(k - sides - 2, k, k - sides - 1);
      }
    }
  });
  // Snow heaped against the trunk, sinking into the ground outside it.
  for (let i = 0; i <= sides; i++) {
    const phi = (i * TAU) / sides;
    const lift = 0.8 + 0.35 * Math.sin(phi * 2 + species.seed);
    for (let j = 0; j < 3; j++) {
      const r = [0.098, 0.054, 0.024][j];
      p.set(Math.cos(phi) * r, [-0.078, -0.016, 0.02][j] + (j ? 0.01 * lift : 0), Math.sin(phi) * r);
      const k = b.vertex(BARK, p, i / sides, j / 2, 1, 0.5, 1, 0, 0.14);
      if (j && i) {
        b.face(k - 4, k, k - 1);
        b.face(k - 4, k - 3, k);
      }
    }
  }

  // A dark ragged core, so the sky never shows straight through the crown.
  const skirts = 3,
    around = tier === 'low' ? 5 : 7;
  for (let h = 0; h < skirts; h++) {
    const f = 0.02 + h * 0.23;
    for (let i = 0; i <= around; i++) {
      const phi = (i * TAU) / around + h;
      for (let j = 0; j < 2; j++) {
        const at = clamp(f + (j ? -0.08 : 0.31));
        const y = base + at * (1 - base) - (j && !h ? 0.02 : 0);
        const r = crown(at) * (j ? 0.5 : 0.1);
        if (snapped && y > snapped) p.set(0, snapped, 0);
        else p.set(Math.cos(phi) * r, y, Math.sin(phi) * r);
        const k = b.vertex(CURTAIN, p, Math.abs((((i * 2) / around + 1) % 2) - 1), j, j ? 0.42 : 0.28, 0.4, 0.34, 0.1, crown(at));
        if (j && i) {
          b.face(k - 3, k, k - 2);
          b.face(k - 3, k - 1, k);
        }
      }
    }
  }

  // Boughs wind up the trunk by the golden angle, loosely gathered into
  // whorls. Each is a spray that arches down either side of its limb.
  const count = Math.round(BOUGHS[tier] * species.boughs);
  const a = new T.Vector3(),
    side = new T.Vector3();
  let phase = rng() * TAU;
  for (let n = 0; n < count; n++) {
    const rank = (n + 0.25) / count;
    const whorl = Math.round(rank * 19) / 19;
    const f = clamp(1 - Math.pow(1 - clamp(rank + (whorl - rank) * 0.45), 1.5) + (rng() - 0.5) * 0.02, 0, 0.985);
    const y = base + f * (1 - base) * 0.985;
    phase += 2.39996 + (rng() - 0.5) * 0.7;
    if (snapped && y > snapped - 0.015) continue;
    // A broken tree has lost limbs all down its weather side.
    if (snapped && Math.cos(phase) > 0.35 && rng() < 0.5) continue;
    const dx = Math.cos(phase),
      dz = Math.sin(phase);
    side.set(-dz, 0, dx);
    const reach = crown(f) * (0.8 + rng() * 0.42) * (rng() < 0.06 ? 0.55 : 1);
    const width = reach * (0.48 + 0.12 * rng() + 0.22 * f);
    // Low limbs sag under the load. The young ones near the top still climb.
    let pitch = 0.62 * f * f + 0.08 * f - 0.2 * droop + (rng() - 0.5) * 0.28;
    const sag = (0.62 - 0.3 * f) * droop * (0.75 + 0.5 * rng());
    const fold = 0.46 + 0.42 * rng() + 0.2 * f;
    const tile = Math.floor(rng() * rng() * 4);
    const flip = rng() < 0.5;
    const tone = clamp(0.3 + 0.4 * rng() + 0.12 * f);
    const load = 0.45 + 0.12 * rng() - (rng() < 0.14 ? 0.18 : 0);
    const steps = tier === 'high' && f < 0.42 ? 3 : 2;
    a.set(dx * 0.012 + lean * y, y, dz * 0.012 + leanZ * y);
    for (let j = 0; j <= steps; j++) {
      const t = j / steps;
      const wing = width * (j === 0 ? 0.62 : 1);
      for (let i = -1; i <= 1; i++) {
        // The flaps hang most in the middle, so the tip and heel close up.
        const fall = Math.abs(i) * wing * fold * (j === steps ? 0.75 : 1);
        p.copy(a).addScaledVector(side, i * wing * Math.cos(fold * 0.55));
        p.y -= fall;
        const depth = clamp(Math.hypot(p.x, p.z) / crown(f));
        const ao = 0.16 + 0.84 * ramp(0.08, 0.95, depth) * (i ? 0.88 : 1);
        const u = flip ? 0.5 - i * 0.5 : 0.5 + i * 0.5;
        const k = b.vertex(tile, p, u, t, ao, tone, load, 0.25 + 0.75 * t * t, crown(f));
        if (j && i > -1) {
          b.face(k - 4, k, k - 1);
          b.face(k - 4, k - 3, k);
        }
      }
      pitch -= sag / steps;
      const s = (reach * 1.06) / steps;
      a.x += dx * Math.cos(pitch) * s;
      a.z += dz * Math.cos(pitch) * s;
      a.y += Math.sin(pitch) * s;
    }
  }

  // The leader: a thin upright shoot that gives a spruce its needle point.
  if (!snapped) {
    for (let n = 0; n < 2; n++) {
      const phi = n * 1.6 + 0.4;
      for (let j = 0; j < 2; j++) {
        for (let i = -1; i <= 1; i += 2) {
          p.set(Math.cos(phi) * i * 0.017 + lean, 0.925 + j * 0.085, Math.sin(phi) * i * 0.017 + leanZ);
          const k = b.vertex(1, p, 0.5 + i * 0.42, j, 0.95, 0.5, 0.4, 0.4, 0.03);
          if (j && i > 0) {
            b.face(k - 3, k - 2, k);
            b.face(k - 3, k, k - 1);
          }
        }
      }
    }
  }
  return b.finish();
}

function lattice(seed: number) {
  const rng = randomSource(seed);
  const table = Float32Array.from({ length: 512 }, rng);
  return (x: number, y: number, z: number) => {
    const i = Math.floor(x),
      j = Math.floor(y),
      k = Math.floor(z);
    const fx = x - i,
      fy = y - j,
      fz = z - k;
    let sum = 0;
    for (let c = 0; c < 8; c++) {
      const cx = c & 1,
        cy = (c >> 1) & 1,
        cz = c >> 2;
      sum +=
        table[((i + cx) & 7) + (((j + cy) & 7) << 3) + (((k + cz) & 7) << 6)] *
        (cx ? fx : 1 - fx) * (cy ? fy : 1 - fy) * (cz ? fz : 1 - fz);
    }
    return sum;
  };
}

// A boulder is a ball cut by joint planes, then weathered. The planes are
// shared by neighbouring vertices, so broad faces stay flat and meet in
// hard, chipped edges. A second skin of snow lies over whatever faces up.
export function granite(seed: number, tier: Tier) {
  const rng = randomSource(seed);
  const rough = lattice(seed + 17);
  const ball = new T.IcosahedronGeometry(1, tier === 'high' ? 4 : tier === 'medium' ? 3 : 2);
  // Weld the triangle soup so that both skins share vertices.
  const ids = new Map<string, number>();
  const dirs: T.Vector3[] = [];
  const faces: number[] = [];
  const at = ball.attributes.position;
  for (let i = 0; i < at.count; i++) {
    const v = new T.Vector3().fromBufferAttribute(at, i).normalize();
    const key = `${Math.round(v.x * 999)},${Math.round(v.y * 999)},${Math.round(v.z * 999)}`;
    let id = ids.get(key);
    if (id === undefined) {
      ids.set(key, (id = dirs.length));
      dirs.push(v);
    }
    faces.push(id);
  }
  ball.dispose();

  const planes: { n: T.Vector3; d: number }[] = [];
  const turn = rng() * TAU;
  for (let i = 0; i < 9; i++) {
    const phi = turn + (i * TAU) / 9 + (rng() - 0.5) * 0.7;
    const tilt = -0.12 + rng() * 0.62;
    planes.push({ n: new T.Vector3(Math.cos(phi), tilt, Math.sin(phi)).normalize(), d: 0.68 + rng() * 0.28 });
  }
  for (let i = 0; i < 3; i++) {
    const phi = rng() * TAU,
      lean = i ? 0.55 + rng() * 0.4 : 0.22;
    planes.push({ n: new T.Vector3(Math.cos(phi) * lean, 1, Math.sin(phi) * lean).normalize(), d: 0.7 + rng() * 0.16 });
  }
  // A rider clears a rock at 1.1 radii, so that is about how tall it stands.
  const tall = 0.98 + rng() * 0.17;
  const ledge = 2.6 + rng() * 1.4;
  const rock = dirs.map((v) => {
    let r = 1.12;
    for (const { n, d } of planes) {
      const facing = v.dot(n);
      if (facing > 0.05) r = Math.min(r, d / facing);
    }
    // Horizontal strata stand proud of the softer seams between them.
    const layer = v.y * r * ledge + 0.35 * rough(v.x * 2 + 3, v.y, v.z * 2) + seed;
    const seam = Math.abs((layer % 1) - 0.5) * 2;
    r *= 1 - 0.075 * ramp(0.62, 0.95, seam) * (1 - Math.abs(v.y));
    r += 0.1 * (rough(v.x * 2.3 + 5, v.y * 2.3 + 5, v.z * 2.3 + 5) - 0.5);
    r += 0.055 * (rough(v.x * 5.6 + 9, v.y * 5.6 + 9, v.z * 5.6 + 9) - 0.5);
    return v.clone().multiplyScalar(r);
  });
  // Contact uses a radius of one, so make the visible waist agree with it.
  let waist = 0;
  let peak = 0;
  for (const v of rock) {
    if (Math.abs(v.y) < 0.4) waist = Math.max(waist, Math.hypot(v.x, v.z));
    peak = Math.max(peak, v.y);
  }
  for (const v of rock) v.set(v.x / waist, (v.y * tall) / peak, v.z / waist);

  const position: number[] = [],
    normal: number[] = [],
    uv: number[] = [],
    bake: number[] = [];
  const cb = new T.Vector3(),
    ab = new T.Vector3();
  const skin = (points: T.Vector3[], keep: (face: number) => boolean, crease: number, snow: number) => {
    const normals: T.Vector3[] = [];
    const touching: number[][] = points.map(() => []);
    for (let f = 0; f < faces.length; f += 3) {
      const [i, j, k] = [points[faces[f]], points[faces[f + 1]], points[faces[f + 2]]];
      cb.subVectors(k, j);
      ab.subVectors(i, j);
      normals.push(new T.Vector3().crossVectors(cb, ab));
      for (let c = 0; c < 3; c++) touching[faces[f + c]].push(f / 3);
    }
    const unit = normals.map((n) => n.clone().normalize());
    const smooth = new T.Vector3();
    for (let f = 0; f < faces.length; f += 3) {
      if (!keep(f)) continue;
      const own = unit[f / 3];
      // Box projection, chosen per face: no stretching on any side.
      const ax = Math.abs(own.x),
        ay = Math.abs(own.y),
        az = Math.abs(own.z);
      for (let c = 0; c < 3; c++) {
        const v = points[faces[f + c]];
        smooth.set(0, 0, 0);
        for (const g of touching[faces[f + c]]) if (unit[g].dot(own) > crease) smooth.add(normals[g]);
        smooth.normalize();
        position.push(v.x, v.y, v.z);
        normal.push(smooth.x, smooth.y, smooth.z);
        if (ay > ax && ay > az) uv.push(v.x, v.z);
        else if (ax > az) uv.push(v.z + 0.37, v.y);
        else uv.push(v.x + 0.71, v.y);
        // Darker where the rock meets the snow and under its own ledges.
        const ao = (0.5 + 0.5 * ramp(-0.25, 0.42, v.y)) * (0.72 + 0.28 * clamp(own.y * 0.9 + 0.8));
        bake.push(snow ? 1 : ao, 0.5, snow, 0);
      }
    }
  };
  const highest = (f: number) => Math.max(rock[faces[f]].y, rock[faces[f + 1]].y, rock[faces[f + 2]].y);
  skin(rock, (f) => highest(f) > -0.5, 0.8, 0);

  // Snow settles in proportion to how level the rock is there. Where it is
  // too steep the skin dips inside the stone, which leaves a natural rim.
  const up = rock.map(() => new T.Vector3());
  for (let f = 0; f < faces.length; f += 3) {
    const [i, j, k] = [faces[f], faces[f + 1], faces[f + 2]];
    cb.subVectors(rock[k], rock[j]);
    ab.subVectors(rock[i], rock[j]);
    cb.cross(ab);
    for (const c of [i, j, k]) up[c].add(cb);
  }
  const depth = up.map((n, i) => {
    const v = rock[i];
    const level = n.normalize().y;
    const drift = rough(v.x * 1.7, 3.3, v.z * 1.7) - 0.5;
    return ramp(0.66, 0.93, level + drift * 0.4) * ramp(0.12, 0.4, v.y) * (1 + drift);
  });
  const cap = rock.map((v, i) => {
    const h = depth[i];
    return new T.Vector3(v.x * (1 + 0.045 * h), v.y - 0.07 + 0.22 * h, v.z * (1 + 0.045 * h));
  });
  skin(cap, (f) => depth[faces[f]] + depth[faces[f + 1]] + depth[faces[f + 2]] > 0.35, 0.3, 1);

  const geometry = new T.BufferGeometry();
  geometry.setAttribute('position', new T.Float32BufferAttribute(position, 3));
  geometry.setAttribute('normal', new T.Float32BufferAttribute(normal, 3));
  geometry.setAttribute('uv', new T.Float32BufferAttribute(uv, 2));
  geometry.setAttribute('bake', new T.Uint8BufferAttribute(bake.map((v) => v * 255), 4, true));
  return geometry;
}

export const CARD_VIEWS = 2;
/** Width of a card for a height of one. */
export const CARD_ASPECT = 0.625;
export const CARD_ANGLE = Math.PI * 0.9;
/** Tilt of the card's viewpoint. Riders look down the slope at the trees. */
const CARD_PITCH = 0.16;

// Far trees are impostors of the same geometry. They are rasterized once on
// the CPU into the same two layers that the near trees use, so one shader
// lights both and the hand-over between them does not change the colours.
export function treeCards(trees: T.BufferGeometry[], atlas: Sheet[]): Sheet[] {
  const h = 256,
    w = CARD_ASPECT * h;
  const columns = trees.length * CARD_VIEWS;
  const cards = sheet(w * columns, h);
  // Empty texels keep a plausible colour, for filtering at the edges.
  new Uint32Array(cards.color.buffer).fill(0x00263222);
  new Uint32Array(cards.detail.buffer).fill(0x963c8080);
  // At this size a bough spans about fifty texels.
  const source = atlas[2];
  const cutoff = ALPHA_REF * 255;
  const cos = Math.cos(CARD_PITCH),
    sin = Math.sin(CARD_PITCH);
  const depths = new Float32Array(w * h);
  trees.forEach((g, n) => {
    const { position: p, uv, bake, crown } = g.attributes;
    const index = g.index!.array;
    const count = p.count;
    const sx = new Float32Array(count),
      sy = new Float32Array(count),
      sz = new Float32Array(count),
      cx = new Float32Array(count),
      cz = new Float32Array(count),
      tu = new Float32Array(count),
      tv = new Float32Array(count),
      shade = new Float32Array(count),
      tint = new Float32Array(count),
      hold = new Float32Array(count);
    for (let i = 0; i < count; i++) {
      tu[i] = uv.getX(i) * source.width;
      tv[i] = uv.getY(i) * source.height;
      shade[i] = bake.getX(i);
      // The shader applies this tint to linear light.
      tint[i] = Math.pow(0.7 + 0.6 * bake.getY(i), 0.45);
      hold[i] = bake.getZ(i) * 2 - 1;
    }
    for (let view = 0; view < CARD_VIEWS; view++) {
      depths.fill(-10);
      const angle = view * CARD_ANGLE;
      const ca = Math.cos(angle),
        sa = Math.sin(angle);
      for (let i = 0; i < count; i++) {
        const x = p.getX(i) * ca + p.getZ(i) * sa,
          z = p.getZ(i) * ca - p.getX(i) * sa,
          y = p.getY(i);
        sx[i] = w * 0.5 + x * h;
        sy[i] = (y * cos - z * sin) * h;
        sz[i] = z * cos + y * sin;
        cx[i] = crown.getX(i) * ca + crown.getY(i) * sa;
        cz[i] = crown.getY(i) * ca - crown.getX(i) * sa;
      }
      const column = (n * CARD_VIEWS + view) * w;
      for (let i = 0; i < index.length; i += 3) {
        const a = index[i],
          b = index[i + 1],
          c = index[i + 2];
        const area = (sx[b] - sx[a]) * (sy[c] - sy[a]) - (sx[c] - sx[a]) * (sy[b] - sy[a]);
        if (Math.abs(area) < 0.01) continue;
        const front = area > 0;
        const x0 = Math.max(0, Math.ceil(Math.min(sx[a], sx[b], sx[c]) - 0.5)),
          x1 = Math.min(w - 1, Math.floor(Math.max(sx[a], sx[b], sx[c]) - 0.5));
        const y0 = Math.max(0, Math.ceil(Math.min(sy[a], sy[b], sy[c]) - 0.5)),
          y1 = Math.min(h - 1, Math.floor(Math.max(sy[a], sy[b], sy[c]) - 0.5));
        const bx = (sy[c] - sy[a]) / area,
          by = (sx[c] - sx[a]) / area,
          gx = (sy[b] - sy[a]) / area,
          gy = (sx[b] - sx[a]) / area;
        for (let y = y0; y <= y1; y++) {
          for (let x = x0; x <= x1; x++) {
            const px = x + 0.5 - sx[a],
              py = y + 0.5 - sy[a];
            const v = px * bx - py * by,
              t = py * gy - px * gx,
              u = 1 - v - t;
            if (u < 0 || v < 0 || t < 0) continue;
            const at = x + y * w,
              z = sz[a] * u + sz[b] * v + sz[c] * t;
            if (depths[at] >= z) continue;
            const s = (((tu[a] * u + tu[b] * v + tu[c] * t) | 0) + ((tv[a] * u + tv[b] * v + tv[c] * t) | 0) * source.width) * 4;
            if (source.color[s + 3] < cutoff) continue;
            depths[at] = z;
            const o = (column + x + y * cards.width) * 4;
            const tone = tint[a] * u + tint[b] * v + tint[c] * t;
            const snow = source.detail[s + 2] / 255 + hold[a] * u + hold[b] * v + hold[c] * t;
            const ao = (shade[a] * u + shade[b] * v + shade[c] * t) * (front ? 1 : 0.6);
            for (let k = 0; k < 3; k++) cards.color[o + k] = Math.min(255, source.color[s + k] * tone);
            cards.color[o + 3] = 255;
            cards.detail[o] = 127.5 + 127 * (cx[a] * u + cx[b] * v + cx[c] * t);
            cards.detail[o + 1] = 127.5 + 127 * (cz[a] * u + cz[b] * v + cz[c] * t);
            cards.detail[o + 2] = front ? 255 * clamp(snow) : 0;
            cards.detail[o + 3] = 255 * ao * (0.4 + 0.6 * source.detail[s + 3] / 255);
          }
        }
      }
    }
  });
  return mipChain(cards, columns, 1, 6);
}
