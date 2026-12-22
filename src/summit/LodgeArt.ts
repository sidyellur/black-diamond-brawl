import * as T from 'three';
import { mulberry32 } from '../track/prng';
import { lightUniforms } from './Light';
import {
  type Finish, ICE, INTERIOR, MASONRY, PAINT, PLANKS, type Point, Shape, SNOW_FINISH, STEEL, WOOD
} from './Surfaces';

const STONE: Finish = { color: 0xa39c93, layer: MASONRY, rough: 0.9, tile: 2.5, frost: 0.5 };
const LOG: Finish = { color: 0x8a5d3c, layer: WOOD, rough: 0.78, tile: 2.2 };
const BOARD: Finish = { color: 0x7d5334, layer: PLANKS, rough: 0.8, tile: 1.15 };
const BEAM: Finish = { color: 0x553823, layer: WOOD, rough: 0.76, tile: 1.7, frost: 0.45 };
const SHUTTER: Finish = { color: 0x2f4a3f, layer: PLANKS, rough: 0.6, tile: 1 };
const GLASS: Finish = { color: 0xffffff, layer: INTERIOR, rough: 0.08, glow: 1.25 };
const DARK_GLASS: Finish = { color: 0x1b2a33, layer: PAINT, rough: 0.09, metal: 0.25, tile: 4 };
const ICICLE: Finish = { color: 0xd6ecf5, layer: ICE, rough: 0.12, tile: 1.4 };
const IRON: Finish = { color: 0x24282b, layer: STEEL, rough: 0.6, metal: 0.5, tile: 0.9, frost: 0.4 };
const RUBBER: Finish = { color: 0x17191b, layer: PAINT, rough: 0.92, tile: 0.8, frost: 0.45 };
const CAT: Finish = { color: 0xa9231c, layer: PAINT, rough: 0.32, tile: 1.8, frost: 0.3 };
const LAMP: Finish = { color: 0xffc56a, layer: PAINT, rough: 0.4, glow: 2.2 };
const CLOTH: Finish = { color: 0xffffff, layer: PAINT, rough: 0.9, tile: 0.7 };

const UNIT: [number, number][] = [[0, 0], [1, 0], [1, 1], [0, 1]];
const pane = (s: Shape, x: number, y: number, z: number, w: number, h: number) =>
  s.use(GLASS).face([[x - w / 2, y - h / 2, z], [x + w / 2, y - h / 2, z], [x + w / 2, y + h / 2, z], [x - w / 2, y + h / 2, z]], UNIT);

/** A casement in a wall that faces +z. `z` is the outer face of the wall. */
function casement(s: Shape, x: number, y: number, w: number, h: number, shutters: boolean, z = 0) {
  pane(s, x, y, z + 0.02, w, h);
  s.use(BEAM, 0x6a4a30);
  for (const f of [-1, 1]) {
    s.box(x + f * (w / 2 + 0.05), y, z + 0.03, 0.11, h + 0.2, 0.24);
    s.box(x, y + f * (h / 2 + 0.05), z + 0.03, w, 0.11, 0.24);
  }
  s.box(x, y, z + 0.04, 0.06, h, 0.07);
  s.box(x, y + h * 0.16, z + 0.04, w, 0.05, 0.07);
  s.use(BEAM).box(x, y - h / 2 - 0.13, z + 0.12, w + 0.34, 0.07, 0.34);
  pillow(s, x, y - h / 2 - 0.1, z + 0.13, w + 0.24, 0.1, 0.26);
  if (!shutters) return;
  s.use(SHUTTER);
  for (const f of [-1, 1]) s.box(x + f * (w / 2 + 0.39), y, z + 0.05, 0.54, h + 0.12, 0.06, 0, 0, f * 0.05);
}

/** A soft cap of snow: rounded edges, resting at height y. */
function pillow(s: Shape, x: number, y: number, z: number, w: number, h: number, l: number) {
  const row = (k: number, dz: number): Point[] =>
    [[-0.5, 0], [-0.5, 0.55], [-0.38, 0.95], [0, 1.08], [0.38, 0.95], [0.5, 0.55], [0.5, 0]].map(([u, v]) => [x + u * w, y + v * h * k, z + dz * l]);
  s.use(SNOW_FINISH).sheet([row(0, 0.5), row(0.6, 0.47), row(1, 0.3), row(1, -0.3), row(0.6, -0.47), row(0, -0.5)]);
}

