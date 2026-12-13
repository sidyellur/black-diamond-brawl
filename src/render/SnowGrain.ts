import type Phaser from 'phaser';
import { SCREEN_H, SCREEN_W } from '../config';
import type { ProjectedPoint } from './project';

const SIZE = 1024;
const TOP = SCREEN_H - 240;
const HEIGHT = 280;
const KEY = 'piste-grain';

// One repeating heightfield on the mountain. These tints modulate the snow,
// so light, shadow, lane and hazard information from the road stays intact.
let material: Uint8Array | undefined;
function bakeSurface(): Uint8Array {
  const tile = new Uint8ClampedArray(SIZE * SIZE);
  let h = 51;
  const random = () => ((h = (Math.imul(h, 1664525) + 1013904223) >>> 0) / 4294967296);
  const phase = Math.PI * 2 / SIZE;
  const ridges = Array.from({ length: SIZE }, (_, x) => 8 * Math.sin(x * 1.18) + 6 * Math.sin(x * 0.33)
    + 3 * Math.cos(x * 0.1) + (random() - 0.5) * 8);
  for (let y = 0; y < SIZE; y++) {
    const row = y * SIZE;
    const high = Math.sin(y * phase * 6);
    let ripple = 0;
    for (let x = 0; x < SIZE; x++) {
      // Wind packs small rough patches into the corduroy made by snowcats.
      const slope = x / SIZE;
      ripple = ripple * 0.87 + (random() - 0.5) * 9;
      const wind = Math.sin(y * phase * 13 + x * 0.026) * 4;
      const edge = Math.abs(2 * slope - 1);
      tile[row + x] = 129 + (0.68 - slope) * 28 + high * 4 + wind + ripple + ridges[x]
        + (random() - 0.5) * 17 - 46 * edge ** 7;
    }
    // Faint, overlapping arcs from earlier riders. Shade the trough, raise
    // the downhill lip and let old lines periodically disappear under spindrift.
    for (let i = 0; i < 8; i++) {
      const a = y * phase * (1 + i % 2) + i * 2.4;
      const x = (i + 0.5) * 128 + 147 * Math.sin(a) + 41 * Math.cos(3 * a + i);
      const strength = (0.6 + 0.4 * Math.sin(a * 3 + i)) * (0.55 + random() * 0.45);
      for (let k = -7; k < 8; k++) {
        const j = Math.floor(x + k);
        if (j < 0 || j >= SIZE) continue;
        const d = Math.abs(j - x);
        tile[row + j] += ((d < 1.8 ? -54 : d < 3.5 ? 28 : -8) + random() * 12) * strength;
      }
    }
  }
  return new Uint8Array(tile.buffer);
}

/** Sample visible near-field scanlines in perspective. One reusable texture
 * replaces hundreds of individual strokes. Everything far away fades to the
 * underlying road, where the fine detail would otherwise flicker. */
export class SnowGrain {
  readonly image: Phaser.GameObjects.Image;
  private readonly canvas: Phaser.Textures.CanvasTexture;
  private readonly pixels: ImageData;
  private readonly output: Uint32Array;
  private readonly tile = material ??= bakeSurface();
  private readonly shades = new Uint32Array(32 * 256);

  constructor(scene: Phaser.Scene) {
    this.canvas = scene.textures.exists(KEY)
      ? scene.textures.get(KEY) as Phaser.Textures.CanvasTexture
      : scene.textures.createCanvas(KEY, SCREEN_W, HEIGHT)!;
    this.image = scene.add.image(0, TOP, KEY).setOrigin(0);
    this.pixels = this.canvas.getContext().createImageData(SCREEN_W, HEIGHT);
    this.output = new Uint32Array(this.pixels.data.buffer);
    const ramp = new Uint8ClampedArray(this.shades.buffer);
    for (let i = 0; i < this.shades.length; i++) {
      const value = (i % 256) - 128;
      const light = value >= 0;
      ramp[i * 4] = light ? 255 : 64;
      ramp[i * 4 + 1] = light ? 254 : 116;
      ramp[i * 4 + 2] = light ? 242 : 169;
      ramp[i * 4 + 3] = Math.abs(value) * (light ? 3.6 : 0.92) * (i >> 8) / 31;
    }
  }

  begin(): void { this.output.fill(0); }

  strip(near: ProjectedPoint, far: ProjectedPoint, segment: number): void {
    const start = Math.max(TOP, far.screenY);
    const end = Math.min(TOP + HEIGHT, near.screenY);
    const fade = Math.min(1, Math.max(0, (far.screenW - 125) / 280));
    if (fade === 0 || start >= end) return;
    const shadeOffset = Math.round(fade * 31) * 256;
    for (let y = start; y < end; y++) {
      const t = (y + 0.5 - near.screenY) / (far.screenY - near.screenY);
      const w = near.screenW + (far.screenW - near.screenW) * t;
      const left = near.screenX + (far.screenX - near.screenX) * t - w;
      const x0 = Math.max(0, Math.ceil(left));
      const x1 = Math.min(SCREEN_W, Math.floor(left + 2 * w));
      const du = (SIZE / 2) / w;
      const v = ((segment * 16 + Math.floor(16 * t * far.screenW / w)) & (SIZE - 1)) * SIZE;
      let u = (x0 - left) * du;
      const row = (y - TOP) * SCREEN_W;
      for (let x = x0; x < x1; x++, u += du) {
        this.output[row + x] = this.shades[shadeOffset + this.tile[v + (u | 0)]];
      }
    }
  }

  finish(): void {
    this.canvas.getContext().putImageData(this.pixels, 0, 0);
    this.canvas.refresh();
  }
}
