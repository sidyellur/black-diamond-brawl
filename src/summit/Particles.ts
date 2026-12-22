import * as T from 'three';
import { mulberry32 } from '../track/prng';
import { clamp, smooth } from './course';
import type { Tier } from './Quality';

/** What the effects tell each other. Spray lives inside Tracks, so the
 * rockets and the forest reach it here instead of through the scene. */
export const air = {
  tier: 'high' as Tier,
  /** World position of the rocket flames, and how hot they burn (0 to 1). */
  heat: { value: new T.Vector4() },
  /** Set for one frame when the rockets light. */
  ignition: 0,
  /** The chest of the player, and how strictly snow must not hide it. */
  rider: { value: new T.Vector4(0, -999, 0, 1) },
  /** Metres per second. Fine snow ends up moving with this. */
  wind: { value: new T.Vector3(1.5, 0, 0.55) },
  /** A bough letting go of its snow: x, ground, z, and how long is left. */
  slough: { x: 0, y: 0, z: 0, left: 0 }
};

type Noise = (x: number, y: number) => number;

function lattice(seed: number): Noise {
  const rand = mulberry32(seed);
  const cells = new Float32Array(64 * 64).map(() => rand());
  return (x, y) => {
    const i = Math.floor(x),
      j = Math.floor(y);
    let a = x - i,
      b = y - j;
    a *= a * (3 - 2 * a);
    b *= b * (3 - 2 * b);
    const row = (j & 63) * 64,
      next = ((j + 1) & 63) * 64;
    const top = cells[row + (i & 63)] * (1 - a) + cells[row + ((i + 1) & 63)] * a;
    const low = cells[next + (i & 63)] * (1 - a) + cells[next + ((i + 1) & 63)] * a;
    return top + (low - top) * b;
  };
}

function finish(data: Uint8Array, side: number) {
  const tex = new T.DataTexture(data, side, side);
  tex.magFilter = T.LinearFilter;
  tex.minFilter = T.LinearMipmapLinearFilter;
  tex.generateMipmaps = true;
  tex.needsUpdate = true;
  return tex;
}

/** Four looks of loose snow in one texture. Red is a billow, green a cloud
 * torn into wisps, blue a sheet of separate grains and alpha a broken clump. */
export function snowSprites() {
  const side = 256;
  const data = new Uint8Array(side * side * 4);
  const noise = lattice(8292);
  const rand = mulberry32(417);
  const grains = new Float32Array(side * side);
  // Grains bunch into filaments along x, which the shader aligns with the
  // direction of travel.
  for (let strand = 0; strand < 74; strand++) {
    const y = (rand() + rand() + rand()) / 3;
    const from = rand() * 0.42,
      reach = 0.2 + rand() * 0.5,
      lean = (rand() - 0.5) * 0.24;
    for (let n = 22 + rand() * 34; n > 0; n--) {
      const t = rand();
      const gx = (from + reach * t) * side,
        gy = (y + lean * t + (rand() - 0.5) * (0.02 + 0.075 * t)) * side;
      const radius = 0.7 + 2.1 * rand() ** 4,
        power = 0.45 + 0.55 * rand();
      const box = Math.ceil(radius + 1);
      for (let v = -box; v <= box; v++)
        for (let u = -box; u <= box; u++) {
          const px = Math.floor(gx) + u,
            py = Math.floor(gy) + v;
          if (px < 0 || py < 0 || px >= side || py >= side) continue;
          const d = Math.hypot(px + 0.5 - gx, py + 0.5 - gy);
          grains[py * side + px] += power * clamp(radius + 0.5 - d, 0, 1);
        }
    }
  }
  for (let j = 0; j < side; j++) {
    for (let i = 0; i < side; i++) {
      const x = ((i + 0.5) / side) * 2 - 1,
        y = ((j + 0.5) / side) * 2 - 1;
      const d = Math.hypot(x, y);
      const k = 4 * (j * side + i);
      const n1 = noise(x * 2.6 + 9, y * 2.6 + 9),
        n2 = noise(x * 6 + 31, y * 6 + 7),
        n3 = noise(x * 14 + 5, y * 14 + 23),
        n4 = noise(x * 34 + 40, y * 34 + 3);
      const body = n1 * 0.46 + n2 * 0.28 + n3 * 0.17 + n4 * 0.09;
      // Fill the sprite to its rim. Empty borders cost a phone real time.
      const ring = 1 - smooth(0.74, 0.985, d);
      data[k] = 255 * ring * clamp((1 - d * 0.84) * 1.05 + (body - 0.5) * 1.75, 0, 1);
      const fold = Math.abs(noise(x * 3.4 + n1 * 2.4 + 17, y * 3.4 + n2 * 1.8 + 50) * 2 - 1);
      data[k + 1] = 255 * ring * clamp((1 - fold * 1.7) * (1.2 - d * 0.82) * (0.5 + 0.9 * n3) + (0.35 - d * 0.33) * n2, 0, 1);
      data[k + 2] = 255 * ring * clamp(grains[j * side + i] + (1 - d * 0.84) * 0.3 * n3, 0, 1);
      const ridge = Math.max(x - y * 0.5, y + x * 0.6, -x - y * 0.4, -y * 1.3 - x * 0.12, 1.4 * y - x * 0.2);
      data[k + 3] = 255 * (1 - smooth(0.52, 0.72, ridge + (n2 - 0.5) * 0.3 + (n3 - 0.5) * 0.16));
    }
  }
  return finish(data, side);
}