const CHIMNEY = (variant: number): Point => [variant ? -2.1 : 2.3, 9.2, -1];

const RIDGE = 7.25,
  PITCH = 0.467,
  EAVE = 5.55,
  GABLE = 4.7;
const roofLine = (x: number) => RIDGE - PITCH * Math.abs(x);

/** Half a metre of settled snow that creeps past the eaves and curls under. */
function roofSnow(s: Shape, rand: () => number, columns: number, rows: number, depth: number) {
  const phase = rand() * 6;
  const profile = (z: number, k: number): Point[] => {
    const row: Point[] = [];
    const lip = (f: number) => 0.13 * Math.sin(z * 1.7 + f * 2 + phase) + 0.07 * Math.sin(z * 4.3 + f + phase);
    const thick = (x: number) => depth * k * (1 + 0.16 * Math.sin(x * 1.1 + z * 0.7 + phase) - 0.12 * Math.exp(-x * x * 2));
    const edge = (f: number): Point[] => {
      const x = EAVE + 0.1 + (0.2 + lip(f)) * k,
        y = roofLine(EAVE);
      return [
        [f * (EAVE - 0.12), y - 0.02, z],
        [f * (x - 0.12), y - 0.13 * k, z],
        [f * (x + 0.02), y + 0.05 * k, z],
        [f * (x - 0.02), y + 0.33 * thick(5) , z],
        [f * (x - 0.2), y + 0.78 * thick(5), z]
      ];
    };
    row.push(...edge(-1));
    for (let i = 0; i <= columns; i++) {
      const x = (i / columns - 0.5) * 2 * (EAVE - 0.45);
      row.push([x, RIDGE - PITCH * Math.sqrt(x * x + 0.12) + thick(x), z]);
    }
    row.push(...edge(1).reverse());
    return row;
  };
  const sheet = [profile(GABLE + 0.02, 0.02), profile(GABLE + 0.16, 0.3), profile(GABLE + 0.13, 0.72), profile(GABLE - 0.1, 0.96)];
  for (let i = 1; i < rows; i++) sheet.push(profile(GABLE * (1 - (2 * i) / rows), 1));
  sheet.push(profile(0.1 - GABLE, 0.96), profile(-GABLE - 0.13, 0.72), profile(-GABLE - 0.16, 0.3), profile(-GABLE - 0.02, 0.02));
  s.use(SNOW_FINISH).sheet(sheet, false, (p) => 0.86 + 0.14 * Math.min(1, Math.max(0, (p[1] - roofLine(p[0])) / 0.3)));
}

function icicles(s: Shape, rand: () => number, count: number) {
  s.use(ICICLE);
  for (let i = 0; i < count; i++) {
    const f = i % 2 ? 1 : -1;
    // They gather in runs where meltwater finds the same low spot.
    const z = (Math.round(rand() * 5) / 5 - 0.5) * 8.2 + (rand() - 0.5) * 1.1;
    const x = f * (EAVE + 0.02 + rand() * 0.12),
      long = 0.14 + rand() ** 2 * 0.85,
      r = 0.022 + long * 0.035;
    s.rod([x, roofLine(EAVE) - 0.02, z], [x + (rand() - 0.5) * 0.03, roofLine(EAVE) - 0.1 - long, z], r, 0.002, 4);
  }
}

const quarter = (turn: number, out: number) =>
  new T.Matrix4().makeRotationY((turn * Math.PI) / 2).multiply(new T.Matrix4().makeTranslation(0, 0, out));

