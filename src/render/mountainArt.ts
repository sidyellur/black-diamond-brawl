import { paintValley } from './valleyArt';
import type Phaser from 'phaser';
import { SCREEN_H, SCREEN_W } from '../config';

export const SKY_DETAILS_KEY = 'sky-details-alpine';

// Power-of-two seamless strips avoid Phaser's WebGL TileSprite resampling path.
const RIDGE_WIDTH = 2048;
export const MOUNTAIN_LAYERS = [
  { key: 'mountain-far', top: 131, height: 256, parallax: 0.012 },
  { key: 'mountain-mid', top: 119, height: 256, parallax: 0.026 },
  { key: 'mountain-near', top: 202, height: 256, parallax: 0.045 }
] as const;

function stream(seed: number): () => number {
  return () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 0x100000000;
  };
}

const clamp = (n: number): number => Math.min(1, Math.max(n, 0));
const mix = (a: number, b: number, t: number): number => a + (b - a) * t;
const smooth = (t: number): number => t * t * (3 - 2 * t);

/** Periodic value noise. Every octave closes exactly over the width of the
 * strip. The ridged variant folds valley walls into knife-edged outcrops. */
function octave(map: Float32Array, width: number, dx: number, dz: number, amplitude: number,
  random: () => number, ridge: boolean): void {
  const columns = width / dx;
  const height = map.length / width;
  const lattice = Float32Array.from({ length: columns * (Math.ceil(height / dz) + 1) }, () => random() * 2 - 1);
  const weights = Float32Array.from({ length: dx }, (_, i) => smooth(i / dx));
  let p = 0;
  for (let z = 0; z < height; z++) {
    const base = Math.floor(z / dz) * columns;
    const v = smooth(z % dz / dz);
    let a = mix(lattice[base], lattice[base + columns], v);
    for (let x = 0; x < columns; x++) {
      const k = base + ((x + 1) % columns);
      const b = mix(lattice[k], lattice[k + columns], v);
      for (let i = 0; i < dx; i++) {
        const n = mix(a, b, weights[i]);
        map[p++] += amplitude * (ridge ? Math.abs(n) - 0.33 : n);
      }
      a = b;
    }
  }
}

// The main massif frames the piste with a broad pass down the centre.
// The distant range is visible through the gaps between its spurs.
const FRONT = [[0, 95], [76, 67], [145, 20], [189, 57], [220, 45], [348, 147],
  [492, 160], [556, 126], [617, 139], [708, 66], [762, 56], [831, 17], [873, 55],
  [916, 39], [1032, 120], [1200, 136], [1319, 54], [1370, 34], [1410, 72],
  [1482, 99], [1600, 131], [1680, 87], [1810, 128], [1934, 47], [2048, 95]];

