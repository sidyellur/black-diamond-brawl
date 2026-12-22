import { Matrix4 } from 'three';
import { type Finish, PAINT, type Point, Shape, SNOW_FINISH, STEEL } from './Surfaces';

// A modern eight-seat gondola line. Local origins sit on the haul rope, so
// a tower, a grip and the rope always meet whatever the ground does below.

const RED: Finish = { color: 0xb3211a, layer: PAINT, rough: 0.3, tile: 1.6 };
const WHITE: Finish = { color: 0xdfe3e4, layer: PAINT, rough: 0.34, tile: 1.6 };
const RUBBER: Finish = { color: 0x14181c, layer: PAINT, rough: 0.75, tile: 1 };
const GALVANISED: Finish = { color: 0x9aa3a8, layer: STEEL, rough: 0.48, metal: 0.72, tile: 1.4, frost: 0.55 };
const DARK_STEEL: Finish = { color: 0x343c42, layer: STEEL, rough: 0.52, metal: 0.55, tile: 1.1, frost: 0.5 };
const COLUMN: Finish = { color: 0x53656a, layer: PAINT, rough: 0.55, metal: 0.15, tile: 2.6, frost: 0.45 };
const CONCRETE: Finish = { color: 0x9b9a95, layer: PAINT, rough: 0.95, tile: 1.3, frost: 0.95 };
const PADDING: Finish = { color: 0xd4571a, layer: PAINT, rough: 0.72, tile: 1.1, frost: 0.4 };
const SEAT: Finish = { color: 0x2c3338, layer: PAINT, rough: 0.8, tile: 1 };

/** Rounded rectangle in plan, at one height. */
function ring(y: number, w: number, l: number, sides: number, power = 0.42): Point[] {
  return Array.from({ length: sides }, (_, i) => {
    const t = ((i + 0.5) / sides) * Math.PI * 2,
      c = Math.cos(t),
      s = -Math.sin(t);
    return [Math.sign(c) * Math.abs(c) ** power * w, y, Math.sign(s) * Math.abs(s) ** power * l];
  });
}

const HALF = 1.08,
  LONG = 1.3;
const BELT = -2.62,
  HEAD = -1.52,
  DROP = 0.6;

const body = () => new Shape().place(new Matrix4().makeTranslation(0, -DROP, 0));

function hanger(s: Shape, sides: number) {
  // The arm bows clear of the sheaves on its way up to the grip.
  s.place().use(GALVANISED);
  const arm: Point[] = [
    [0, -1.1 - DROP, 0],
    [0.03, -1.35, 0],
    [0.3, -1.05, 0],
    [0.34, -0.3, 0],
    [0.12, -0.05, 0]
  ];
  for (let i = 1; i < arm.length; i++) s.rod(arm[i - 1], arm[i], 0.065, 0.06, sides);
  s.use(DARK_STEEL);
  s.box(0.06, 0.02, 0, 0.2, 0.17, 0.62);
}