export function chalet(variant: number) {
  const rand = mulberry32(5191 + variant * 77);
  const s = new Shape();
  const log = variant ? 0x9a7350 : 0x84563a;
  const W = 9,
    L = 7;
  const shadeEave = (y: number) => 1 - 0.5 * Math.min(1, Math.max(0, (y - 3.7) / 1.4));
  for (let turn = 0; turn < 4; turn++) {
    const gable = turn % 2 === 0;
    const w = gable ? W : L,
      out = (gable ? L : W) / 2;
    s.place(quarter(turn, out));
    s.use(STONE).face([[-w / 2, -6, 0], [w / 2, -6, 0], [w / 2, 2.02, 0], [-w / 2, 2.02, 0]]);
    s.use(STONE, 0xb9b4ab).box(0, 2.02, 0.03, w + 0.16, 0.12, 0.2);
    // Round logs, notched and running long at the corners.
    const r = 0.165;
    for (let i = 0; i < 10; i++) {
      const y = 2.22 + i * 0.3 + (gable ? 0 : 0.15);
      if (!gable && y > 4.75) break;
      const reach = w / 2 + 0.2 + rand() * 0.12;
      s.use(LOG, log, shadeEave(y) * (0.86 + rand() * 0.24));
      s.rod([-reach, y, -0.02], [reach, y, -0.02], r, r, 6, true);
    }
    s.use(BEAM, 0x2a1c13).face([[-w / 2, 2, -0.02], [w / 2, 2, -0.02], [w / 2, 5, -0.02], [-w / 2, 5, -0.02]]);
    if (!gable) {
      for (const x of [-1.8, 1.8]) casement(s, x, 3.5, 1.15, 1.25, true, 0.15);
      casement(s, 0.3, 0.85, 0.9, 0.7, false);
      if (turn === 1) {
        // Split firewood under the eaves.
        for (let j = 0; j < 9; j++)
          for (let i = 0; i < 11; i++) {
            const x = -3.1 + i * 0.235 + (j % 2) * 0.12,
              y = -0.75 + j * 0.2;
            s.use(LOG, [0xc39a6b, 0xb08455, 0x9c7449][(i * 5 + j * 3) % 3]);
            const z = 0.55 + rand() * 0.07;
            s.face([0, 1, 2, 3, 4].map((k): Point => [x + 0.118 * Math.cos(k * 1.2566 + i), y + 0.118 * Math.sin(k * 1.2566 + i), z]));
          }
        s.use(LOG, 0x3b2a1d).box(-1.95, 0.1, 0.27, 2.7, 1.86, 0.5);
        pillow(s, -1.95, 1.03, 0.32, 2.9, 0.26, 0.76);
      }
      continue;
    }
    // Gable: vertical boards, an attic window and a carved king post.
    s.use(BOARD, variant ? 0x86603f : 0x6d4529);
    const top = RIDGE - 0.12,
      slope = PITCH;
    const at = (x: number, y: number): [number, number] => [y, x];
    const tri: Point[] = [[-(top - 5) / slope, 5, 0.12], [(top - 5) / slope, 5, 0.12], [0, top, 0.12]];
    s.face(tri, tri.map(([x, y]) => at(x, y)), [0.82, 0.82, 0.45]);
    s.use(BEAM).box(0, 5.05, 0.16, w + 0.5, 0.26, 0.34);
    casement(s, 0, 5.98, 0.95, 0.8, false, 0.13);
    s.use({ ...BEAM, frost: 0 });
    for (const f of [-1, 1]) s.box(f * 1.55, 5.62, 0.2, 0.18, 2, 0.16, -f * 0.75);
    // Balcony with sawn balusters.
    s.use(BOARD, 0x77543a).box(0, 2.08, 0.75, w + 0.3, 0.12, 1.5, 0, 0, 0);
    s.use(BEAM).box(0, 1.93, 1.36, w + 0.34, 0.2, 0.16);
    for (const x of [-4.2, -1.45, 1.45, 4.2]) {
      s.box(x, 1.45, 0.62, 0.17, 0.17, 1.7, 0, -0.72);
      s.box(x, 2.65, 1.38, 0.15, 1.2, 0.15);
    }
    s.box(0, 3.16, 1.38, w + 0.3, 0.1, 0.17);
    s.box(0, 2.36, 1.38, w + 0.2, 0.08, 0.09);
    s.use(BOARD, variant ? 0x7d5b3e : 0x5f4029);
    const sawn = turn ? 13 : 26;
    for (let i = 0; i < sawn; i++) s.box(-4.1 + (i * 8.2) / (sawn - 1), 2.76, 1.38, 0.17, 0.74, 0.035);
    pillow(s, -2.25, 3.2, 1.38, 4.3, 0.17, 0.25);
    pillow(s, 2.3, 3.2, 1.38, 4.2, 0.14, 0.24);
    pillow(s, -2.7, 2.13, 1.05, 3.4, 0.22, 0.62);
    // Door between two wide windows, and a lantern beside it.
    s.use(BEAM, 0x5d3f28).box(0, 3.24, 0.12, 1.34, 2.28, 0.2);
    s.use(BOARD, 0x8a3b24).box(0, 3.18, 0.2, 1.08, 2.06, 0.08);
    pane(s, 0, 3.72, 0.25, 0.56, 0.56);
    s.use(BEAM).box(0, 3.72, 0.26, 0.05, 0.56, 0.03);
    for (const x of [-2.75, 2.75]) casement(s, x, 3.52, 1.65, 1.35, true, 0.15);
    s.use(IRON).box(0.92, 3.98, 0.32, 0.05, 0.05, 0.34);
    s.use(LAMP).box(0.92, 3.82, 0.46, 0.13, 0.2, 0.13);
    s.use(IRON).box(0.92, 3.95, 0.46, 0.19, 0.04, 0.19);
    for (const x of [-2.7, 2.7]) casement(s, x, 0.75, 1.1, 0.8, false);
    if (turn) continue;
    // Skis planted by the steps down to the snow.
    s.use(BEAM, 0x6b4a31);
    for (let i = 0; i < 5; i++) s.box(3.4, 1.86 - i * 0.22, 1.62 + i * 0.27, 1.3, 0.07, 0.3);
    for (const [i, color] of [0xb8c4c9, 0xb8c4c9, 0x1f6f8c, 0x1f6f8c, 0xc7a02c, 0xc7a02c].entries())
      s.use(CLOTH, color).box(1.7 + (i >> 1) * 0.26 + (i % 2) * 0.09, 2.5, 1.56, 0.075, 2, 0.02, 0.03 * ((i % 3) - 1), -0.13);
  }
  s.place();
  // Roof deck, its rafters, and boards that hide the raw ends.
  const run = EAVE / Math.cos(Math.atan(PITCH)),
    tilt = Math.atan(PITCH);
  for (const f of [-1, 1]) {
    s.use(BOARD, 0x5a3d27);
    s.box((f * EAVE) / 2, roofLine(EAVE / 2) - 0.08, 0, run, 0.13, GABLE * 2, -f * tilt, 0, 0, 0.55);
    s.use(BEAM, 0x4c3220);
    for (const z of [-GABLE, GABLE]) s.box((f * EAVE) / 2, roofLine(EAVE / 2) - 0.13, z, run + 0.06, 0.34, 0.09, -f * tilt);
    s.box(f * (EAVE + 0.02), roofLine(EAVE) - 0.12, 0, 0.08, 0.24, GABLE * 2);
    for (let i = 0; i <= 8; i++) s.box(f * 5, roofLine(5) - 0.24, -4.3 + i * 1.075, 1.2, 0.17, 0.14, -f * tilt, 0, 0, 0.6);
    for (const z of [-4.2, 4.2]) s.box(f * 2.4, roofLine(2.4) - 0.3, z, 0.2, 0.24, 1.2);
  }
  s.box(0, RIDGE - 0.32, 0, 0.24, 0.3, GABLE * 2 + 0.1);
  roofSnow(s, rand, 12, 9, 0.56);
  icicles(s, rand, 46);
  const [cx] = CHIMNEY(variant);
  s.use(STONE).box(cx, 6.9, -1, 0.95, 3.4, 0.95);
  s.use(STONE, 0xb9b4ab).box(cx, 8.64, -1, 1.16, 0.14, 1.16);
  s.use(IRON).rod([cx, 8.7, -1], [cx, 9.02, -1], 0.2, 0.2, 9);
  s.rod([cx, 9.12, -1], [cx, 9.24, -1], 0.32, 0.04, 9);
  pillow(s, cx, 8.7, -1, 1.12, 0.24, 1.12);
  return s.geometry();
}