function paintRange(ctx: CanvasRenderingContext2D, far: boolean, random: () => number): void {
  const width = RIDGE_WIDTH;
  const height = 256;
  const rows = far ? 120 : 180;
  const map = new Float32Array(width * rows);
  const image = ctx.createImageData(width, height);
  const pixels = image.data;
  // Synthesize a small terrain patch in x/depth. The oblique projection
  // below leaves the steepest faces in silhouette and hides their backs.
  let knot = 1;
  for (let x = 0; x < width; x++) {
    if (x > FRONT[knot][0]) knot++;
    const [left, a] = FRONT[knot - 1], [right, b] = FRONT[knot];
    const center = far ? 67 + 14 * Math.cos(x * Math.PI / 64) : mix(a, b, (x - left) / (right - left));
    const crest = rows * 0.19 + Math.sin(x * Math.PI / 128) * 8 + Math.sin(x * Math.PI / 32) * 2.4;
    for (let z = 0; z < rows; z++) {
      const t = (z - crest) / (rows - crest - 1);
      map[z * width + x] = center + (t < 0 ? -t * 220 : t * (276 - center));
    }
  }

  if (far) octave(map, width, 128, 120, 33, random, false);
  for (let size = 64; size >= 1; size /= 2) {
    const amount = 0.69 * Math.pow(size, 0.942);
    octave(map, width, size, size * 2, amount * 0.86, random, true);
    octave(map, width, size, size, amount * 0.19, random, false);
  }

  // Spread the spurs out from each summit and bend the gullies down
  // the fall line. Advect the height field to keep normals consistent.
  const drift = new Float32Array(width);
  const row = new Float32Array(width);
  for (let x = 0; x < width; x++) {
    const phase = (x - 136) * Math.PI / 128;
    drift[x] = Math.sin(phase * 0.75) * 0.57 + Math.sin(phase * 1.25) * 0.15;
  }
  for (let z = 0; z < rows; z++) {
    const base = z * width;
    const slope = z - rows * 0.19;
    for (let x = 0; x < width; x++) {
      const pos = x - drift[x] * slope * (1 - slope / 260) + width;
      const i = Math.floor(pos);
      row[x] = mix(map[base + i % width], map[base + (i + 1) % width], pos - i);
    }
    map.set(row, base);
  }
  octave(map, width, 4, 4, 1.55, random, false);
  octave(map, width, 2, 2, 0.72, random, true);
  // Scan from left to right along the direction of morning light. The
  // running light horizon casts long real shadows across adjacent gullies.
  const mask = width - 1;
  const top = new Float32Array(width);
  top.fill(height);
  for (let z = rows - 2; z >= 1; z--) {
    const base = z * width;
    let horizon = +Infinity;
    for (let x = -384; x < width; x++) {
      const p = base + (x & mask);
      const y = Math.max(0, map[p]);
      horizon = Math.min(y, horizon + 0.54);
      if (x < 0 || y >= top[x]) continue;
      const left = map[base + ((x - 1) & mask)], right = map[base + ((x + 1) & mask)];
      const nx = (right - left) * 0.5;
      const nz = (map[p + width] - map[p - width]) * 0.5 - 0.56;
      const inv = 1 / Math.sqrt(1 + nx * nx + nz * nz);
      const lit = clamp((0.54 - nx + nz * 0.05) * inv) * clamp(1 - (y - horizon) * 0.67);
      const snow = clamp((inv - 0.51) * 8 + (87 - y) * 0.01 + random() * 0.29);
      const shadow = 0.42 + inv * 0.41 - nx * inv * 0.1;
      const baseLight = (55 + 124 * snow) * shadow;
      const haze = clamp((far ? 0.415 : 0.088) + Math.pow(y / 188, 1.9) * 0.9);
      const direct = Math.sqrt(lit);
      const r = mix(mix(baseLight * 0.78, 154 + 142 * snow, direct), 207, haze);
      const g = mix(mix(baseLight + 15, 144 + 122 * snow, direct), 228, haze);
      const b = mix(mix(baseLight + 49, 135 + 104 * snow, direct), 244, haze);
      for (let i = Math.floor(y); i < Math.floor(top[x]); i++) {
        const q = (i * width + x) * 4;
        pixels[q] = r; pixels[q + 1] = g; pixels[q + 2] = b;
        pixels[q + 3] = top[x] === height && i === Math.floor(y) ? (i + 1 - y) * 255 : 255;
      }
      top[x] = y;
    }
  }
  ctx.putImageData(image, 0, 0);

  // Light scattered by spindrift and ice crystals on the sunward side.
  ctx.globalCompositeOperation = 'source-atop';
  const bloom = ctx.createRadialGradient(374, 27, 15, 374, 27, 275);
  bloom.addColorStop(0, 'rgba(255,252,222,0.83)');
  bloom.addColorStop(0.39, 'rgba(255,251,228,0.28)');
  bloom.addColorStop(1, 'rgba(255,252,233,0)');
  ctx.fillStyle = bloom;
  ctx.fillRect(0, 0, width, height);
  ctx.globalCompositeOperation = 'source-over';
}

/** All terrain, clouds and light are generated once per texture manager. */
export function generateMountainTextures(scene: Phaser.Scene): void {
  generateSkyDetails(scene);
  MOUNTAIN_LAYERS.forEach((layer, index) => {
    if (scene.textures.exists(layer.key)) return;
    const texture = scene.textures.createCanvas(layer.key, RIDGE_WIDTH, layer.height);
    if (!texture) return;
    const ctx = texture.getContext();
    const random = stream(0x91e3 + index * 0x235);
    if (index < 2) paintRange(ctx, index === 0, random);
    else paintValley(ctx, RIDGE_WIDTH, random);
    texture.refresh();
  });
}

function generateSkyDetails(scene: Phaser.Scene): void {
  if (scene.textures.exists(SKY_DETAILS_KEY)) return;
  const texture = scene.textures.createCanvas(SKY_DETAILS_KEY, SCREEN_W, SCREEN_H);
  if (!texture) return;
  const ctx = texture.getContext();
  const random = stream(120);
  const width = 1024, height = 250;
  const cloud = new Float32Array(width * height);
  for (let size = 128; size >= 2; size /= 2) {
    octave(cloud, width, size, Math.max(2, size / 4), Math.sqrt(size) * 0.07, random, false);
  }
  const image = ctx.createImageData(width, height);
  const p = image.data;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const i = y * width + x;
      const a = clamp(cloud[i] + y / 600 - 0.31);
      p[4 * i] = 254; p[4 * i + 1] = 253; p[4 * i + 2] = 250;
      p[4 * i + 3] = a * 205;
    }
  }
  ctx.putImageData(image, 0, 0);

  const x = 310, y = 151;
  const glow = ctx.createRadialGradient(x, y, 5, x, y, 248);
  glow.addColorStop(0, '#ffffed');
  glow.addColorStop(0.05, 'rgba(255,255,227,0.89)');
  glow.addColorStop(0.2, 'rgba(255,248,207,0.55)');
  glow.addColorStop(0.52, 'rgba(255,248,225,0.23)');
  glow.addColorStop(1, 'rgba(232,248,255,0)');
  ctx.fillStyle = glow;
  ctx.fillRect(0, 0, SCREEN_W, SCREEN_H);
  ctx.fillStyle = '#fffffc';
  ctx.beginPath();
  ctx.arc(x, y, 14, 0, Math.PI * 2);
  ctx.fill();
  texture.refresh();
}
