import { RIDER, RIVAL_SUITS, mix } from '../render/palette';
import { PixelCanvas } from '../render/pixel';
import type { Point } from '../render/vectorArt';
import { RiderSurface } from './riderSurface';

/** Original high-resolution depth-shaded riders, rendered once at boot. */
export const RIDER_FRAME_SIZE = 192;
export type RiderPose = 'lean-left' | 'center' | 'lean-right' | 'jump' | 'tumble' | 'hit' | 'swing' | 'indy' | 'tail' | 'tuck';
export interface RiderPalette { suit: number; board: number }
export const PLAYER_RIDER_PALETTE: RiderPalette = { suit: RIDER.suit, board: RIDER.board };
export const RIVAL_RIDER_PALETTES: RiderPalette[] = RIVAL_SUITS.map((suit, i) => ({
  suit, board: i % 2 === 0 ? RIDER.boardAlt : RIDER.board
}));

type Pose = {
  hip: Point; shoulder: Point; head: Point; tilt: number;
  elbows: [Point, Point]; hands: [Point, Point]; knees: [Point, Point];
  board: [x: number, y: number, angle: number];
};

// Flexion happens at the knees and hips. The hands spread on takeoff and
// drop on the loaded edge, while both boots stay locked to their bindings.
const POSES: Record<RiderPose, Pose> = {
  center: {
    hip: [83, 108], shoulder: [106, 62], head: [118, 38], tilt: 0.27,
    elbows: [[58, 84], [138, 86]], hands: [[37, 104], [162, 89]],
    knees: [[64, 132], [137, 121]], board: [96, 166, -0.19]
  },
  'lean-left': {
    hip: [80, 117], shoulder: [56, 70], head: [51, 44], tilt: -0.19,
    elbows: [[25, 106], [102, 68]], hands: [[16, 137], [131, 58]],
    knees: [[53, 144], [116, 129]], board: [98, 166, -0.195]
  },
  'lean-right': {
    hip: [112, 117], shoulder: [137, 68], head: [149, 43], tilt: 0.2,
    elbows: [[88, 58], [166, 105]], hands: [[58, 43], [175, 133]],
    knees: [[78, 130], [138, 147]], board: [94, 166, 0.195]
  },
  tuck: {
    hip: [83, 121], shoulder: [111, 84], head: [130, 66], tilt: 0.56,
    elbows: [[70, 97], [151, 106]], hands: [[45, 110], [127, 117]],
    knees: [[67, 132], [137, 116]], board: [96, 166, -0.19]
  },
  jump: {
    hip: [94, 103], shoulder: [100, 55], head: [106, 31], tilt: 0.16,
    elbows: [[51, 59], [144, 58]], hands: [[22, 43], [172, 34]],
    knees: [[54, 117], [137, 108]], board: [96, 159, -0.19]
  },
  indy: {
    hip: [82, 107], shoulder: [104, 70], head: [120, 52], tilt: 0.5,
    elbows: [[54, 59], [131, 109]], hands: [[30, 33], [104, 148]],
    knees: [[46, 123], [137, 109]], board: [96, 148, -0.35]
  },
  tail: {
    hip: [95, 103], shoulder: [117, 67], head: [135, 49], tilt: 0.57,
    elbows: [[69, 58], [153, 79]], hands: [[47, 29], [157, 105]],
    knees: [[54, 130], [128, 90]], board: [94, 142, -0.585]
  },
  swing: {
    hip: [89, 105], shoulder: [101, 55], head: [109, 30], tilt: 0.17,
    elbows: [[57, 80], [148, 54]], hands: [[81, 94], [178, 42]],
    knees: [[53, 133], [138, 125]], board: [96, 166, -0.19]
  },
  hit: {
    hip: [103, 111], shoulder: [77, 64], head: [58, 43], tilt: -0.39,
    elbows: [[39, 88], [123, 55]], hands: [[14, 68], [142, 26]],
    knees: [[54, 117], [144, 136]], board: [97, 166, 0.16]
  },
  tumble: {
    hip: [96, 142], shoulder: [55, 120], head: [35, 104], tilt: -0.9,
    elbows: [[24, 147], [85, 84]], hands: [[40, 171], [74, 58]],
    knees: [[120, 166], [118, 94]], board: [155, 114, 1.25]
  }
};