export function farChalet(variant: number) {
  const s = new Shape();
  const log = variant ? 0x8a6746 : 0x774e34;
  s.use(STONE).box(0, -2, 0, 9.1, 8.1, 7.1);
  s.use(BOARD, log, 0.8).box(0, 3.55, 0, 9.3, 3.1, 7.3);
  for (const f of [0, 2]) {
    s.place(quarter(f, 3.6));
    const tri: Point[] = [[-4.6, 5, 0.06], [4.6, 5, 0.06], [0, RIDGE - 0.1, 0.06]];
    s.use(BOARD, log, 0.72).face(tri, tri.map(([x, y]) => [y, x]));
    s.use(BEAM).box(0, 2.6, 1.35, 9.3, 1.15, 0.12);
    s.box(0, 2.06, 0.7, 9.3, 0.16, 1.4);
    s.use(SNOW_FINISH).box(0, 3.24, 1.35, 9.2, 0.14, 0.24);
    for (const x of [-2.75, 2.75]) pane(s, x, 3.52, 0.1, 1.65, 1.35);
    pane(s, 0, 5.98, 0.1, 0.9, 0.8);
    s.use(BOARD, 0x6d3121).box(0, 3.2, 0.1, 1.1, 2.1, 0.06);
  }
  for (const f of [1, 3]) {
    s.place(quarter(f, 4.68));
    for (const x of [-1.8, 1.8]) pane(s, x, 3.5, 0.03, 1.15, 1.25);
  }
  s.place();
  s.use(BEAM, 0x3d291b);
  for (const f of [-1, 1]) s.box((f * EAVE) / 2, roofLine(EAVE / 2) - 0.12, 0, 6.12, 0.24, GABLE * 2, -f * Math.atan(PITCH), 0, 0, 0.6);
  roofSnow(s, mulberry32(5191 + variant * 77), 4, 2, 0.56);
  const [cx] = CHIMNEY(variant);
  s.use(STONE).box(cx, 7, -1, 0.95, 3.4, 0.95);
  s.use(SNOW_FINISH).box(cx, 8.8, -1, 1.05, 0.2, 1.05);
  return s.geometry();
}