let tiling: T.Texture | undefined;
/** Seamless turbulence in two channels, shared by flame and spindrift. */
export function turbulence() {
  if (tiling) return tiling;
  const side = 128;
  const data = new Uint8Array(side * side * 4);
  const rand = mulberry32(6021);
  for (let channel = 0; channel < 2; channel++) {
    const sum = new Float32Array(side * side);
    let weight = 0.5;
    for (let cells = channel ? 8 : 4; cells <= 64; cells *= 2, weight *= 0.52) {
      const grid = new Float32Array(cells * cells).map(() => rand() - 0.5);
      for (let j = 0; j < side; j++) {
        const y = (j * cells) / side,
          v = Math.floor(y),
          b = smooth(0, 1, y - v);
        for (let i = 0; i < side; i++) {
          const x = (i * cells) / side,
            u = Math.floor(x),
            a = smooth(0, 1, x - u);
          const u1 = (u + 1) % cells,
            v1 = (v + 1) % cells;
          const top = grid[v * cells + u] * (1 - a) + grid[v * cells + u1] * a;
          const low = grid[v1 * cells + u] * (1 - a) + grid[v1 * cells + u1] * a;
          sum[j * side + i] += (top + (low - top) * b) * weight;
        }
      }
    }
    for (let i = 0; i < sum.length; i++) data[i * 4 + channel] = 255 * clamp(0.5 + sum[i] * 1.15, 0, 1);
  }
  for (let i = 3; i < data.length; i += 4) data[i] = 255;
  tiling = finish(data, side);
  tiling.wrapS = tiling.wrapT = T.RepeatWrapping;
  return tiling;
}

/** A round sprite without the empty corners of a square one. */
export function discs() {
  const geo = new T.InstancedBufferGeometry();
  const k = Math.SQRT2 - 1;
  geo.setAttribute('position', new T.Float32BufferAttribute(
    [k, -1, 0, 1, -k, 0, 1, k, 0, k, 1, 0, -k, 1, 0, -1, k, 0, -1, -k, 0, -k, -1, 0], 3
  ));
  geo.setIndex([0, 1, 2, 0, 2, 3, 0, 3, 4, 0, 4, 5, 0, 5, 6, 0, 6, 7]);
  return geo;
}

/** A unit quad, drawn once per particle. */
export function quads() {
  const geo = new T.InstancedBufferGeometry();
  geo.setAttribute('position', new T.Float32BufferAttribute([-1, -1, 0, 1, -1, 0, -1, 1, 0, 1, 1, 0], 3));
  geo.setIndex([0, 1, 2, 2, 1, 3]);
  return geo;
}

/** How fast the eye itself is moving, for streaks. Ignores cuts. */
export class EyeSpeed {
  readonly value = new T.Vector3();
  private readonly at = new T.Vector3();
  private readonly move = new T.Vector3();
  private seen = false;

  sample(eye: T.Vector3, dt: number) {
    if (dt <= 0) return;
    this.move.copy(eye).sub(this.at).divideScalar(dt);
    this.at.copy(eye);
    if (!this.seen || this.move.lengthSq() > 3600) this.value.set(0, 0, 0);
    else this.value.lerp(this.move, 1 - Math.exp(-dt * 14));
    this.seen = true;
  }
  reset() {
    this.seen = false;
    this.value.set(0, 0, 0);
  }
}
