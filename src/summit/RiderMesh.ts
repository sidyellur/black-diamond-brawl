import {
  BufferGeometry,
  Color,
  Float32BufferAttribute,
  Matrix4,
  Uint8BufferAttribute,
  Vector3
} from 'three';

// The rider is sculpted once in a bind pose: hips at the origin, facing +Z,
// arms and legs straight and slightly apart. Boarder poses the bones.

export const HIPS = 0,
  CHEST = 1,
  HEAD = 2,
  HOOD = 3,
  HEM = 4,
  LIMBS = 5;
export const THIGH = 0,
  SHIN = 1,
  FOOT = 2,
  SHOULDER = 3,
  SLEEVE = 4,
  FOREARM = 5,
  HAND = 6;
export const PER_SIDE = 7;
export const BONES = LIMBS + 2 * PER_SIDE;

export const ARM = 0.303,
  LEG = 0.422;
export const HIP_X = 0.105,
  HIP_Y = -0.01,
  SHOULDER_X = 0.196,
  SHOULDER_Y = 0.39,
  HEAD_Y = 0.61,
  HEAD_Z = 0.025;
export const ARM_SPLAY = 0.66,
  LEG_SPLAY = 0.2;

export interface Kit {
  jacket: number;
  pants: number;
  helmet: number;
  gloves: number;
  accent: number;
  lens: number;
  coating: number;
  /** Down baffles instead of a tailored shell. */
  puffer?: boolean;
  gaiter: number;
}

// Roughness, metalness, cloth strength, resting snow.
type Finish = [number, number, number, number];
type Point = (u: number, v: number, out: Vector3) => void;
/** Bone and weight pairs, up to four. */
type Skin = number | number[] | ((p: Vector3, u: number, v: number) => number[]);
interface Look {
  paint: number | Color | ((u: number, v: number, p: Vector3) => Color);
  finish: Finish | ((u: number, v: number, p: Vector3) => Finish);
  skin: Skin;
  /** Texture repeats around and along the sheet, or an explicit mapping. */
  uv?: [number, number] | ((p: Vector3) => [number, number]);
  wrap?: boolean;
  frame?: Matrix4;
}
// Height, left/right radius, front/back radius, front offset.
type Key = [number, number, number, number?];

const tau = Math.PI * 2;
const clamp = (x: number, lo = 0, hi = 1) => Math.min(hi, Math.max(lo, x));
const step = (a: number, b: number, x: number) => {
  const t = clamp((x - a) / (b - a));
  return t * t * (3 - 2 * t);
};
const mix = (a: number, b: number, t: number) => a + (b - a) * t;
const shade = (color: number | Color, n: number) => new Color(color).multiplyScalar(n);
const TILE = 0.22;

/** Smooth radii between measured sections. */
function profile(keys: Key[]) {
  const slopes = [1, 2, 3].map((k) =>
    keys.map((_, i) => {
      const a = keys[Math.max(0, i - 1)],
        b = keys[Math.min(keys.length - 1, i + 1)];
      return ((b[k] ?? 0) - (a[k] ?? 0)) / (b[0] - a[0]);
    })
  );
  const out = [0, 0, 0];
  return (y: number) => {
    let i = 0;
    while (i < keys.length - 2 && y > keys[i + 1][0]) i++;
    const a = keys[i],
      b = keys[i + 1],
      h = b[0] - a[0],
      t = clamp((y - a[0]) / h);
    for (let k = 1; k < 4; k++) {
      const p = a[k] ?? 0,
        q = b[k] ?? 0;
      out[k - 1] =
        p * (1 + 2 * t) * (1 - t) ** 2 +
        slopes[k - 1][i] * h * t * (1 - t) ** 2 +
        q * t * t * (3 - 2 * t) +
        slopes[k - 1][i + 1] * h * t * t * (t - 1);
    }
    return out;
  };
}

/** Soft oblique folds that start and die out around a sleeve. 0 to 1. */
function folds(angle: number, y: number, seed: number, rate: number) {
  const warp = Math.sin(angle + seed) * 1.5 + Math.sin(2 * angle - seed * 2.1 + y * 7) * 0.8;
  const a = 0.5 + 0.5 * Math.sin(y * rate + warp);
  const b = 0.5 + 0.5 * Math.sin(y * rate * 0.63 - warp * 1.4 + seed * 5);
  const where = 0.5 + 0.5 * Math.sin(angle * 2 + y * 9 + seed * 3);
  return a * a * (0.35 + 0.65 * where) + b * b * (0.65 - 0.65 * where) * 0.8;
}

class Sculpt {
  private pos: number[] = [];
  private normal: number[] = [];
  private color: number[] = [];
  private uv: number[] = [];
  private surface: number[] = [];
  private bone: number[] = [];
  private weight: number[] = [];
  private ix: number[] = [];

  constructor(readonly low: boolean) {}

  /** Segment count for the hero and for rivals. */
  n(hero: number, rival: number) {
    return this.low ? rival : hero;
  }

  /** A smooth surface over u and v, both 0 to 1. Its front faces the viewer
   * when u runs right and v runs up. */
  sheet(cols: number, rows: number, at: Point, look: Look): void {
    const p = new Vector3(),
      first = this.pos.length / 3,
      stride = cols + 1;
    const { uv = [0, 0], frame, wrap } = look;
    const flat = typeof look.paint === 'function' ? null : new Color(look.paint);
    for (let j = 0; j <= rows; j++)
      for (let i = 0; i <= cols; i++) {
        const u = i / cols,
          v = j / rows;
        at(wrap && i === cols ? 0 : u, v, p);
        const c = flat ?? (look.paint as (u: number, v: number, p: Vector3) => Color)(u, v, p);
        const finish = typeof look.finish === 'function' ? look.finish(u, v, p) : look.finish;
        const skin = typeof look.skin === 'number' ? [look.skin, 1] : Array.isArray(look.skin) ? look.skin : look.skin(p, u, v);
        if (typeof uv === 'function') this.uv.push(...uv(p));
        else this.uv.push(u * uv[0], v * uv[1]);
        let sum = 0;
        for (let k = 1; k < skin.length; k += 2) sum += skin[k];
        for (let k = 0; k < 4; k++) {
          this.bone.push(skin[k * 2] ?? skin[0]);
          this.weight.push((skin[k * 2 + 1] ?? 0) / sum);
        }
        if (frame) p.applyMatrix4(frame);
        this.pos.push(p.x, p.y, p.z);
        this.color.push(c.r, c.g, c.b);
        this.surface.push(...finish);
        this.normal.push(0, 0, 0);
      }
    const { pos, normal } = this;
    const face = (a: number, b: number, c: number) => {
      const A = a * 3,
        B = b * 3,
        C = c * 3;
      const ux = pos[B] - pos[A],
        uy = pos[B + 1] - pos[A + 1],
        uz = pos[B + 2] - pos[A + 2];
      const vx = pos[C] - pos[A],
        vy = pos[C + 1] - pos[A + 1],
        vz = pos[C + 2] - pos[A + 2];
      const x = uy * vz - uz * vy,
        y = uz * vx - ux * vz,
        z = ux * vy - uy * vx;
      if (x * x + y * y + z * z < 1e-16) return;
      this.ix.push(a, b, c);
      for (const i of [A, B, C]) {
        normal[i] += x;
        normal[i + 1] += y;
        normal[i + 2] += z;
      }
    };
    for (let j = 0; j < rows; j++)
      for (let i = 0; i < cols; i++) {
        const a = first + j * stride + i,
          b = a + 1,
          c = a + stride;
        face(a, b, c);
        face(b, c + 1, c);
      }
    // Weld the seam of a tube, and the point where a cap closes.
    const share = (list: number[]) => {
      const n = [0, 0, 0];
      for (const i of list) for (let k = 0; k < 3; k++) n[k] += normal[i * 3 + k];
      for (const i of list) for (let k = 0; k < 3; k++) normal[i * 3 + k] = n[k];
    };
    if (wrap) for (let j = 0; j <= rows; j++) share([first + j * stride, first + j * stride + cols]);
    for (const j of [0, rows]) {
      const a = (first + j * stride) * 3,
        b = a + 3 * (cols >> 1);
      if (Math.hypot(pos[a] - pos[b], pos[a + 1] - pos[b + 1], pos[a + 2] - pos[b + 2]) < 1e-6)
        share(Array.from({ length: stride }, (_, i) => a / 3 + i));
    }
    for (let i = first * 3; i < normal.length; i += 3) {
      const l = Math.hypot(normal[i], normal[i + 1], normal[i + 2]) || 1;
      for (let k = 0; k < 3; k++) normal[i + k] /= l;
    }
  }