/** A parked snow groomer. It faces -z and stands on y = 0. */
export function groomer() {
  const s = new Shape();
  for (const f of [-1, 1]) {
    // Rubber belts with steel cleats wrap a row of road wheels.
    const loop: Point[] = [
      [0, 0, -2], [0, 0.02, 2], [0, 0.35, 2.5], [0, 0.78, 2.5], [0, 1.02, 2.15], [0, 1.02, -2.1], [0, 0.8, -2.5], [0, 0.35, -2.5]
    ];
    const inner = f * 0.98,
      outer = f * 2.02;
    const left = Math.min(inner, outer),
      right = Math.max(inner, outer);
    s.use(RUBBER);
    for (let i = 0; i < loop.length; i++) {
      const a = loop[i],
        b = loop[(i + 1) % loop.length];
      s.face([[right, a[1], a[2]], [right, b[1], b[2]], [left, b[1], b[2]], [left, a[1], a[2]]]);
      const n = Math.round(Math.hypot(b[1] - a[1], b[2] - a[2]) / 0.4);
      s.use(IRON, 0x777d80);
      const angle = Math.atan2(b[1] - a[1], b[2] - a[2]);
      for (let k = 0; k < n; k++) {
        const t = (k + 0.5) / n;
        s.box((left + right) / 2, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t, 1.1, 0.07, 0.05, 0, -angle);
      }
      s.use(RUBBER);
    }
    s.use(RUBBER, 0x0d0f10);
    for (const x of [left + 0.03, right - 0.03]) {
      const side = loop.map(([, y, z]): Point => [x, 0.52 + (y - 0.52) * 0.9, z * 0.97]);
      s.face(x < (left + right) / 2 ? side : side.reverse());
    }
    for (const z of [-1.9, -0.95, 0, 0.95, 1.9])
{
      s.use(RUBBER, 0x26292b).rod([outer - f * 0.1, 0.52, z], [outer + f * 0.02, 0.52, z], 0.4, 0.37, 12, true);
      s.use(IRON, 0x6e2a22).rod([outer, 0.52, z], [outer + f * 0.05, 0.52, z], 0.15, 0.12, 8, true);
    }
  }
  s.use(IRON).box(0, 0.75, 0.1, 1.95, 0.5, 4.4);
  s.use(CAT).box(0, 1.35, 0.95, 2.3, 0.75, 2.5);
  s.box(0, 1.2, -1.35, 2.3, 0.5, 1.5);
  s.use(CAT, 0xd8d9d6).box(0, 1.35, 0.95, 2.32, 0.11, 2.52);
  // Cab: raked screen, thin pillars, red roof.
  const low = 1.45,
    high = 2.75;
  const plan = (y: number, front: number, back: number, w: number): Point[] => [[w, y, back], [w, y, front], [-w, y, front], [-w, y, back]];
  s.use(DARK_GLASS);
  const a = plan(low, -2.1, 0.05, 1.12),
    b = plan(high, -1.45, -0.05, 0.98);
  for (let i = 0; i < 4; i++) {
    const n = (i + 1) % 4;
    s.face([a[i], a[n], b[n], b[i]]);
    s.use(CAT).rod(a[i], b[i], 0.06, 0.06, 4);
    s.rod(a[i], a[n], 0.07, 0.07, 4);
    s.use(DARK_GLASS);
  }
  s.use(CAT).box(0, high + 0.05, -0.75, 2.1, 0.13, 1.6);
  s.use(IRON).box(0, high + 0.22, -1.4, 1.7, 0.09, 0.08);
  for (const x of [-0.7, -0.25, 0.25, 0.7]) s.use(IRON).box(x, high + 0.26, -1.46, 0.26, 0.2, 0.12);
  s.use(LAMP, 0xff8a1e).rod([0.7, high + 0.1, -0.3], [0.7, high + 0.32, -0.3], 0.09, 0.07, 8, true);
  s.use(IRON).rod([-0.85, 1.6, 0.35], [-0.85, 3, 0.35], 0.075, 0.075, 7, true);
  // Curved blade held by two arms, and the tiller that combs the piste.
  s.use(IRON, 0x8b9296);
  const blade = [[-0.05, -3.55], [0.3, -3.3], [0.8, -3.22], [1.2, -3.38]].map(([y, z]): Point[] => [[2.5, y, z], [0, y, z + 0.14], [-2.5, y, z]]);
  s.sheet(blade);
  s.use(IRON, 0x6d3a33).sheet(blade.map((row) => row.map(([x, y, z]): Point => [x, y, z + 0.06]).reverse()));
  for (const f of [-1, 1]) s.use(IRON).rod([f * 0.7, 0.6, -2.1], [f * 0.9, 0.5, -3.2], 0.09, 0.09, 6);
  s.use(IRON).box(0, 0.3, 3.2, 4.6, 0.32, 0.6);
  s.use(RUBBER).box(0, 0.05, 3.62, 4.7, 0.09, 0.6, 0, 0.3);
  for (const f of [-1, 1]) s.use(IRON).rod([f * 0.5, 0.8, 2.2], [f * 0.7, 0.55, 3.1], 0.08, 0.08, 5);
  pillow(s, 0, 1.72, 1, 2.2, 0.26, 2.3);
  pillow(s, 0.05, high + 0.1, -0.7, 1.7, 0.2, 1.1);
  for (const f of [-1, 1]) pillow(s, f * 1.5, 1.06, 0.1, 0.98, 0.16, 4);
  return s.geometry();
}