export function cabin() {
  const s = body();
  const sides = 24;
  s.use(RED).sheet(
    [
      ring(-3.56, 0.62, 0.8, sides),
      ring(-3.52, 0.84, 1.04, sides),
      ring(-3.38, 0.99, 1.2, sides),
      ring(-3.12, 1.06, 1.28, sides),
      ring(BELT - 0.14, HALF, LONG, sides)
    ],
    true,
    (p) => 0.62 + 0.38 * Math.min(1, (p[1] + 3.56) / 0.4)
  );
  s.use(WHITE).sheet([ring(BELT - 0.14, HALF + 0.004, LONG + 0.004, sides), ring(BELT, HALF, LONG, sides)], true);
  s.use(RED).sheet([ring(HEAD, 1.02, 1.22, sides), ring(-1.32, 1, 1.18, sides), ring(-1.24, 0.94, 1.12, sides)], true);
  // Snow that has ridden up since the morning, settled into a soft cushion.
  s.use(SNOW_FINISH).sheet(
    [ring(-1.25, 0.95, 1.13, 14), ring(-1.15, 0.93, 1.1, 14), ring(-1.07, 0.8, 0.96, 14), ring(-1.04, 0.42, 0.5, 14), ring(-1.03, 0.01, 0.01, 14)],
    true
  );
  s.use(DARK_STEEL);
  s.face(ring(-3.56, 0.62, 0.8, 12).reverse());
  s.use(SEAT, 0x3a4248);
  s.face(ring(-3.2, 1.03, 1.24, 12));
  s.use(SEAT, 0xb9bdb8, 0.6);
  s.face(ring(HEAD, 1.02, 1.22, 12).reverse());
  // Pillars, door seams and window seals.
  s.use(RUBBER);
  const post = (x: number, z: number, w: number, l: number) => {
    const k = 0.945;
    s.rod([x, BELT - 0.02, z], [x * k, HEAD + 0.02, z * k], Math.max(w, l), Math.max(w, l), 4);
  };
  for (const f of [-1, 1]) {
    post(f * HALF, 0, 0.035, 0.035);
    for (const g of [-1, 1]) {
      post(f * HALF, g * 0.62, 0.05, 0.05);
      post(f * 0.93, g * 1.17, 0.075, 0.075);
      post(f * 0.33, g * LONG, 0.035, 0.035);
    }
    s.box(f * (HALF + 0.01), -2.95, 0, 0.02, 0.74, 0.024);
    s.box(f * (HALF + 0.03), -2.86, 0.62 * f, 0.05, 0.05, 0.3);
    // Ski tubes on the door side and a bumper rail at the waist.
    s.box(f * (HALF + 0.03), BELT - 0.42, 0, 0.05, 0.07, 1.7);
  }
  s.use(GALVANISED);
  for (const z of [-0.85, -0.68, -0.51]) s.rod([HALF + 0.13, -3.35, z], [HALF + 0.13, -2.45, z], 0.055, 0.062, 6);
  s.box(HALF + 0.08, -3.3, -0.68, 0.16, 0.05, 0.5);
  s.box(HALF + 0.08, -2.6, -0.68, 0.16, 0.05, 0.5);
  s.box(0, -1.13, 0, 1.4, 0.09, 0.14);
  // Facing benches, and a few passengers looking out over the run.
  s.use(SEAT);
  for (const f of [-1, 1]) {
    s.box(0, -2.92, f * 0.9, 1.76, 0.1, 0.44);
    s.box(0, -2.55, f * 1.1, 1.7, 0.62, 0.09, 0, f * 0.12);
  }
  for (const [x, z, jacket, hat] of [
    [-0.52, 0.86, 0x2d6e8f, 0xe5e2d8],
    [0.1, 0.88, 0xc98a1c, 0x24282d],
    [0.44, -0.86, 0x6a2436, 0xd8dde0],
    [-0.4, -0.88, 0x39543a, 0xb0442a]
  ]) {
    s.use(SEAT, jacket);
    s.rod([x, -2.88, z], [x, -2.3, z], 0.21, 0.15, 7);
    s.use(SEAT, hat);
    s.rod([x, -2.28, z], [x, -2.02, z], 0.125, 0.08, 7, true);
  }
  hanger(s, 7);
  return s.geometry();
}

/** Window panes, drawn separately because they are transparent. */
export function cabinGlass() {
  const s = body();
  s.use({ color: 0xffffff, layer: PAINT, rough: 0.1 });
  s.sheet([ring(BELT, HALF - 0.005, LONG - 0.005, 24), ring((BELT + HEAD) / 2, HALF - 0.01, LONG - 0.01, 24), ring(HEAD, 1.015, 1.215, 24)], true);
  return s.geometry();
}