  /** A rounded strand along a path, for fingers, straps and frames. */
  strand(
    cols: number,
    rows: number,
    path: (v: number, out: Vector3) => void,
    size: (v: number) => [number, number],
    side: Vector3,
    look: Look
  ): void {
    const c = new Vector3(),
      d = new Vector3(),
      e = new Vector3(),
      f = new Vector3();
    this.sheet(
      cols,
      rows,
      (u, v, out) => {
        const w = Math.min(v, 0.999);
        path(w, c);
        path(w + 0.001, d);
        d.sub(c).normalize();
        path(v, c);
        e.copy(side).addScaledVector(d, -d.dot(side)).normalize();
        f.crossVectors(d, e);
        const [a, b] = size(v);
        out
          .copy(c)
          .addScaledVector(e, a * Math.cos(u * tau))
          .addScaledVector(f, b * Math.sin(u * tau));
      },
      { ...look, wrap: true }
    );
  }

  geometry(): BufferGeometry {
    const g = new BufferGeometry();
    g.setAttribute('position', new Float32BufferAttribute(this.pos, 3));
    g.setAttribute('normal', new Float32BufferAttribute(this.normal, 3));
    g.setAttribute('color', new Float32BufferAttribute(this.color, 3));
    g.setAttribute('uv', new Float32BufferAttribute(this.uv, 2));
    g.setAttribute('surface', new Float32BufferAttribute(this.surface, 4));
    g.setAttribute('skinIndex', new Uint8BufferAttribute(this.bone, 4));
    g.setAttribute('skinWeight', new Float32BufferAttribute(this.weight, 4));
    g.setIndex(this.ix);
    return g;
  }
}

const armFrame = (side: number) => {
  const a = side * ARM_SPLAY;
  return new Matrix4()
    .makeRotationZ(a)
    .setPosition(side * SHOULDER_X + Math.sin(a) * 2 * ARM, SHOULDER_Y - Math.cos(a) * 2 * ARM, 0.003);
};
const legFrame = (side: number) => {
  const a = side * LEG_SPLAY;
  return new Matrix4()
    .makeRotationZ(a)
    .setPosition(side * HIP_X + Math.sin(a) * 2 * LEG, HIP_Y - Math.cos(a) * 2 * LEG, 0);
};

/** Bind matrices, in bone order. */
export function bindPose(): Matrix4[] {
  const list = [
    new Matrix4(),
    new Matrix4(),
    new Matrix4().makeTranslation(0, HEAD_Y, HEAD_Z),
    new Matrix4().makeTranslation(0, 0.46, -0.07),
    new Matrix4()
  ];
  for (const side of [-1, 1]) {
    const leg = legFrame(side),
      arm = armFrame(side);
    const up = (m: Matrix4, y: number) => m.clone().multiply(new Matrix4().makeTranslation(0, y, 0));
    list.push(up(leg, LEG), leg, leg.clone());
    list.push(
      new Matrix4().makeTranslation(side * SHOULDER_X, SHOULDER_Y, 0.003)
    );
    list.push(up(arm, ARM), arm, arm.clone());
  }
  return list;
}

const RUBBER: Finish = [0.78, 0, 0, 0.3],
  MATTE: Finish = [0.62, 0, 0, 0.12],
  ALLOY: Finish = [0.3, 0.95, 0, 0],
  KNIT: Finish = [0.92, 0, 0.8, 0.1],
  // Trim sewn to loose cloth has to ripple with it.
  TRIM: Finish = [0.62, 0, 1, 0.1],
  TEETH: Finish = [0.3, 0.95, 1, 0];
const ink = 0x10161f,
  coal = 0x1c232c,
  alloy = 0xc4ccd2,
  pearl = 0xf1f4f4;