/** The race office: a small timing cabin on skids. Its window faces +z. */
export function timingHut() {
  const s = new Shape();
  s.use(BEAM);
  for (const x of [-1.2, 1.2]) s.box(x, 0, 0, 0.24, 1.2, 3.1);
  s.use(BOARD, 0x8c6343);
  s.box(0, 1.65, 0, 3.4, 2.3, 2.6, 0, 0, 0, 1);
  s.use(BEAM);
  for (const x of [-1.7, 1.7]) for (const z of [-1.3, 1.3]) s.box(x, 1.65, z, 0.15, 2.36, 0.15);
  for (let turn = 0; turn < 4; turn++) {
    s.place(quarter(turn, turn % 2 ? 1.7 : 1.3));
    if (turn === 2) s.use(BOARD, 0x31545c).box(0, 1.5, 0.05, 0.95, 1.95, 0.08);
    else casement(s, 0, 1.85, turn ? 1.4 : 2.3, 1, false, 0.01);
  }
  s.place();
  s.use(BEAM, 0x40301f).box(0, 2.98, 0.1, 4.1, 0.16, 3.5, 0, 0.1, 0, 0.6);
  s.place(new T.Matrix4().makeRotationX(0.1).setPosition(0, 0.02, 0.1));
  pillow(s, 0, 3.02, 0, 4.25, 0.42, 3.66);
  s.place();
  s.use(IRON).rod([1.35, 3, -1], [1.35, 6.2, -1], 0.035, 0.02, 5);
  for (const y of [4.9, 5.4, 5.9]) s.box(1.35, y, -1, 0.9 - (y - 4.9) * 0.5, 0.025, 0.025);
  for (const f of [-1, 1]) {
    // Horn loudspeakers.
    s.use(CLOTH, 0xc9ccc9).rod([-1.35 + f * 0.1, 3.75, 0.9], [-1.35 + f * 0.5, 3.8, 1.25], 0.06, 0.24, 10);
  }
  s.use(IRON).rod([-1.35, 3, 0.9], [-1.35, 3.85, 0.9], 0.03, 0.03, 5);
  return s.geometry();
}