const INK = 0x112130;
const STEEL = 0x88a2bb;
const BRASS = 0xffad39;
const WHITE = 0xf5f6ec;
const at = (a: Point, x: number, y: number): Point => [a[0] + x, a[1] + y];
function rotate([cx, cy]: Point, angle: number, x: number, y: number): Point {
  return [cx + x * Math.cos(angle) - y * Math.sin(angle), cy + y * Math.cos(angle) + x * Math.sin(angle)];
}

function board(r: RiderSurface, s: Pose, color: number, crashed: boolean): [Point, Point] {
  const [x, y, angle] = s.board;
  const p = (u: number, v: number) => rotate([x, y], angle, u, v);
  const half = crashed ? 72 : 81;
  const paint = mix(color, WHITE, 0.15);
  r.sweep(p(-half, 0), p(half, 0), 15, (u, v) => {
    const d = (v * 2 - 1) * half;
    const end = Math.max(0, (Math.abs(d) - half + 16) / 16);
    const width = (6.8 + Math.abs(d) * 0.034) * Math.sqrt(1 - end * end);
    const edge = -u + end * end * 5;
    if (Math.abs(edge) > width) return;
    let base = color;
    const stripe = Math.abs(d - edge * 0.55);
    if (stripe < 39) base = INK;
    else if (stripe > 66) base = color;
    else if (stripe > 59) base = INK;
    else if (stripe > 53) base = WHITE;
    else if (stripe > 45) base = paint;
    if (Math.abs(d) < 14 && Math.abs(d) < 12 - Math.abs(edge) * 2) base = color;
    if (edge > width - 3) base = edge > width - 1.7 ? INK : STEEL;
    return [-22 + edge * 0.4 + end * 2, base];
  });
  const boots: [Point, Point] = [p(-27, -7), p(27, -7)];
  for (const side of [-1, 1]) {
    const j = side * 27;
    // Rounded toe, tread and shell. The nearer boot kicks out slightly.
    r.sweep(p(j - 2 * side, -23), p(j, 4), 18, (u, v) => {
      const toe = side * u;
      const span = Math.max(0, v - 0.45) * 15;
      if (toe < -10 || toe > 7 + span || v < 0.08 && Math.abs(u) > 7) return;
      const base = v > 0.92 ? INK : v > 0.85 ? STEEL : v > 0.6 ? RIDER.boot : RIDER.glove;
      return [-16 + Math.sqrt(Math.max(0, 100 - u * u)) * 0.45, base];
    });
    // Heel cup and ankle ratchets anchored to the board, not the calf.
    r.sweep(p(j - 2 * side, -16), p(j, 2), 11, (u, v) => {
      if (Math.abs(u) > 8 + 3 * v) return;
      let base = v < 0.08 || v > 0.85 ? color : INK;
      if (v + side * u * 0.016 > 0.36 && v + side * u * 0.016 < 0.57) base = side * u > 4 ? BRASS : STEEL;
      return [-1 + 2 * Math.cos(u / 9), base];
    });
  }
  return boots;
}

/** Capped, tapered shells sewn around the upper and lower limbs. The two
 * folds at each flexion point wrap around a cylinder as the limb turns. */