function jacket(b: Sculpt, kit: Kit) {
  const body = new Color(kit.jacket),
    low = b.low;
  const form = profile([
    [-0.15, 0.208, 0.158, 0],
    [-0.09, 0.204, 0.154, 0],
    [-0.02, 0.188, 0.141, -0.002],
    [0.06, 0.165, 0.125],
    [0.14, 0.169, 0.125],
    [0.22, 0.183, 0.134, 0.003],
    [0.3, 0.197, 0.138, 0.002],
    [0.36, 0.206, 0.13],
    [0.4, 0.194, 0.117, -0.004],
    [0.436, 0.152, 0.1, -0.009],
    [0.468, 0.104, 0.09, -0.006],
    [0.5, 0.08, 0.084, 0.006],
    [0.56, 0.077, 0.083, 0.014]
  ]);
  const baffle = 0.076;
  const relief = (a: number, y: number) => {
    if (kit.puffer) {
      const cell = Math.abs(Math.sin((Math.PI * (y + 0.15)) / baffle));
      return Math.sqrt(cell) * 0.017 * step(0.47, 0.4, y) + folds(a, y, 2.2, 70) * 0.004;
    }
    const waist = step(-0.12, 0.02, y) * step(0.26, 0.08, y);
    const upper = step(0.16, 0.3, y) * step(0.44, 0.36, y);
    return (
      (folds(a, y, 1.3, 38) * 0.016 + folds(a, y, 4.1, 71) * 0.006) * (0.3 + waist * 0.95) +
      folds(a + y * 5, y, 2.6, 26) * 0.011 * upper
    );
  };
  // Azimuth from the front, height, distance off the cloth.
  const torso = (a: number, y: number, off: number, out: Vector3) => {
    const [rx, rz, cz] = form(y);
    const s = Math.sin(a),
      c = Math.cos(a);
    const box = 0.84;
    const r = relief(a, y) * step(0.5, 0.44, y) + off;
    out.set(Math.sign(s) * Math.abs(s) ** box * (rx + r), y, cz + Math.sign(c) * Math.abs(c) ** box * (rz + r));
    // Blades of the back, and a chest that carries the zip forward.
    const blade = Math.exp(-(((Math.abs(a) - 2.45) / 0.33) ** 2)) * step(0.16, 0.29, y) * step(0.42, 0.34, y);
    out.z -= blade * 0.012;
    if (c < 0) out.y -= 0.03 * step(0.02, -0.14, y) * -c;
  };
  const weights: Skin = (p) => {
    const rise = step(-0.02, 0.27, p.y);
    const lower = 1 - rise;
    const arm = step(0.13, 0.2, Math.abs(p.x)) * step(0.22, 0.33, p.y) * 0.42;
    if (arm > 0.01) return [CHEST, rise * (1 - arm), LIMBS + (p.x > 0 ? PER_SIDE : 0) + SHOULDER, arm, HEM, lower];
    const collar = step(0.46, 0.56, p.y) * 0.45;
    if (collar > 0.01) return [CHEST, 1 - collar, HEAD, collar];
    // The skirt rides up on whichever thigh is lifted beneath it.
    const lift = lower * step(0.09, -0.12, p.y) * mix(0.04, 0.9, step(-0.05, 0.075, p.z));
    const right = step(-0.11, 0.11, p.x);
    return [CHEST, rise, HEM, lower - lift, LIMBS + THIGH, lift * (1 - right), LIMBS + PER_SIDE + THIGH, lift * right];
  };
  const tint = new Color();
  const occlusion = (a: number, y: number) => {
    const pit = step(0.09, 0.0, Math.abs(Math.abs(a) - 1.57) - 0.25) * step(0.16, 0.24, y) * step(0.37, 0.3, y);
    const r = relief(a, y) / (kit.puffer ? 0.02 : 0.018);
    return (0.7 + 0.32 * clamp(r)) * (1 - 0.38 * pit) * (1 - 0.3 * step(0.45, 0.5, y)) * (1 - 0.45 * step(0.5, 0.52, y));
  };
  const cloth = (_u: number, _v: number, p: Vector3): Finish => [
    kit.puffer ? 0.5 : 0.66,
    0,
    1,
    0.1 + 0.52 * step(0.36, 0.42, p.y) * step(0.05, 0.11, Math.abs(p.x)) * step(0.5, 0.46, p.y)
  ];
  const cols = b.n(38, 20),
    rows = b.n(kit.puffer ? 54 : 41, kit.puffer ? 28 : 22);
  b.sheet(cols, rows, (u, v, out) => torso(u * tau, mix(-0.15, 0.56, v), 0, out), {
    paint: (u, v) => {
      const y = mix(-0.15, 0.56, v);
      return tint.copy(body).multiplyScalar(occlusion(u * tau, y));
    },
    finish: cloth,
    skin: weights,
    uv: [5, 0.71 / TILE],
    wrap: true
  });
  // Turned hem and collar, dark on the inside.
  const lining = shade(kit.jacket, 0.16);
  b.sheet(
    b.n(28, 16),
    2,
    (u, v, out) => torso(-u * tau, -0.15 + v * 0.07 - (v === 0 ? 0.002 : 0), -v * 0.026 - 0.001, out),
    { paint: lining, finish: MATTE, skin: weights, wrap: true }
  );
  b.sheet(b.n(24, 12), 2, (u, v, out) => torso(u * tau, 0.56 - v * 0.05, -v * 0.02, out), {
    paint: shade(kit.accent, 0.5),
    finish: KNIT,
    skin: weights,
    wrap: true
  });
  const decal = (
    a0: number,
    a1: number,
    y0: number,
    y1: number,
    cols: number,
    rows: number,
    paint: number | Color,
    finish: Finish,
    bend = (_: number) => 0,
    off = low ? 0.008 : 0.005
  ) =>
    b.sheet(
      cols,
      rows,
      (u, v, out) => torso(mix(a0, a1, u), mix(y0, y1, v) + bend(u), off * (v === 0 || v === 1 ? 0.55 : 1), out),
      { paint, finish, skin: weights }
    );
  // Hem draw band, storm-flap zip and a mountain mark on the back.
  decal(-Math.PI, Math.PI, -0.148, -0.126, b.n(36, 18), 1, shade(kit.jacket, 0.34), TRIM);
  decal(-0.075, 0.075, -0.12, 0.545, 2, b.n(34, 12), shade(kit.jacket, 0.42), TRIM, undefined, low ? 0.011 : 0.009);
  for (const s of [-1, 1]) {
    const peak = (y: number, width: number, paint: number, drop: number) => {
      const a0 = Math.PI,
        a1 = Math.PI - s * width;
      decal(
        s > 0 ? a1 : a0,
        s > 0 ? a0 : a1,
        y,
        y + 0.026,
        b.n(6, 3),
        1,
        paint,
        TRIM,
        (u) => -drop * (s > 0 ? 1 - u : u),
        low ? 0.011 : 0.0085
      );
    };
    peak(0.262, 0.52, pearl, 0.066);
    peak(0.216, 0.34, pearl, 0.044);
    if (low) continue;
    // Welded pockets on the chest and at the hands.
    decal(s * 0.62 - 0.03, s * 0.62 + 0.03, 0.18, 0.3, 1, 8, shade(kit.jacket, 0.3), TRIM);
    decal(s * 0.95 - 0.035, s * 0.95 + 0.035, -0.07, 0.07, 1, 10, shade(kit.jacket, 0.3), TRIM, (u) => u * 0.004);
    // Bonded shoulder seam, following the yoke.
    decal(Math.PI - 0.5 - s * 0.52, Math.PI + 0.5 - s * 0.52, 0.334, 0.341, 14, 1, shade(kit.jacket, 0.5), TRIM);
  }
  if (!low) {
    // Metal teeth and a cord pull.
    decal(-0.016, 0.016, -0.1, 0.54, 1, 34, 0x9aa4ab, TEETH, undefined, 0.013);
    const pull = new Vector3();
    b.strand(
      6,
      3,
      (v, out) => {
        torso(0.05, 0.505 - v * 0.05, 0.01, pull);
        out.copy(pull);
      },
      () => [0.004, 0.0025],
      new Vector3(1, 0, 0),
      { paint: kit.accent, finish: MATTE, skin: [CHEST, 0.6, HEAD, 0.4] }
    );
  }

  // A hood lying on the shoulders: a soft roll, heavy at the back.
  const arc = 2.15;
  b.sheet(
    b.n(26, 14),
    b.n(14, 9),
    (u, v, out) => {
      const t = u * 2 - 1,
        a = Math.PI - t * arc,
        back = Math.cos((t * Math.PI) / 2) ** 0.7;
      const f = -v * tau;
      const sag = folds(t * 3, f * 0.1, 3.3, 17);
      const thick = mix(0.012, 0.05, back) * (1 + 0.18 * sag),
        tall = mix(0.03, 0.093, back) * (1 + 0.1 * Math.sin(t * 9 + 1));
      const c = Math.cos(f),
        s = Math.sin(f);
      const r = mix(0.092, 0.098, back) + thick * c + 0.026 * back * Math.max(0, -s) + sag * 0.008 * c;
      out.set(Math.sin(a) * r * 1.1, 0.474 - back * 0.036 + tall * s * (s < 0 ? 1.15 : 0.62) - 0.012 * back * c, Math.cos(a) * r + 0.004);
      if (kit.puffer) out.y += 0.004 * Math.sin(t * 22);
    },
    {
      paint: (_, v) => {
        const f = -v * tau,
          inside = step(0.1, 0.6, Math.sin(f) * 0.75 - Math.cos(f) * 0.65);
        return tint.copy(body).multiplyScalar(mix(0.92, 0.2, inside));
      },
      finish: (_, v) => [0.66, 0, 1, 0.42 * step(-0.2, 0.7, Math.sin(-v * tau))],
      skin: (_, u) => {
        const loose = Math.cos((u * 2 - 1) * Math.PI * 0.5) * 0.85;
        return [CHEST, 1 - loose, HOOD, loose];
      },
      uv: [2, 2]
    }
  );
}

