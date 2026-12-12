import { SUN, mix, shade, rim } from '../render/palette';
import { PixelCanvas } from '../render/pixel';
import type { Point } from '../render/vectorArt';

type Surface = (x: number, t: number) => [depth: number, material: number] | undefined;

/** A small orthographic depth buffer for the rider atlas. Each garment is a
 * sweep along its own axis. Depth resolves overlapping folds, hands, bindings
 * and the board consistently across the poses. Nothing runs during play. */
export class RiderSurface {
  private readonly stride: number;
  private readonly z: Float32Array;
  private readonly material: Uint32Array;

  constructor(size: number) {
    this.stride = size * 2;
    this.z = new Float32Array(this.stride ** 2).fill(-1000);
    this.material = new Uint32Array(this.z.length);
  }

  /** x is the signed distance across the axis; t runs from 0 at a to 1 at b. */
  sweep(a: Point, b: Point, width: number, surface: Surface): void {
    const length = Math.hypot(b[0] - a[0], b[1] - a[1]);
    const dx = (b[0] - a[0]) / length;
    const dy = (b[1] - a[1]) / length;
    const left = Math.max(0, Math.floor(2 * (Math.min(a[0], b[0]) - Math.abs(dy * width))));
    const right = Math.min(this.stride, Math.ceil(2 * (Math.max(a[0], b[0]) + Math.abs(dy * width))));
    const top = Math.max(0, Math.floor(2 * (Math.min(a[1], b[1]) - Math.abs(dx * width))));
    const bottom = Math.min(this.stride, Math.ceil(2 * (Math.max(a[1], b[1]) + Math.abs(dx * width))));
    for (let y = top; y < bottom; y++) {
      const ry = (y + 0.5) / 2 - a[1];
      for (let x = left; x < right; x++) {
        const rx = (x + 0.5) / 2 - a[0];
        const t = (rx * dx + ry * dy) / length;
        const across = rx * dy - ry * dx;
        if (t < 0 || t > 1 || Math.abs(across) > width) continue;
        const sample = surface(across, t);
        const i = y * this.stride + x;
        if (sample && sample[0] > this.z[i]) {
          this.z[i] = sample[0];
          this.material[i] = sample[1];
        }
      }
    }
  }

  /** Depth gradients supply normals. Sample the surrounding surface for
   * occlusion at seams, plus a short ray towards the shared morning sun. */
  private light(i: number): number {
    const z = this.z, h = z[i], s = this.stride;
    const nx = Math.min(3, Math.max(-3, z[i - 1] - z[i + 1]));
    const ny = Math.min(3, Math.max(-3, z[i - s] - z[i + s]));
    const cosine = (nx * SUN.x + ny * SUN.y + 0.48) / Math.sqrt((nx * nx + ny * ny + 1) * 1.23);
    let light = 0.25 + 0.75 * cosine;
    for (const d of [3, 8, 18]) {
      if (z[i - d] > h + d * 0.45) light -= 0.07;
      if (z[i + d] > h + d * 0.45) light -= 0.07;
      if (z[i - s * d] > h + d * 0.45) light -= 0.07;
      if (z[i + s * d] > h + d * 0.45) light -= 0.07;
      if (z[i - s * d - Math.round(d * 0.66)] > h + d * 0.48) light -= 0.15;
    }
    return Math.max(0, Math.min(63, Math.round((0.3 + 0.7 * light) * 63)));
  }

  render(): PixelCanvas {
    const cv = new PixelCanvas(this.stride / 2, this.stride / 2);
    const ramps = new Map<number, number[]>();
    for (let y = 0; y < cv.h; y++) {
      for (let x = 0; x < cv.w; x++) {
        let count = 0, r = 0, g = 0, b = 0;
        const first = 2 * (y * this.stride + x);
        for (let j = 0; j < 4; j++) {
          const i = first + (j % 2) + (j >> 1) * this.stride;
          if (this.z[i] < -900) continue;
          const material = this.material[i];
          let ramp = ramps.get(material);
          if (!ramp) {
            const dark = mix(shade(material, 'core'), 0x05162a, 0.83);
            const bright = shade(material, 'hilite');
            ramp = Array.from({ length: 64 }, (_, n) => n < 42
              ? mix(dark, material, (n / 42) ** 1.8)
              : mix(material, bright, ((n - 42) / 21) ** 2));
            ramps.set(material, ramp);
          }
          const color = ramp[this.light(i)];
          r += color >> 16; g += color >> 8 & 255; b += color & 255;
          count++;
        }
        if (count) cv.set(x, y, (Math.round(r / count) << 16) | (Math.round(g / count) << 8) | Math.round(b / count), Math.round(count * 255 / 4));
      }
    }
    // Both the fractional fringe and the first fully covered pixel need
    // enough contrast against bright snow at the remote rival scale.
    for (let y = 0; y < cv.h; y++) for (let x = 0; x < cv.w; x++) {
      const alpha = cv.alphaAt(x, y);
      if (alpha && (alpha < 255 || cv.alphaAt(x - 1, y) < 255 || cv.alphaAt(x + 1, y) < 255 ||
        cv.alphaAt(x, y - 1) < 255 || cv.alphaAt(x, y + 1) < 255)) {
        cv.set(x, y, rim(cv.colorAt(x, y)), alpha);
      }
    }
    return cv;
  }
}