function cloth(r: RiderSurface, a: Point, b: Point, az: number, bz: number, radius: number,
  color: number, joint: 'thigh' | 'shin' | 'arm' | 'sleeve'): void {
  const dx = b[0] - a[0], dy = b[1] - a[1];
  const length = Math.hypot(dx, dy);
  const allowance = 0.73 * radius;
  const start = at(a, -dx * allowance / length, -dy * allowance / length);
  const end = at(b, dx * allowance / length, dy * allowance / length);
  const panel = mix(color, INK, 0.48);
  r.sweep(start, end, radius * 1.25, (x, t) => {
    const d = t * (length + 2 * allowance) - allowance;
    const v = Math.max(0, Math.min(1, d / length));
    const cap = Math.max(0, -d, d - length) / allowance;
    const u = x / radius;
    const seam = v + 0.06 * u;
    const wrinkle = 0.48 * Math.sin(0.47 * d + 0.19 * x) + 0.28 * Math.sin(0.83 * d - 0.31 * x);
    const half = radius * (1 - (joint === 'sleeve' ? 0.23 : 0.13) * v) + wrinkle;
    const q = 1 - (x / half) ** 2 - cap * cap;
    if (q <= 0) return;
    let base = color;
    if (joint === 'arm') {
      if (seam < 0.44) base = INK;
      if (seam > 0.48 && seam < 0.57) base = WHITE;
    }
    if (joint === 'sleeve' && seam > 0.72) base = INK;
    if (joint === 'shin' && (seam > 0.74 || seam < 0.16)) base = panel;
    if (joint === 'thigh' && seam > 0.3 && seam < 0.64 && Math.abs(u) < 0.62)
      base = seam < 0.34 ? STEEL : panel;
    const lift = (joint === 'arm' ? 0.45 : 0.67) * wrinkle;
    return [az + (bz - az) * v + half * Math.sqrt(q) + lift, base];
  });
}

function glove(r: RiderSurface, elbow: Point, hand: Point, z: number): void {
  const angle = Math.atan2(elbow[0] - hand[0], hand[1] - elbow[1]);
  const p = (x: number, y: number) => rotate(hand, angle, x, y);
  r.sweep(p(0, -9), p(0, 11), 8, (x, t) => {
    const q = 1 - (x / 7) ** 2 - (2 * t - 1) ** 4;
    if (q < 0) return;
    const color = t < 0.24 || t > 0.7 ? INK : t < 0.35 ? STEEL : RIDER.glove;
    return [z + 6 * Math.sqrt(q), color];
  });
  r.sweep(p(4, -4), p(9, 4), 3, (x, t) => {
    const q = 1 - (x / 3) ** 2 - (2 * t - 1) ** 2;
    if (q > 0) return [z + 1 + 2 * Math.sqrt(q), RIDER.glove];
  });
}

function jacket(r: RiderSurface, s: Pose, suit: number): void {
  const panel = mix(suit, INK, 0.65);
  const [x, y] = s.shoulder;
  const [dx, dy] = [s.hip[0] - x, s.hip[1] - y];
  const len = Math.hypot(dx, dy);
  r.sweep(at(s.shoulder, -dx * 11 / len, -dy * 11 / len), at(s.hip, dx * 10 / len, dy * 10 / len), 28, (u, v) => {
    const chest = v * (len + 21);
    const hem = v + Math.abs(u) * 0.0017;
    const fold = Math.sin(chest * 0.55 + u * 0.15) * Math.max(0, v - 0.3)
      + 0.28 * Math.sin(chest * 0.69 - u * 0.26);
    const width = 22.5 + 2 * Math.cos(v * 4) + 0.6 * fold;
    const q = 1 - (u / width) ** 2 - Math.max(0, 1 - v / 0.23) ** 2;
    if (q <= 0 || hem > 0.995) return;
    const seam = Math.abs(u + 3 - 2 * v) - (0.57 + (v - 0.5) ** 2) * width;
    let color = suit;
    if (hem > 0.9 || seam > 3.2) color = panel;
    if (hem > 0.84 && hem < 0.868 && u < -9) color = WHITE;
    if (Math.abs(seam) < 0.65) color = panel;
    if (hem > 0.95) color = INK;
    // Sewn mountain insignia, contrasting against every equippable jacket.
    const peak = Math.abs(u + 3);
    const ridge = chest - 29 - peak * 0.68;
    if (peak < 9 && ridge > 0 && ridge < 4) color = WHITE;
    if (peak < 6 && ridge > 5 && ridge < 7) color = INK;
    return [2 + 14 * Math.sqrt(q) + 1.25 * fold - 0.12 * u, color];
  });
  // Gathered hood and high storm collar.
  r.sweep(at(s.shoulder, 1, -13), at(s.shoulder, -2, 18), 21, (u, v) => {
    const q = 1 - (u / 20) ** 2 - (2 * v - 1) ** 2;
    if (q < 0) return;
    const seam = v + Math.abs(u) * 0.016;
    const color = seam > 0.98 ? INK : seam > 0.77 ? suit : panel;
    return [14 + 7 * Math.sqrt(q) + Math.sin(seam * 17), color];
  });
}