function trousers(b: Sculpt, kit: Kit) {
  const cloth = new Color(kit.pants),
    tint = new Color(),
    low = b.low;
  const seat = profile([
    [-0.17, 0.05, 0.05, -0.006],
    [-0.145, 0.108, 0.088, -0.008],
    [-0.09, 0.146, 0.114, -0.006],
    [-0.02, 0.152, 0.112, -0.004],
    [0.06, 0.142, 0.1, 0]
  ]);
  b.sheet(
    b.n(20, 14),
    b.n(7, 6),
    (u, v, out) => {
      const y = mix(-0.17, 0.06, v),
        [rx, rz, cz] = seat(y),
        a = u * tau;
      const r = folds(a, y, 0.7, 60) * 0.009;
      out.set(Math.sin(a) * (rx + r), y, cz + Math.cos(a) * (rz + r));
    },
    {
      paint: (_, v) => tint.copy(cloth).multiplyScalar(mix(0.62, 0.95, step(0, 0.5, v))),
      finish: [0.8, 0, 1, 0.12],
      skin: (p) => {
        const thigh = step(-0.05, -0.15, p.y) * step(0, 0.09, Math.abs(p.x)) * 0.5;
        return [HIPS, 1 - thigh, LIMBS + (p.x > 0 ? PER_SIDE : 0) + THIGH, thigh];
      },
      uv: [5, 1],
      wrap: true
    }
  );
  const form = profile([
    [-0.01, 0.092, 0.106, 0.008],
    [0.03, 0.09, 0.103, 0.006],
    [0.09, 0.081, 0.092, 0.001],
    [0.17, 0.078, 0.089, -0.004],
    [0.25, 0.082, 0.094, -0.006],
    [0.33, 0.082, 0.091, 0],
    [0.4, 0.086, 0.092, 0.007],
    [0.46, 0.088, 0.094, 0.008],
    [0.55, 0.093, 0.102, 0.004],
    [0.65, 0.096, 0.107, 0],
    [0.74, 0.089, 0.103, -0.004],
    [0.8, 0.074, 0.088, -0.006],
    [0.86, 0.035, 0.045, -0.006]
  ]);
  for (const side of [-1, 1]) {
    const limb = LIMBS + (side > 0 ? PER_SIDE : 0),
      frame = legFrame(side),
      seed = side * 1.7 + 4;
    const relief = (a: number, y: number) => {
      const cuff = step(0.24, 0.03, y),
        crease = Math.exp(-(((y - 0.42) / 0.075) ** 2)) * (0.5 - 0.5 * Math.cos(a)),
        top = step(0.6, 0.8, y);
      return (
        folds(a, y, seed, 44) * (0.007 + 0.013 * cuff + 0.007 * top) +
        folds(a, y, seed + 2, 92) * (0.003 + 0.005 * cuff) +
        (0.5 + 0.5 * Math.sin(y * 105 + Math.cos(a) * 1.5)) * 0.012 * crease
      );
    };
    const leg = (a: number, y: number, off: number, out: Vector3) => {
      const [rx, rz, cz] = form(y),
        r = relief(a, y) + off;
      out.set(Math.sin(a) * (rx + r), y + (0.035 * Math.cos(a) - 0.004) * step(0.13, 0, y), cz + Math.cos(a) * (rz + r));
    };
    const skin: Skin = (p) => {
      const knee = step(LEG - 0.085, LEG + 0.085, p.y);
      const hip = step(0.6, 0.82, p.y) * 0.96;
      const cuff = step(0.15, 0, p.y) * 0.72;
      if (hip) return [limb + THIGH, 1 - hip, HIPS, hip];
      if (knee) return [limb + SHIN, 1 - knee, limb + THIGH, knee];
      return [limb + SHIN, 1 - cuff, limb + FOOT, cuff];
    };
    const occlusion = (a: number, y: number) =>
      (0.66 + 0.36 * clamp(relief(a, y) / 0.018)) *
      (1 - 0.35 * step(0.55, 0.8, y) * clamp(-side * Math.sin(a))) *
      (1 - 0.2 * step(0.1, 0, y));
    b.sheet(b.n(26, 13), b.n(39, 21), (u, v, out) => leg(u * tau, mix(-0.01, 0.88, v), 0, out), {
      paint: (u, v) => tint.copy(cloth).multiplyScalar(occlusion(u * tau, mix(-0.01, 0.88, v))),
      finish: (u, v) => {
        const y = mix(-0.01, 0.88, v);
        const shin = 0.5 + 0.5 * Math.cos(u * tau);
        return [0.8, 0, 1, 0.12 + 0.56 * step(0.2, 0, y) + 0.3 * shin * step(0.5, 0.42, y) * step(0.3, 0.4, y)];
      },
      skin,
      uv: [3, 4],
      wrap: true,
      frame
    });
    b.sheet(b.n(24, 12), 1, (u, v, out) => leg(-u * tau, -0.012 + v * 0.06, -0.001 - v * 0.02, out), {
      paint: ink,
      finish: RUBBER,
      skin,
      wrap: true,
      frame
    });
    const patch = (a0: number, a1: number, y0: number, y1: number, cols: number, rows: number, paint: Color | number, finish: Finish) =>
      b.sheet(
        cols,
        rows,
        (u, v, out) => {
          const edge = cols > 2 && (u === 0 || u === 1 || v === 0 || v === 1) ? -0.4 : 1;
          leg(mix(a0, a1, u), mix(y0, y1, v), (low ? 0.008 : 0.0045) * edge, out);
        },
        { paint, finish, skin, uv: [1, (y1 - y0) / TILE], frame }
      );
    if (low) continue;
    // Reinforced cuffs, an articulated knee panel, a thigh vent and a pocket.
    patch(-0.85, 0.85, 0.3, 0.515, 8, 14, shade(kit.pants, 0.72), [0.7, 0, 1, 0.3]);
    patch(side * 1.57 - 0.045, side * 1.57 + 0.045, 0.5, 0.76, 1, 16, ink, TRIM);
    const outer = side * 1.15;
    patch(outer - 0.42, outer + 0.42, 0.56, 0.69, 7, 7, shade(kit.pants, 0.86), [0.8, 0, 1, 0.1]);
    patch(outer - 0.44, outer + 0.44, 0.665, 0.705, 7, 2, shade(kit.pants, 0.66), [0.75, 0, 1, 0.16]);
    patch(outer - 0.06, outer + 0.06, 0.655, 0.67, 1, 1, kit.accent, TRIM);
  }
}