/** Four people in winter clothes, about as tall as the riders. */
export function onlookers() {
  const s = new Shape();
  const people: [x: number, z: number, trousers: number, hat: number, cheer: number][] = [
    [-1.15, 0.1, 0x22262d, 0xd9d4c6, 1],
    [-0.35, -0.3, 0x3b3f42, 0x23282e, 0],
    [0.45, 0.15, 0x2a3448, 0x7e2436, 2],
    [1.2, -0.15, 0x26231f, 0xc9d2d6, 0]
  ];
  for (const [i, [x, z, trousers, hat, cheer]] of people.entries()) {
    const coat = { ...CLOTH, metal: -1 - i };
    const size = 1 + 0.05 * Math.sin(i * 5);
    s.place(new T.Matrix4().makeRotationY(0.5 * Math.sin(i * 2.7)).scale(new T.Vector3(size, size, size)).setPosition(x, 0, z));
    for (const f of [-1, 1]) {
      s.use(CLOTH, 0x1b1d20).box(f * 0.13, 0.04, 0.04, 0.15, 0.2, 0.32);
      s.use(CLOTH, trousers).rod([f * 0.13, 0.08, 0], [f * 0.1, 0.86, 0], 0.09, 0.115, 6);
      s.use(coat, 0xffffff);
      const up = cheer && (cheer === 2 || f > 0);
      const elbow: Point = up ? [f * 0.46, 1.56, 0.08] : [f * 0.34, 1.12, 0.03];
      const hand: Point = up ? [f * 0.36, 1.92, 0.1] : [f * 0.2, 1.02, 0.25];
      s.rod([f * 0.2, 1.42, 0], elbow, 0.085, 0.07, 6);
      s.rod(elbow, hand, 0.07, 0.055, 6);
      s.use(CLOTH, 0x202327).rod(hand, [hand[0], hand[1] + (up ? 0.12 : -0.06), hand[2] + 0.04], 0.06, 0.045, 5, true);
    }
    s.use(coat, 0xffffff);
    s.rod([0, 0.78, 0], [0, 1.18, 0], 0.22, 0.215, 8);
    s.rod([0, 1.18, 0], [0, 1.52, 0], 0.215, 0.12, 8, true);
    s.use(CLOTH, 0xc48f74).rod([0, 1.5, 0.01], [0, 1.68, 0.02], 0.095, 0.105, 7);
    s.use(CLOTH, hat).rod([0, 1.66, 0.01], [0, 1.8, 0], 0.122, 0.105, 8);
    s.rod([0, 1.8, 0], [0, 1.88, 0], 0.105, 0.02, 8);
  }
  return s.geometry();
}

/** One bay of orange snow fencing, 2.4 m long, with its bamboo post. The
 * origin is the foot of the post and the net runs along +x. */
export function fence() {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 128;
  const c = canvas.getContext('2d')!;
  const rand = mulberry32(881);
  c.fillStyle = 'rgba(222,88,24,0.02)';
  c.fillRect(0, 0, 256, 128);
  c.fillStyle = '#dc5a1c';
  for (let y = 0; y < 128; y += 14) c.fillRect(16, y, 240, y % 56 ? 4.5 : 8);
  for (let x = 16; x < 256; x += 12) c.fillRect(x, 0, 4, 128);
  c.fillStyle = 'rgba(245,250,255,.75)';
  for (let i = 0; i < 90; i++) c.fillRect(16 + rand() * 240, rand() ** 0.3 * 128, 1 + rand() * 6, 1 + rand() * 3);
  c.fillStyle = '#b79a63';
  c.fillRect(0, 0, 15, 128);
  c.fillStyle = '#7d6237';
  for (let y = 9; y < 128; y += 27) c.fillRect(0, y, 15, 3);
  const map = new T.CanvasTexture(canvas);
  map.colorSpace = T.SRGBColorSpace;
  map.anisotropy = 4;
  const net = new T.PlaneGeometry(2.4, 1.05, 4, 2).translate(1.2, 0.66, 0);
  const p = net.attributes.position,
    uv = net.attributes.uv;
  for (let i = 0; i < p.count; i++) {
    const t = p.getX(i) / 2.4,
      h = uv.getY(i);
    const belly = Math.sin(t * Math.PI);
    p.setY(i, p.getY(i) - belly * 0.09 * h);
    p.setZ(i, belly * 0.12 * (1 - Math.abs(h - 0.4)));
    uv.setX(i, (18 + t * 237) / 256);
  }
  const post = new T.CylinderGeometry(0.028, 0.032, 1.75, 5, 1).translate(0, 0.62, 0);
  for (let i = 0; i < post.attributes.uv.count; i++) post.attributes.uv.setX(i, 0.01 + post.attributes.uv.getX(i) * 0.03);
  net.computeVertexNormals();
  const parts = [net, post].map((g) => g.toNonIndexed());
  const geometry = new T.BufferGeometry();
  for (const key of ['position', 'normal', 'uv']) {
    const size = parts[0].attributes[key].itemSize;
    geometry.setAttribute(key, new T.Float32BufferAttribute(parts.flatMap((g) => Array.from(g.attributes[key].array)), size));
  }
  // Blended rather than cut out: at speed the mesh melts into a clean tint.
  const material = new T.MeshStandardMaterial({ map, transparent: true, side: T.DoubleSide, roughness: 0.75, depthWrite: false, forceSinglePass: true });
  return { geometry, material };
}