/** Past about eighty metres the panes read as dark bands with a sky glint. */
export function farCabin() {
  const s = body();
  const sides = 8;
  s.use(RED).sheet([ring(-3.55, 0.8, 1, sides, 0.6), ring(BELT, HALF, LONG, sides, 0.6)], true);
  s.use({ color: 0x34505e, layer: PAINT, rough: 0.12, metal: 0.35 }).sheet([ring(BELT, HALF, LONG, sides, 0.6), ring(HEAD, 1.02, 1.22, sides, 0.6)], true);
  s.use(RED).sheet([ring(HEAD, 1.02, 1.22, sides, 0.6), ring(-1.24, 0.94, 1.12, sides, 0.6)], true);
  s.use(SNOW_FINISH).sheet([ring(-1.24, 0.94, 1.12, sides, 0.6), ring(-1.06, 0.5, 0.6, sides, 0.6), ring(-1.04, 0.01, 0.01, sides)], true);
  s.use(DARK_STEEL).face(ring(-3.55, 0.8, 1, sides, 0.6).reverse());
  hanger(s, 3);
  return s.geometry();
}

export const LANE = 3;
export const TOWER_HEIGHT = 14;
const BASE = -TOWER_HEIGHT;
/** The arm stops short of the rope so hangers swing past outside it. */
const ARM = 2.75;
const RADIUS = (y: number) => 0.29 + (0.15 * -y) / TOWER_HEIGHT;