function sleeves(b: Sculpt, kit: Kit) {
  const body = new Color(kit.jacket),
    tint = new Color(),
    low = b.low;
  const form = profile([
    [0.02, 0.05, 0.05],
    [0.05, 0.054, 0.054],
    [0.1, 0.057, 0.058],
    [0.17, 0.06, 0.062],
    [0.24, 0.063, 0.066],
    [0.303, 0.065, 0.068, -0.004],
    [0.37, 0.067, 0.07, -0.002],
    [0.45, 0.07, 0.075],
    [0.53, 0.073, 0.08],
    [0.59, 0.07, 0.081],
    [0.635, 0.056, 0.068],
    [0.668, 0.03, 0.036],
    [0.678, 0.004, 0.004]
  ]);
  for (const side of [-1, 1]) {
    const limb = LIMBS + (side > 0 ? PER_SIDE : 0),
      frame = armFrame(side),
      seed = side * 2.3 + 1;
    const relief = (a: number, y: number) => {
      const crease = Math.exp(-(((y - 0.303) / 0.07) ** 2)) * (0.5 + 0.5 * Math.cos(a)),
        cuff = step(0.2, 0.06, y);
      const bend = (0.5 + 0.5 * Math.sin(y * 118 + Math.cos(a) * 1.6)) * 0.01 * crease;
      if (kit.puffer) return Math.sqrt(Math.abs(Math.sin((Math.PI * y) / 0.068))) * 0.015 * step(0.67, 0.6, y) + bend * 0.5;
      return (
        folds(a, y, seed, 52) * (0.007 + 0.007 * cuff + 0.005 * step(0.36, 0.5, y)) * step(0.02, 0.06, y) +
        folds(a, y, seed + 1.4, 97) * 0.004 +
        bend
      );
    };
    const arm = (a: number, y: number, off: number, out: Vector3) => {
      const [rx, rz, cz] = form(y),
        r = relief(a, y) * step(0.678, 0.62, y) + off;
      out.set(Math.sin(a) * (rx + r), y, cz + Math.cos(a) * (rz + r));
    };
    const skin: Skin = (p) => {
      const elbow = step(ARM - 0.07, ARM + 0.07, p.y);
      if (elbow < 1) return [limb + FOREARM, 1 - elbow, limb + SLEEVE, elbow];
      // The upper sleeve unwinds along its length, then joins the yoke.
      const swing = step(0.39, 0.58, p.y),
        root = step(0.5, 0.67, p.y) * 0.8;
      if (root) return [limb + SHOULDER, (1 - root) * swing, CHEST, root, limb + SLEEVE, (1 - root) * (1 - swing)];
      return [limb + SLEEVE, 1 - swing, limb + SHOULDER, swing];
    };
    const occlusion = (a: number, y: number) =>
      (0.7 + 0.32 * clamp(relief(a, y) / 0.014)) * (1 - 0.4 * step(0.4, 0.55, y) * clamp(-side * Math.sin(a)));
    b.sheet(
      b.n(22, 12),
      b.n(38, kit.puffer ? 24 : 20),
      (u, v, out) => arm(u * tau, mix(0.02, 0.678, v), 0, out),
      {
        paint: (u, v) => tint.copy(body).multiplyScalar(occlusion(u * tau, mix(0.02, 0.678, v))),
        finish: (u, v) => {
          const y = mix(0.02, 0.678, v);
          const outer = clamp(side * Math.sin(u * tau));
          return [kit.puffer ? 0.5 : 0.66, 0, 1, 0.1 + 0.5 * outer * step(0.5, 0.6, y) + 0.2 * step(0.12, 0.03, y)];
        },
        skin,
        uv: [2, 0.658 / TILE],
        wrap: true,
        frame
      }
    );
    b.sheet(b.n(20, 10), 1, (u, v, out) => arm(-u * tau, 0.018 + v * 0.05, -v * 0.01, out), {
      paint: ink,
      finish: MATTE,
      skin,
      wrap: true,
      frame
    });
    const band = (a0: number, a1: number, y0: number, y1: number, cols: number, paint: Color | number, off = low ? 0.006 : 0.004) =>
      b.sheet(cols, 1, (u, v, out) => arm(mix(a0, a1, u), mix(y0, y1, v), off, out), {
        paint,
        finish: TRIM,
        skin,
        frame
      });
    band(0, tau, 0.024, 0.05, b.n(20, 10), shade(kit.jacket, 0.4));
    if (!low) band(side * 1.57 - 0.5, side * 1.57 + 0.5, 0.029, 0.045, 4, kit.accent, 0.008);
  }
}

