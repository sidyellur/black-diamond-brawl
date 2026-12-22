import * as T from 'three';
import { mergeVertices, toCreasedNormals } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { mulberry32 } from '../track/prng';
import { ICE, type Point, ROCK } from './Surfaces';

type Random = () => number;
const TILE = 5.5;

interface Block {
  x: number;
  z: number;
  height: number;
  dip: [number, number];
  crest: [number, number];
  faces: { angle: number; reach: number; lean: number; steps: number[] }[];
  beds: number[];
}

/** A stack of fractured beds: each bed breaks along the same joint planes,
 * but a little further in or out, which leaves real ledges for the snow. */
function block(rand: Random, ice: boolean, lead: boolean): Block {
  const count = ice ? 6 : 7;
  const spin = rand() * Math.PI * 2;
  const beds = [-1.2];
  const thin = (ice ? 0.19 : 0.16) * (lead ? 1 : 1.9);
  for (let y = -0.05 + rand() * 0.08; y < 0.94; y += thin * (0.55 + rand() * 1.3)) beds.push(y);
  beds.push(1);
  const wide = lead ? 1 : 0.55 + rand() * 0.3;
  return {
    x: 0,
    z: 0,
    height: lead ? 1 : 0.4 + rand() * 0.42,
    beds,
    dip: [(rand() - 0.5) * (ice ? 0.2 : 0.5), (rand() - 0.5) * 0.3],
    // The summit is a snow slope that falls away to one side.
    crest: [(rand() - 0.5) * 1.1, (rand() - 0.5) * 0.8],
    faces: Array.from({ length: count }, (_, i) => {
      let drift = 0;
      return {
        angle: spin + ((i + (rand() - 0.5) * 0.7) / count) * Math.PI * 2,
        reach: (0.25 + rand() * 0.15) * wide,
        lean: ice ? 0.1 + rand() * 0.35 : 0.1 + rand() * 0.42,
        steps: beds.map(() => {
          // Most beds break flush with the slab below. Now and then one has
          // fallen away, which leaves a shelf or a small overhang.
          if (rand() < (ice ? 0.5 : 0.4)) drift -= (rand() - 0.2) * (ice ? 0.05 : 0.11);
          return drift;
        })
      };
    })
  };
}

function distance(b: Block, angle: number, bed: number, y: number) {
  let r = 1;
  for (const f of b.faces) {
    const c = Math.cos(angle - f.angle);
    if (c < 0.12) continue;
    r = Math.min(r, (f.reach * (1 - f.lean * Math.max(-0.3, y)) + f.steps[bed]) / c);
  }
  return Math.max(0.03, r);
}