function helmet(r: RiderSurface, s: Pose): void {
  const p = (x: number, y: number) => rotate(s.head, s.tilt, x, y);
  r.sweep(p(0, 0), s.shoulder, 11, (u, v) => [11 + 4 * Math.cos(u / 8) - 4 * v, RIDER.glove]);
  r.sweep(p(0, -15), p(0, 16), 16, (u, t) => {
    const v = t * 31 - 15;
    const q = 1 - (u / 15) ** 2 - (v / 15.6) ** 2;
    if (q < 0) return;
    let depth = 17 + 14.5 * Math.sqrt(q);
    let color: number = RIDER.helmet;
    const arc = v - 2.2 + (u * 0.045) ** 2;
    if (arc > 8) color = INK;
    if (Math.abs(arc) < 3.3) {
      color = Math.abs(arc) < 2.1 ? INK : RIDER.glove;
      if (Math.abs(u + 4) < 2) color = Math.abs(u + 4) < 1 ? RIDER.glove : STEEL;
      depth += 1.4;
    }
    if (arc < -5 && arc > -10 && Math.abs(u + 4) < 8 && (u + 12) % 4 < 1.6) {
      color = INK;
      depth -= 1.1;
    }
    if (arc > 4 && arc < 9 && u > 3 && u < 8) color = STEEL;
    return [depth, color];
  });
  // The downhill view sees a sliver of mirrored lens on the leading side.
  r.sweep(p(13, -6), p(14, 8), 4, (u, t) => {
    const q = 1 - (u / 4) ** 2 - (t * 2 - 1) ** 4;
    if (q <= 0) return;
    return [27 + 3 * Math.sqrt(q), q < 0.32 ? INK : t < 0.38 ? 0x14629c : t < 0.5 ? RIDER.goggleGlint : RIDER.goggle];
  });
}

/** Pure buffer output keeps the asset lab and contrast gates browser-independent. */
export function drawRider(pose: RiderPose, palette: RiderPalette): PixelCanvas {
  const s = POSES[pose];
  const r = new RiderSurface(RIDER_FRAME_SIZE);
  const feet = board(r, s, palette.board, pose === 'tumble');
  for (let i = 0; i < 2; i++) {
    const side = i * 2 - 1;
    const thigh = at(s.hip, side * 9, 0);
    const knee = s.knees[i];
    cloth(r, thigh, knee, 0, -9, 12.5, RIDER.pants, 'thigh');
    cloth(r, knee, feet[i], -9, -14, 11.5, RIDER.pants, 'shin');
    const shoulder = at(s.shoulder, side * 16, 3);
    const z = side === -1 || pose === 'indy' || pose === 'tail' ? 12 : -8;
    cloth(r, shoulder, s.elbows[i], 1, z, 11, palette.suit, 'arm');
    cloth(r, s.elbows[i], s.hands[i], z, z + 2, 10, palette.suit, 'sleeve');
    glove(r, s.elbows[i], s.hands[i], z + 7);
  }
  jacket(r, s, palette.suit);
  helmet(r, s);
  return r.render();
}