function gloves(b: Sculpt, kit: Kit) {
  const palmSide = new Vector3();
  for (const side of [-1, 1]) {
    const limb = LIMBS + (side > 0 ? PER_SIDE : 0),
      frame = armFrame(side),
      hand = limb + HAND;
    const skin: Skin = (p) => {
      const w = step(0.03, -0.025, p.y);
      return [limb + FOREARM, 1 - w, hand, w];
    };
    const palm = profile([
      [-0.116, 0.007, 0.03, 0],
      [-0.108, 0.018, 0.044, 0.001],
      [-0.085, 0.024, 0.047, 0.001],
      [-0.05, 0.025, 0.043, 0.003],
      [-0.02, 0.029, 0.034, 0.001],
      [0.01, 0.036, 0.039],
      [0.06, 0.046, 0.046]
    ]);
    b.sheet(
      b.n(18, 9),
      b.n(14, 6),
      (u, v, out) => {
        const y = mix(-0.116, 0.06, v),
          [rx, rz, cz] = palm(y),
          a = u * tau;
        const pucker = Math.exp(-(((y + 0.012) / 0.012) ** 2)) * -0.003;
        out.set(Math.sin(a) * (rx + pucker) + side * 0.003, y, cz + Math.cos(a) * (rz + pucker));
      },
      { paint: kit.gloves, finish: [0.62, 0, 0.45, 0.22], skin, uv: [1, 0.8], wrap: true, frame }
    );
    // Moulded knuckle guard on the back of the hand.
    b.sheet(
      b.n(8, 4),
      b.n(5, 2),
      (u, v, out) => {
        const t = u * 2 - 1,
          h = v * 2 - 1;
        out.set(
          side * (0.03 + 0.006 * (1 - t * t) * (1 - h * h)),
          -0.08 + (v - 0.5) * 0.042,
          -side * t * 0.036 + 0.001
        );
        if (Math.abs(t) === 1 || Math.abs(h) === 1) out.x -= side * 0.012;
      },
      { paint: coal, finish: [0.45, 0, 0, 0.15], skin: hand, frame }
    );
    palmSide.set(-side, 0, 0);
    const finger = (z: number, length: number, radius: number, base: number) =>
      b.strand(
        b.n(8, 5),
        b.n(7, 3),
        (w, out) => {
          const v = w * (1.35 - 0.35 * w),
            bend = 0.18 + v * 0.62;
          out.set(-side * Math.sin(bend) * v * length + side * 0.004, base - Math.cos(bend * 0.8) * v * length, z * (1 + v * 0.06));
        },
        (w) => {
          const v = w * (1.35 - 0.35 * w),
            knuckle = 1 + 0.07 * Math.sin(v * 9);
          const r = radius * knuckle * (v > 0.78 ? Math.sqrt(Math.max(0, 1 - ((v - 0.78) / 0.22) ** 2)) : 1);
          return [r * 1.05, r];
        },
        palmSide,
        { paint: kit.gloves, finish: [0.62, 0, 0.35, 0.18], skin: hand, uv: [0.3, 0.4], frame }
      );
    finger(0.034, 0.078, 0.0125, -0.096);
    finger(0.0115, 0.086, 0.0128, -0.099);
    finger(-0.0115, 0.08, 0.0125, -0.097);
    finger(-0.034, 0.062, 0.0115, -0.093);
    b.strand(
      b.n(9, 5),
      b.n(7, 3),
      (v, out) => out.set(-side * (0.008 + 0.022 * v), -0.036 - 0.062 * v, 0.03 + 0.036 * Math.sin(v * 1.9)),
      (v) => {
        const r = 0.0155 * (v > 0.75 ? Math.sqrt(Math.max(0, 1 - ((v - 0.75) / 0.25) ** 2)) : 1);
        return [r, r];
      },
      palmSide,
      { paint: kit.gloves, finish: [0.62, 0, 0.35, 0.1], skin: hand, uv: [0.3, 0.3], frame }
    );
    // Wrist cinch.
    b.sheet(
      b.n(16, 8),
      1,
      (u, v, out) => {
        const a = u * tau;
        out.set(Math.sin(a) * 0.037 + side * 0.003, -0.014 + v * 0.018, 0.001 + Math.cos(a) * 0.041);
      },
      { paint: kit.accent, finish: MATTE, skin, wrap: true, frame }
    );
  }
}

function boots(b: Sculpt, kit: Kit) {
  const form = profile([
    [-0.098, 0.05, 0.146, 0.044],
    [-0.074, 0.053, 0.151, 0.044],
    [-0.05, 0.052, 0.142, 0.038],
    [-0.022, 0.051, 0.12, 0.022],
    [0.01, 0.05, 0.093, 0.004],
    [0.05, 0.052, 0.076, -0.004],
    [0.11, 0.057, 0.074, -0.004],
    [0.17, 0.06, 0.078, 0]
  ]);
  const boot = (a: number, y: number, off: number, out: Vector3) => {
    const [rx, rz, cz] = form(y),
      s = Math.sin(a),
      c = Math.cos(a);
    out.set(Math.sign(s) * Math.abs(s) ** 0.8 * (rx + off), y, cz + Math.sign(c) * Math.abs(c) ** 0.9 * (rz + off));
  };
  const shell = shade(kit.gloves, 3.2);
  for (const side of [-1, 1]) {
    const limb = LIMBS + (side > 0 ? PER_SIDE : 0),
      foot = limb + FOOT,
      frame = legFrame(side);
    const bend: Skin = (p) => {
      const w = step(0.02, 0.15, p.y) * 0.8;
      return [foot, 1 - w, limb + SHIN, w];
    };
    b.sheet(b.n(22, 12), b.n(10, 6), (u, v, out) => boot(u * tau, mix(-0.074, 0.17, v), 0, out), {
      paint: (_, v) => shade(shell, 0.75 + 0.25 * step(0.1, 0.4, v)),
      finish: (_, v) => [0.55, 0, 0.35, 0.2 + 0.3 * step(0.35, 0.1, v)],
      skin: bend,
      uv: [2, 1],
      wrap: true,
      frame
    });
    // Lugged sole with a foxing line.
    b.sheet(
      b.n(30, 12),
      1,
      (u, v, out) => {
        const lug = b.low ? 0 : (Math.round(u * 30) & 1) * 0.004 * (1 - v);
        boot(u * tau, mix(-0.099, -0.066, v), 0.004 - lug, out);
      },
      { paint: ink, finish: RUBBER, skin: foot, wrap: true, frame }
    );
    // Baseplate, deck to sole.
    const plate = (u: number, y: number, grow: number, out: Vector3) => {
      const s = Math.sin(u * tau),
        c = Math.cos(u * tau);
      out.set(Math.sign(s) * Math.abs(s) ** 0.6 * (0.057 + grow), y, 0.036 + Math.sign(c) * Math.abs(c) ** 0.7 * (0.128 + grow));
    };
    b.sheet(b.n(24, 12), 2, (u, v, out) => plate(u, v < 1 ? -0.125 + v * 0.052 : -0.098, v < 1 ? 0.006 : -0.03, out), {
      paint: coal,
      finish: [0.42, 0, 0, 0.14],
      skin: foot,
      wrap: true,
      frame
    });
    // Highback: a ribbed shell which rises behind the calf.
    b.sheet(
      b.n(12, 6),
      b.n(12, 6),
      (u, w, out) => {
        // Up the outside, over the lip and down the inside.
        const v = 1 - Math.abs(w * 2 - 1),
          inner = w > 0.5 ? 0.007 : 0;
        const t = u * 2 - 1,
          a = Math.PI + t * mix(1.45, 0.8, v);
        const top = 0.112 - 0.05 * t ** 4,
          y = mix(-0.1, top, v);
        const rib = Math.abs(t) < 0.3 ? 0.003 : 0;
        out.set(Math.sin(a) * (0.069 + 0.004 * v - inner), y, Math.cos(a) * (0.112 + rib - inner) - 0.004 - 0.012 * v);
      },
      { paint: coal, finish: [0.4, 0, 0, 0.22], skin: foot, frame }
    );
    b.sheet(
      b.n(14, 6),
      1,
      (u, v, out) => {
        const t = u * 2 - 1,
          a = Math.PI + t * 1.45;
        out.set(Math.sin(a) * 0.0745, mix(-0.092, -0.066, v), Math.cos(a) * 0.119 - 0.005);
      },
      { paint: kit.accent, finish: [0.4, 0, 0, 0.1], skin: foot, frame }
    );
    // Padded ankle and toe straps, each with a ladder and a cast buckle.
    const strap = (reach: number, front: number, sides: number, half: number, off: number, paint: number | Color) =>
      b.sheet(
        b.n(12, 7),
        b.n(3, 2),
        (u, v, out) => {
          const t = u * 2 - 1,
            y = mix(sides, front, Math.cos((t * Math.PI) / 2) ** 1.2);
          const puff = v === 0 || v === 1 ? 0 : 0.005;
          boot(t * reach, y + (v - 0.5) * 2 * half * (1 - 0.35 * t * t), off + puff, out);
        },
        { paint, finish: [0.5, 0, 0.15, 0.2], skin: foot, frame }
      );
    strap(1.75, 0.002, -0.052, 0.018, 0.006, coal);
    strap(1.1, -0.052, -0.07, 0.013, 0.006, coal);
    const q = new Vector3();
    const buckle = (a: number, y: number, w: number) => {
      boot(a, y, 0.014, q);
      const { x, z } = q;
      b.sheet(
        b.n(8, 4),
        2,
        (u, v, out) => {
          const c = Math.cos(u * tau),
            s = Math.sin(u * tau),
            k = v === 1 ? 0 : 1;
          out.set(x + Math.sign(x) * v * 0.009, y + s * w * 0.6 * k, z - Math.sign(x) * c * w * k);
        },
        { paint: alloy, finish: ALLOY, skin: foot, wrap: true, frame }
      );
    };
    buckle(side * 1.1, -0.026, 0.021);
    buckle(side * 0.72, -0.062, 0.015);
  }
}