/** Rock buttresses and ice towers share one builder. Unit height, y up. */
export function crag(seed: number, ice: boolean, near: boolean) {
  const rand = mulberry32(seed);
  const blocks = [block(rand, ice, true), block(rand, ice, false), block(rand, ice, false), block(rand, ice, false)];
  blocks[1].x = 0.3 + rand() * 0.1;
  blocks[1].z = (rand() - 0.5) * 0.3;
  blocks[2].x = -0.3 - rand() * 0.1;
  blocks[2].z = (rand() - 0.5) * 0.3;
  blocks[3].x = (rand() - 0.5) * 0.5;
  blocks[3].z = 0.24;
  blocks[3].height *= 0.75;
  const position: number[] = [],
    tone: number[] = [];
  const add = (p: Point, q: Point, r: Point, a: number, b: number, c: number) => {
    position.push(...p, ...q, ...r);
    tone.push(a, b, c);
  };
  for (const b of near ? blocks : blocks.slice(0, 3)) {
    // Sample at the corners between joint planes so they stay crisp.
    const sorted = b.faces.map((f) => f.angle).sort((p, q) => p - q);
    const angles: number[] = [];
    sorted.forEach((a, i) => {
      const next = i + 1 < sorted.length ? sorted[i + 1] : sorted[0] + Math.PI * 2;
      if (near) angles.push(a, a + (next - a) * 0.52);
      else angles.push(a + (next - a) * 0.5);
    });
    const stride = near ? 1 : 2;
    const ring = (bed: number, y: number, inset: number): Point[] =>
      angles.map((a, i) => {
        // Gullies run down through the beds; smaller chips vary with each.
        const rib = 0.085 * Math.sin(a * 5 + b.x * 31 + y * 1.3) + 0.05 * Math.sin(a * 11 - y * 2.1 + b.z * 17);
        const rough = 1 + (ice ? 0.5 : 1) * rib + (near ? 0.065 * Math.sin(i * 12.9 + bed * 7.7 + b.x * 40) : 0);
        const r = distance(b, a, bed, y) * inset * rough;
        const x = r * Math.sin(a),
          z = r * Math.cos(a);
        const nick = near ? 0.03 * Math.sin(i * 5.1 + bed * 3.3) : 0;
        const crest = Math.max(0, y - 0.45) ** 2 * 1.9;
        return [b.x + x, (y + x * (b.dip[0] + b.crest[0] * crest) + z * (b.dip[1] + b.crest[1] * crest) + nick) * b.height, b.z + z];
      });
    const wall = (low: Point[], high: Point[], a: number, c: number) => {
      for (let i = 0; i < low.length; i++) {
        const n = (i + 1) % low.length;
        add(low[i], low[n], high[n], a, a, c);
        add(low[i], high[n], high[i], a, c, c);
      }
    };
    let last: Point[] | undefined;
    for (let k = 0; k + 1 < b.beds.length; k += stride) {
      const top = Math.min(b.beds.length - 1, k + stride);
      const low = ring(k, b.beds[k], 1),
        high = ring(k, b.beds[top] - 0.004, 0.985);
      // Contact shade gathers where each bed rises from the ledge below.
      if (last) wall(last, low, 1, 0.72);
      const shade = 0.84 + 0.32 * ((k * 0.618 + b.x + 1) % 1);
      wall(low, high, 0.66 * shade, 1.06 * shade);
      last = high;
    }
    const crown = ring(b.beds.length - 1, 1.04, 0.66),
      mid: Point = [b.x, 1.075 * b.height, b.z];
    wall(last!, crown, 1, 1);
    for (let i = 0; i < crown.length; i++) add(crown[i], crown[(i + 1) % crown.length], mid, 1, 1, 1);
  }
  let g: T.BufferGeometry = new T.BufferGeometry();
  g.setAttribute('position', new T.Float32BufferAttribute(position, 3));
  const base = new T.Color(ice ? 0xd3e6ee : 0x928d8a),
    foot = new T.Color(ice ? 0x9cc9dc : 0x6f6e74),
    c = new T.Color();
  const color: number[] = [],
    uv: number[] = [],
    surf: number[] = [];
  const p = position;
  const a = new T.Vector3(),
    b = new T.Vector3(),
    n = new T.Vector3();
  for (let i = 0; i < p.length; i += 9) {
    a.set(p[i + 3] - p[i], p[i + 4] - p[i + 1], p[i + 5] - p[i + 2]);
    b.set(p[i + 6] - p[i], p[i + 7] - p[i + 1], p[i + 8] - p[i + 2]);
    n.crossVectors(a, b).normalize();
    // Box projection in metres. The shader multiplies by the instance size.
    const top = Math.abs(n.y) > 0.75,
      side = Math.abs(n.x) > Math.abs(n.z);
    for (let k = i; k < i + 9; k += 3) {
      const h = Math.max(0, Math.min(1, p[k + 1]));
      c.copy(foot).lerp(base, Math.min(1, 0.25 + h * 1.4)).multiplyScalar(tone[k / 3]);
      color.push(c.r, c.g, c.b);
      if (top) uv.push(p[k] / TILE, p[k + 2] / TILE);
      else uv.push((side ? p[k + 2] : p[k]) / TILE, p[k + 1] / TILE);
      surf.push(ice ? ICE : ROCK, ice ? 0.3 : 0.88, 0, ice ? -0.78 : -0.94);
    }
  }
  g.setAttribute('color', new T.Float32BufferAttribute(color, 3));
  g.setAttribute('uv', new T.Float32BufferAttribute(uv, 2));
  g.setAttribute('surf', new T.Float32BufferAttribute(surf, 4));
  g = toCreasedNormals(g, ice ? 0.75 : 0.5);
  return mergeVertices(g, 1e-4);
}

export function footprint(g: T.BufferGeometry) {
  const p = g.attributes.position;
  let radius = 0;
  for (let i = 0; i < p.count; i++) radius = Math.max(radius, Math.hypot(p.getX(i), p.getZ(i)));
  return radius;
}