export function tower() {
  const s = new Shape();
  s.use(CONCRETE).rod([0, BASE - 2.4, 0], [0, BASE + 0.62, 0], 0.76, 0.74, 14, true);
  s.use(COLUMN);
  const joints = [BASE + 0.62, -9.2, -4.6, -0.85];
  for (let i = 1; i < joints.length; i++) s.rod([0, joints[i - 1], 0], [0, joints[i], 0], RADIUS(joints[i - 1]), RADIUS(joints[i]), 14);
  // Bolted flanges where the sections were stacked by helicopter.
  for (const y of joints.slice(0, 3)) {
    const r = RADIUS(y) + 0.13;
    s.use(GALVANISED);
    s.rod([0, y - 0.05, 0], [0, y + 0.05, 0], r, r, 14, true);
    s.use(DARK_STEEL);
    for (let i = 0; i < 8; i++) {
      const t = (i / 8) * Math.PI * 2;
      s.rod([Math.cos(t) * (r - 0.055), y - 0.1, Math.sin(t) * (r - 0.055)], [Math.cos(t) * (r - 0.055), y + 0.11, Math.sin(t) * (r - 0.055)], 0.03, 0.004, 4);
    }
  }
  // Crash padding, laced around the foot of the column.
  s.use(PADDING);
  const pad = (y: number, r: number): Point[] => ring(y, r, r, 14, 1);
  for (let i = 0; i < 2; i++) {
    const y = BASE + 0.66 + i * 1.12;
    s.use(PADDING, i ? 0xd4571a : 0xc94f18);
    s.sheet([pad(y, 0.5), pad(y + 0.04, 0.6), pad(y + 0.5, 0.635), pad(y + 1.02, 0.6), pad(y + 1.07, 0.5)], true);
    s.use(RUBBER);
    for (const h of [0.27, 0.8]) s.rod([0, y + h - 0.035, 0], [0, y + h + 0.035, 0], 0.645, 0.645, 14);
  }
  s.use(SNOW_FINISH).sheet([pad(BASE + 2.84, 0.6), pad(BASE + 2.97, 0.54), pad(BASE + 3.03, 0.4)], true);
  // Ladder up the uphill face, with stand-offs back to the column.
  s.use(GALVANISED);
  const face = 0.62;
  for (const x of [-0.19, 0.19]) s.rod([x, BASE + 3, face], [x, 0.7, face - 0.06], 0.022, 0.022, 4);
  for (let y = BASE + 3.2; y < 0.3; y += 0.46) s.rod([-0.19, y, face - 0.02], [0.19, y, face - 0.02], 0.014, 0.014, 3);
  for (let y = BASE + 3.6; y < 0; y += 2.4) for (const x of [-0.19, 0.19]) s.rod([x, y, face - 0.02], [x * 0.7, y, 0.2], 0.018, 0.018, 3);
  // Yellow number board. Riders use them to say where they are.
  s.use({ color: 0xe0b32a, layer: PAINT, rough: 0.5, tile: 0.9 }).box(0, -9.95, 0.48, 0.62, 0.46, 0.03);
  s.use(RUBBER).box(-0.1, -9.95, 0.5, 0.09, 0.3, 0.02);
  s.box(0.12, -9.95, 0.5, 0.09, 0.3, 0.02);

  // Plate-girder crossarm, deepest at the column.
  const arm = (z: number, dir: number): Point[] => {
    const p: Point[] = [[-ARM, -0.92, z], [0, -1.5, z], [ARM, -0.92, z], [ARM, -0.62, z], [-ARM, -0.62, z]];
    return dir > 0 ? p : p.reverse();
  };
  s.use(COLUMN);
  s.face(arm(0.17, 1));
  s.face(arm(-0.17, -1));
  s.box(0, -0.6, 0, ARM * 2, 0.06, 0.5);
  for (const f of [-1, 1]) {
    s.box((f * ARM) / 2, -1.21, 0, ARM * 1.02, 0.05, 0.5, f * 0.208, 0, 0, 0.6);
    for (const x of [0.6, 1.2, 1.8]) s.box(f * x, -0.96 + x * 0.09, 0, 0.04, 0.72 - x * 0.2, 0.42);
  }
  for (const f of [-1, 1]) {
    const x = f * LANE;
    // Sheave train: two bogies on a rocker, with the rope riding on top.
    s.use(DARK_STEEL);
    s.box(x - f * 0.16, -0.46, 0, 0.07, 0.22, 2.5);
    s.rod([x - f * 0.35, -0.5, 0], [x + f * 0.1, -0.5, 0], 0.1, 0.1, 8, true);
    for (const g of [-1, 1]) {
      s.box(x - f * 0.12, -0.33, g * 0.86, 0.06, 0.18, 1.5);
      for (const z of [0.34, 0.86, 1.38]) {
        s.use(RUBBER).rod([x - 0.05, -0.26, g * z], [x + 0.05, -0.26, g * z], 0.22, 0.22, 10, true);
        s.use(GALVANISED).rod([x - 0.065, -0.26, g * z], [x + 0.065, -0.26, g * z], 0.1, 0.1, 5, true);
        s.use(DARK_STEEL);
      }
    }
    // Grated catwalk and handrail for the lift mechanics.
    const w = f * 2.38,
      rail = w - f * 0.25;
    s.use(GALVANISED).box(w, -0.55, 0, 0.54, 0.05, 3.5);
    for (const z of [-1.7, -0.57, 0.57, 1.7]) s.rod([rail, -0.55, z], [rail, 0.48, z], 0.02, 0.02, 4);
    for (const y of [-0.04, 0.48]) s.rod([rail, y, -1.7], [rail, y, 1.7], 0.02, 0.02, 4);
    // Lifting frame over the rope.
    s.use(COLUMN);
    s.box(f * 1.75, 0.12, 0, 0.13, 1.5, 0.13);
    s.box(f * 2.5, 0.84, 0, 1.75, 0.12, 0.14);
  }
  s.box(0, 0.84, 0, 3.8, 0.14, 0.16);
  s.use(SNOW_FINISH).box(0, -0.53, 0, 4.1, 0.1, 0.44);
  return s.geometry();
}

export function farTower() {
  const s = new Shape();
  s.use(CONCRETE).rod([0, BASE - 2.4, 0], [0, BASE + 0.62, 0], 0.75, 0.75, 6, true);
  s.use(PADDING).rod([0, BASE + 0.62, 0], [0, BASE + 2.9, 0], 0.62, 0.62, 6, true);
  s.use(COLUMN).rod([0, BASE + 2.9, 0], [0, -0.85, 0], 0.43, 0.3, 6);
  s.box(0, -0.9, 0, ARM * 2, 0.6, 0.42);
  s.box(0, 0.84, 0, 7, 0.14, 0.16);
  s.use(SNOW_FINISH).box(0, -0.55, 0, 5, 0.1, 0.46);
  for (const f of [-1, 1]) {
    s.use(DARK_STEEL).box(f * LANE, -0.3, 0, 0.2, 0.42, 3.2);
    s.use(COLUMN).box(f * 1.75, 0.12, 0, 0.13, 1.5, 0.13);
    s.use(GALVANISED).box(f * 2.38, -0.4, 0, 0.5, 0.4, 3.4);
  }
  return s.geometry();
}