function headgear(b: Sculpt, kit: Kit) {
  const frame = new Matrix4().makeTranslation(0, HEAD_Y, HEAD_Z),
    low = b.low;
  const tint = new Color();
  // Jaw, cheeks and nose, with a gaiter pulled up over the mouth.
  const face = profile([
    [-0.2, 0.062, 0.066, -0.024],
    [-0.15, 0.06, 0.066, -0.014],
    [-0.118, 0.055, 0.074, 0.008],
    [-0.08, 0.066, 0.088, 0.014],
    [-0.03, 0.075, 0.096, 0.01],
    [0.05, 0.078, 0.098, 0.006]
  ]);
  b.sheet(
    b.n(22, 12),
    b.n(14, 8),
    (u, v, out) => {
      const y = mix(-0.2, 0.05, v),
        [rx, rz, cz] = face(y),
        a = u * tau;
      const mouth = step(-0.2, -0.15, y);
      const r = folds(a, y, 5, 90) * 0.005 * step(-0.05, -0.09, y);
      const nose = Math.exp(-((Math.sin(a) / 0.19) ** 2)) * (Math.cos(a) > 0 ? 1 : 0) * Math.exp(-(((y + 0.045) / 0.026) ** 2));
      out.set(Math.sin(a) * (rx + r), y, cz + Math.cos(a) * (rz + r) + nose * 0.021 * mouth);
    },
    {
      paint: (_u, _v, p) => (p.y > -0.04 ? tint.set(0xb98166) : tint.set(kit.gaiter)),
      finish: (_u, _v, p) => (p.y > -0.04 ? [0.55, 0, 0, 0] : KNIT),
      skin: (p) => {
        const w = step(-0.2, -0.12, p.y);
        return [HEAD, w, CHEST, 1 - w];
      },
      uv: [3, 2],
      wrap: true,
      frame
    }
  );
  const rim = (a: number) => {
    const c = Math.cos(a);
    return c > 0 ? mix(-0.03, 0.05, step(0.55, 0.86, c)) : mix(-0.03, -0.055, -c);
  };
  // Azimuth and rise from the rim (0) to the crown (1).
  const shell = (a: number, v: number, off: number, out: Vector3) => {
    const s = Math.sin(a),
      c = Math.cos(a),
      base = rim(a),
      mid = 0.03;
    const e = mix(Math.asin(clamp((base - mid) / 0.13, -1)), Math.PI / 2, v),
      k = Math.cos(e),
      y = mid + Math.sin(e) * (0.13 + off);
    // Moulded channels run front to back beside a raised spine.
    const lane = Math.exp(-(((Math.abs(s) * k - 0.42) / 0.1) ** 2)) * step(0.3, 0.5, v) * step(1, 0.9, Math.abs(c) * k);
    const r = off - lane * 0.005 + 0.003 * Math.exp(-(((s * k) / 0.2) ** 2)) * k;
    const brim = c > 0.5 ? step(0.16, 0, v) * step(0.5, 0.85, c) * 0.01 : 0;
    out.set(s * k * (0.117 + r), y, -0.012 + c * k * ((c > 0 ? 0.143 : 0.15) + r) + brim);
  };
  b.sheet(b.n(32, 18), b.n(16, 9), (u, v, out) => shell(u * tau, v, 0, out), {
    paint: kit.helmet,
    finish: (_, v) => [0.36, 0, 0, 0.05 + 0.24 * step(0.6, 1, v)],
    skin: HEAD,
    wrap: true,
    frame
  });
  // Rolled rim and the dark liner beneath it.
  b.sheet(
    b.n(32, 14),
    2,
    (u, v, out) => {
      shell(-u * tau, 0, v === 0 ? 0.0015 : -v * 0.02, out);
      out.y += v === 0 ? 0.003 : v < 1 ? -0.004 : 0.014;
    },
    { paint: ink, finish: RUBBER, skin: HEAD, wrap: true, frame }
  );
  const inlay = (a0: number, a1: number, v0: number, v1: number, cols: number, rows: number, paint: number, finish: Finish, off = 0.002) =>
    b.sheet(cols, rows, (u, v, out) => shell(mix(a0, a1, u), mix(v0, v1, v), off, out), { paint, finish, skin: HEAD, frame });
  const vent: Finish = [0.95, 0, 0, 0];
  for (const s of [-1, 1]) {
    // Vents, longest over the brow.
    for (const [a, w, v0, v1] of low
      ? [
          [0.42, 0.1, 0.36, 0.6],
          [2.75, 0.1, 0.42, 0.66]
        ]
      : [
          [0.36, 0.075, 0.34, 0.56],
          [0.78, 0.07, 0.4, 0.6],
          [2.35, 0.08, 0.42, 0.62],
          [2.82, 0.08, 0.36, 0.6]
        ])
      inlay(s * a - w, s * a + w, v0, v1, 2, 3, 0x05080c, vent, low ? 0.004 : 0.0022);
    // Soft ear pad and chin strap.
    b.sheet(
      b.n(12, 6),
      b.n(7, 4),
      (u, v, out) => {
        const f = u * tau,
          e = (v * Math.PI) / 2,
          k = Math.cos(e);
        out.set(s * (0.078 + 0.024 * Math.sin(e)), -0.042 + Math.sin(f) * 0.045 * k, -0.012 + s * -Math.cos(f) * 0.04 * k);
      },
      { paint: coal, finish: [0.86, 0, 0.6, 0.1], skin: HEAD, uv: [1, 0.4], wrap: true, frame }
    );
    b.sheet(
      2,
      b.n(8, 4),
      (u, v, out) => {
        const t = s > 0 ? 1 - v : v,
          a = mix(1.62, 0, t);
        const [rx, rz, cz] = face(mix(-0.07, -0.122, t));
        out.set(s * Math.sin(a) * (rx + 0.012), mix(-0.072, -0.128, step(0, 0.9, t)) + (s > 0 ? -1 : 1) * (0.5 - u) * 0.014, cz + Math.cos(a) * (rz + 0.007));
      },
      { paint: ink, finish: MATTE, skin: HEAD, frame }
    );
  }
  // Goggle strap, a woven band around the shell with a clip at the back.
  b.sheet(
    b.n(30, 14),
    b.n(2, 1),
    (u, v, out) => {
      const a = mix(0.7, tau - 0.7, u);
      const back = Math.sin((u * Math.PI));
      const y = mix(0.008, -0.004, back) + (v - 0.5) * 0.037;
      const e = Math.asin(clamp((y - 0.03) / 0.13, -1, 1)),
        k = Math.cos(e);
      out.set(Math.sin(a) * k * 0.121, y, -0.012 + Math.cos(a) * k * (Math.cos(a) > 0 ? 0.147 : 0.154));
    },
    { paint: (_, v) => tint.set(v > 0.3 && v < 0.7 ? kit.accent : ink), finish: [0.8, 0, 0.3, 0.1], skin: HEAD, uv: [3, 0.2], frame }
  );
  b.sheet(
    2,
    2,
    (u, v, out) => out.set((0.5 - u) * 0.05, -0.004 + (v - 0.5) * 0.044, -0.17 - 0.004 * Math.sin(u * Math.PI)),
    { paint: coal, finish: [0.35, 0, 0, 0], skin: HEAD, frame }
  );

  // Goggles: a soft frame, then a toric mirror with a cut for the nose.
  const lens = (x: number, y: number, off: number, out: Vector3) => {
    const a = x * 1.02,
      notch = Math.exp(-((x / 0.17) ** 2)) * Math.max(0, -y);
    out.set(
      Math.sin(a) * (0.1 + off),
      0.007 + y * 0.047 * (1 - 0.13 * x ** 4) + notch * 0.017,
      0.032 + Math.cos(a) * (0.1 + off) + 0.01 * (1 - y * y) * Math.cos(a)
    );
  };
  // Squircle grid, so the border follows the frame without ragged corners.
  const spread = (u: number, v: number): [number, number] => {
    const x = u * 2 - 1,
      y = v * 2 - 1;
    return [x * Math.sqrt(1 - 0.34 * y * y), y * Math.sqrt(1 - 0.34 * x * x)];
  };
  b.sheet(
    b.n(18, 10),
    b.n(9, 6),
    (u, v, out) => {
      const [x, y] = spread(u, v);
      lens(x * 0.93, y * 0.9, 0.004, out);
    },
    { paint: new Color(kit.lens).multiplyScalar(1.5), finish: [0.07, 1, -1, 0], skin: HEAD, frame }
  );
  const ring = b.n(36, 18);
  b.sheet(
    ring,
    b.n(5, 3),
    (u, v, out) => {
      // Walk the border counter-clockwise, from the lens out and back.
      const t = u * 4,
        k = Math.floor(t) % 4,
        f = t - Math.floor(t);
      const corner: [number, number] = k === 0 ? [f, 0] : k === 1 ? [1, f] : k === 2 ? [1 - f, 1] : [0, 1 - f];
      const [x, y] = spread(...corner);
      const s = v * Math.PI,
        grow = 1 + 0.115 * Math.sin(Math.min(s, Math.PI / 2));
      lens(x * 0.92 * mix(1, grow, 0.75), y * 0.88 * grow, 0.006 * Math.cos(s * 0.5) + (v > 0.5 ? -(v - 0.5) * 0.075 : 0), out);
    },
    { paint: coal, finish: [0.6, 0, 0, 0.12], skin: HEAD, wrap: true, frame }
  );
}

