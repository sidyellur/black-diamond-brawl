import { PixelCanvas } from '../render/pixel';

/** Snow-covered outcrops along the ridge. Intersect tilted planes in a
 * small depth buffer, then light the exposed facets from the morning sun.
 * Upward-facing shelves accumulate snow. Upright slabs stay bare. */
export function outcrop(variant: number): PixelCanvas {
  const size = 192;
  const cv = new PixelCanvas(size, size);
  const depth = new Float32Array(size * size);
  const rock = new Uint8Array(depth.length);
  let h = 116616 + variant * 170;
  const rand = () => ((h = (Math.imul(h, 1664525) + 1013904223) >>> 0) / 4294967296);
  const noise = new Float32Array(128 * 128);
  for (let i = 0; i < noise.length; i++) noise[i] = rand() - 0.5;
  const n = (x: number, y: number) => noise[(Math.floor(x) & 127) + (Math.floor(y) & 127) * 128];
  const tilt = [-0.21, 0.07, 0.28][variant];
  const peak = [0.38, 0.6, 0.45][variant];
  const height = [105, 130, 72][variant];
  for (let i = 0; i < 28; i++) {
    const u = i < 1 ? peak : 0.1 + rand() * 0.8;
    const cx = 192 * u;
    const w = i < 1 ? 34 : 8 + rand() * 24;
    const top = 176 - height * (1 - Math.abs(u - peak) * 1.7) * (i < 1 ? 1 : 0.35 + rand() * 0.8);
    const bottom = 181 + 6 * rand();
    const slope = tilt + rand() * 0.32 - 0.16;
    const cant = rand() * 1.8 - 0.9;
    const face = rand() * 0.8 - 0.4;
    const split = rand() * 0.45;
    for (let y = Math.max(1, Math.floor(top - w)); y < bottom; y++) {
      const mid = cx + slope * (top - y);
      for (let x = Math.max(1, Math.floor(mid - w)); x < Math.min(190, mid + w); x++) {
        const a = (x - mid) / w + n(x / 4, y / 6) * 0.08 + 0.04 * Math.sin(y * 0.21 + i);
        const rim = Math.abs(a) * w;
        const t = y - top - a * w * cant - 0.78 * rim - n(x / 5, y / 3) * 2;
        const base = Math.max(0, Math.abs(x - 96) - 61);
        const z = Math.min(w * (0.83 - Math.abs(a) + Math.min(0.23, t * 0.004)),
          w * (0.74 + a * face) + t * 0.035, w * (0.8 - (a + split) * 0.6),
          t * 0.99, (bottom - y) * 2.4, 192 - y - base * 0.5, y - 26 - base * 4.9, 188 - x, x - 4);
        const idx = y * size + x;
        if (z <= depth[idx]) continue;
        depth[idx] = z;
        rock[idx] = i;
      }
    }
  }
  const clamp = (v: number) => Math.max(0, Math.min(1, v));
  for (let i = size; i < depth.length - size; i++) {
    if (depth[i] <= 0) continue;

    const x = i % size, v = Math.floor(i / size);
    const nx = (depth[i + 1] - depth[i - 1]) * 0.5;
    const ny = (depth[i + size] - depth[i - size]) * 0.5;
    const stratum = Math.sin((v + x * tilt + n(x / 3, v / 7) * 4) * 0.57);
    const grain = n(x, v) * 0.19 + n(x / 4, v / 3) * 0.11 + stratum * 0.055;
    const sun = clamp((nx * 0.69 + ny * 0.73) / Math.hypot(nx, ny, 1));
    const light = clamp(0.16 + sun * 0.9 + grain + rock[i] * 0.005);
    const snow = clamp((ny + grain - 0.46) * 2.9 + Math.max(0, v - 165) / 5);
    const blend = (base: number, bright: number, ice: number) =>
      Math.round((base + light * bright) * (1 - snow) + Math.min(255, ice + light * 120) * snow);
    cv.set(x, v, (blend(32, 130, 130) << 16) | (blend(43, 103, 159) << 8) | blend(66, 62, 201));
  }
  return cv;
}