const PUFFS = 9;
/** Wood smoke from the chimneys, one draw for every lodge on the trail. The
 * puffs age in the shader, so a replay can seek without a warm-up. */
export function smoke(sites: { matrix: T.Matrix4; variant: number }[]) {
  const age: number[] = [],
    corner: number[] = [],
    index: number[] = [];
  for (let i = 0; i < PUFFS; i++) {
    for (const [x, y] of UNIT) {
      corner.push(x * 2 - 1, y * 2 - 1, 0);
      age.push(i / PUFFS);
    }
    index.push(i * 4, i * 4 + 1, i * 4 + 2, i * 4, i * 4 + 2, i * 4 + 3);
  }
  const g = new T.InstancedBufferGeometry();
  g.setAttribute('position', new T.Float32BufferAttribute(corner, 3));
  g.setAttribute('age', new T.Float32BufferAttribute(age, 1));
  g.setIndex(index);
  g.setAttribute(
    'source',
    new T.InstancedBufferAttribute(
      new Float32Array(sites.flatMap(({ matrix, variant }) => new T.Vector3(...CHIMNEY(variant)).applyMatrix4(matrix).toArray())),
      3
    )
  );
  g.instanceCount = sites.length;
  const material = new T.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    fog: true,
    uniforms: {
      ...T.UniformsUtils.clone(T.UniformsLib.fog),
      ...lightUniforms,
      drift: { value: 1 }
    },
    vertexShader: /* glsl */ `
      attribute float age;
      attribute vec3 source;
      uniform float windTime, drift;
      varying vec2 vCorner;
      varying float vAge;
      varying float vSeed;
      #include <fog_pars_vertex>
      void main() {
        vSeed = fract(sin(source.z * 7.13 + age * 91.7) * 43.7);
        vAge = fract(age + (windTime * drift + source.z) * .085);
        vCorner = position.xy;
        vec3 p = source;
        p.y += 3.6 * pow(vAge, .72);
        p.x += 4.6 * vAge * vAge + .3 * sin(vAge * 9. + source.z);
        p.z += 1.2 * vAge * sin(vSeed * 6.3);
        vec4 mvPosition = viewMatrix * vec4(p, 1.);
        mvPosition.xy += position.xy * (.2 + 1.25 * vAge);
        gl_Position = projectionMatrix * mvPosition;
        // Collapse distant plumes before they cost any fill.
        if (distance(source, cameraPosition) > 170.) gl_Position = vec4(0., 0., 2., 1.);
        #include <fog_vertex>
      }`,
    fragmentShader: /* glsl */ `
      uniform vec3 sunColor, skyColor;
      varying vec2 vCorner;
      varying float vAge;
      varying float vSeed;
      #include <fog_pars_fragment>
      void main() {
        float r = length(vCorner);
        float a = atan(vCorner.y, vCorner.x) + vSeed * 6.3;
        float edge = .72 + .16 * sin(a * 3. + vSeed * 9.) + .08 * sin(a * 7. - vAge * 5.);
        float body = 1. - smoothstep(edge * .15, edge, r);
        float alpha = body * .6 * smoothstep(0., .06, vAge) * (1. - vAge) * (1. - vAge * .4);
        if (alpha < .004) discard;
        // The sun stands behind the plume, so its thin rim glows.
        vec3 color = mix(skyColor * .5, sunColor * .95, .35 + .5 * smoothstep(.1, .8, r));
        gl_FragColor = vec4(color, alpha);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
        #include <fog_fragment>
      }`
  });
  const mesh = new T.Mesh(g, material);
  mesh.frustumCulled = false;
  return mesh;
}