export function riderGeometry(kit: Kit, low: boolean): BufferGeometry {
  const b = new Sculpt(low);
  trousers(b, kit);
  boots(b, kit);
  jacket(b, kit);
  sleeves(b, kit);
  gloves(b, kit);
  headgear(b, kit);
  return b.geometry();
}

/** Topsheet, sidewall, steel edge and base, nose at -Z, in metres. */
export function deckGeometry(low: boolean): BufferGeometry {
  const b = new Sculpt(low);
  const width = (z: number) => {
    const a = Math.abs(z);
    if (a > 0.634) return 0.153 * Math.sqrt(Math.max(0, 1 - ((a - 0.634) / 0.176) ** 2.3));
    return 0.127 + 0.026 * (a / 0.634) ** 1.7;
  };
  const rise = (z: number) => {
    const a = Math.abs(z);
    return 0.009 + 0.003 * Math.cos((Math.PI * Math.min(a, 0.56)) / 0.56) + (a > 0.56 ? 0.072 * ((a - 0.56) / 0.25) ** 1.9 : 0);
  };
  // Rows gather at the tips, where the outline turns.
  const along = (v: number) => 0.81 * Math.sin((v - 0.5) * Math.PI);
  const rows = b.n(48, 26);
  // Across the board from left to right: offset, height, and what it is.
  const band = (
    x0: (w: number) => number,
    y0: number,
    x1: (w: number) => number,
    y1: number,
    cols: number,
    paint: number,
    finish: Finish,
    art = 0
  ) => {
    b.sheet(
      cols,
      rows,
      (u, v, out) => {
        // v runs up the page, which is towards the nose.
        const z = -along(v),
          w = width(z);
        out.set(mix(x0(w), x1(w), u), rise(z) + mix(y0, y1, u), z);
      },
      {
        paint,
        finish: (u, v) => {
          const z = Math.abs(along(v));
          const near = Math.exp(-(((z - 0.29) / 0.15) ** 2)) * Math.abs(u * 2 - 1);
          return [finish[0], finish[1], finish[2], finish[3] * near];
        },
        skin: 0,
        uv: (p) => [art + 0.25 + p.x / 0.64, 0.5 - p.z / 1.64]
      }
    );
  };
  const top = 0.0075;
  band((w) => -w * 0.965, top, (w) => w * 0.965, top, b.n(4, 2), 0xffffff, [0.2, 0, 1, 0.75], 0);
  band((w) => w * 0.965, top, (w) => w, top - 0.003, 1, 0x0b1016, [0.35, 0, 0, 0]);
  band((w) => w, top - 0.003, (w) => w, -0.004, 1, 0x0b1016, [0.5, 0, 0, 0]);
  band((w) => w, -0.004, (w) => w, -0.0075, 1, 0xd5dce0, [0.22, 1, 0, 0]);
  band((w) => w, -0.0075, (w) => -w, -0.0075, 2, 0xffffff, [0.32, 0, 1, 0], 0.5);
  band((w) => -w, -0.0075, (w) => -w, -0.004, 1, 0xd5dce0, [0.22, 1, 0, 0]);
  band((w) => -w, -0.004, (w) => -w, top - 0.003, 1, 0x0b1016, [0.5, 0, 0, 0]);
  band((w) => -w, top - 0.003, (w) => -w * 0.965, top, 1, 0x0b1016, [0.35, 0, 0, 0]);
  const g = b.geometry();
  g.deleteAttribute('skinIndex');
  g.deleteAttribute('skinWeight');
  return g;
}
